-- ============================================================================
-- GymApra V2 — Same-Day Scalability Hardening Pass
-- Migration: 20261226000001_perf_rls_initplan_and_indexes.sql
-- Scope:
--   1. Hardened STABLE SECURITY DEFINER InitPlan helper functions
--   2. Exact-semantics InitPlan RLS rewrites (zero permission widening)
--   3. Missing composite, PF-04 normalized-phone, and pg_trgm search indexes
-- Notes:
--   - Uses standard CREATE INDEX IF NOT EXISTS (not CONCURRENTLY) so it executes
--     cleanly inside Supabase SQL Editor / migration transactions.
--   - Preserves exact owner / partner / manager / staff / trainer / member / anon
--     semantics from 20261216000008_sec03_04_unified_atomic_rollout.sql and
--     20261215000007_batch05c_follow_ups_persistence.sql.
--   - Does NOT modify already-applied historical migrations.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- ============================================================================
-- 1. HARDENED INITPLAN HELPER FUNCTIONS
--    Evaluated once per query via IN (SELECT ...) instead of per scanned row.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_owned_gym_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT g.id
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND a.owner_id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.get_owner_or_partner_gym_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT g.id
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND a.owner_id = (SELECT auth.uid())
  UNION
  SELECT gu.gym_id
  FROM public.gym_users gu
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND gu.user_id = (SELECT auth.uid())
    AND gu.role = 'partner'
    AND gu.status = 'active';
$$;

CREATE OR REPLACE FUNCTION public.get_active_staff_gym_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT g.id
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND a.owner_id = (SELECT auth.uid())
  UNION
  SELECT gu.gym_id
  FROM public.gym_users gu
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND gu.user_id = (SELECT auth.uid())
    AND gu.status = 'active'
    AND gu.role IN ('partner', 'manager', 'staff', 'trainer');
$$;

CREATE OR REPLACE FUNCTION public.get_accessible_gym_ids(p_roles text[])
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT g.id
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND p_roles IS NOT NULL
    AND 'owner' = ANY(p_roles)
    AND a.owner_id = (SELECT auth.uid())
  UNION
  SELECT gu.gym_id
  FROM public.gym_users gu
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND p_roles IS NOT NULL
    AND gu.user_id = (SELECT auth.uid())
    AND gu.status = 'active'
    AND gu.role = ANY(p_roles)
    AND gu.role <> 'owner';
$$;

-- Matches has_branch_read_access(branch_id, auth.uid()): includes archived branches.
CREATE OR REPLACE FUNCTION public.get_accessible_branch_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id
  FROM public.branches b
  JOIN public.gyms g ON g.id = b.gym_id
  JOIN public.accounts a ON a.id = g.account_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND a.owner_id = (SELECT auth.uid())
  UNION
  SELECT b.id
  FROM public.branches b
  JOIN public.gym_users gu ON gu.gym_id = b.gym_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND gu.user_id = (SELECT auth.uid())
    AND gu.status = 'active'
    AND gu.role = 'partner'
  UNION
  SELECT b.id
  FROM public.branches b
  JOIN public.user_branch_access uba ON uba.branch_id = b.id
  JOIN public.gym_users gu ON gu.id = uba.gym_user_id AND gu.gym_id = b.gym_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND gu.user_id = (SELECT auth.uid())
    AND gu.status = 'active'
    AND gu.role IN ('manager', 'staff', 'trainer');
$$;

-- Exact set-returning equivalent of has_gym_role(gym_id, p_roles, branch_id, p_allow_archived).
CREATE OR REPLACE FUNCTION public.get_role_branch_ids(
  p_roles text[],
  p_allow_archived boolean DEFAULT false
)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id
  FROM public.branches b
  JOIN public.gyms g ON g.id = b.gym_id
  JOIN public.accounts a ON a.id = g.account_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND p_roles IS NOT NULL
    AND 'owner' = ANY(p_roles)
    AND a.owner_id = (SELECT auth.uid())
    AND (p_allow_archived OR b.is_active IS TRUE)
  UNION
  SELECT b.id
  FROM public.branches b
  JOIN public.gym_users gu ON gu.gym_id = b.gym_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND p_roles IS NOT NULL
    AND gu.user_id = (SELECT auth.uid())
    AND gu.status = 'active'
    AND gu.role = 'partner'
    AND 'partner' = ANY(p_roles)
    AND (p_allow_archived OR b.is_active IS TRUE)
  UNION
  SELECT b.id
  FROM public.branches b
  JOIN public.user_branch_access uba ON uba.branch_id = b.id
  JOIN public.gym_users gu ON gu.id = uba.gym_user_id AND gu.gym_id = b.gym_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND p_roles IS NOT NULL
    AND gu.user_id = (SELECT auth.uid())
    AND gu.status = 'active'
    AND gu.role = ANY(p_roles)
    AND gu.role NOT IN ('owner', 'partner')
    AND (p_allow_archived OR b.is_active IS TRUE);
