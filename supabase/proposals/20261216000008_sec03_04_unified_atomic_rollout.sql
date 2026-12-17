-- ============================================================================
-- GymApra V2 — SEC-03.2 + SEC-04 Unified Atomic Security & Financial Rollout
-- Status: CANDIDATE MIGRATION — DO NOT AUTO-EXECUTE WITHOUT OWNER REVIEW
-- Prerequisite: Run 20261216000003_sec03_preflight_checks.sql (read-only) first.
-- Preserves: Already-deployed SEC-02 quick_manual_checkin_v1 untouched.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- ============================================================================
-- 1. SCHEMA RECONCILIATION (Idempotent Columns & Constraints)
-- ============================================================================
ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_fingerprint text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_memberships_gym_idempotency
  ON public.memberships (gym_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_fingerprint text,
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;

ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_payment_status_check;
ALTER TABLE public.payments ADD CONSTRAINT payments_payment_status_check
  CHECK (payment_status IN ('paid', 'partial', 'pending', 'refunded', 'rejected'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_gym_idempotency
  ON public.payments (gym_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_fingerprint text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_gym_idempotency
  ON public.expenses (gym_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ============================================================================
-- 2. HARDENED CALLER-BOUND AUTHORIZATION HELPERS (Zero-Recursion, search_path='')
-- ============================================================================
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
    SELECT 1 FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_caller
      AND gu.role = 'partner' AND gu.status = 'active'
  );
END;
$$;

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
    SELECT 1 FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_caller
      AND gu.status = 'active' AND gu.role IN ('partner', 'manager', 'staff', 'trainer')
  );
END;
$$;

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
  SELECT b.gym_id, b.is_active INTO v_gym_id, v_is_active
  FROM public.branches b WHERE b.id = p_branch_id;
  IF v_gym_id IS NULL OR v_is_active IS NOT TRUE THEN
    RETURN FALSE;
  END IF;
  IF public.is_gym_owner(v_gym_id, v_caller) THEN
    RETURN TRUE;
  END IF;
  SELECT gu.id, gu.role INTO v_gym_user_id, v_role
  FROM public.gym_users gu
  WHERE gu.gym_id = v_gym_id AND gu.user_id = v_caller
    AND gu.status = 'active' AND gu.role IN ('partner', 'manager', 'staff', 'trainer');
  IF v_gym_user_id IS NULL THEN
    RETURN FALSE;
  END IF;
  IF v_role = 'partner' THEN
    RETURN TRUE;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.user_branch_access uba
    WHERE uba.gym_user_id = v_gym_user_id AND uba.branch_id = p_branch_id
  );
END;
$$;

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
  SELECT b.gym_id INTO v_gym_id FROM public.branches b WHERE b.id = p_branch_id;
  IF v_gym_id IS NULL THEN
    RETURN FALSE;
  END IF;
  IF public.is_gym_owner(v_gym_id, v_caller) THEN
    RETURN TRUE;
  END IF;
  SELECT gu.id, gu.role INTO v_gym_user_id, v_role
  FROM public.gym_users gu
  WHERE gu.gym_id = v_gym_id AND gu.user_id = v_caller
    AND gu.status = 'active' AND gu.role IN ('partner', 'manager', 'staff', 'trainer');
  IF v_gym_user_id IS NULL THEN
    RETURN FALSE;
  END IF;
  IF v_role = 'partner' THEN
    RETURN TRUE;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.user_branch_access uba
    WHERE uba.gym_user_id = v_gym_user_id AND uba.branch_id = p_branch_id
  );
END;
$$;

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
  IF p_gym_id IS NULL OR p_target_user_id IS NULL OR v_caller IS NULL OR p_target_role = 'owner' THEN
    RETURN FALSE;
  END IF;
  v_owner_id := public._get_gym_owner_id(p_gym_id);
  IF v_owner_id IS NULL OR p_target_user_id = v_caller OR p_target_user_id = v_owner_id THEN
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
    SELECT 1 FROM public.members m
    WHERE m.id = p_member_id AND m.user_id = v_caller
  );
END;
$$;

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
    SELECT 1 FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_caller
      AND gu.status = 'active' AND gu.role = ANY(p_allowed_roles) AND gu.role <> 'owner'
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
    IF p_branch_id IS NULL THEN RETURN TRUE; END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND (p_allow_archived OR b.is_active IS TRUE)
    );
  END IF;
  SELECT gu.id, gu.role INTO v_gym_user_id, v_role
  FROM public.gym_users gu
  WHERE gu.gym_id = p_gym_id AND gu.user_id = v_caller
    AND gu.status = 'active' AND gu.role = ANY(p_roles) AND gu.role <> 'owner';
  IF v_gym_user_id IS NULL THEN RETURN FALSE; END IF;
  IF v_role = 'partner' THEN
    IF p_branch_id IS NULL THEN RETURN TRUE; END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND (p_allow_archived OR b.is_active IS TRUE)
    );
  END IF;
  IF p_branch_id IS NULL THEN
    RETURN EXISTS (
      SELECT 1 FROM public.user_branch_access uba
      JOIN public.branches b ON b.id = uba.branch_id
      WHERE uba.gym_user_id = v_gym_user_id AND b.gym_id = p_gym_id AND (p_allow_archived OR b.is_active IS TRUE)
    );
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.user_branch_access uba
    JOIN public.branches b ON b.id = uba.branch_id
    WHERE uba.gym_user_id = v_gym_user_id AND uba.branch_id = p_branch_id
      AND b.gym_id = p_gym_id AND (p_allow_archived OR b.is_active IS TRUE)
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
            SELECT 1 FROM public.gym_users gu_viewer
            WHERE gu_viewer.gym_id = g.id AND gu_viewer.user_id = (SELECT auth.uid())
              AND gu_viewer.status = 'active' AND gu_viewer.role IN ('partner', 'manager', 'staff', 'trainer')
          )
        )
        AND (
          a.owner_id = p_profile_id
          OR EXISTS (
            SELECT 1 FROM public.gym_users gu_target
            WHERE gu_target.gym_id = g.id AND gu_target.user_id = p_profile_id
          )
        )
      )
    );
$$;

-- ============================================================================
-- 3. IMMUTABILITY & RELATIONSHIP INTEGRITY TRIGGERS (Zero current_setting bypasses)
-- ============================================================================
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

CREATE OR REPLACE FUNCTION public._enforce_operational_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member_gym uuid;
  v_member_branch uuid;
  v_branch_gym uuid;
  v_branch_active boolean;
  v_plan_gym uuid;
  v_ms_member uuid;
  v_ms_gym uuid;
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF TG_TABLE_NAME = 'members' THEN
    IF TG_OP = 'UPDATE' AND NEW.gym_id IS DISTINCT FROM OLD.gym_id THEN
      RAISE EXCEPTION 'members.gym_id is immutable' USING ERRCODE = '42501';
    END IF;
    SELECT b.gym_id, b.is_active INTO v_branch_gym, v_branch_active
    FROM public.branches b WHERE b.id = NEW.branch_id;
    IF v_branch_gym IS NULL OR v_branch_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Member branch must belong to member gym' USING ERRCODE = '23514';
    END IF;
    IF (TG_OP = 'INSERT' OR NEW.branch_id IS DISTINCT FROM OLD.branch_id) AND v_branch_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Cannot assign member to an inactive branch' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'memberships' THEN
    IF TG_OP = 'UPDATE' THEN
      IF NEW.gym_id IS DISTINCT FROM OLD.gym_id
         OR NEW.member_id IS DISTINCT FROM OLD.member_id
         OR NEW.opening_paid_amount IS DISTINCT FROM OLD.opening_paid_amount
         OR NEW.opening_due_amount IS DISTINCT FROM OLD.opening_due_amount THEN
        RAISE EXCEPTION 'Membership tenant, member, and historical opening balances are immutable' USING ERRCODE = '42501';
      END IF;

      IF (OLD.opening_paid_amount IS NOT NULL OR OLD.opening_due_amount IS NOT NULL)
         AND (NEW.plan_id IS DISTINCT FROM OLD.plan_id OR NEW.agreed_fee IS DISTINCT FROM OLD.agreed_fee) THEN
        RAISE EXCEPTION 'Historical imported membership plan and agreed_fee cannot be modified' USING ERRCODE = '42501';
      END IF;

      IF NEW.plan_id IS NOT DISTINCT FROM OLD.plan_id AND NEW.agreed_fee IS DISTINCT FROM OLD.agreed_fee THEN
        RAISE EXCEPTION 'Membership agreed_fee cannot be modified without an authorized plan switch' USING ERRCODE = '42501';
      END IF;

      IF NEW.plan_id IS DISTINCT FROM OLD.plan_id THEN
        PERFORM 1
        FROM public.membership_plans mp
        WHERE mp.id = NEW.plan_id
          AND mp.branch_id = NEW.branch_id
          AND mp.is_active IS TRUE
          AND round(mp.price, 2) = round(coalesce(NEW.agreed_fee, -1), 2);
        IF NOT FOUND THEN
          RAISE EXCEPTION 'New plan must be active in target branch and match agreed_fee' USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;

    SELECT m.gym_id, m.branch_id INTO v_member_gym, v_member_branch
    FROM public.members m WHERE m.id = NEW.member_id;
    IF v_member_gym IS NULL OR v_member_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Membership must match member gym' USING ERRCODE = '23514';
    END IF;
    IF NEW.branch_id IS NULL THEN
      NEW.branch_id := v_member_branch;
    END IF;

    SELECT b.gym_id, b.is_active INTO v_branch_gym, v_branch_active
    FROM public.branches b WHERE b.id = NEW.branch_id;
    IF v_branch_gym IS NULL OR v_branch_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Membership branch must belong to membership gym' USING ERRCODE = '23514';
    END IF;
    IF (TG_OP = 'INSERT' OR NEW.branch_id IS DISTINCT FROM OLD.branch_id) AND v_branch_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Cannot create or move membership on an inactive branch' USING ERRCODE = '23514';
    END IF;

    SELECT b.gym_id INTO v_plan_gym
    FROM public.membership_plans mp
    JOIN public.branches b ON b.id = mp.branch_id
    WHERE mp.id = NEW.plan_id;
    IF v_plan_gym IS NULL OR v_plan_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Membership plan must belong to the same gym' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'payments' THEN
    IF TG_OP = 'INSERT' THEN
      IF v_uid IS NOT NULL AND NEW.created_by IS DISTINCT FROM v_uid THEN
        NEW.created_by := v_uid;
      END IF;
      NEW.status := NEW.payment_status;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.gym_id IS DISTINCT FROM OLD.gym_id
         OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
         OR NEW.member_id IS DISTINCT FROM OLD.member_id
         OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
         OR NEW.created_by IS DISTINCT FROM OLD.created_by
         OR NEW.amount IS DISTINCT FROM OLD.amount
         OR NEW.payment_date IS DISTINCT FROM OLD.payment_date THEN
        RAISE EXCEPTION 'Historical payment tenant, member, amount, date, and actor are immutable' USING ERRCODE = '42501';
      END IF;
      NEW.status := NEW.payment_status;
    END IF;

    SELECT b.gym_id, b.is_active INTO v_branch_gym, v_branch_active
    FROM public.branches b WHERE b.id = NEW.branch_id;
    IF v_branch_gym IS NULL OR v_branch_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Payment branch must belong to payment gym' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'INSERT' AND v_branch_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Cannot record payment on an inactive branch' USING ERRCODE = '23514';
    END IF;

    SELECT m.gym_id INTO v_member_gym FROM public.members m WHERE m.id = NEW.member_id;
    IF v_member_gym IS NULL OR v_member_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Payment member must belong to payment gym' USING ERRCODE = '23514';
    END IF;

    IF NEW.membership_id IS NOT NULL THEN
      SELECT ms.member_id, ms.gym_id INTO v_ms_member, v_ms_gym
      FROM public.memberships ms WHERE ms.id = NEW.membership_id;
      IF v_ms_member IS DISTINCT FROM NEW.member_id OR v_ms_gym IS DISTINCT FROM NEW.gym_id THEN
        RAISE EXCEPTION 'Payment membership does not match member and gym' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'expenses' THEN
    IF TG_OP = 'INSERT' THEN
      IF v_uid IS NOT NULL AND NEW.created_by IS DISTINCT FROM v_uid THEN
        NEW.created_by := v_uid;
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.gym_id IS DISTINCT FROM OLD.gym_id
         OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
         OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'Expense tenant, branch, and actor are immutable' USING ERRCODE = '42501';
      END IF;
    END IF;
    SELECT b.gym_id, b.is_active INTO v_branch_gym, v_branch_active
    FROM public.branches b WHERE b.id = NEW.branch_id;
    IF v_branch_gym IS NULL OR v_branch_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Expense branch must belong to expense gym' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'INSERT' AND v_branch_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Cannot record expense on an inactive branch' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sec03_gyms_immutable ON public.gyms;
