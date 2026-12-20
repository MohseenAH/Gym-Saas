-- ============================================================================
-- GymApra V2 — SEC-03A (SEC-03.2): Authorization Helpers, Identity & Workspace RLS
-- Status: CANDIDATE PROPOSAL — DO NOT AUTO-EXECUTE WITHOUT OWNER REVIEW
-- Order: Execute 1st (after 20261216000003_sec03_preflight_checks.sql)
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ----------------------------------------------------------------------------
-- 1. Hardened Caller-Bound Authorization Helpers (Zero-Recursion, search_path='')
-- ----------------------------------------------------------------------------

-- Private internal lookup only (never referenced directly in RLS policies; revoked from clients)
CREATE OR REPLACE FUNCTION public._get_gym_owner_id(
  p_gym_id uuid
) RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT a.owner_id
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE g.id = p_gym_id;
$$;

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
  v_caller uuid := (SELECT auth.uid());
BEGIN
  IF p_gym_id IS NULL OR v_caller IS NULL OR p_user_id IS DISTINCT FROM v_caller THEN
    RETURN FALSE;
  END IF;

  RETURN public._get_gym_owner_id(p_gym_id) = v_caller;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_gym_owner_or_partner(
  p_gym_id uuid
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := (SELECT auth.uid());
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

-- Excludes spoofed gym_users.role = 'owner' rows for non-account-owners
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
  v_caller uuid := (SELECT auth.uid());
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
      AND gu.role IN ('partner', 'manager', 'staff', 'trainer')
  );
END;
$$;

-- Active-branch access (fail-closed on archived/inactive branches)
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
  v_caller uuid := (SELECT auth.uid());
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
    AND gu.status = 'active'
    AND gu.role IN ('partner', 'manager', 'staff', 'trainer');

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

