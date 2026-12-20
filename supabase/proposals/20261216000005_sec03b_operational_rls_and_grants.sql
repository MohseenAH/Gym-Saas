-- ============================================================================
-- GymApra V2 — SEC-03B (SEC-03.2): Operational Table RLS, Integrity & Projections
-- Status: CANDIDATE PROPOSAL — DO NOT AUTO-EXECUTE WITHOUT OWNER REVIEW
-- Order: Execute 2nd (depends on 20261216000004_sec03a_helpers_and_identity_rls.sql)
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ----------------------------------------------------------------------------
-- 1. Operational Relationship, Identity-Link & Financial Immutability Triggers
-- ----------------------------------------------------------------------------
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
  v_allow_user_link boolean := (current_setting('app.allow_member_user_link', true) = '1');
  v_allow_priv_lifecycle boolean := (current_setting('app.allow_privileged_membership_lifecycle', true) = '1');
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF TG_TABLE_NAME = 'members' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.user_id IS NOT NULL AND NOT v_allow_user_link THEN
        RAISE EXCEPTION 'members.user_id cannot be set directly on insert' USING ERRCODE = '42501';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.gym_id IS DISTINCT FROM OLD.gym_id THEN
        RAISE EXCEPTION 'members.gym_id is immutable' USING ERRCODE = '42501';
      END IF;
      IF NEW.user_id IS DISTINCT FROM OLD.user_id AND NOT v_allow_user_link THEN
        RAISE EXCEPTION 'members.user_id can only be modified by authorized identity-linking workflows' USING ERRCODE = '42501';
      END IF;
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
         OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
         OR NEW.agreed_fee IS DISTINCT FROM OLD.agreed_fee
         OR NEW.opening_paid_amount IS DISTINCT FROM OLD.opening_paid_amount
         OR NEW.opening_due_amount IS DISTINCT FROM OLD.opening_due_amount THEN
        RAISE EXCEPTION 'Membership tenant, member, plan, and historical financial fields are immutable' USING ERRCODE = '42501';
      END IF;

      -- Only owner/partner/manager (or authorized lifecycle RPC) can set or transition frozen/cancelled
      IF NOT v_allow_priv_lifecycle
         AND (NEW.status IN ('frozen', 'cancelled') OR OLD.status IN ('frozen', 'cancelled'))
         AND NEW.status IS DISTINCT FROM OLD.status THEN
        IF NOT public.has_gym_role(OLD.gym_id, ARRAY['owner', 'partner', 'manager'], COALESCE(OLD.branch_id, NEW.branch_id), false) THEN
          RAISE EXCEPTION 'Manager, partner, or owner authorization required for freeze/cancel lifecycle changes' USING ERRCODE = '42501';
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
      IF NEW.status IS NULL THEN
        NEW.status := NEW.payment_status;
      END IF;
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

REVOKE ALL ON FUNCTION public._enforce_operational_integrity() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sec03_members_integrity ON public.members;
CREATE TRIGGER trg_sec03_members_integrity
  BEFORE INSERT OR UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public._enforce_operational_integrity();

DROP TRIGGER IF EXISTS trg_sec03_memberships_integrity ON public.memberships;
CREATE TRIGGER trg_sec03_memberships_integrity
  BEFORE INSERT OR UPDATE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public._enforce_operational_integrity();

DROP TRIGGER IF EXISTS trg_sec03_payments_integrity ON public.payments;
CREATE TRIGGER trg_sec03_payments_integrity
  BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public._enforce_operational_integrity();

DROP TRIGGER IF EXISTS trg_sec03_expenses_integrity ON public.expenses;
CREATE TRIGGER trg_sec03_expenses_integrity
  BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public._enforce_operational_integrity();

-- ----------------------------------------------------------------------------
-- 2. public.members + Trainer Non-Financial Projections
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.members FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.members TO authenticated;

DROP POLICY IF EXISTS "members_select" ON public.members;
DROP POLICY IF EXISTS "members_insert" ON public.members;
DROP POLICY IF EXISTS "members_update" ON public.members;
DROP POLICY IF EXISTS "members_delete" ON public.members;