CREATE TRIGGER trg_sec03_gyms_immutable BEFORE UPDATE ON public.gyms FOR EACH ROW EXECUTE FUNCTION public._enforce_identity_immutability();

DROP TRIGGER IF EXISTS trg_sec03_branches_immutable ON public.branches;
CREATE TRIGGER trg_sec03_branches_immutable BEFORE UPDATE ON public.branches FOR EACH ROW EXECUTE FUNCTION public._enforce_identity_immutability();

DROP TRIGGER IF EXISTS trg_sec03_gym_users_immutable ON public.gym_users;
CREATE TRIGGER trg_sec03_gym_users_immutable BEFORE UPDATE ON public.gym_users FOR EACH ROW EXECUTE FUNCTION public._enforce_identity_immutability();

DROP TRIGGER IF EXISTS trg_sec03_invitations_immutable ON public.invitations;
CREATE TRIGGER trg_sec03_invitations_immutable BEFORE UPDATE ON public.invitations FOR EACH ROW EXECUTE FUNCTION public._enforce_identity_immutability();

DROP TRIGGER IF EXISTS trg_sec03_members_integrity ON public.members;
CREATE TRIGGER trg_sec03_members_integrity BEFORE INSERT OR UPDATE ON public.members FOR EACH ROW EXECUTE FUNCTION public._enforce_operational_integrity();

DROP TRIGGER IF EXISTS trg_sec03_memberships_integrity ON public.memberships;
CREATE TRIGGER trg_sec03_memberships_integrity BEFORE INSERT OR UPDATE ON public.memberships FOR EACH ROW EXECUTE FUNCTION public._enforce_operational_integrity();

DROP TRIGGER IF EXISTS trg_sec03_payments_integrity ON public.payments;
CREATE TRIGGER trg_sec03_payments_integrity BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public._enforce_operational_integrity();

DROP TRIGGER IF EXISTS trg_sec03_expenses_integrity ON public.expenses;
CREATE TRIGGER trg_sec03_expenses_integrity BEFORE INSERT OR UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public._enforce_operational_integrity();

-- ============================================================================
-- 4. TABLE PRIVILEGES & RLS POLICIES (Identity, Workspace & Operational)
-- ============================================================================

-- 4.1 accounts (SELECT-only)
REVOKE ALL ON TABLE public.accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.accounts TO authenticated;
DROP POLICY IF EXISTS "accounts_owner_all" ON public.accounts;
DROP POLICY IF EXISTS "accounts_owner_select" ON public.accounts;
DROP POLICY IF EXISTS "accounts_owner_insert" ON public.accounts;
DROP POLICY IF EXISTS "accounts_owner_update" ON public.accounts;
CREATE POLICY "accounts_owner_select" ON public.accounts FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()));

-- 4.2 gyms & branches
REVOKE ALL ON TABLE public.gyms FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.gyms TO authenticated;
DROP POLICY IF EXISTS "gyms_owner_select" ON public.gyms;
DROP POLICY IF EXISTS "gyms_select" ON public.gyms;
DROP POLICY IF EXISTS "gyms_insert" ON public.gyms;
DROP POLICY IF EXISTS "gyms_update" ON public.gyms;
CREATE POLICY "gyms_select" ON public.gyms FOR SELECT TO authenticated
  USING (
    public.is_gym_staff(id, (SELECT auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.members m JOIN public.branches b ON b.id = m.branch_id
      WHERE b.gym_id = gyms.id AND m.user_id = (SELECT auth.uid()) AND m.status = 'active'
    )
  );
CREATE POLICY "gyms_update" ON public.gyms FOR UPDATE TO authenticated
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
CREATE POLICY "branches_select" ON public.branches FOR SELECT TO authenticated
  USING (
    public.is_gym_owner_or_partner(gym_id)
    OR public.has_branch_read_access(id, (SELECT auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.branch_id = branches.id AND m.user_id = (SELECT auth.uid()) AND m.status = 'active'
    )
  );
CREATE POLICY "branches_insert" ON public.branches FOR INSERT TO authenticated WITH CHECK (public.is_gym_owner_or_partner(gym_id));
CREATE POLICY "branches_update" ON public.branches FOR UPDATE TO authenticated USING (public.is_gym_owner_or_partner(gym_id)) WITH CHECK (public.is_gym_owner_or_partner(gym_id));

-- 4.3 gym_users & user_branch_access
REVOKE ALL ON TABLE public.gym_users FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.gym_users TO authenticated;
DROP POLICY IF EXISTS "gym_users_manage_owner" ON public.gym_users;
DROP POLICY IF EXISTS "gym_users_select" ON public.gym_users;
DROP POLICY IF EXISTS "gym_users_insert" ON public.gym_users;
DROP POLICY IF EXISTS "gym_users_update" ON public.gym_users;
DROP POLICY IF EXISTS "gym_users_delete" ON public.gym_users;
CREATE POLICY "gym_users_select" ON public.gym_users FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.is_gym_staff(gym_id, (SELECT auth.uid())));
CREATE POLICY "gym_users_insert" ON public.gym_users FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_gym_user(gym_id, user_id, role));
CREATE POLICY "gym_users_update" ON public.gym_users FOR UPDATE TO authenticated
  USING (public.can_manage_gym_user(gym_id, user_id, role))
  WITH CHECK (public.can_manage_gym_user(gym_id, user_id, role));
CREATE POLICY "gym_users_delete" ON public.gym_users FOR DELETE TO authenticated
  USING (public.can_manage_gym_user(gym_id, user_id, role));

REVOKE ALL ON TABLE public.user_branch_access FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_branch_access TO authenticated;
DROP POLICY IF EXISTS "user_branch_access_select" ON public.user_branch_access;
DROP POLICY IF EXISTS "user_branch_access_insert" ON public.user_branch_access;
DROP POLICY IF EXISTS "user_branch_access_update" ON public.user_branch_access;
DROP POLICY IF EXISTS "user_branch_access_delete" ON public.user_branch_access;
CREATE POLICY "user_branch_access_select" ON public.user_branch_access FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.gym_users gu WHERE gu.id = user_branch_access.gym_user_id AND (gu.user_id = (SELECT auth.uid()) OR public.is_gym_owner_or_partner(gu.gym_id))));
CREATE POLICY "user_branch_access_insert" ON public.user_branch_access FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.gym_users gu JOIN public.branches b ON b.id = user_branch_access.branch_id WHERE gu.id = user_branch_access.gym_user_id AND b.gym_id = gu.gym_id AND b.is_active IS TRUE AND public.can_manage_gym_user(gu.gym_id, gu.user_id, gu.role)));
CREATE POLICY "user_branch_access_update" ON public.user_branch_access FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.gym_users gu WHERE gu.id = user_branch_access.gym_user_id AND public.can_manage_gym_user(gu.gym_id, gu.user_id, gu.role)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.gym_users gu JOIN public.branches b ON b.id = user_branch_access.branch_id WHERE gu.id = user_branch_access.gym_user_id AND b.gym_id = gu.gym_id AND b.is_active IS TRUE AND public.can_manage_gym_user(gu.gym_id, gu.user_id, gu.role)));
CREATE POLICY "user_branch_access_delete" ON public.user_branch_access FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.gym_users gu WHERE gu.id = user_branch_access.gym_user_id AND public.can_manage_gym_user(gu.gym_id, gu.user_id, gu.role)));

-- 4.4 profiles
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_coworkers" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles FOR SELECT TO authenticated USING (public.can_view_profile(id));
CREATE POLICY "profiles_insert" ON public.profiles FOR INSERT TO authenticated WITH CHECK (id = (SELECT auth.uid()));
CREATE POLICY "profiles_update" ON public.profiles FOR UPDATE TO authenticated USING (id = (SELECT auth.uid())) WITH CHECK (id = (SELECT auth.uid()));

-- 4.5 invitations
REVOKE ALL ON TABLE public.invitations FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, gym_id, email, phone, type, role, branch_ids, member_id, status, invited_by, accepted_at, expires_at, created_at) ON public.invitations TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.invitations TO authenticated;
DROP POLICY IF EXISTS "invitations_owner_all" ON public.invitations;
DROP POLICY IF EXISTS "invitations_select" ON public.invitations;
DROP POLICY IF EXISTS "invitations_insert" ON public.invitations;
DROP POLICY IF EXISTS "invitations_update" ON public.invitations;
DROP POLICY IF EXISTS "invitations_delete" ON public.invitations;
CREATE POLICY "invitations_select" ON public.invitations FOR SELECT TO authenticated USING (public.is_gym_owner_or_partner(gym_id));
CREATE POLICY "invitations_insert" ON public.invitations FOR INSERT TO authenticated
  WITH CHECK (
    invited_by = (SELECT auth.uid()) AND role <> 'owner' AND type = 'staff'
    AND (
      (public.is_gym_owner(gym_id, (SELECT auth.uid())) AND role IN ('partner', 'manager', 'staff', 'trainer'))
      OR (NOT public.is_gym_owner(gym_id, (SELECT auth.uid())) AND public.is_gym_owner_or_partner(gym_id) AND role IN ('manager', 'staff', 'trainer'))
    )
  );
CREATE POLICY "invitations_update" ON public.invitations FOR UPDATE TO authenticated
  USING (status <> 'accepted' AND (public.is_gym_owner(gym_id, (SELECT auth.uid())) OR (public.is_gym_owner_or_partner(gym_id) AND role IN ('manager', 'staff', 'trainer'))))
  WITH CHECK (role <> 'owner' AND (
    (public.is_gym_owner(gym_id, (SELECT auth.uid())) AND role IN ('partner', 'manager', 'staff', 'trainer'))
    OR (NOT public.is_gym_owner(gym_id, (SELECT auth.uid())) AND public.is_gym_owner_or_partner(gym_id) AND role IN ('manager', 'staff', 'trainer'))
  ));
CREATE POLICY "invitations_delete" ON public.invitations FOR DELETE TO authenticated
  USING (status <> 'accepted' AND (public.is_gym_owner(gym_id, (SELECT auth.uid())) OR (public.is_gym_owner_or_partner(gym_id) AND role IN ('manager', 'staff', 'trainer'))));

-- 4.6 members (Column-level grants protect user_id, imported_at, migration_row_id)
REVOKE ALL ON TABLE public.members FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.members TO authenticated;
GRANT INSERT (gym_id, branch_id, full_name, phone, email, status, avatar_url, notes, joining_date, gender, date_of_birth, address, emergency_contact_name, emergency_contact_phone) ON TABLE public.members TO authenticated;
GRANT UPDATE (branch_id, full_name, phone, email, status, avatar_url, notes, joining_date, gender, date_of_birth, address, emergency_contact_name, emergency_contact_phone, updated_at) ON TABLE public.members TO authenticated;
DROP POLICY IF EXISTS "members_select" ON public.members;
DROP POLICY IF EXISTS "members_insert" ON public.members;
DROP POLICY IF EXISTS "members_update" ON public.members;
DROP POLICY IF EXISTS "members_delete" ON public.members;
CREATE POLICY "members_select" ON public.members FOR SELECT TO authenticated
  USING (public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], branch_id, true) OR public.is_member_owner(id, (SELECT auth.uid())));
CREATE POLICY "members_insert" ON public.members FOR INSERT TO authenticated
  WITH CHECK (public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], branch_id, false));
CREATE POLICY "members_update" ON public.members FOR UPDATE TO authenticated
  USING (public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], branch_id, false))
  WITH CHECK (public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], branch_id, false));

-- 4.7 membership_plans (Resolved via branches; excludes trainers)
REVOKE ALL ON TABLE public.membership_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.membership_plans TO authenticated;
DROP POLICY IF EXISTS "plans_select" ON public.membership_plans;
DROP POLICY IF EXISTS "plans_insert" ON public.membership_plans;
DROP POLICY IF EXISTS "plans_update" ON public.membership_plans;
DROP POLICY IF EXISTS "plans_delete" ON public.membership_plans;
CREATE POLICY "plans_select" ON public.membership_plans FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.branches b WHERE b.id = membership_plans.branch_id AND public.has_gym_role(b.gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], b.id, true))
    OR EXISTS (SELECT 1 FROM public.members m WHERE m.branch_id = membership_plans.branch_id AND m.user_id = (SELECT auth.uid()) AND m.status = 'active')
  );
CREATE POLICY "plans_insert" ON public.membership_plans FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.branches b WHERE b.id = membership_plans.branch_id AND public.has_gym_role(b.gym_id, ARRAY['owner', 'partner', 'manager'], b.id, false)));
CREATE POLICY "plans_update" ON public.membership_plans FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.branches b WHERE b.id = membership_plans.branch_id AND public.has_gym_role(b.gym_id, ARRAY['owner', 'partner', 'manager'], b.id, false)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.branches b WHERE b.id = membership_plans.branch_id AND public.has_gym_role(b.gym_id, ARRAY['owner', 'partner', 'manager'], b.id, false)));

