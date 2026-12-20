-- ============================================================================
-- GymApra V2 — SEC-02 / SEC-03 Candidate Database Authorization Helpers
-- Status: COORDINATED PROPOSAL FOR SEC-03 (DO NOT DEPLOY INDEPENDENTLY OF RLS)
-- ============================================================================
-- Properties enforced across all helpers:
--   - Caller-bound `auth.uid()` (blocks arbitrary `p_user_id` probing by clients)
--   - `SET search_path = ''` with fully schema-qualified table references
--   - Strict separation of true `accounts.owner_id` (`is_gym_owner`) vs partner
--   - Fail-closed NULL/inactive handling; no fallback when `user_branch_access` is empty
--   - Restricted execution privileges (`get_member_branch_id` revoked from clients)

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1. is_gym_owner: true account owner ONLY (separated from partner)
CREATE OR REPLACE FUNCTION public.is_gym_owner(
  p_gym_id uuid,
  p_user_id uuid DEFAULT auth.uid()
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  IF p_gym_id IS NULL OR v_caller IS NULL OR p_user_id IS DISTINCT FROM v_caller THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.gyms g
    JOIN public.accounts a ON a.id = g.account_id
    WHERE g.id = p_gym_id
      AND a.owner_id = v_caller
  );
END;
$$;

-- 2. is_gym_owner_or_partner: owner or active partner (for shared admin RLS policies)
CREATE OR REPLACE FUNCTION public.is_gym_owner_or_partner(
  p_gym_id uuid
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  IF p_gym_id IS NULL OR v_caller IS NULL THEN
    RETURN FALSE;
  END IF;

  IF public.is_gym_owner(p_gym_id, v_caller) THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_caller
      AND gu.role = 'partner'
      AND gu.status = 'active'
  );
END;
$$;

-- 3. is_gym_staff: true owner OR active staff member in the gym
CREATE OR REPLACE FUNCTION public.is_gym_staff(
  p_gym_id uuid,
  p_user_id uuid DEFAULT auth.uid()
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  IF p_gym_id IS NULL OR v_caller IS NULL OR p_user_id IS DISTINCT FROM v_caller THEN
    RETURN FALSE;
  END IF;

  IF public.is_gym_owner(p_gym_id, v_caller) THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_caller
      AND gu.status = 'active'
  );
END;
$$;

-- 4. has_branch_access: caller-bound, active-branch & fail-closed branch access
CREATE OR REPLACE FUNCTION public.has_branch_access(
  p_branch_id uuid,
  p_user_id uuid DEFAULT auth.uid()
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_gym_id uuid;
  v_is_active boolean;
  v_gym_user_id uuid;
  v_role text;
BEGIN
  IF p_branch_id IS NULL OR v_caller IS NULL OR p_user_id IS DISTINCT FROM v_caller THEN
    RETURN FALSE;
  END IF;

  SELECT b.gym_id, b.is_active
  INTO v_gym_id, v_is_active
  FROM public.branches b
  WHERE b.id = p_branch_id;

  IF v_gym_id IS NULL OR v_is_active IS NOT TRUE THEN
    RETURN FALSE;
  END IF;

  IF public.is_gym_owner(v_gym_id, v_caller) THEN
    RETURN TRUE;
  END IF;

  SELECT gu.id, gu.role
  INTO v_gym_user_id, v_role
  FROM public.gym_users gu
  WHERE gu.gym_id = v_gym_id
    AND gu.user_id = v_caller
    AND gu.status = 'active';

  IF v_gym_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_role = 'partner' THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_branch_access uba
    WHERE uba.gym_user_id = v_gym_user_id
      AND uba.branch_id = p_branch_id
  );
END;
$$;

-- 5. is_member_owner: caller-bound active member portal ownership
CREATE OR REPLACE FUNCTION public.is_member_owner(
  p_member_id uuid,
  p_user_id uuid DEFAULT auth.uid()
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  IF p_member_id IS NULL OR v_caller IS NULL OR p_user_id IS DISTINCT FROM v_caller THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.members m
    WHERE m.id = p_member_id
      AND m.user_id = v_caller
      AND m.status = 'active'
  );
END;
$$;

-- 6. get_member_branch_id: internal RLS lookup only (revoked from direct client RPC)
CREATE OR REPLACE FUNCTION public.get_member_branch_id(
  p_member_id uuid
) RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_branch_id uuid;
BEGIN
  IF p_member_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT m.branch_id INTO v_branch_id
  FROM public.members m
  WHERE m.id = p_member_id;

  RETURN v_branch_id;
END;
$$;

-- 7. has_follow_up_role: caller-bound, active branch, excludes trainer
CREATE OR REPLACE FUNCTION public.has_follow_up_role(
  p_gym_id uuid,
  p_branch_id uuid DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_gym_user_id uuid;
  v_role text;
BEGIN
  IF p_gym_id IS NULL OR v_caller IS NULL THEN
    RETURN FALSE;
  END IF;

  IF public.is_gym_owner(p_gym_id, v_caller) THEN
    IF p_branch_id IS NULL THEN
      RETURN TRUE;
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND b.is_active IS TRUE
    );
  END IF;

  SELECT gu.id, gu.role
  INTO v_gym_user_id, v_role
  FROM public.gym_users gu
  WHERE gu.gym_id = p_gym_id
    AND gu.user_id = v_caller
    AND gu.status = 'active';

  IF v_gym_user_id IS NULL OR v_role NOT IN ('partner', 'manager', 'staff') THEN
    RETURN FALSE;
  END IF;

  IF v_role = 'partner' THEN
    IF p_branch_id IS NULL THEN
      RETURN TRUE;
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND b.is_active IS TRUE
    );
  END IF;

  IF p_branch_id IS NULL THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.user_branch_access uba
      JOIN public.branches b ON b.id = uba.branch_id
      WHERE uba.gym_user_id = v_gym_user_id
        AND b.gym_id = p_gym_id
        AND b.is_active IS TRUE
    );
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_branch_access uba
    JOIN public.branches b ON b.id = uba.branch_id
    WHERE uba.gym_user_id = v_gym_user_id
      AND uba.branch_id = p_branch_id
      AND b.gym_id = p_gym_id
      AND b.is_active IS TRUE
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_gym_owner(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_gym_owner_or_partner(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_gym_staff(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_branch_access(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_member_owner(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_member_branch_id(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.has_follow_up_role(uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_gym_owner(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_gym_owner_or_partner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_gym_staff(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_branch_access(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_member_owner(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_follow_up_role(uuid, uuid) TO authenticated;

COMMIT;