CREATE POLICY "members_select" ON public.members
  FOR SELECT TO authenticated
  USING (
    public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], branch_id, true)
    OR public.is_member_owner(id, (SELECT auth.uid()))
  );

CREATE POLICY "members_insert" ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], branch_id, false)
  );

CREATE POLICY "members_update" ON public.members
  FOR UPDATE TO authenticated
  USING (
    public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], branch_id, false)
  )
  WITH CHECK (
    public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], branch_id, false)
  );

-- Trainer projection RPC (hides phone, email, emergency contacts, notes)
CREATE OR REPLACE FUNCTION public.get_trainer_members_v1(
  p_gym_id uuid,
  p_branch_id uuid DEFAULT NULL
) RETURNS TABLE (
  id uuid,
  branch_id uuid,
  branch_name text,
  full_name text,
  status text,
  avatar_url text,
  joining_date date
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff', 'trainer'], p_branch_id, true) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT m.id, m.branch_id, b.name AS branch_name, m.full_name, m.status, m.avatar_url, m.joining_date
  FROM public.members m
  JOIN public.branches b ON b.id = m.branch_id
  WHERE m.gym_id = p_gym_id
    AND (p_branch_id IS NULL OR m.branch_id = p_branch_id)
    AND public.has_branch_read_access(m.branch_id, (SELECT auth.uid()));
END;
$$;

-- Trainer membership eligibility projection RPC (zero financial fields/prices)
CREATE OR REPLACE FUNCTION public.get_trainer_membership_eligibility_v1(
  p_gym_id uuid,
  p_branch_id uuid DEFAULT NULL,
  p_member_id uuid DEFAULT NULL
) RETURNS TABLE (
  member_id uuid,
  status text,
  start_date date,
  end_date date,
  plan_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff', 'trainer'], p_branch_id, true) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT ms.member_id, ms.status, ms.start_date, ms.end_date, mp.name AS plan_name
  FROM public.memberships ms
  LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
  WHERE ms.gym_id = p_gym_id
    AND (p_branch_id IS NULL OR ms.branch_id = p_branch_id)
    AND (p_member_id IS NULL OR ms.member_id = p_member_id)
    AND ms.status IN ('active', 'expired', 'frozen', 'cancelled')
    AND public.has_branch_read_access(ms.branch_id, (SELECT auth.uid()))
  ORDER BY ms.end_date DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_trainer_members_v1(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_trainer_members_v1(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_trainer_membership_eligibility_v1(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_trainer_membership_eligibility_v1(uuid, uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. public.membership_plans (No gym_id column; exclude trainer from plan financials)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.membership_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.membership_plans TO authenticated;

DROP POLICY IF EXISTS "plans_select" ON public.membership_plans;
DROP POLICY IF EXISTS "plans_insert" ON public.membership_plans;
DROP POLICY IF EXISTS "plans_update" ON public.membership_plans;
DROP POLICY IF EXISTS "plans_delete" ON public.membership_plans;

CREATE POLICY "plans_select" ON public.membership_plans
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.branches b
      WHERE b.id = membership_plans.branch_id
        AND public.has_gym_role(b.gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], b.id, true)
    )
    OR EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.branch_id = membership_plans.branch_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
    )
  );

CREATE POLICY "plans_insert" ON public.membership_plans
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.branches b
      WHERE b.id = membership_plans.branch_id
        AND public.has_gym_role(b.gym_id, ARRAY['owner', 'partner', 'manager'], b.id, false)
    )
  );

CREATE POLICY "plans_update" ON public.membership_plans
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.branches b
      WHERE b.id = membership_plans.branch_id
        AND public.has_gym_role(b.gym_id, ARRAY['owner', 'partner', 'manager'], b.id, false)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.branches b
      WHERE b.id = membership_plans.branch_id
        AND public.has_gym_role(b.gym_id, ARRAY['owner', 'partner', 'manager'], b.id, false)
    )
  );

-- ----------------------------------------------------------------------------
-- 4. public.memberships (Drop get_member_branch_id dependency BEFORE revoking)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.memberships FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.memberships TO authenticated;