-- 4.8 memberships (SELECT-only for clients; all mutations via RPCs; zero get_member_branch_id dependency)
REVOKE ALL ON TABLE public.memberships FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.memberships TO authenticated;
DROP POLICY IF EXISTS "memberships_staff_all" ON public.memberships;
DROP POLICY IF EXISTS "memberships_member_select" ON public.memberships;
DROP POLICY IF EXISTS "memberships_select" ON public.memberships;
DROP POLICY IF EXISTS "memberships_insert" ON public.memberships;
DROP POLICY IF EXISTS "memberships_update" ON public.memberships;
DROP POLICY IF EXISTS "memberships_delete" ON public.memberships;
CREATE POLICY "memberships_select" ON public.memberships FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.members m WHERE m.id = memberships.member_id AND public.has_gym_role(m.gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], COALESCE(memberships.branch_id, m.branch_id), true))
    OR public.is_member_owner(member_id, (SELECT auth.uid()))
  );

-- 4.9 payments, expenses, attendance (SELECT-only; all mutations via SEC-04/SEC-02 RPCs)
REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payments TO authenticated;
DROP POLICY IF EXISTS "payments_staff_all" ON public.payments;
DROP POLICY IF EXISTS "payments_member_select" ON public.payments;
DROP POLICY IF EXISTS "payments_select" ON public.payments;
DROP POLICY IF EXISTS "payments_insert" ON public.payments;
DROP POLICY IF EXISTS "payments_update" ON public.payments;
DROP POLICY IF EXISTS "payments_delete" ON public.payments;
CREATE POLICY "payments_select" ON public.payments FOR SELECT TO authenticated
  USING (public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, true) OR public.is_member_owner(member_id, (SELECT auth.uid())));

REVOKE ALL ON TABLE public.expenses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.expenses TO authenticated;
DROP POLICY IF EXISTS "expenses_staff_all" ON public.expenses;
DROP POLICY IF EXISTS "expenses_select_authorized" ON public.expenses;
DROP POLICY IF EXISTS "expenses_insert_authorized" ON public.expenses;
DROP POLICY IF EXISTS "expenses_update_authorized" ON public.expenses;
DROP POLICY IF EXISTS "expenses_select" ON public.expenses;
DROP POLICY IF EXISTS "expenses_insert" ON public.expenses;
DROP POLICY IF EXISTS "expenses_update" ON public.expenses;
DROP POLICY IF EXISTS "expenses_delete" ON public.expenses;
CREATE POLICY "expenses_select" ON public.expenses FOR SELECT TO authenticated
  USING (public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, true));

REVOKE ALL ON TABLE public.attendance FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attendance TO authenticated;
DROP POLICY IF EXISTS "attendance_staff_all" ON public.attendance;
DROP POLICY IF EXISTS "attendance_member_select" ON public.attendance;
DROP POLICY IF EXISTS "attendance_member_insert_own" ON public.attendance;
DROP POLICY IF EXISTS "attendance_select" ON public.attendance;
DROP POLICY IF EXISTS "attendance_insert" ON public.attendance;
DROP POLICY IF EXISTS "attendance_update" ON public.attendance;
DROP POLICY IF EXISTS "attendance_delete" ON public.attendance;
CREATE POLICY "attendance_select" ON public.attendance FOR SELECT TO authenticated
  USING (public.has_branch_read_access(branch_id, (SELECT auth.uid())) OR public.is_member_owner(member_id, (SELECT auth.uid())));

-- 4.10 notices & follow_up_scripts
REVOKE ALL ON TABLE public.notices FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notices TO authenticated;
DROP POLICY IF EXISTS "notices_staff_all" ON public.notices;
DROP POLICY IF EXISTS "notices_member_select" ON public.notices;
DROP POLICY IF EXISTS "notices_select" ON public.notices;
DROP POLICY IF EXISTS "notices_insert" ON public.notices;
DROP POLICY IF EXISTS "notices_update" ON public.notices;
DROP POLICY IF EXISTS "notices_delete" ON public.notices;
CREATE POLICY "notices_select" ON public.notices FOR SELECT TO authenticated
  USING (
    (branch_id IS NULL AND public.is_gym_staff(gym_id, (SELECT auth.uid())))
    OR (branch_id IS NOT NULL AND public.has_branch_read_access(branch_id, (SELECT auth.uid())))
    OR (
      is_active IS TRUE AND published_at <= now() AND (expires_at IS NULL OR expires_at > now())
      AND EXISTS (SELECT 1 FROM public.members m JOIN public.branches b ON b.id = m.branch_id WHERE b.gym_id = notices.gym_id AND (notices.branch_id IS NULL OR notices.branch_id = m.branch_id) AND m.user_id = (SELECT auth.uid()) AND m.status = 'active')
    )
  );
CREATE POLICY "notices_insert" ON public.notices FOR INSERT TO authenticated
  WITH CHECK (created_by = (SELECT auth.uid()) AND ((branch_id IS NULL AND public.is_gym_owner_or_partner(gym_id)) OR (branch_id IS NOT NULL AND public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, false))));
CREATE POLICY "notices_update" ON public.notices FOR UPDATE TO authenticated
  USING ((branch_id IS NULL AND public.is_gym_owner_or_partner(gym_id)) OR (branch_id IS NOT NULL AND public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, false)))
  WITH CHECK ((branch_id IS NULL AND public.is_gym_owner_or_partner(gym_id)) OR (branch_id IS NOT NULL AND public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, false)));
CREATE POLICY "notices_delete" ON public.notices FOR DELETE TO authenticated
  USING ((branch_id IS NULL AND public.is_gym_owner_or_partner(gym_id)) OR (branch_id IS NOT NULL AND public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, false)));

DROP POLICY IF EXISTS "fu_scripts_insert" ON public.follow_up_scripts;
DROP POLICY IF EXISTS "fu_scripts_update" ON public.follow_up_scripts;
CREATE POLICY "fu_scripts_insert" ON public.follow_up_scripts FOR INSERT TO authenticated
  WITH CHECK (public.has_follow_up_role(gym_id, ARRAY['owner', 'partner', 'manager']) AND created_by = (SELECT auth.uid()) AND updated_by = (SELECT auth.uid()));
CREATE POLICY "fu_scripts_update" ON public.follow_up_scripts FOR UPDATE TO authenticated
  USING (public.has_follow_up_role(gym_id, ARRAY['owner', 'partner', 'manager']))
  WITH CHECK (public.has_follow_up_role(gym_id, ARRAY['owner', 'partner', 'manager']) AND updated_by = (SELECT auth.uid()));

-- ============================================================================
-- 5. SHARED BALANCE HELPER, PROJECTIONS, ONBOARDING, INVITATIONS, ATTENDANCE
-- ============================================================================