$$;

CREATE OR REPLACE FUNCTION public.get_member_self_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id
  FROM public.members m
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND m.user_id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.get_member_self_branch_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.branch_id
  FROM public.members m
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND m.user_id = (SELECT auth.uid())
    AND m.status = 'active';
$$;

CREATE OR REPLACE FUNCTION public.get_member_self_gym_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.gym_id
  FROM public.members m
  JOIN public.branches b ON b.id = m.branch_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND m.user_id = (SELECT auth.uid())
    AND m.status = 'active';
$$;

-- Mandatory security grants: revoke PUBLIC and anon, allow authenticated only.
REVOKE ALL ON FUNCTION public.get_owned_gym_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_owned_gym_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_owned_gym_ids() TO authenticated;

REVOKE ALL ON FUNCTION public.get_owner_or_partner_gym_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_owner_or_partner_gym_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_owner_or_partner_gym_ids() TO authenticated;

REVOKE ALL ON FUNCTION public.get_active_staff_gym_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_active_staff_gym_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_active_staff_gym_ids() TO authenticated;

REVOKE ALL ON FUNCTION public.get_accessible_gym_ids(text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_accessible_gym_ids(text[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_accessible_gym_ids(text[]) TO authenticated;

REVOKE ALL ON FUNCTION public.get_accessible_branch_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_accessible_branch_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_accessible_branch_ids() TO authenticated;

REVOKE ALL ON FUNCTION public.get_role_branch_ids(text[], boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_role_branch_ids(text[], boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_role_branch_ids(text[], boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.get_member_self_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_member_self_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_member_self_ids() TO authenticated;

REVOKE ALL ON FUNCTION public.get_member_self_branch_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_member_self_branch_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_member_self_branch_ids() TO authenticated;

REVOKE ALL ON FUNCTION public.get_member_self_gym_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_member_self_gym_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_member_self_gym_ids() TO authenticated;

-- ============================================================================
-- 2. EXACT-SEMANTICS INITPLAN RLS REWRITES
--    Preserves every command (SELECT/INSERT/UPDATE/DELETE) & role boundary.
-- ============================================================================

-- 2.1 accounts
DROP POLICY IF EXISTS "accounts_owner_select" ON public.accounts;
CREATE POLICY "accounts_owner_select" ON public.accounts
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));

-- 2.2 gyms
DROP POLICY IF EXISTS "gyms_select" ON public.gyms;
DROP POLICY IF EXISTS "gyms_update" ON public.gyms;
CREATE POLICY "gyms_select" ON public.gyms
  FOR SELECT TO authenticated
  USING (
    id IN (SELECT public.get_active_staff_gym_ids())
    OR id IN (SELECT public.get_member_self_gym_ids())
  );
CREATE POLICY "gyms_update" ON public.gyms
  FOR UPDATE TO authenticated
  USING (id IN (SELECT public.get_owned_gym_ids()))
  WITH CHECK (id IN (SELECT public.get_owned_gym_ids()));

-- 2.3 branches
DROP POLICY IF EXISTS "branches_select" ON public.branches;
DROP POLICY IF EXISTS "branches_insert" ON public.branches;
DROP POLICY IF EXISTS "branches_update" ON public.branches;
CREATE POLICY "branches_select" ON public.branches
  FOR SELECT TO authenticated
  USING (
    gym_id IN (SELECT public.get_owner_or_partner_gym_ids())
    OR id IN (SELECT public.get_accessible_branch_ids())
    OR id IN (SELECT public.get_member_self_branch_ids())
  );
CREATE POLICY "branches_insert" ON public.branches
  FOR INSERT TO authenticated
  WITH CHECK (gym_id IN (SELECT public.get_owner_or_partner_gym_ids()));
CREATE POLICY "branches_update" ON public.branches
  FOR UPDATE TO authenticated
  USING (gym_id IN (SELECT public.get_owner_or_partner_gym_ids()))
  WITH CHECK (gym_id IN (SELECT public.get_owner_or_partner_gym_ids()));

-- 2.4 gym_users (SELECT InitPlan; INSERT/UPDATE/DELETE keep can_manage_gym_user)
DROP POLICY IF EXISTS "gym_users_select" ON public.gym_users;
CREATE POLICY "gym_users_select" ON public.gym_users
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR gym_id IN (SELECT public.get_active_staff_gym_ids())
  );

-- 2.5 user_branch_access (SELECT InitPlan; writes keep can_manage_gym_user)
DROP POLICY IF EXISTS "user_branch_access_select" ON public.user_branch_access;
CREATE POLICY "user_branch_access_select" ON public.user_branch_access
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.id = user_branch_access.gym_user_id
        AND (
          gu.user_id = (SELECT auth.uid())
          OR gu.gym_id IN (SELECT public.get_owner_or_partner_gym_ids())
        )
    )
  );

-- 2.6 members (preserves column-level grants from SEC-03/04)
DROP POLICY IF EXISTS "members_select" ON public.members;
DROP POLICY IF EXISTS "members_insert" ON public.members;
DROP POLICY IF EXISTS "members_update" ON public.members;
CREATE POLICY "members_select" ON public.members
  FOR SELECT TO authenticated
  USING (
    (
      gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager', 'staff']))
      AND branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager', 'staff'], true))
    )
    OR id IN (SELECT public.get_member_self_ids())
  );
CREATE POLICY "members_insert" ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (
    gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager', 'staff']))
    AND branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager', 'staff'], false))
  );
CREATE POLICY "members_update" ON public.members
  FOR UPDATE TO authenticated
  USING (
    gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager', 'staff']))
    AND branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager', 'staff'], false))
  )
  WITH CHECK (
    gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager', 'staff']))
    AND branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager', 'staff'], false))
  );

-- 2.7 membership_plans (excludes trainers identically to SEC-03/04)
DROP POLICY IF EXISTS "plans_select" ON public.membership_plans;
DROP POLICY IF EXISTS "plans_insert" ON public.membership_plans;
DROP POLICY IF EXISTS "plans_update" ON public.membership_plans;
CREATE POLICY "plans_select" ON public.membership_plans
  FOR SELECT TO authenticated
  USING (
    branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager', 'staff'], true))
    OR branch_id IN (SELECT public.get_member_self_branch_ids())
  );
CREATE POLICY "plans_insert" ON public.membership_plans
  FOR INSERT TO authenticated
  WITH CHECK (
    branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager'], false))
  );
CREATE POLICY "plans_update" ON public.membership_plans
  FOR UPDATE TO authenticated
  USING (
    branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager'], false))
  )
  WITH CHECK (
    branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager'], false))
  );

-- 2.8 memberships (SELECT-only for clients; replaces legacy memberships_staff_all nested calls)
DROP POLICY IF EXISTS "memberships_staff_all" ON public.memberships;
DROP POLICY IF EXISTS "memberships_member_select" ON public.memberships;
DROP POLICY IF EXISTS "memberships_select" ON public.memberships;
CREATE POLICY "memberships_select" ON public.memberships
  FOR SELECT TO authenticated
  USING (
    (
      gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager', 'staff']))
      AND branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager', 'staff'], true))
    )
    OR (
      branch_id IS NULL
      AND EXISTS (
        SELECT 1
        FROM public.members m
        WHERE m.id = memberships.member_id
          AND m.gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager', 'staff']))
          AND m.branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager', 'staff'], true))
      )
    )
    OR member_id IN (SELECT public.get_member_self_ids())
  );

-- 2.9 payments (SELECT-only for clients; excludes staff/trainer identically to SEC-03/04)
DROP POLICY IF EXISTS "payments_select" ON public.payments;
CREATE POLICY "payments_select" ON public.payments
  FOR SELECT TO authenticated
  USING (
    (
      gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager']))
      AND branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager'], true))
    )
    OR member_id IN (SELECT public.get_member_self_ids())
  );

-- 2.10 expenses (SELECT-only for clients; owner/partner/manager only)
DROP POLICY IF EXISTS "expenses_select" ON public.expenses;
CREATE POLICY "expenses_select" ON public.expenses
  FOR SELECT TO authenticated
  USING (
    gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager']))
    AND branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager'], true))
  );

-- 2.11 attendance (SELECT-only for clients; preserves archived read access)
DROP POLICY IF EXISTS "attendance_select" ON public.attendance;
CREATE POLICY "attendance_select" ON public.attendance
  FOR SELECT TO authenticated
  USING (
    branch_id IN (SELECT public.get_accessible_branch_ids())
    OR member_id IN (SELECT public.get_member_self_ids())
  );

-- 2.12 follow_up_activities, follow_up_states, follow_up_scripts
DROP POLICY IF EXISTS "fu_activities_select" ON public.follow_up_activities;
CREATE POLICY "fu_activities_select" ON public.follow_up_activities
  FOR SELECT TO authenticated
  USING (
    branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager', 'staff'], false))
    AND gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager', 'staff']))
  );

DROP POLICY IF EXISTS "fu_states_select" ON public.follow_up_states;
CREATE POLICY "fu_states_select" ON public.follow_up_states
  FOR SELECT TO authenticated
  USING (
    branch_id IN (SELECT public.get_role_branch_ids(ARRAY['owner', 'partner', 'manager', 'staff'], false))
    AND gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager', 'staff']))
  );

DROP POLICY IF EXISTS "fu_scripts_select" ON public.follow_up_scripts;
DROP POLICY IF EXISTS "fu_scripts_insert" ON public.follow_up_scripts;
DROP POLICY IF EXISTS "fu_scripts_update" ON public.follow_up_scripts;
CREATE POLICY "fu_scripts_select" ON public.follow_up_scripts
  FOR SELECT TO authenticated
  USING (
    gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager', 'staff']))
  );
CREATE POLICY "fu_scripts_insert" ON public.follow_up_scripts
  FOR INSERT TO authenticated
  WITH CHECK (
    gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager']))
    AND created_by = (SELECT auth.uid())
    AND updated_by = (SELECT auth.uid())
  );
CREATE POLICY "fu_scripts_update" ON public.follow_up_scripts
  FOR UPDATE TO authenticated
  USING (
    gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager']))
  )
  WITH CHECK (
    gym_id IN (SELECT public.get_accessible_gym_ids(ARRAY['owner', 'partner', 'manager']))
    AND updated_by = (SELECT auth.uid())
  );

-- ============================================================================
-- 3. MISSING COMPOSITE, PF-04 NORMALIZED PHONE & PG_TRGM SEARCH INDEXES
--    Standard CREATE INDEX IF NOT EXISTS (not CONCURRENTLY) for transactional DDL.
-- ============================================================================

-- 3.1 payments: membership balance aggregation & ledger date/method filtering
CREATE INDEX IF NOT EXISTS idx_payments_membership_status
  ON public.payments (membership_id, payment_status)
  WHERE membership_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_gym_branch_date_method
  ON public.payments (gym_id, branch_id, payment_date DESC, payment_method);

-- 3.2 memberships: branch expiry/status scans (excluding cancelled)
CREATE INDEX IF NOT EXISTS idx_memberships_gym_branch_end_date
  ON public.memberships (gym_id, branch_id, end_date DESC)
  WHERE status <> 'cancelled';

-- 3.3 expenses: branch date-range rollups (excluding voided & cancelled)
CREATE INDEX IF NOT EXISTS idx_expenses_gym_branch_date_active
  ON public.expenses (gym_id, branch_id, expense_date DESC)
  WHERE status IS DISTINCT FROM 'voided' AND status IS DISTINCT FROM 'cancelled';

-- 3.4 members (PF-04): normalized phone expression index matching quick_import_members_v1
CREATE INDEX IF NOT EXISTS idx_members_gym_norm_phone
  ON public.members (
    gym_id,
    (
      CASE
        WHEN length(regexp_replace(phone, '[^0-9]', '', 'g')) = 12
             AND left(regexp_replace(phone, '[^0-9]', '', 'g'), 2) = '91'
          THEN right(regexp_replace(phone, '[^0-9]', '', 'g'), 10)
        WHEN length(regexp_replace(phone, '[^0-9]', '', 'g')) = 11
             AND left(regexp_replace(phone, '[^0-9]', '', 'g'), 1) = '0'
          THEN right(regexp_replace(phone, '[^0-9]', '', 'g'), 10)
        ELSE regexp_replace(phone, '[^0-9]', '', 'g')
      END
    )
  );

-- 3.5 pg_trgm search acceleration (ILIKE on full_name and phone)
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE INDEX IF NOT EXISTS idx_members_full_name_trgm
  ON public.members USING gin (full_name extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_members_phone_trgm
  ON public.members USING gin (phone extensions.gin_trgm_ops);

COMMIT;