DROP POLICY IF EXISTS "memberships_staff_all" ON public.memberships;
DROP POLICY IF EXISTS "memberships_member_select" ON public.memberships;
DROP POLICY IF EXISTS "memberships_select" ON public.memberships;
DROP POLICY IF EXISTS "memberships_insert" ON public.memberships;
DROP POLICY IF EXISTS "memberships_update" ON public.memberships;
DROP POLICY IF EXISTS "memberships_delete" ON public.memberships;

CREATE POLICY "memberships_select" ON public.memberships
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.id = memberships.member_id
        AND public.has_gym_role(m.gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], COALESCE(memberships.branch_id, m.branch_id), true)
    )
    OR public.is_member_owner(member_id, (SELECT auth.uid()))
  );

CREATE POLICY "memberships_insert" ON public.memberships
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.id = memberships.member_id
        AND public.has_gym_role(m.gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], COALESCE(memberships.branch_id, m.branch_id), false)
    )
  );

CREATE POLICY "memberships_update" ON public.memberships
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.id = memberships.member_id
        AND public.has_gym_role(m.gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], COALESCE(memberships.branch_id, m.branch_id), false)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.id = memberships.member_id
        AND public.has_gym_role(m.gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], COALESCE(memberships.branch_id, m.branch_id), false)
    )
  );

REVOKE ALL ON FUNCTION public.get_member_branch_id(uuid) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. public.payments (Manager+ ledger; Staff routine collect + scoped member dues RPC)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payments TO authenticated;

DROP POLICY IF EXISTS "payments_staff_all" ON public.payments;
DROP POLICY IF EXISTS "payments_member_select" ON public.payments;
DROP POLICY IF EXISTS "payments_select" ON public.payments;
DROP POLICY IF EXISTS "payments_insert" ON public.payments;
DROP POLICY IF EXISTS "payments_update" ON public.payments;
DROP POLICY IF EXISTS "payments_delete" ON public.payments;

CREATE POLICY "payments_select" ON public.payments
  FOR SELECT TO authenticated
  USING (
    public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, true)
    OR public.is_member_owner(member_id, (SELECT auth.uid()))
  );