-- Single shared transaction-safe outstanding balance calculation (locks memberships row FOR UPDATE)
CREATE OR REPLACE FUNCTION public._compute_membership_due_locked(
  p_membership_id uuid
) RETURNS TABLE (
  membership_id uuid,
  gym_id uuid,
  branch_id uuid,
  member_id uuid,
  agreed_fee numeric,
  opening_paid numeric,
  opening_due numeric,
  verified_paid numeric,
  remaining_due numeric,
  is_unknown_history boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ms record;
  v_verified numeric := 0;
  v_agreed numeric;
  v_op_paid numeric;
  v_rem numeric;
  v_unknown boolean := false;
BEGIN
  SELECT ms.id, ms.gym_id, ms.branch_id, ms.member_id, ms.agreed_fee, ms.opening_paid_amount, ms.opening_due_amount,
         m.imported_at, mp.price AS plan_price
  INTO v_ms
  FROM public.memberships ms
  JOIN public.members m ON m.id = ms.member_id
  LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
  WHERE ms.id = p_membership_id
  FOR UPDATE OF ms;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT COALESCE(SUM(p.amount), 0) INTO v_verified
  FROM public.payments p
  WHERE p.membership_id = v_ms.id
    AND p.payment_status IN ('paid', 'partial');

  -- Confirmed opening_due_amount takes precedence.
  -- Never coerce NULL opening_paid_amount to 0 or substitute plan_price for imported contracts.
  IF v_ms.imported_at IS NOT NULL THEN
    IF v_ms.opening_due_amount IS NOT NULL THEN
      v_rem := GREATEST(0, round(v_ms.opening_due_amount - v_verified, 2));
    ELSIF v_ms.agreed_fee IS NOT NULL AND v_ms.opening_paid_amount IS NOT NULL THEN
      v_rem := GREATEST(0, round(v_ms.agreed_fee - v_ms.opening_paid_amount - v_verified, 2));
    ELSE
      v_unknown := true;
      v_rem := NULL;
    END IF;
  ELSE
    v_agreed := COALESCE(v_ms.agreed_fee, v_ms.plan_price);
    v_op_paid := COALESCE(v_ms.opening_paid_amount, 0);
    IF v_agreed IS NOT NULL THEN
      v_rem := GREATEST(0, round(v_agreed - v_op_paid - v_verified, 2));
    ELSIF v_ms.opening_due_amount IS NOT NULL THEN
      v_rem := GREATEST(0, round(v_ms.opening_due_amount - v_verified, 2));
    END IF;
  END IF;

  RETURN QUERY SELECT v_ms.id, v_ms.gym_id, v_ms.branch_id, v_ms.member_id,
    v_ms.agreed_fee, v_ms.opening_paid_amount, v_ms.opening_due_amount,
    round(v_verified, 2), v_rem, v_unknown;
END;
$$;

-- Trainer & staff minimal projections (staff payment projection requires p_member_id)
CREATE OR REPLACE FUNCTION public.get_trainer_members_v1(
  p_gym_id uuid,
  p_branch_id uuid DEFAULT NULL
) RETURNS TABLE (
  id uuid, branch_id uuid, branch_name text, full_name text, status text, avatar_url text, joining_date date
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff', 'trainer'], p_branch_id, true) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT m.id, m.branch_id, b.name AS branch_name, m.full_name, m.status, m.avatar_url, m.joining_date
  FROM public.members m JOIN public.branches b ON b.id = m.branch_id
  WHERE m.gym_id = p_gym_id AND (p_branch_id IS NULL OR m.branch_id = p_branch_id)
    AND public.has_branch_read_access(m.branch_id, (SELECT auth.uid()));
END;
$$;

CREATE OR REPLACE FUNCTION public.get_trainer_membership_eligibility_v1(
  p_gym_id uuid,
  p_branch_id uuid DEFAULT NULL,
  p_member_id uuid DEFAULT NULL
) RETURNS TABLE (
  member_id uuid, status text, start_date date, end_date date, plan_name text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff', 'trainer'], p_branch_id, true) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT ms.member_id, ms.status, ms.start_date, ms.end_date, mp.name AS plan_name
  FROM public.memberships ms LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
  WHERE ms.gym_id = p_gym_id AND (p_branch_id IS NULL OR ms.branch_id = p_branch_id)
    AND (p_member_id IS NULL OR ms.member_id = p_member_id)
    AND ms.status IN ('active', 'expired', 'frozen', 'cancelled')
    AND public.has_branch_read_access(ms.branch_id, (SELECT auth.uid()))
  ORDER BY ms.end_date DESC;
END;
$$;

DROP FUNCTION IF EXISTS public.get_member_payments_for_staff_v1(uuid, uuid, uuid);
CREATE OR REPLACE FUNCTION public.get_member_payments_for_staff_v1(
  p_gym_id uuid,
  p_member_id uuid
) RETURNS TABLE (
  id uuid, member_id uuid, membership_id uuid, amount numeric, payment_method text,
  payment_status text, payment_date date, notes text, created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_member_branch uuid;
BEGIN
  IF p_gym_id IS NULL OR p_member_id IS NULL THEN
    RAISE EXCEPTION 'Gym ID and Member ID are required' USING ERRCODE = '22023';
  END IF;
  SELECT m.branch_id INTO v_member_branch
  FROM public.members m WHERE m.id = p_member_id AND m.gym_id = p_gym_id;
  IF v_member_branch IS NULL
     OR NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], v_member_branch, true) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, p.member_id, p.membership_id, p.amount, p.payment_method, p.payment_status, p.payment_date, p.notes, p.created_at
  FROM public.payments p
  WHERE p.gym_id = p_gym_id AND p.member_id = p_member_id
  ORDER BY p.payment_date DESC, p.created_at DESC;
END;
$$;

-- Owner onboarding RPC
CREATE OR REPLACE FUNCTION public.create_owner_account(
  p_name text,
  p_gym_name text,
  p_phone text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_email_confirmed_at timestamptz;
  v_account_id uuid;
  v_gym_id uuid;
  v_branch_id uuid;
  v_clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_clean_gym text := nullif(btrim(coalesce(p_gym_name, '')), '');
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT u.email_confirmed_at INTO v_email_confirmed_at FROM auth.users u WHERE u.id = v_user_id;
  IF v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verified email address required before creating a gym workspace' USING ERRCODE = '42501';
  END IF;
  IF v_clean_name IS NULL OR v_clean_gym IS NULL THEN
    RAISE EXCEPTION 'Owner name and gym name are required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('create_owner_account:' || v_user_id::text));

  INSERT INTO public.profiles (id, full_name, phone) VALUES (v_user_id, v_clean_name, p_phone)
  ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, phone = COALESCE(EXCLUDED.phone, public.profiles.phone), updated_at = now();

  SELECT id INTO v_account_id FROM public.accounts WHERE owner_id = v_user_id ORDER BY created_at ASC LIMIT 1 FOR UPDATE;
  IF v_account_id IS NOT NULL THEN
    SELECT id INTO v_gym_id FROM public.gyms WHERE account_id = v_account_id ORDER BY created_at ASC LIMIT 1;
    IF v_gym_id IS NULL THEN INSERT INTO public.gyms (account_id, name, phone) VALUES (v_account_id, v_clean_gym, p_phone) RETURNING id INTO v_gym_id; END IF;
    SELECT id INTO v_branch_id FROM public.branches WHERE gym_id = v_gym_id ORDER BY created_at ASC LIMIT 1;
    IF v_branch_id IS NULL THEN INSERT INTO public.branches (gym_id, name) VALUES (v_gym_id, 'Main Branch') RETURNING id INTO v_branch_id; END IF;
    INSERT INTO public.gym_users (gym_id, user_id, role, status) VALUES (v_gym_id, v_user_id, 'owner', 'active') ON CONFLICT (gym_id, user_id) DO NOTHING;
    RETURN jsonb_build_object('account_id', v_account_id, 'gym_id', v_gym_id, 'branch_id', v_branch_id);
  END IF;

  INSERT INTO public.accounts (owner_id, subscription_tier, trial_ends_at) VALUES (v_user_id, 'starter', now() + interval '14 days') RETURNING id INTO v_account_id;
  INSERT INTO public.gyms (account_id, name, phone) VALUES (v_account_id, v_clean_gym, p_phone) RETURNING id INTO v_gym_id;
  INSERT INTO public.branches (gym_id, name) VALUES (v_gym_id, 'Main Branch') RETURNING id INTO v_branch_id;
  INSERT INTO public.gym_users (gym_id, user_id, role, status) VALUES (v_gym_id, v_user_id, 'owner', 'active') ON CONFLICT (gym_id, user_id) DO NOTHING;
  RETURN jsonb_build_object('account_id', v_account_id, 'gym_id', v_gym_id, 'branch_id', v_branch_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_owner_account_v2(p_full_name text, p_gym_name text, p_phone text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$ BEGIN RETURN public.create_owner_account(p_full_name, p_gym_name, p_phone); END; $$;

-- Invitation acceptance & verification
CREATE OR REPLACE FUNCTION public.accept_invitation(p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_inv record;
  v_existing record;
  v_gym_user_id uuid;
  v_branch_id uuid;
  v_inviter_authorized boolean := false;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT email, email_confirmed_at INTO v_user_email, v_email_confirmed_at FROM auth.users WHERE id = v_user_id;
  IF v_user_email IS NULL OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verified email address required to accept invitation' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_inv FROM public.invitations WHERE token_hash = p_token_hash AND status = 'pending' AND expires_at > now() FOR UPDATE;
  IF v_inv IS NULL THEN RAISE EXCEPTION 'Invalid or expired invitation'; END IF;
  IF v_inv.type <> 'staff' OR v_inv.role = 'member' THEN
    RAISE EXCEPTION 'Member portal claim is temporarily disabled pending Batch 07';
  END IF;
  IF v_inv.role NOT IN ('partner', 'manager', 'staff', 'trainer') THEN
    RAISE EXCEPTION 'Unsupported or privileged invitation role';
  END IF;
  IF v_inv.email IS NULL OR lower(btrim(v_inv.email)) <> lower(btrim(v_user_email)) THEN
    RAISE EXCEPTION 'Invitation email does not match authenticated user' USING ERRCODE = '42501';
  END IF;
  IF v_inv.role = 'partner' THEN
    v_inviter_authorized := (public._get_gym_owner_id(v_inv.gym_id) = v_inv.invited_by);
  ELSE
    SELECT (
      public._get_gym_owner_id(v_inv.gym_id) = v_inv.invited_by
      OR EXISTS (SELECT 1 FROM public.gym_users gu_inv WHERE gu_inv.gym_id = v_inv.gym_id AND gu_inv.user_id = v_inv.invited_by AND gu_inv.role = 'partner' AND gu_inv.status = 'active')
    ) INTO v_inviter_authorized;
  END IF;
  IF v_inviter_authorized IS NOT TRUE THEN RAISE EXCEPTION 'Inviter no longer holds authority for this invitation role' USING ERRCODE = '42501'; END IF;
  IF public._get_gym_owner_id(v_inv.gym_id) = v_user_id THEN RAISE EXCEPTION 'Account owner cannot be modified via staff invitation' USING ERRCODE = '42501'; END IF;

  SELECT id, status, role INTO v_existing FROM public.gym_users WHERE gym_id = v_inv.gym_id AND user_id = v_user_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.status = 'suspended' THEN RAISE EXCEPTION 'Suspended staff cannot be reactivated via invitation' USING ERRCODE = '42501'; END IF;
    RAISE EXCEPTION 'User already holds an active staff membership in this gym' USING ERRCODE = '42501';
  END IF;

  IF v_inv.role IN ('manager', 'staff', 'trainer') THEN
    IF v_inv.branch_ids IS NULL OR cardinality(v_inv.branch_ids) = 0 THEN
      RAISE EXCEPTION 'Branch-scoped staff invitations require at least one active branch';
    END IF;
    FOREACH v_branch_id IN ARRAY v_inv.branch_ids LOOP
      IF NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = v_branch_id AND b.gym_id = v_inv.gym_id AND b.is_active IS TRUE) THEN
        RAISE EXCEPTION 'Invitation contains an invalid or inactive branch assignment';
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.gym_users (gym_id, user_id, role, status) VALUES (v_inv.gym_id, v_user_id, v_inv.role, 'active') RETURNING id INTO v_gym_user_id;
  IF v_inv.role IN ('manager', 'staff', 'trainer') THEN
    FOREACH v_branch_id IN ARRAY v_inv.branch_ids LOOP
      INSERT INTO public.user_branch_access (gym_user_id, branch_id) VALUES (v_gym_user_id, v_branch_id) ON CONFLICT (gym_user_id, branch_id) DO NOTHING;
    END LOOP;
  END IF;
  UPDATE public.invitations SET status = 'accepted', accepted_at = now() WHERE id = v_inv.id;
  RETURN jsonb_build_object('success', true, 'type', 'staff', 'gym_id', v_inv.gym_id, 'role', v_inv.role);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_invitation_token(p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_inv record; v_gym_name text;
BEGIN
  SELECT id, gym_id, type, role INTO v_inv FROM public.invitations WHERE token_hash = p_token_hash AND status = 'pending' AND expires_at > now();
  IF v_inv IS NULL THEN RETURN jsonb_build_object('valid', false, 'error', 'Invitation expired or not found'); END IF;
  SELECT name INTO v_gym_name FROM public.gyms WHERE id = v_inv.gym_id;
  RETURN jsonb_build_object('valid', true, 'gym_name', v_gym_name, 'type', v_inv.type, 'role', v_inv.role);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_invitation_token_v2(p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$ BEGIN RETURN public.verify_invitation_token(p_token_hash); END; $$;

-- Member self-check-in RPC (SEC-02 deterministic contract parity + atomic duplicate handling)
CREATE OR REPLACE FUNCTION public.member_self_checkin_v1(p_gym_id uuid, p_member_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_match_count integer;
  v_member record;
  v_existing record;
  v_ms record;
  v_inserted record;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Authentication required');
  END IF;

  IF p_member_id IS NOT NULL THEN
    SELECT m.id, m.branch_id, m.status, b.is_active AS branch_active
    INTO v_member
    FROM public.members m JOIN public.branches b ON b.id = m.branch_id
    WHERE m.id = p_member_id AND b.gym_id = p_gym_id AND m.user_id = v_uid
    FOR SHARE OF m, b;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Member profile not linked to your account in this gym');
    END IF;
  ELSE
    SELECT count(*) INTO v_match_count
    FROM public.members m JOIN public.branches b ON b.id = m.branch_id
    WHERE b.gym_id = p_gym_id AND m.user_id = v_uid;
    IF v_match_count = 0 THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'No member profile found for this gym');
    ELSIF v_match_count > 1 THEN
      RETURN jsonb_build_object('success', false, 'code', 'ambiguous', 'error', 'Multiple member profiles found; specify member');
    END IF;
    SELECT m.id, m.branch_id, m.status, b.is_active AS branch_active
    INTO v_member
    FROM public.members m JOIN public.branches b ON b.id = m.branch_id
    WHERE b.gym_id = p_gym_id AND m.user_id = v_uid
    FOR SHARE OF m, b;
  END IF;

  IF v_member.status <> 'active' OR v_member.branch_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'code', 'inactive', 'error', 'Active member and branch required to check in');
  END IF;

  SELECT ms.id, ms.status, ms.start_date, ms.end_date
  INTO v_ms
  FROM public.memberships ms
  WHERE ms.member_id = v_member.id AND ms.gym_id = p_gym_id AND ms.branch_id = v_member.branch_id
    AND ms.status IN ('active', 'frozen', 'expired')
  ORDER BY
    CASE
      WHEN ms.status = 'active' AND ms.start_date <= v_today AND ms.end_date >= v_today THEN 1
      WHEN ms.status = 'active' AND ms.start_date > v_today THEN 2
      WHEN ms.status = 'frozen' THEN 3
      ELSE 4
    END ASC,
    ms.end_date DESC
  LIMIT 1
  FOR SHARE OF ms;

  IF NOT FOUND OR v_ms.status = 'expired' OR (v_ms.status = 'active' AND v_ms.end_date < v_today) THEN
    RETURN jsonb_build_object('success', false, 'code', 'expired', 'is_expired', true, 'is_upcoming', false, 'error', 'No active membership found. Please renew before checking in.');
  END IF;
  IF v_ms.status = 'frozen' THEN
    RETURN jsonb_build_object('success', false, 'code', 'frozen', 'is_expired', false, 'is_upcoming', false, 'error', 'Membership is currently frozen.');
  END IF;
  IF v_ms.start_date > v_today THEN
    RETURN jsonb_build_object('success', false, 'code', 'upcoming', 'is_upcoming', true, 'is_expired', false,
      'error', 'Membership starts on ' || to_char(v_ms.start_date, 'YYYY-MM-DD') || '. Early check-in is not permitted.');
  END IF;

  -- Preserve existing live attendance schema (no membership_id / is_override columns)
  INSERT INTO public.attendance (gym_id, branch_id, member_id, check_in_date, check_in_method)
  VALUES (p_gym_id, v_member.branch_id, v_member.id, v_today, 'member_portal')
  ON CONFLICT (member_id, check_in_date) DO NOTHING
  RETURNING id, check_in_time INTO v_inserted;

  IF v_inserted.id IS NULL THEN
    SELECT a.id, a.check_in_time INTO v_existing
    FROM public.attendance a
    WHERE a.member_id = v_member.id AND a.gym_id = p_gym_id AND a.branch_id = v_member.branch_id AND a.check_in_date = v_today;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'code', 'conflict', 'error', 'Attendance conflict: existing check-in belongs to a different gym or branch scope');
    END IF;
    RETURN jsonb_build_object('success', true, 'already_checked_in', true, 'check_in_id', v_existing.id, 'check_in_time', v_existing.check_in_time, 'message', 'You have already checked in today!');
  END IF;

  RETURN jsonb_build_object('success', true, 'already_checked_in', false, 'check_in_id', v_inserted.id, 'check_in_time', v_inserted.check_in_time, 'message', 'Checked in successfully');
END;
$function$;

DROP FUNCTION IF EXISTS public.undo_attendance_checkin_v1(uuid, uuid, text);
CREATE OR REPLACE FUNCTION public.undo_attendance_checkin_v1(p_gym_id uuid, p_attendance_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_role text;
  v_gym_user_id uuid;
  v_att record;
  v_att_gym_id uuid;
  v_branch_active boolean;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_attendance_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Authentication and identifiers required');
  END IF;
  IF public._get_gym_owner_id(p_gym_id) = v_uid THEN
    v_role := 'owner';
  ELSE
    SELECT gu.id, gu.role INTO v_gym_user_id, v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid AND gu.status = 'active' AND gu.role IN ('partner', 'manager')
    FOR SHARE OF gu;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Owner, partner, or manager access required to undo attendance');
    END IF;
  END IF;

  SELECT att.id, att.gym_id, att.branch_id, att.check_in_date INTO v_att
  FROM public.attendance att WHERE att.id = p_attendance_id FOR UPDATE OF att;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', true, 'code', 'already_removed', 'already_removed', true, 'attendance_id', p_attendance_id);
  END IF;

  SELECT b.gym_id, b.is_active INTO v_att_gym_id, v_branch_active FROM public.branches b WHERE b.id = v_att.branch_id FOR SHARE OF b;
  IF COALESCE(v_att.gym_id, v_att_gym_id) IS DISTINCT FROM p_gym_id OR v_att_gym_id IS DISTINCT FROM p_gym_id THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Attendance record does not belong to this gym');
  END IF;
  IF v_branch_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Cannot undo attendance in an inactive branch');
  END IF;
  IF v_role = 'manager' THEN
    PERFORM 1 FROM public.user_branch_access uba WHERE uba.gym_user_id = v_gym_user_id AND uba.branch_id = v_att.branch_id FOR SHARE OF uba;
    IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Branch access denied for attendance undo'); END IF;
  END IF;
  IF v_att.check_in_date <> v_today THEN
    RETURN jsonb_build_object('success', false, 'code', 'date_locked', 'error', 'Only today''s attendance check-ins can be undone');
  END IF;

  DELETE FROM public.attendance WHERE id = p_attendance_id;
  RETURN jsonb_build_object('success', true, 'code', 'undone', 'attendance_id', p_attendance_id);
END;
$function$;

-- ============================================================================
-- 6. SEC-04 FINANCIAL & MEMBERSHIP RPCs
-- ============================================================================

-- 6.1 Atomic Payment Recording RPC (uses shared _compute_membership_due_locked)
CREATE OR REPLACE FUNCTION public.record_payment_v1(
  p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_membership_id uuid DEFAULT NULL,
  p_amount numeric DEFAULT NULL, p_payment_method text DEFAULT 'cash', p_payment_status text DEFAULT 'paid',
  p_payment_date date DEFAULT NULL, p_notes text DEFAULT NULL, p_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_pay_date date := COALESCE(p_payment_date, v_today);
  v_amount numeric := round(p_amount, 2);
  v_idem_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
  v_existing record;
  v_member record;
  v_target_ms_id uuid := p_membership_id;
  v_due record;
  v_payment_id uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL OR p_member_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and target identifiers required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], p_branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to record payment in this branch' USING ERRCODE = '42501';
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 10000000 THEN
    RAISE EXCEPTION 'Payment amount must be between 0.01 and 10,000,000' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method NOT IN ('cash', 'upi', 'card', 'bank_transfer', 'cheque', 'other') THEN
    RAISE EXCEPTION 'Unsupported payment method' USING ERRCODE = '22023';
  END IF;
  IF p_payment_status NOT IN ('paid', 'partial', 'pending') THEN
    RAISE EXCEPTION 'Invalid initial payment status' USING ERRCODE = '22023';
  END IF;

  IF v_idem_key IS NOT NULL AND length(v_idem_key) > 255 THEN
    RAISE EXCEPTION 'Payment idempotency key must be 1 to 255 characters' USING ERRCODE = '22023';
  END IF;

  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'actor_id', v_uid, 'gym_id', p_gym_id, 'branch_id', p_branch_id, 'member_id', p_member_id,
    'membership_id', p_membership_id, 'amount', v_amount, 'payment_method', p_payment_method,
    'payment_status', p_payment_status, 'payment_date', v_pay_date, 'notes', nullif(btrim(coalesce(p_notes, '')), '')
  )::text, 'UTF8')), 'hex');

  IF v_idem_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('pay_idem:' || p_gym_id::text || ':' || v_idem_key));
    SELECT id, request_fingerprint, created_by, branch_id, member_id, membership_id, amount, payment_method, payment_status, payment_date
    INTO v_existing FROM public.payments WHERE gym_id = p_gym_id AND idempotency_key = v_idem_key FOR UPDATE;
    IF FOUND THEN
      IF v_existing.created_by IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Idempotency key conflict: unauthorized actor scope' USING ERRCODE = '23505';
      END IF;
      IF v_existing.request_fingerprint IS NOT NULL THEN
        IF v_existing.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
          RAISE EXCEPTION 'Idempotency key conflict: request parameters differ from original payment' USING ERRCODE = '23505';
        END IF;
      ELSE
        -- Legacy key without stored fingerprint: verify core payload parity before returning original
        IF v_existing.branch_id IS DISTINCT FROM p_branch_id
           OR v_existing.member_id IS DISTINCT FROM p_member_id
           OR round(v_existing.amount, 2) IS DISTINCT FROM v_amount
           OR v_existing.payment_method IS DISTINCT FROM p_payment_method
           OR v_existing.payment_status IS DISTINCT FROM p_payment_status
           OR v_existing.payment_date IS DISTINCT FROM v_pay_date THEN
          RAISE EXCEPTION 'Idempotency key conflict against legacy payment record' USING ERRCODE = '23505';
        END IF;
      END IF;
      RETURN jsonb_build_object('success', true, 'payment_id', v_existing.id, 'is_duplicate', true);
    END IF;
  END IF;

  SELECT m.id, m.branch_id, m.gym_id INTO v_member FROM public.members m WHERE m.id = p_member_id AND m.gym_id = p_gym_id FOR SHARE OF m;
  IF NOT FOUND OR v_member.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Member does not belong to target gym and branch' USING ERRCODE = '23514';
  END IF;

  IF v_target_ms_id IS NULL THEN
    SELECT ms.id INTO v_target_ms_id FROM public.memberships ms
    WHERE ms.member_id = p_member_id AND ms.gym_id = p_gym_id AND ms.status IN ('active', 'expired')
    ORDER BY ms.end_date DESC LIMIT 1;
  END IF;

  IF v_target_ms_id IS NOT NULL THEN
    SELECT * INTO v_due FROM public._compute_membership_due_locked(v_target_ms_id);
    IF NOT FOUND OR v_due.member_id IS DISTINCT FROM p_member_id OR v_due.gym_id IS DISTINCT FROM p_gym_id THEN
      RAISE EXCEPTION 'Target membership does not belong to member and gym' USING ERRCODE = '23514';
    END IF;
    IF v_due.remaining_due IS NOT NULL AND p_payment_status IN ('paid', 'partial') AND v_amount > v_due.remaining_due THEN
      RAISE EXCEPTION 'Payment amount exceeds known outstanding dues (% remaining)', v_due.remaining_due USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.payments (
    gym_id, branch_id, member_id, membership_id, amount, payment_method, payment_status, status,
    payment_date, notes, created_by, idempotency_key, request_fingerprint
  ) VALUES (
    p_gym_id, p_branch_id, p_member_id, v_target_ms_id, v_amount, p_payment_method, p_payment_status, p_payment_status,
    v_pay_date, nullif(btrim(coalesce(p_notes, '')), ''), v_uid, v_idem_key, v_fingerprint
  ) RETURNING id INTO v_payment_id;

  RETURN jsonb_build_object('success', true, 'payment_id', v_payment_id, 'membership_id', v_target_ms_id, 'is_duplicate', false);
END;
$$;

-- 6.2 Privileged Payment Verification / Rejection RPC (Shared balance lock + verifier audit)
CREATE OR REPLACE FUNCTION public.verify_or_reject_payment_v1(
  p_gym_id uuid, p_payment_id uuid, p_action text, p_rejection_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pay record;
  v_due record;
  v_new_notes text;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_payment_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid verification action' USING ERRCODE = '22023';
  END IF;

  SELECT id, gym_id, branch_id, member_id, membership_id, amount, payment_status, notes
  INTO v_pay FROM public.payments WHERE id = p_payment_id AND gym_id = p_gym_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment record not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_pay.branch_id, false) THEN
    RAISE EXCEPTION 'Owner, partner, or manager authorization required to verify payments' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'approve' THEN
    IF v_pay.payment_status = 'paid' THEN
      RETURN jsonb_build_object('success', true, 'already_paid', true, 'member_id', v_pay.member_id);
    END IF;
    IF v_pay.payment_status <> 'pending' THEN
      RAISE EXCEPTION 'Only pending payments can be approved' USING ERRCODE = '22023';
    END IF;
    IF v_pay.membership_id IS NOT NULL THEN
      SELECT * INTO v_due FROM public._compute_membership_due_locked(v_pay.membership_id);
      IF v_due.remaining_due IS NOT NULL AND v_pay.amount > v_due.remaining_due THEN
        RAISE EXCEPTION 'Approval exceeds known outstanding dues (% remaining)', v_due.remaining_due USING ERRCODE = '22023';
      END IF;
    END IF;

    UPDATE public.payments
    SET payment_status = 'paid', status = 'paid', verified_by = v_uid, verified_at = now(), updated_at = now()
    WHERE id = v_pay.id;
    RETURN jsonb_build_object('success', true, 'approved', true, 'member_id', v_pay.member_id);
  END IF;

  IF v_pay.payment_status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending payments can be rejected' USING ERRCODE = '22023';
  END IF;

  v_new_notes := btrim(coalesce(v_pay.notes, '') || ' [REJECTED: ' || coalesce(nullif(btrim(p_rejection_reason), ''), 'Declined by manager') || ']');
  UPDATE public.payments
  SET payment_status = 'rejected', status = 'rejected', notes = v_new_notes, verified_by = v_uid, verified_at = now(), updated_at = now()
  WHERE id = v_pay.id;
  RETURN jsonb_build_object('success', true, 'rejected', true, 'member_id', v_pay.member_id);
END;
$$;

-- 6.3 Privileged Membership Lifecycle RPC (Valid transitions + overlap check)
CREATE OR REPLACE FUNCTION public.manage_membership_v1(
  p_gym_id uuid, p_membership_id uuid, p_action text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_member_id uuid;
  v_ms record;
  v_new_status text;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_membership_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('freeze', 'unfreeze', 'cancel') THEN
    RAISE EXCEPTION 'Unsupported lifecycle action' USING ERRCODE = '22023';
  END IF;

  -- Lock order: resolve member_id without lock -> advisory lock -> row lock FOR UPDATE
  SELECT ms.member_id INTO v_member_id FROM public.memberships ms WHERE ms.id = p_membership_id AND ms.gym_id = p_gym_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:membership:' || v_member_id::text, 0));

  SELECT id, gym_id, branch_id, member_id, status, start_date, end_date
  INTO v_ms FROM public.memberships WHERE id = p_membership_id AND gym_id = p_gym_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_ms.branch_id, false) THEN
    RAISE EXCEPTION 'Owner, partner, or manager authorization required for membership lifecycle changes' USING ERRCODE = '42501';
  END IF;

  IF v_ms.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cancelled memberships cannot be modified or reactivated' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'freeze' AND v_ms.status <> 'active' THEN
    RAISE EXCEPTION 'Only active memberships can be frozen' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'unfreeze' THEN
    IF v_ms.status <> 'frozen' THEN RAISE EXCEPTION 'Only frozen memberships can be unfrozen' USING ERRCODE = '22023'; END IF;
    IF EXISTS (
      SELECT 1 FROM public.memberships other
      WHERE other.member_id = v_ms.member_id AND other.id <> v_ms.id AND other.status = 'active'
        AND daterange(other.start_date, other.end_date, '[]') && daterange(v_ms.start_date, v_ms.end_date, '[]')
    ) THEN
      RAISE EXCEPTION 'Cannot unfreeze: overlaps with another active membership' USING ERRCODE = '23505';
    END IF;
  END IF;

  v_new_status := CASE p_action WHEN 'freeze' THEN 'frozen' WHEN 'unfreeze' THEN 'active' WHEN 'cancel' THEN 'cancelled' END;
  UPDATE public.memberships SET status = v_new_status, updated_at = now() WHERE id = v_ms.id;
  RETURN jsonb_build_object('success', true, 'membership_id', v_ms.id, 'status', v_new_status);
END;
$$;

-- 6.4 Atomic Expense Create / Update / Void RPCs (with idempotency fingerprint)
CREATE OR REPLACE FUNCTION public.create_expense_v1(
  p_gym_id uuid, p_branch_id uuid, p_category text, p_amount numeric, p_expense_date date,
  p_payment_method text DEFAULT 'cash', p_description text DEFAULT NULL, p_receipt_url text DEFAULT NULL, p_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_amount numeric := round(p_amount, 2);
  v_idem_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
  v_existing record;
  v_expense_id uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and branch required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], p_branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to record expenses in this branch' USING ERRCODE = '42501';
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 10000000 THEN
    RAISE EXCEPTION 'Expense amount must be between 0.01 and 10,000,000' USING ERRCODE = '22023';
  END IF;

  IF v_idem_key IS NOT NULL AND length(v_idem_key) > 255 THEN
    RAISE EXCEPTION 'Expense idempotency key must be 1 to 255 characters' USING ERRCODE = '22023';
  END IF;

  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'actor_id', v_uid, 'gym_id', p_gym_id, 'branch_id', p_branch_id, 'category', p_category,
    'amount', v_amount, 'expense_date', p_expense_date, 'payment_method', p_payment_method,
    'description', nullif(btrim(coalesce(p_description, '')), ''), 'receipt_url', nullif(btrim(coalesce(p_receipt_url, '')), '')
  )::text, 'UTF8')), 'hex');

  IF v_idem_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('exp_idem:' || p_gym_id::text || ':' || v_idem_key));
    SELECT id, request_fingerprint, created_by, branch_id, category, amount, expense_date, payment_method
    INTO v_existing FROM public.expenses WHERE gym_id = p_gym_id AND idempotency_key = v_idem_key FOR UPDATE;
    IF FOUND THEN
      IF v_existing.created_by IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Idempotency key conflict: unauthorized actor scope' USING ERRCODE = '23505';
      END IF;
      IF v_existing.request_fingerprint IS NOT NULL THEN
        IF v_existing.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
          RAISE EXCEPTION 'Idempotency key conflict: expense parameters differ from original submission' USING ERRCODE = '23505';
        END IF;
      ELSE
        IF v_existing.branch_id IS DISTINCT FROM p_branch_id
           OR v_existing.category IS DISTINCT FROM p_category
           OR round(v_existing.amount, 2) IS DISTINCT FROM v_amount
           OR v_existing.expense_date IS DISTINCT FROM p_expense_date
           OR v_existing.payment_method IS DISTINCT FROM p_payment_method THEN
          RAISE EXCEPTION 'Idempotency key conflict against legacy expense record' USING ERRCODE = '23505';
        END IF;
      END IF;
      RETURN jsonb_build_object('success', true, 'expense_id', v_existing.id, 'is_duplicate', true);
    END IF;
  END IF;

  INSERT INTO public.expenses (
    gym_id, branch_id, category, amount, expense_date, payment_method, description, receipt_url, status, created_by, idempotency_key, request_fingerprint
  ) VALUES (
    p_gym_id, p_branch_id, p_category, v_amount, p_expense_date, p_payment_method,
    nullif(btrim(coalesce(p_description, '')), ''), p_receipt_url, 'recorded', v_uid, v_idem_key, v_fingerprint
  ) RETURNING id INTO v_expense_id;

  RETURN jsonb_build_object('success', true, 'expense_id', v_expense_id, 'is_duplicate', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_expense_v1(
  p_gym_id uuid, p_expense_id uuid, p_branch_id uuid, p_category text, p_amount numeric,
  p_expense_date date, p_payment_method text, p_description text DEFAULT NULL, p_receipt_url text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_amount numeric := round(p_amount, 2);
  v_exp record;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_expense_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 10000000 THEN
    RAISE EXCEPTION 'Expense amount must be between 0.01 and 10,000,000' USING ERRCODE = '22023';
  END IF;
  SELECT id, gym_id, branch_id, status INTO v_exp FROM public.expenses WHERE id = p_expense_id AND gym_id = p_gym_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Expense record not found' USING ERRCODE = 'P0002'; END IF;
  IF v_exp.branch_id IS DISTINCT FROM p_branch_id THEN RAISE EXCEPTION 'Cannot move expense across branches' USING ERRCODE = '42501'; END IF;
  IF v_exp.status <> 'recorded' THEN RAISE EXCEPTION 'Voided expenses cannot be edited' USING ERRCODE = '22023'; END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_exp.branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to edit expenses in this branch' USING ERRCODE = '42501';
  END IF;

  UPDATE public.expenses
  SET category = p_category, amount = v_amount, expense_date = p_expense_date, payment_method = p_payment_method,
      description = nullif(btrim(coalesce(p_description, '')), ''), receipt_url = p_receipt_url, updated_by = v_uid, updated_at = now()
  WHERE id = v_exp.id;
  RETURN jsonb_build_object('success', true, 'expense_id', v_exp.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.void_expense_v1(p_gym_id uuid, p_expense_id uuid, p_reason text DEFAULT 'Voided by administrator')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_exp record;
  v_reason text := left(coalesce(nullif(btrim(p_reason), ''), 'Voided by administrator'), 300);
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_expense_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;
  SELECT id, gym_id, branch_id, status INTO v_exp FROM public.expenses WHERE id = p_expense_id AND gym_id = p_gym_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Expense record not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_exp.branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to void expenses in this branch' USING ERRCODE = '42501';
  END IF;
  IF v_exp.status = 'voided' THEN RETURN jsonb_build_object('success', true, 'already_voided', true); END IF;
  UPDATE public.expenses
  SET status = 'voided', voided_at = now(), voided_by = v_uid, void_reason = v_reason, updated_by = v_uid, updated_at = now()
  WHERE id = v_exp.id;
  RETURN jsonb_build_object('success', true, 'voided', true);
END;
$$;

-- 6.5 Atomic Membership Assignment & Update RPCs (Standardized lock order + assignment idempotency)
CREATE OR REPLACE FUNCTION public.assign_membership_v1(
  p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_plan_id uuid,
  p_start_date date, p_amount_paid numeric DEFAULT 0, p_payment_method text DEFAULT 'cash',
  p_payment_date date DEFAULT NULL, p_notes text DEFAULT NULL, p_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_pay_date date := COALESCE(p_payment_date, v_today);
  v_paid numeric := round(coalesce(p_amount_paid, 0), 2);
  v_idem text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
  v_existing_ms record;
  v_existing_pay_id uuid;
  v_existing_plan_name text;
  v_member record;
  v_plan record;
  v_end_date date;
  v_status text;
  v_ms_id uuid;
  v_pay_res jsonb;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL OR p_member_id IS NULL OR p_plan_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and assignment identifiers required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], p_branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to assign memberships in this branch' USING ERRCODE = '42501';
  END IF;
  IF v_paid < 0 OR v_paid > 10000000 THEN
    RAISE EXCEPTION 'Invalid initial payment amount' USING ERRCODE = '22023';
  END IF;
  IF v_idem IS NOT NULL AND length(v_idem) > 255 THEN
    RAISE EXCEPTION 'Assignment idempotency key must be 1 to 255 characters' USING ERRCODE = '22023';
  END IF;

  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'actor_id', v_uid, 'gym_id', p_gym_id, 'branch_id', p_branch_id, 'member_id', p_member_id,
    'plan_id', p_plan_id, 'start_date', p_start_date, 'amount_paid', v_paid,
    'payment_method', p_payment_method, 'payment_date', v_pay_date, 'notes', nullif(btrim(coalesce(p_notes, '')), '')
  )::text, 'UTF8')), 'hex');

  -- Lock order: per-member advisory lock -> members -> membership_plans -> memberships -> payments
  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:membership:' || p_member_id::text, 0));

  IF v_idem IS NOT NULL THEN
    SELECT ms.id, ms.request_fingerprint, ms.start_date, ms.end_date, ms.plan_id
    INTO v_existing_ms
    FROM public.memberships ms
    WHERE ms.gym_id = p_gym_id AND ms.idempotency_key = v_idem
    FOR UPDATE OF ms;

    IF FOUND THEN
      IF v_existing_ms.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
        RAISE EXCEPTION 'Idempotency key conflict: assignment parameters differ from original request' USING ERRCODE = '23505';
      END IF;
      SELECT p.id INTO v_existing_pay_id FROM public.payments p WHERE p.membership_id = v_existing_ms.id ORDER BY p.created_at ASC LIMIT 1;
      SELECT mp.name INTO v_existing_plan_name FROM public.membership_plans mp WHERE mp.id = v_existing_ms.plan_id;
      RETURN jsonb_build_object(
        'success', true, 'is_duplicate', true, 'membership_id', v_existing_ms.id,
        'payment_id', v_existing_pay_id, 'start_date', v_existing_ms.start_date,
        'end_date', v_existing_ms.end_date, 'plan_name', v_existing_plan_name
      );
    END IF;
  END IF;

  SELECT m.id, m.branch_id, m.gym_id INTO v_member FROM public.members m WHERE m.id = p_member_id AND m.gym_id = p_gym_id FOR SHARE OF m;
  IF NOT FOUND OR v_member.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Member does not belong to target gym and branch' USING ERRCODE = '23514';
  END IF;

  SELECT mp.id, mp.name, mp.duration_days, mp.price, mp.is_active, mp.branch_id INTO v_plan
  FROM public.membership_plans mp WHERE mp.id = p_plan_id FOR SHARE OF mp;
  IF NOT FOUND OR v_plan.is_active IS NOT TRUE OR v_plan.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Selected plan is inactive or does not belong to target branch' USING ERRCODE = '23514';
  END IF;
  IF v_paid > round(v_plan.price, 2) THEN
    RAISE EXCEPTION 'Amount paid cannot exceed plan fee' USING ERRCODE = '22023';
  END IF;

  v_end_date := p_start_date + (v_plan.duration_days - 1);
  v_status := CASE WHEN v_end_date < v_today THEN 'expired' ELSE 'active' END;

  UPDATE public.memberships
  SET status = 'expired', updated_at = now()
  WHERE member_id = p_member_id AND gym_id = p_gym_id AND status = 'active' AND end_date < v_today;

  IF EXISTS (
    SELECT 1 FROM public.memberships other
    WHERE other.member_id = p_member_id AND other.gym_id = p_gym_id AND other.status = 'active'
      AND daterange(other.start_date, other.end_date, '[]') && daterange(p_start_date, v_end_date, '[]')
  ) THEN
    RAISE EXCEPTION 'Member already has an overlapping active membership contract' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.memberships (
    gym_id, branch_id, member_id, plan_id, start_date, end_date, status, agreed_fee, notes, idempotency_key, request_fingerprint
  ) VALUES (
    p_gym_id, p_branch_id, p_member_id, v_plan.id, p_start_date, v_end_date, v_status, round(v_plan.price, 2),
    coalesce(nullif(btrim(coalesce(p_notes, '')), ''), 'Contract assigned: ' || v_plan.name), v_idem, v_fingerprint
  ) RETURNING id INTO v_ms_id;

  IF v_paid > 0 THEN
    v_pay_res := public.record_payment_v1(
      p_gym_id, p_branch_id, p_member_id, v_ms_id, v_paid, p_payment_method,
      CASE WHEN v_paid >= round(v_plan.price, 2) THEN 'paid' ELSE 'partial' END,
      v_pay_date, coalesce(nullif(btrim(coalesce(p_notes, '')), ''), 'Initial payment for ' || v_plan.name), v_idem
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true, 'is_duplicate', false, 'membership_id', v_ms_id,
    'payment_id', CASE WHEN v_pay_res IS NOT NULL THEN v_pay_res->>'payment_id' ELSE NULL END,
    'start_date', p_start_date, 'end_date', v_end_date, 'plan_name', v_plan.name
  );