-- Historical branch read access (allows reading historical records on archived branches)
CREATE OR REPLACE FUNCTION public.has_branch_read_access(
  p_branch_id uuid,
  p_user_id uuid DEFAULT auth.uid()
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := (SELECT auth.uid());
  v_gym_id uuid;
  v_gym_user_id uuid;
  v_role text;
BEGIN
  IF p_branch_id IS NULL OR v_caller IS NULL OR p_user_id IS DISTINCT FROM v_caller THEN
    RETURN FALSE;
  END IF;

  SELECT b.gym_id INTO v_gym_id
  FROM public.branches b
  WHERE b.id = p_branch_id;

  IF v_gym_id IS NULL THEN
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
    AND gu.status = 'active'
    AND gu.role IN ('partner', 'manager', 'staff', 'trainer');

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

-- Safe caller-authorized boolean helper for gym_users / user_branch_access RLS
-- Keeps _get_gym_owner_id private while protecting actual account owner in OLD & NEW states
CREATE OR REPLACE FUNCTION public.can_manage_gym_user(
  p_gym_id uuid,
  p_target_user_id uuid,
  p_target_role text
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := (SELECT auth.uid());
  v_owner_id uuid;
BEGIN
  IF p_gym_id IS NULL OR p_target_user_id IS NULL OR v_caller IS NULL THEN
    RETURN FALSE;
  END IF;

  IF p_target_role = 'owner' THEN
    RETURN FALSE;
  END IF;

  v_owner_id := public._get_gym_owner_id(p_gym_id);
  IF v_owner_id IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Never allow self-modification or modification of the true account owner
  IF p_target_user_id = v_caller OR p_target_user_id = v_owner_id THEN
    RETURN FALSE;
  END IF;

  IF v_caller = v_owner_id THEN
    RETURN p_target_role IN ('partner', 'manager', 'staff', 'trainer');
  END IF;

  IF public.is_gym_owner_or_partner(p_gym_id) THEN
    RETURN p_target_role IN ('manager', 'staff', 'trainer');
  END IF;

  RETURN FALSE;
END;
$$;

-- Pure member portal identity ownership (separated from active membership eligibility)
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
  v_caller uuid := (SELECT auth.uid());
BEGIN
  IF p_member_id IS NULL OR v_caller IS NULL OR p_user_id IS DISTINCT FROM v_caller THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.members m
    WHERE m.id = p_member_id
      AND m.user_id = v_caller
  );
END;
$$;

-- Preserve exact Batch 05-C signature (p_gym_id uuid, p_allowed_roles text[]) without CASCADE drop
CREATE OR REPLACE FUNCTION public.has_follow_up_role(
  p_gym_id uuid,
  p_allowed_roles text[]
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := (SELECT auth.uid());
BEGIN
  IF p_gym_id IS NULL OR v_caller IS NULL OR p_allowed_roles IS NULL OR cardinality(p_allowed_roles) = 0 THEN
    RETURN FALSE;
  END IF;

  IF 'owner' = ANY(p_allowed_roles) AND public.is_gym_owner(p_gym_id, v_caller) THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_caller
      AND gu.status = 'active'
      AND gu.role = ANY(p_allowed_roles)
      AND gu.role <> 'owner'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.has_gym_role(
  p_gym_id uuid,
  p_roles text[],
  p_branch_id uuid DEFAULT NULL,
  p_allow_archived boolean DEFAULT false
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := (SELECT auth.uid());
  v_gym_user_id uuid;
  v_role text;
BEGIN
  IF p_gym_id IS NULL OR v_caller IS NULL OR p_roles IS NULL OR cardinality(p_roles) = 0 THEN
    RETURN FALSE;
  END IF;

  IF 'owner' = ANY(p_roles) AND public.is_gym_owner(p_gym_id, v_caller) THEN
    IF p_branch_id IS NULL THEN
      RETURN TRUE;
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = p_branch_id
        AND b.gym_id = p_gym_id
        AND (p_allow_archived OR b.is_active IS TRUE)
    );
  END IF;

  SELECT gu.id, gu.role
  INTO v_gym_user_id, v_role
  FROM public.gym_users gu
  WHERE gu.gym_id = p_gym_id
    AND gu.user_id = v_caller
    AND gu.status = 'active'
    AND gu.role = ANY(p_roles)
    AND gu.role <> 'owner';

  IF v_gym_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_role = 'partner' THEN
    IF p_branch_id IS NULL THEN
      RETURN TRUE;
    END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = p_branch_id
        AND b.gym_id = p_gym_id
        AND (p_allow_archived OR b.is_active IS TRUE)
    );
  END IF;

  IF p_branch_id IS NULL THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.user_branch_access uba
      JOIN public.branches b ON b.id = uba.branch_id
      WHERE uba.gym_user_id = v_gym_user_id
        AND b.gym_id = p_gym_id
        AND (p_allow_archived OR b.is_active IS TRUE)
    );
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_branch_access uba
    JOIN public.branches b ON b.id = uba.branch_id
    WHERE uba.gym_user_id = v_gym_user_id
      AND uba.branch_id = p_branch_id
      AND b.gym_id = p_gym_id
      AND (p_allow_archived OR b.is_active IS TRUE)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.can_view_profile(
  p_profile_id uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    (SELECT auth.uid()) IS NOT NULL
    AND p_profile_id IS NOT NULL
    AND (
      p_profile_id = (SELECT auth.uid())
      OR EXISTS (
        SELECT 1
        FROM public.gyms g
        JOIN public.accounts a ON a.id = g.account_id
        WHERE (
          a.owner_id = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1
            FROM public.gym_users gu_viewer
            WHERE gu_viewer.gym_id = g.id
              AND gu_viewer.user_id = (SELECT auth.uid())
              AND gu_viewer.status = 'active'
              AND gu_viewer.role IN ('partner', 'manager', 'staff', 'trainer')
          )
        )
        AND (
          a.owner_id = p_profile_id
          OR EXISTS (
            SELECT 1
            FROM public.gym_users gu_target
            WHERE gu_target.gym_id = g.id
              AND gu_target.user_id = p_profile_id
          )
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION public._get_gym_owner_id(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_gym_owner(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_gym_owner_or_partner(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_gym_staff(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_branch_access(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_branch_read_access(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_gym_user(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_member_owner(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_follow_up_role(uuid, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_gym_role(uuid, text[], uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_view_profile(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_gym_owner(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_gym_owner_or_partner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_gym_staff(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_branch_access(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_branch_read_access(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_gym_user(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_member_owner(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_follow_up_role(uuid, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_gym_role(uuid, text[], uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_profile(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. public.accounts (SELECT-only for clients; creation/billing via RPCs only)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.accounts TO authenticated;

DROP POLICY IF EXISTS "accounts_owner_all" ON public.accounts;
DROP POLICY IF EXISTS "accounts_owner_select" ON public.accounts;
DROP POLICY IF EXISTS "accounts_owner_insert" ON public.accounts;
DROP POLICY IF EXISTS "accounts_owner_update" ON public.accounts;

CREATE POLICY "accounts_owner_select" ON public.accounts
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));

-- ----------------------------------------------------------------------------
-- 3. Immutable Identity & Tenant Field Triggers (gyms, branches, gym_users, invitations)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._enforce_identity_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'gyms' THEN
    IF NEW.account_id IS DISTINCT FROM OLD.account_id THEN
      RAISE EXCEPTION 'gyms.account_id is immutable' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'branches' THEN
    IF NEW.gym_id IS DISTINCT FROM OLD.gym_id THEN
      RAISE EXCEPTION 'branches.gym_id is immutable' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'gym_users' THEN
    IF NEW.gym_id IS DISTINCT FROM OLD.gym_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'gym_users.gym_id and gym_users.user_id are immutable' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'invitations' THEN
    IF OLD.status = 'accepted' THEN
      RAISE EXCEPTION 'Accepted invitations are immutable' USING ERRCODE = '42501';
    END IF;
    IF NEW.gym_id IS DISTINCT FROM OLD.gym_id
       OR NEW.invited_by IS DISTINCT FROM OLD.invited_by
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.role IS DISTINCT FROM OLD.role
       OR NEW.token_hash IS DISTINCT FROM OLD.token_hash THEN
      RAISE EXCEPTION 'Invitation tenant, inviter, type, role, and token_hash are immutable' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._enforce_identity_immutability() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sec03_gyms_immutable ON public.gyms;
CREATE TRIGGER trg_sec03_gyms_immutable
  BEFORE UPDATE ON public.gyms
  FOR EACH ROW EXECUTE FUNCTION public._enforce_identity_immutability();

DROP TRIGGER IF EXISTS trg_sec03_branches_immutable ON public.branches;
CREATE TRIGGER trg_sec03_branches_immutable
  BEFORE UPDATE ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public._enforce_identity_immutability();

DROP TRIGGER IF EXISTS trg_sec03_gym_users_immutable ON public.gym_users;
CREATE TRIGGER trg_sec03_gym_users_immutable
  BEFORE UPDATE ON public.gym_users
  FOR EACH ROW EXECUTE FUNCTION public._enforce_identity_immutability();

DROP TRIGGER IF EXISTS trg_sec03_invitations_immutable ON public.invitations;
CREATE TRIGGER trg_sec03_invitations_immutable
  BEFORE UPDATE ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION public._enforce_identity_immutability();

-- ----------------------------------------------------------------------------
-- 4. public.gyms & public.branches
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.gyms FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.gyms TO authenticated;

DROP POLICY IF EXISTS "gyms_owner_select" ON public.gyms;
DROP POLICY IF EXISTS "gyms_select" ON public.gyms;
DROP POLICY IF EXISTS "gyms_insert" ON public.gyms;
DROP POLICY IF EXISTS "gyms_update" ON public.gyms;

CREATE POLICY "gyms_select" ON public.gyms
  FOR SELECT TO authenticated
  USING (
    public.is_gym_staff(id, (SELECT auth.uid()))
    OR EXISTS (
      SELECT 1
      FROM public.members m
      JOIN public.branches b ON b.id = m.branch_id
      WHERE b.gym_id = gyms.id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
  );

CREATE POLICY "gyms_update" ON public.gyms
  FOR UPDATE TO authenticated
  USING (public.is_gym_owner(id, (SELECT auth.uid())))
  WITH CHECK (public.is_gym_owner(id, (SELECT auth.uid())));

REVOKE ALL ON TABLE public.branches FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.branches TO authenticated;

DROP POLICY IF EXISTS "branches_owner_select" ON public.branches;
DROP POLICY IF EXISTS "branches_owner_all" ON public.branches;
DROP POLICY IF EXISTS "branches_select" ON public.branches;
DROP POLICY IF EXISTS "branches_insert" ON public.branches;
DROP POLICY IF EXISTS "branches_update" ON public.branches;
DROP POLICY IF EXISTS "branches_delete" ON public.branches;

CREATE POLICY "branches_select" ON public.branches
  FOR SELECT TO authenticated
  USING (
    public.is_gym_owner_or_partner(gym_id)
    OR public.has_branch_read_access(id, (SELECT auth.uid()))
    OR EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.branch_id = branches.id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
  );

CREATE POLICY "branches_insert" ON public.branches
  FOR INSERT TO authenticated
  WITH CHECK (public.is_gym_owner_or_partner(gym_id));

CREATE POLICY "branches_update" ON public.branches
  FOR UPDATE TO authenticated
  USING (public.is_gym_owner_or_partner(gym_id))
  WITH CHECK (public.is_gym_owner_or_partner(gym_id));

-- ----------------------------------------------------------------------------
-- 5. public.gym_users & public.user_branch_access (Uses safe boolean helper only)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.gym_users FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gym_users TO authenticated;

DROP POLICY IF EXISTS "gym_users_manage_owner" ON public.gym_users;
DROP POLICY IF EXISTS "gym_users_select" ON public.gym_users;
DROP POLICY IF EXISTS "gym_users_insert" ON public.gym_users;
DROP POLICY IF EXISTS "gym_users_update" ON public.gym_users;
DROP POLICY IF EXISTS "gym_users_delete" ON public.gym_users;

CREATE POLICY "gym_users_select" ON public.gym_users
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR public.is_gym_staff(gym_id, (SELECT auth.uid()))
  );

CREATE POLICY "gym_users_insert" ON public.gym_users
  FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_gym_user(gym_id, user_id, role));

CREATE POLICY "gym_users_update" ON public.gym_users
  FOR UPDATE TO authenticated
  USING (public.can_manage_gym_user(gym_id, user_id, role))
  WITH CHECK (public.can_manage_gym_user(gym_id, user_id, role));

CREATE POLICY "gym_users_delete" ON public.gym_users
  FOR DELETE TO authenticated
  USING (public.can_manage_gym_user(gym_id, user_id, role));

REVOKE ALL ON TABLE public.user_branch_access FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_branch_access TO authenticated;

DROP POLICY IF EXISTS "user_branch_access_select" ON public.user_branch_access;
DROP POLICY IF EXISTS "user_branch_access_insert" ON public.user_branch_access;
DROP POLICY IF EXISTS "user_branch_access_update" ON public.user_branch_access;
DROP POLICY IF EXISTS "user_branch_access_delete" ON public.user_branch_access;

CREATE POLICY "user_branch_access_select" ON public.user_branch_access
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.gym_users gu
      WHERE gu.id = user_branch_access.gym_user_id
        AND (
          gu.user_id = (SELECT auth.uid())
          OR public.is_gym_owner_or_partner(gu.gym_id)
        )
    )
  );

CREATE POLICY "user_branch_access_insert" ON public.user_branch_access
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      JOIN public.branches b ON b.id = user_branch_access.branch_id
      WHERE gu.id = user_branch_access.gym_user_id
        AND b.gym_id = gu.gym_id
        AND b.is_active IS TRUE
        AND public.can_manage_gym_user(gu.gym_id, gu.user_id, gu.role)
    )
  );

CREATE POLICY "user_branch_access_update" ON public.user_branch_access
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.gym_users gu
      WHERE gu.id = user_branch_access.gym_user_id
        AND public.can_manage_gym_user(gu.gym_id, gu.user_id, gu.role)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      JOIN public.branches b ON b.id = user_branch_access.branch_id
      WHERE gu.id = user_branch_access.gym_user_id
        AND b.gym_id = gu.gym_id
        AND b.is_active IS TRUE
        AND public.can_manage_gym_user(gu.gym_id, gu.user_id, gu.role)
    )
  );

CREATE POLICY "user_branch_access_delete" ON public.user_branch_access
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.gym_users gu
      WHERE gu.id = user_branch_access.gym_user_id
        AND public.can_manage_gym_user(gu.gym_id, gu.user_id, gu.role)
    )
  );

-- ----------------------------------------------------------------------------
-- 6. public.profiles
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;

DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_coworkers" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update" ON public.profiles;

CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.can_view_profile(id));

CREATE POLICY "profiles_insert" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()));

CREATE POLICY "profiles_update" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

-- ----------------------------------------------------------------------------
-- 7. public.invitations (Owner/Partner ONLY; Partners cannot invite Partners)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.invitations FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, gym_id, email, phone, type, role, branch_ids, member_id, status, invited_by, accepted_at, expires_at, created_at) ON public.invitations TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.invitations TO authenticated;

DROP POLICY IF EXISTS "invitations_owner_all" ON public.invitations;
DROP POLICY IF EXISTS "invitations_select" ON public.invitations;
DROP POLICY IF EXISTS "invitations_insert" ON public.invitations;
DROP POLICY IF EXISTS "invitations_update" ON public.invitations;
DROP POLICY IF EXISTS "invitations_delete" ON public.invitations;

CREATE POLICY "invitations_select" ON public.invitations
  FOR SELECT TO authenticated
  USING (public.is_gym_owner_or_partner(gym_id));

CREATE POLICY "invitations_insert" ON public.invitations
  FOR INSERT TO authenticated
  WITH CHECK (
    invited_by = (SELECT auth.uid())
    AND role <> 'owner'
    AND type = 'staff'
    AND (
      (public.is_gym_owner(gym_id, (SELECT auth.uid())) AND role IN ('partner', 'manager', 'staff', 'trainer'))
      OR (
        NOT public.is_gym_owner(gym_id, (SELECT auth.uid()))
        AND public.is_gym_owner_or_partner(gym_id)
        AND role IN ('manager', 'staff', 'trainer')
      )
    )
  );

CREATE POLICY "invitations_update" ON public.invitations
  FOR UPDATE TO authenticated
  USING (
    status <> 'accepted'
    AND (
      public.is_gym_owner(gym_id, (SELECT auth.uid()))
      OR (public.is_gym_owner_or_partner(gym_id) AND role IN ('manager', 'staff', 'trainer'))
    )
  )
  WITH CHECK (
    role <> 'owner'
    AND (
      (public.is_gym_owner(gym_id, (SELECT auth.uid())) AND role IN ('partner', 'manager', 'staff', 'trainer'))
      OR (
        NOT public.is_gym_owner(gym_id, (SELECT auth.uid()))
        AND public.is_gym_owner_or_partner(gym_id)
        AND role IN ('manager', 'staff', 'trainer')
      )
    )
  );

CREATE POLICY "invitations_delete" ON public.invitations
  FOR DELETE TO authenticated
  USING (
    status <> 'accepted'
    AND (
      public.is_gym_owner(gym_id, (SELECT auth.uid()))
      OR (public.is_gym_owner_or_partner(gym_id) AND role IN ('manager', 'staff', 'trainer'))
    )
  );

COMMIT;