-- Staff-scoped member dues/receipt projection RPC (prevents unrestricted ledger reads)
CREATE OR REPLACE FUNCTION public.get_member_payments_for_staff_v1(
  p_gym_id uuid,
  p_member_id uuid DEFAULT NULL,
  p_branch_id uuid DEFAULT NULL
) RETURNS TABLE (
  id uuid,
  member_id uuid,
  membership_id uuid,
  amount numeric,
  payment_method text,
  payment_status text,
  payment_date date,
  notes text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member_branch uuid;
BEGIN
  IF p_member_id IS NOT NULL THEN
    SELECT m.branch_id INTO v_member_branch
    FROM public.members m
    WHERE m.id = p_member_id AND m.gym_id = p_gym_id;

    IF v_member_branch IS NULL
       OR NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], v_member_branch, true) THEN
      RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    SELECT p.id, p.member_id, p.membership_id, p.amount, p.payment_method, p.payment_status, p.payment_date, p.notes, p.created_at
    FROM public.payments p
    WHERE p.gym_id = p_gym_id
      AND p.member_id = p_member_id
    ORDER BY p.payment_date DESC, p.created_at DESC;
    RETURN;
  END IF;

  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], p_branch_id, true) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.id, p.member_id, p.membership_id, p.amount, p.payment_method, p.payment_status, p.payment_date, p.notes, p.created_at
  FROM public.payments p
  WHERE p.gym_id = p_gym_id
    AND (p_branch_id IS NULL OR p.branch_id = p_branch_id)
    AND public.has_branch_read_access(p.branch_id, (SELECT auth.uid()))
  ORDER BY p.payment_date DESC, p.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_payments_for_staff_v1(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_payments_for_staff_v1(uuid, uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. public.expenses (SELECT-only on table; mutations via SEC-04 RPCs; no DELETE)
-- ----------------------------------------------------------------------------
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

CREATE POLICY "expenses_select" ON public.expenses
  FOR SELECT TO authenticated
  USING (
    public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, true)
  );

-- ----------------------------------------------------------------------------
-- 7. public.attendance (SELECT-only; all mutations/undos via RPCs)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.attendance FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attendance TO authenticated;

DROP POLICY IF EXISTS "attendance_staff_all" ON public.attendance;
DROP POLICY IF EXISTS "attendance_member_select" ON public.attendance;
DROP POLICY IF EXISTS "attendance_member_insert_own" ON public.attendance;
DROP POLICY IF EXISTS "attendance_select" ON public.attendance;
DROP POLICY IF EXISTS "attendance_insert" ON public.attendance;
DROP POLICY IF EXISTS "attendance_update" ON public.attendance;
DROP POLICY IF EXISTS "attendance_delete" ON public.attendance;

CREATE POLICY "attendance_select" ON public.attendance
  FOR SELECT TO authenticated
  USING (
    public.has_branch_read_access(branch_id, (SELECT auth.uid()))
    OR public.is_member_owner(member_id, (SELECT auth.uid()))
  );

-- ----------------------------------------------------------------------------
-- 8. public.notices (Live policy names + published_at + expires_at + active member filter)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.notices FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notices TO authenticated;

DROP POLICY IF EXISTS "notices_staff_all" ON public.notices;
DROP POLICY IF EXISTS "notices_member_select" ON public.notices;
DROP POLICY IF EXISTS "notices_select" ON public.notices;
DROP POLICY IF EXISTS "notices_insert" ON public.notices;
DROP POLICY IF EXISTS "notices_update" ON public.notices;
DROP POLICY IF EXISTS "notices_delete" ON public.notices;

CREATE POLICY "notices_select" ON public.notices
  FOR SELECT TO authenticated
  USING (
    (
      branch_id IS NULL
      AND public.is_gym_staff(gym_id, (SELECT auth.uid()))
    )
    OR (
      branch_id IS NOT NULL
      AND public.has_branch_read_access(branch_id, (SELECT auth.uid()))
    )
    OR (
      is_active IS TRUE
      AND published_at <= now()
      AND (expires_at IS NULL OR expires_at > now())
      AND EXISTS (
        SELECT 1
        FROM public.members m
        JOIN public.branches b ON b.id = m.branch_id
        WHERE b.gym_id = notices.gym_id
          AND (notices.branch_id IS NULL OR notices.branch_id = m.branch_id)
          AND m.user_id = (SELECT auth.uid())
          AND m.status = 'active'
      )
    )
  );

CREATE POLICY "notices_insert" ON public.notices
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND (
      (branch_id IS NULL AND public.is_gym_owner_or_partner(gym_id))
      OR (branch_id IS NOT NULL AND public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, false))
    )
  );

CREATE POLICY "notices_update" ON public.notices
  FOR UPDATE TO authenticated
  USING (
    (branch_id IS NULL AND public.is_gym_owner_or_partner(gym_id))
    OR (branch_id IS NOT NULL AND public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, false))
  )
  WITH CHECK (
    (branch_id IS NULL AND public.is_gym_owner_or_partner(gym_id))
    OR (branch_id IS NOT NULL AND public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, false))
  );

CREATE POLICY "notices_delete" ON public.notices
  FOR DELETE TO authenticated
  USING (
    (branch_id IS NULL AND public.is_gym_owner_or_partner(gym_id))
    OR (branch_id IS NOT NULL AND public.has_gym_role(gym_id, ARRAY['owner', 'partner', 'manager'], branch_id, false))
  );

-- ----------------------------------------------------------------------------
-- 9. public.follow_up_scripts (Resolve 2 RLS auth.uid() initplan warnings)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "fu_scripts_insert" ON public.follow_up_scripts;
DROP POLICY IF EXISTS "fu_scripts_update" ON public.follow_up_scripts;

CREATE POLICY "fu_scripts_insert" ON public.follow_up_scripts
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_follow_up_role(gym_id, ARRAY['owner', 'partner', 'manager'])
    AND created_by = (SELECT auth.uid())
    AND updated_by = (SELECT auth.uid())
  );

CREATE POLICY "fu_scripts_update" ON public.follow_up_scripts
  FOR UPDATE TO authenticated
  USING (
    public.has_follow_up_role(gym_id, ARRAY['owner', 'partner', 'manager'])
  )
  WITH CHECK (
    public.has_follow_up_role(gym_id, ARRAY['owner', 'partner', 'manager'])
    AND updated_by = (SELECT auth.uid())
  );

COMMIT;