END;
$$;

-- Privileged membership plan/date updates: Owner, Partner, or Manager ONLY (staff denied)
CREATE OR REPLACE FUNCTION public.update_membership_v1(
  p_gym_id uuid, p_membership_id uuid, p_operation text,
  p_start_date date DEFAULT NULL, p_end_date date DEFAULT NULL,
  p_new_plan_id uuid DEFAULT NULL, p_notes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_member_id uuid;
  v_ms record;
  v_plan record;
  v_due record;
  v_new_start date;
  v_new_end date;
  v_new_status text;
  v_new_fee numeric;
  v_new_plan uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_membership_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;
  IF p_operation NOT IN ('adjust_dates', 'change_plan') THEN
    RAISE EXCEPTION 'Unsupported update operation' USING ERRCODE = '22023';
  END IF;

  -- Lock order: resolve member_id -> per-member advisory lock -> membership_plans -> memberships FOR UPDATE
  SELECT ms.member_id INTO v_member_id FROM public.memberships ms WHERE ms.id = p_membership_id AND ms.gym_id = p_gym_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:membership:' || v_member_id::text, 0));

  SELECT id, gym_id, branch_id, member_id, plan_id, start_date, end_date, status, agreed_fee, opening_paid_amount, opening_due_amount, notes
  INTO v_ms FROM public.memberships WHERE id = p_membership_id AND gym_id = p_gym_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_ms.branch_id, false) THEN
    RAISE EXCEPTION 'Owner, partner, or manager authorization required for privileged plan or date updates' USING ERRCODE = '42501';
  END IF;
  IF v_ms.status IN ('cancelled', 'renewed', 'completed') THEN
    RAISE EXCEPTION 'Cannot modify a % membership contract', v_ms.status USING ERRCODE = '22023';
  END IF;

  v_new_plan := v_ms.plan_id;
  v_new_fee := v_ms.agreed_fee;
  v_new_start := COALESCE(p_start_date, v_ms.start_date);
  v_new_end := COALESCE(p_end_date, v_ms.end_date);

  IF p_operation = 'change_plan' THEN
    IF v_ms.opening_paid_amount IS NOT NULL OR v_ms.opening_due_amount IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot switch plan on an imported historical contract with opening balances' USING ERRCODE = '42501';
    END IF;
    SELECT mp.id, mp.name, mp.duration_days, mp.price, mp.is_active, mp.branch_id INTO v_plan
    FROM public.membership_plans mp WHERE mp.id = p_new_plan_id FOR SHARE OF mp;
    IF NOT FOUND OR v_plan.is_active IS NOT TRUE OR v_plan.branch_id IS DISTINCT FROM v_ms.branch_id THEN
      RAISE EXCEPTION 'New plan is inactive or belongs to a different branch' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO v_due FROM public._compute_membership_due_locked(v_ms.id);
    IF coalesce(v_due.verified_paid, 0) > round(v_plan.price, 2) THEN
      RAISE EXCEPTION 'Verified payments exceed new plan fee' USING ERRCODE = '22023';
    END IF;
    v_new_plan := v_plan.id;
    v_new_fee := round(v_plan.price, 2);
    v_new_start := v_ms.start_date;
    v_new_end := v_new_start + (v_plan.duration_days - 1);
  END IF;

  IF v_new_end < v_new_start THEN
    RAISE EXCEPTION 'End date cannot precede start date' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.memberships other
    WHERE other.member_id = v_ms.member_id AND other.id <> v_ms.id AND other.status = 'active'
      AND daterange(other.start_date, other.end_date, '[]') && daterange(v_new_start, v_new_end, '[]')
  ) THEN
    RAISE EXCEPTION 'Updated dates overlap with another active membership contract' USING ERRCODE = '23505';
  END IF;

  v_new_status := CASE WHEN v_ms.status = 'frozen' THEN 'frozen' WHEN v_new_end >= v_today THEN 'active' ELSE 'expired' END;

  UPDATE public.memberships
  SET plan_id = v_new_plan, agreed_fee = v_new_fee, start_date = v_new_start, end_date = v_new_end,
      status = v_new_status, notes = COALESCE(p_notes, v_ms.notes), updated_at = now()
  WHERE id = v_ms.id;

  RETURN jsonb_build_object('success', true, 'membership_id', v_ms.id, 'start_date', v_new_start, 'end_date', v_new_end, 'status', v_new_status);
END;
$$;

-- 6.6 Patch quick_enroll_member_v1 authorization (exclude spoofed gym_users.role='owner')
CREATE OR REPLACE FUNCTION public.quick_enroll_member_v1(
  p_gym_id uuid, p_branch_id uuid, p_full_name text, p_phone text,
  p_email text DEFAULT NULL, p_notes text DEFAULT NULL, p_joining_date date DEFAULT NULL,
  p_plan_id uuid DEFAULT NULL, p_start_date date DEFAULT NULL, p_discount numeric DEFAULT 0,
  p_amount_paid numeric DEFAULT 0, p_payment_method text DEFAULT 'cash', p_token_hash text DEFAULT NULL,
  p_allow_duplicate_phone boolean DEFAULT false, p_payment_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_is_owner boolean := false;
  v_role text;
  v_name text;
  v_phone text;
  v_email text;
  v_notes text;
  v_payment_idem text;
  v_request_fingerprint text;
  v_existing_payment record;
  v_plan public.membership_plans%ROWTYPE;
  v_discount numeric(10,2) := 0;
  v_agreed_fee numeric(10,2) := 0;
  v_amount_paid numeric(10,2) := 0;
  v_pending_dues numeric(10,2) := 0;
  v_start date;
  v_end date;
  v_contract_status text;
  v_payment_status text;
  v_member_id uuid;
  v_membership_id uuid;
  v_payment_id uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and branch destination required' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.branches b WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND b.is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Target branch is inactive or outside this gym' USING ERRCODE = '42501'; END IF;

  v_is_owner := COALESCE(public.is_gym_owner(p_gym_id, v_uid), false);
  IF v_is_owner IS NOT TRUE THEN
    SELECT gu.role INTO v_role FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid AND gu.status = 'active'
      AND gu.role IN ('partner', 'manager', 'staff')
    FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Manual member enrollment not permitted' USING ERRCODE = '42501'; END IF;
    IF v_role IN ('manager', 'staff') THEN
      PERFORM 1 FROM public.user_branch_access uba JOIN public.gym_users gu ON gu.id = uba.gym_user_id
      WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid AND gu.status = 'active' AND uba.branch_id = p_branch_id
      FOR SHARE OF uba;
      IF NOT FOUND THEN RAISE EXCEPTION 'Branch access required for member enrollment' USING ERRCODE = '42501'; END IF;
    END IF;
  END IF;

  v_name := btrim(coalesce(p_full_name, ''));
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  IF length(v_phone) = 12 AND left(v_phone, 2) = '91' THEN v_phone := right(v_phone, 10);
  ELSIF length(v_phone) = 11 AND left(v_phone, 1) = '0' THEN v_phone := right(v_phone, 10);
  END IF;
  v_email := nullif(lower(btrim(p_email)), '');
  v_notes := nullif(btrim(p_notes), '');
  v_payment_idem := nullif(btrim(p_payment_idempotency_key), '');

  IF coalesce(p_discount, 0)::text IN ('NaN', 'Infinity', '-Infinity')
     OR coalesce(p_amount_paid, 0)::text IN ('NaN', 'Infinity', '-Infinity')
     OR coalesce(p_discount, 0) < 0 OR coalesce(p_amount_paid, 0) < 0 THEN
    RAISE EXCEPTION 'Invalid discount or payment amount' USING ERRCODE = '22023';
  END IF;
  IF p_plan_id IS NULL AND (coalesce(p_discount, 0) <> 0 OR coalesce(p_amount_paid, 0) <> 0) THEN
    RAISE EXCEPTION 'A membership plan is required for discounts or payments' USING ERRCODE = '22023';
  END IF;
  IF v_payment_idem IS NOT NULL AND length(v_payment_idem) > 255 THEN
    RAISE EXCEPTION 'Payment request key is too long' USING ERRCODE = '22023';
  END IF;
  IF round(coalesce(p_amount_paid, 0), 2) > 0 AND v_payment_idem IS NULL THEN
    RAISE EXCEPTION 'Payment request key is required for paid enrollment' USING ERRCODE = '22023';
  END IF;

  v_request_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    jsonb_build_array(
      'gymapra:enrollment:v2', v_uid, p_gym_id, p_branch_id, v_name, v_phone,
      v_email, v_notes, p_joining_date, p_plan_id, p_start_date,
      round(coalesce(p_discount, 0), 2), round(coalesce(p_amount_paid, 0), 2),
      coalesce(p_payment_method, 'cash'), coalesce(p_allow_duplicate_phone, false)
    )::text, 'UTF8')), 'hex');

  IF length(v_name) NOT BETWEEN 2 AND 100 OR v_phone !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Valid full name (2-100 chars) and 10-digit Indian mobile required' USING ERRCODE = '22023';
  END IF;
  IF v_notes IS NOT NULL AND length(v_notes) > 500 THEN RAISE EXCEPTION 'Notes cannot exceed 500 characters' USING ERRCODE = '22023'; END IF;
  IF p_joining_date IS NOT NULL AND p_joining_date > v_today THEN RAISE EXCEPTION 'Joining date cannot be in the future' USING ERRCODE = '22023'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:quick-import:' || p_gym_id::text, 0));

  IF v_payment_idem IS NOT NULL THEN
    SELECT p.id, p.member_id, p.membership_id, p.amount, p.branch_id, p.created_by, p.enrollment_request_fingerprint,
           m.id AS scoped_member_id, ms.id AS scoped_membership_id, mp.id AS scoped_plan_id,
           ms.start_date, ms.end_date, ms.agreed_fee, mp.name AS plan_name, mp.price AS plan_price, mp.duration_days
    INTO v_existing_payment
    FROM public.payments p
    LEFT JOIN public.members m ON m.id = p.member_id AND m.gym_id = p_gym_id AND m.branch_id = p_branch_id
    LEFT JOIN public.memberships ms ON ms.id = p.membership_id AND ms.gym_id = p_gym_id AND ms.branch_id = p_branch_id AND ms.member_id = m.id
    LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id AND mp.branch_id = p_branch_id
    WHERE p.gym_id = p_gym_id AND p.idempotency_key = v_payment_idem
    LIMIT 1;
    IF FOUND THEN
      IF v_existing_payment.branch_id IS DISTINCT FROM p_branch_id OR v_existing_payment.created_by IS DISTINCT FROM v_uid
         OR v_existing_payment.enrollment_request_fingerprint IS DISTINCT FROM v_request_fingerprint
         OR v_existing_payment.scoped_member_id IS NULL OR v_existing_payment.scoped_membership_id IS NULL
         OR v_existing_payment.scoped_plan_id IS NULL OR v_existing_payment.scoped_plan_id IS DISTINCT FROM p_plan_id THEN
        RETURN jsonb_build_object('success', false, 'code', 'IDEMPOTENCY_CONFLICT', 'error', 'Payment request key already used. Verify the original enrollment before retrying.');
      END IF;
      RETURN jsonb_build_object(
        'success', true, 'is_duplicate', true, 'member_id', v_existing_payment.member_id,
        'membership_id', v_existing_payment.membership_id, 'payment_id', v_existing_payment.id,
        'plan_name', v_existing_payment.plan_name, 'plan_price', v_existing_payment.plan_price,
        'duration_days', v_existing_payment.duration_days, 'start_date', v_existing_payment.start_date,
        'end_date', v_existing_payment.end_date,
        'pending_dues', GREATEST(0, round(coalesce(v_existing_payment.agreed_fee, v_existing_payment.plan_price, 0) - coalesce(v_existing_payment.amount, 0), 2))
      );
    END IF;
  END IF;

  IF NOT coalesce(p_allow_duplicate_phone, false) THEN
    PERFORM 1 FROM public.members m JOIN public.branches b ON b.id = m.branch_id
    CROSS JOIN LATERAL (SELECT regexp_replace(m.phone, '[^0-9]', '', 'g') AS digits) d
    WHERE b.gym_id = p_gym_id AND CASE WHEN length(d.digits)=12 AND left(d.digits,2)='91' THEN right(d.digits,10) WHEN length(d.digits)=11 AND left(d.digits,1)='0' THEN right(d.digits,10) ELSE d.digits END = v_phone
    LIMIT 1;
    IF FOUND THEN RETURN jsonb_build_object('success', false, 'code', 'DUPLICATE_PHONE', 'error', 'A member with this phone number already exists in this gym.'); END IF;
  END IF;

  IF p_plan_id IS NOT NULL THEN
    SELECT mp.* INTO v_plan FROM public.membership_plans mp WHERE mp.id = p_plan_id AND mp.is_active FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Selected membership plan is unavailable or inactive' USING ERRCODE = '22023'; END IF;
    IF v_plan.branch_id IS DISTINCT FROM p_branch_id THEN RAISE EXCEPTION 'Selected plan does not belong to the chosen branch' USING ERRCODE = '22023'; END IF;
    IF v_plan.price IS NULL OR v_plan.price::text IN ('NaN', 'Infinity', '-Infinity') OR v_plan.price < 0 OR v_plan.duration_days IS NULL OR v_plan.duration_days <= 0 THEN
      RAISE EXCEPTION 'Selected plan has invalid price or duration' USING ERRCODE = '22023';
    END IF;
    v_discount := round(coalesce(p_discount, 0), 2);
    IF v_discount < 0 OR v_discount > v_plan.price THEN RAISE EXCEPTION 'Discount must be between 0 and the plan price' USING ERRCODE = '22023'; END IF;
    v_agreed_fee := GREATEST(0, round(v_plan.price - v_discount, 2));
    v_amount_paid := round(coalesce(p_amount_paid, 0), 2);
    IF v_amount_paid < 0 OR v_amount_paid > v_agreed_fee THEN RAISE EXCEPTION 'Amount paid cannot exceed agreed fee' USING ERRCODE = '22023'; END IF;
    v_pending_dues := GREATEST(0, round(v_agreed_fee - v_amount_paid, 2));
    v_start := coalesce(p_start_date, v_today);
    v_end := v_start + (v_plan.duration_days - 1);
    v_contract_status := CASE WHEN v_end < v_today THEN 'expired' ELSE 'active' END;
  END IF;

  INSERT INTO public.members (gym_id, branch_id, full_name, phone, email, notes, status, joining_date)
  VALUES (p_gym_id, p_branch_id, v_name, v_phone, v_email, v_notes, 'active', p_joining_date)
  RETURNING id INTO v_member_id;

  IF p_plan_id IS NOT NULL THEN
    INSERT INTO public.memberships (gym_id, branch_id, member_id, plan_id, start_date, end_date, status, agreed_fee, notes)
    VALUES (p_gym_id, p_branch_id, v_member_id, v_plan.id, v_start, v_end, v_contract_status, v_agreed_fee,
      'Enrolled on ' || v_plan.name || CASE WHEN v_discount > 0 THEN ' (Discount: ₹' || v_discount::text || ')' ELSE '' END)
    RETURNING id INTO v_membership_id;

    IF v_amount_paid > 0 THEN
      IF coalesce(p_payment_method, 'cash') NOT IN ('cash', 'upi', 'card', 'bank_transfer', 'cheque', 'other') THEN
        RAISE EXCEPTION 'Invalid payment method' USING ERRCODE = '22023';
      END IF;
      v_payment_status := CASE WHEN v_amount_paid >= v_agreed_fee THEN 'paid' ELSE 'partial' END;
      INSERT INTO public.payments (
        gym_id, branch_id, member_id, membership_id, amount, payment_method, payment_status, status, payment_date, notes, created_by, idempotency_key, enrollment_request_fingerprint
      ) VALUES (
        p_gym_id, p_branch_id, v_member_id, v_membership_id, v_amount_paid, coalesce(p_payment_method, 'cash'),
        v_payment_status, v_payment_status, v_today,
        'Enrollment fee for ' || v_plan.name || CASE WHEN v_discount > 0 THEN ' (Discount: ₹' || v_discount::text || ')' ELSE '' END,
        v_uid, v_payment_idem, v_request_fingerprint
      ) RETURNING id INTO v_payment_id;
    END IF;
  END IF;

  IF p_token_hash IS NOT NULL AND btrim(p_token_hash) <> '' THEN
    INSERT INTO public.invitations (gym_id, email, type, role, branch_ids, member_id, token_hash, status, invited_by)
    VALUES (p_gym_id, coalesce(v_email, v_phone || '@placeholder.gym'), 'member', 'member', ARRAY[p_branch_id], v_member_id, btrim(p_token_hash), 'pending', v_uid);
  END IF;

  RETURN jsonb_build_object(
    'success', true, 'is_duplicate', false, 'member_id', v_member_id, 'membership_id', v_membership_id, 'payment_id', v_payment_id,
    'plan_name', CASE WHEN p_plan_id IS NOT NULL THEN v_plan.name ELSE NULL END,
    'plan_price', CASE WHEN p_plan_id IS NOT NULL THEN v_plan.price ELSE NULL END,
    'duration_days', CASE WHEN p_plan_id IS NOT NULL THEN v_plan.duration_days ELSE NULL END,
    'start_date', v_start, 'end_date', v_end, 'pending_dues', v_pending_dues
  );
END;
$function$;

-- ============================================================================
-- 7. REPLACE quick_import_members_v1 WITH TRUE OWNER + ASSIGNED MANAGER AUTH
-- ============================================================================
CREATE OR REPLACE FUNCTION public.quick_import_members_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_rows jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_owner boolean := false;
  v_role text;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_row jsonb;
  v_index bigint;
  v_key uuid;
  v_name text;
  v_phone text;
  v_email text;
  v_notes text;
  v_join date;
  v_plan uuid;
  v_start date;
  v_end date;
  v_fee numeric;
  v_paid numeric;
  v_due numeric;
  v_field text;
  v_value text;
  v_member uuid;
  v_existing_branch uuid;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and destination required' USING ERRCODE = '42501';
  END IF;

  -- Fail-closed true account ownership OR active manager with explicit branch assignment.
  v_is_owner := COALESCE(public.is_gym_owner(p_gym_id, v_uid), false);
  IF v_is_owner IS NOT TRUE THEN
    SELECT gu.role INTO v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid
      AND gu.status = 'active' AND gu.role = 'manager'
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Import not permitted' USING ERRCODE = '42501';
    END IF;
  END IF;

  PERFORM 1 FROM public.branches b
  WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND b.is_active
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Destination not permitted' USING ERRCODE = '42501';
  END IF;
  IF v_is_owner IS NOT TRUE AND v_role = 'manager' THEN
    PERFORM 1 FROM public.user_branch_access uba
    JOIN public.gym_users gu ON gu.id = uba.gym_user_id
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid
      AND gu.status = 'active' AND uba.branch_id = p_branch_id
    FOR SHARE OF uba;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Destination not permitted' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Expected an array of import rows' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 500
     OR octet_length(p_rows::text) > 1000000 THEN
    RAISE EXCEPTION 'Import exceeds row or payload limit' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:quick-import:' || p_gym_id::text, 0));

  PERFORM 1 FROM public.membership_plans mp
  WHERE mp.branch_id = p_branch_id AND mp.is_active
  LIMIT 1 FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Create an active membership plan for this branch first' USING ERRCODE = '22023';
  END IF;

  FOR v_row, v_index IN
    SELECT x.value, x.ordinality FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS x(value, ordinality)
  LOOP
    BEGIN
      IF jsonb_typeof(v_row) <> 'object' THEN RAISE EXCEPTION 'Invalid row' USING ERRCODE = 'GM001'; END IF;
      v_key := nullif(btrim(v_row->>'row_id'), '')::uuid;
      IF v_key IS NULL THEN RAISE EXCEPTION 'Missing stable row ID' USING ERRCODE = 'GM001'; END IF;
      SELECT m.id, m.branch_id INTO v_member, v_existing_branch
      FROM public.members m WHERE m.gym_id = p_gym_id AND m.migration_row_id = v_key;
      IF FOUND THEN
        IF v_existing_branch = p_branch_id THEN
          v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'row_id',v_key,'status','already_imported','member_id',v_member));
        ELSE
          v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'row_id',v_key,'status','skipped','reason','Import row already used'));
        END IF;
        CONTINUE;
      END IF;

      v_name := btrim(coalesce(v_row->>'full_name', ''));
      v_phone := regexp_replace(coalesce(v_row->>'phone',''), '[^0-9]', '', 'g');
      IF length(v_phone)=12 AND left(v_phone,2)='91' THEN v_phone := right(v_phone,10);
      ELSIF length(v_phone)=11 AND left(v_phone,1)='0' THEN v_phone := right(v_phone,10);
      END IF;
      v_email := nullif(lower(btrim(v_row->>'email')), '');
      v_notes := nullif(btrim(v_row->>'notes'), '');
      IF length(v_name) NOT BETWEEN 2 AND 100 OR v_phone !~ '^[6-9][0-9]{9}$'
         OR length(v_notes) > 500 OR length(v_email) > 254
         OR (v_email IS NOT NULL AND v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN
        RAISE EXCEPTION 'Invalid member information' USING ERRCODE = 'GM001';
      END IF;

      FOREACH v_field IN ARRAY ARRAY['agreed_fee','opening_paid_amount','opening_due_amount'] LOOP
        v_value := nullif(btrim(v_row->>v_field), '');
        IF v_value IS NOT NULL AND v_value !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' THEN
          RAISE EXCEPTION 'Invalid financial amount' USING ERRCODE = 'GM001';
        END IF;
      END LOOP;
      v_fee := nullif(btrim(v_row->>'agreed_fee'), '')::numeric;
      v_paid := nullif(btrim(v_row->>'opening_paid_amount'), '')::numeric;
      v_due := nullif(btrim(v_row->>'opening_due_amount'), '')::numeric;
      IF (v_fee IS NOT NULL AND v_paid IS NOT NULL AND v_paid > v_fee)
        OR (v_fee IS NOT NULL AND v_due IS NOT NULL AND v_due > v_fee)
        OR (v_fee IS NOT NULL AND v_paid IS NOT NULL AND v_due IS NOT NULL AND v_fee <> v_paid + v_due) THEN
        RAISE EXCEPTION 'Opening amounts do not reconcile' USING ERRCODE = 'GM001';
      END IF;

      FOREACH v_field IN ARRAY ARRAY['joining_date','start_date','end_date'] LOOP
        v_value := nullif(btrim(v_row->>v_field), '');
        IF v_value IS NOT NULL AND v_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Dates must be YYYY-MM-DD' USING ERRCODE = 'GM001';
        END IF;
      END LOOP;
      v_join := nullif(btrim(v_row->>'joining_date'), '')::date;
      v_start := nullif(btrim(v_row->>'start_date'), '')::date;
      v_end := nullif(btrim(v_row->>'end_date'), '')::date;
      v_plan := nullif(btrim(v_row->>'plan_id'), '')::uuid;
      IF v_join > v_today THEN RAISE EXCEPTION 'Joining date cannot be in the future' USING ERRCODE = 'GM001'; END IF;
      IF v_plan IS NULL THEN
        IF v_start IS NOT NULL OR v_end IS NOT NULL OR v_fee IS NOT NULL OR v_paid IS NOT NULL OR v_due IS NOT NULL THEN
          RAISE EXCEPTION 'Membership information requires a plan' USING ERRCODE = 'GM001';
        END IF;
      ELSE
        IF v_start IS NULL OR v_end IS NULL OR v_end < v_start THEN
          RAISE EXCEPTION 'Valid membership start and expiry dates required' USING ERRCODE = 'GM001';
        END IF;
        PERFORM 1 FROM public.membership_plans mp WHERE mp.id = v_plan AND mp.branch_id = p_branch_id AND mp.is_active FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Plan not available in destination branch' USING ERRCODE = 'GM001'; END IF;
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.members m JOIN public.branches b ON b.id = m.branch_id
        CROSS JOIN LATERAL (SELECT regexp_replace(m.phone,'[^0-9]','','g') AS digits) d
        WHERE b.gym_id = p_gym_id AND
          CASE WHEN length(d.digits)=12 AND left(d.digits,2)='91' THEN right(d.digits,10)
               WHEN length(d.digits)=11 AND left(d.digits,1)='0' THEN right(d.digits,10)
               ELSE d.digits END = v_phone
      ) THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'row_id',v_key,'status','skipped','reason','Possible duplicate in gym; review manually'));
        CONTINUE;
      END IF;

      INSERT INTO public.members (gym_id,branch_id,full_name,phone,email,notes,status,joining_date,imported_at,migration_row_id)
      VALUES (p_gym_id,p_branch_id,v_name,v_phone,v_email,v_notes,'active',v_join,now(),v_key)
      RETURNING id INTO v_member;
      IF v_plan IS NOT NULL THEN
        INSERT INTO public.memberships (gym_id,branch_id,member_id,plan_id,start_date,end_date,status,agreed_fee,opening_paid_amount,opening_due_amount)
        VALUES (p_gym_id,p_branch_id,v_member,v_plan,v_start,v_end,
          CASE WHEN v_end < v_today THEN 'expired' ELSE 'active' END,
          v_fee,v_paid,v_due);
      END IF;
      v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'row_id',v_key,'status','imported','member_id',v_member));
    EXCEPTION
      WHEN SQLSTATE 'GM001' THEN v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'status','failed','reason',SQLERRM));
      WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'status','failed','reason','Invalid date, identifier or amount'));
      WHEN unique_violation OR foreign_key_violation OR check_violation OR not_null_violation THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'status','failed','reason','Database rejected row; review and retry','code',SQLSTATE));
    END;
  END LOOP;
  RETURN v_results;
END;
$function$;

-- ============================================================================
-- 8. FINAL FUNCTION PRIVILEGE LOCKDOWN
-- ============================================================================
REVOKE ALL ON FUNCTION public._get_gym_owner_id(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_member_branch_id(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._enforce_identity_immutability() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._enforce_operational_integrity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._compute_membership_due_locked(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_gym_id_from_branch() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_memberships_gym_and_branch() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_member_claim_v2(text) FROM PUBLIC, anon, authenticated;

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
REVOKE ALL ON FUNCTION public.get_trainer_members_v1(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_trainer_membership_eligibility_v1(uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_member_payments_for_staff_v1(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_owner_account(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_owner_account_v2(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_invitation(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_staff_invitation_v2(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.member_self_checkin_v1(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.undo_attendance_checkin_v1(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_payment_v1(uuid, uuid, uuid, uuid, numeric, text, text, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_or_reject_payment_v1(uuid, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.manage_membership_v1(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_expense_v1(uuid, uuid, text, numeric, date, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_expense_v1(uuid, uuid, uuid, text, numeric, date, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_expense_v1(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.assign_membership_v1(uuid, uuid, uuid, uuid, date, numeric, text, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_membership_v1(uuid, uuid, text, date, date, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.quick_enroll_member_v1(uuid, uuid, text, text, text, text, date, uuid, date, numeric, numeric, text, text, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.quick_import_members_v1(uuid, uuid, jsonb) FROM PUBLIC, anon;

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
GRANT EXECUTE ON FUNCTION public.get_trainer_members_v1(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_trainer_membership_eligibility_v1(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_member_payments_for_staff_v1(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_owner_account(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_owner_account_v2(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_staff_invitation_v2(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.member_self_checkin_v1(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.undo_attendance_checkin_v1(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_v1(uuid, uuid, uuid, uuid, numeric, text, text, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_or_reject_payment_v1(uuid, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manage_membership_v1(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_expense_v1(uuid, uuid, text, numeric, date, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_expense_v1(uuid, uuid, uuid, text, numeric, date, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_expense_v1(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_membership_v1(uuid, uuid, uuid, uuid, date, numeric, text, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_membership_v1(uuid, uuid, text, date, date, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quick_enroll_member_v1(uuid, uuid, text, text, text, text, date, uuid, date, numeric, numeric, text, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quick_import_members_v1(uuid, uuid, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.verify_invitation_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_invitation_token(text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.verify_invitation_token_v2(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_invitation_token_v2(text) TO anon, authenticated;

COMMIT;
