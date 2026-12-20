-- ============================================================================
-- GymApra V2 — FINAL-SEC-P1: F1 (Historical Financial Authorization) &
--                             F2 (Member Status Authorization)
-- Status: CANDIDATE INCREMENTAL PROPOSAL — LOCAL VERIFICATION ONLY
-- Baseline Dependencies:
--   - 20261216000008_sec03_04_unified_atomic_rollout.sql (SEC-03/04)
--   - 20261216000009_sec03_04_r1_renewal_and_rpc_hardening.sql (SEC-03/04-R1)
--   - 20261217000001 / 20261217000003 (SEC-05 Storage)
--   - final-a/20261218000001_sec06_persistence.sql (FINAL-A)
--   - final-b/20261218000003_final_b.sql (FINAL-B)
--
-- Scope:
--   1. F1: Non-recursive memberships_select helper keeping historical Branch A
--      contracts visible to authorized Branch A managers after member transfer
--      without opening transferred members.branch_id profiles.
--   2. F1: Per-row payment branch filtering inside get_member_payments_for_staff_v1
--      so destination-branch staff/managers cannot read prior-branch payments/notes.
--   3. F1: Purpose-limited get_member_servicing_summary_v1 RPC for destination
--      branch contract & balance servicing across all verified branch payments,
--      preserving unknown imported balances without exposing raw prior-branch rows.
--   4. F1: Purpose-limited get_historical_financial_member_refs_v1 RPC providing
--      an authorized name and UUID-derived display reference for transferred-out member financial records.
--   5. F2: Restrict is_member_owner to m.status = 'active', verify all inline
--      member predicates stay status-aware, and add status-gated receipt-only RPCs
--      (get_member_receipt_workspaces_v1 & get_member_receipts_v1) for inactive
--      members while denying suspended member access independently of staff roles.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ============================================================================
-- 1. F1: NON-RECURSIVE HISTORICAL MEMBERSHIP ACCESS PREDICATE
-- ============================================================================
-- Fresh dedicated namespace. Do not reuse a schema with unknown consumers or ACLs.
-- Check any database-visible PostgREST configuration. External API configuration
-- must also be checked independently before deployment.
DO $guard$
BEGIN
  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace
             AND proname = '_can_staff_view_membership')
     OR EXISTS (
       SELECT FROM (
         SELECT current_setting('pgrst.db_schemas', true) AS schemas
         UNION ALL
         SELECT split_part(setting, '=', 2)
         FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) setting
         WHERE s.setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
           AND setting LIKE 'pgrst.db_schemas=%'
       ) cfg
       WHERE 'gymapra_p1_private' = ANY(string_to_array(translate(schemas, ' "', ''), ','))
     ) THEN
    RAISE EXCEPTION 'Unexpected public predicate or exposed P1 schema';
  END IF;
END $guard$;

CREATE SCHEMA gymapra_p1_private;
REVOKE ALL ON SCHEMA gymapra_p1_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA gymapra_p1_private TO authenticated;

-- Bind all identifiers to the stored contract. Never accept a claimed branch or member.
CREATE FUNCTION gymapra_p1_private._can_staff_view_membership(p_membership_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $predicate$
  SELECT EXISTS (
    SELECT 1
    FROM public.memberships ms
    JOIN public.members m ON m.id = ms.member_id AND m.gym_id = ms.gym_id
    WHERE ms.id = p_membership_id AND ms.gym_id IS NOT NULL
      AND COALESCE(ms.branch_id, m.branch_id) IS NOT NULL
      AND public.has_gym_role(ms.gym_id, ARRAY['owner', 'partner', 'manager', 'staff'],
                              COALESCE(ms.branch_id, m.branch_id), true) IS TRUE
  );
$predicate$;

REVOKE ALL ON FUNCTION gymapra_p1_private._can_staff_view_membership(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION gymapra_p1_private._can_staff_view_membership(uuid) TO authenticated;

-- Reject inherited access too. The definer must bypass both protected relations.
DO $acl$
BEGIN
  IF NOT (SELECT rolbypassrls OR rolsuper FROM pg_roles WHERE rolname = current_user)
     OR has_schema_privilege('authenticated', 'gymapra_p1_private', 'CREATE')
     OR EXISTS (
       SELECT FROM (VALUES ('anon'), ('service_role')) AS r(who)
       WHERE has_schema_privilege(who, 'gymapra_p1_private', 'USAGE,CREATE')
          OR has_function_privilege(who, 'gymapra_p1_private._can_staff_view_membership(uuid)', 'EXECUTE')
     ) THEN
    RAISE EXCEPTION 'Unsafe P1 predicate privileges';
  END IF;
END $acl$;

ALTER POLICY "memberships_select" ON public.memberships
  TO authenticated
  USING (
    gymapra_p1_private._can_staff_view_membership(id)
    OR public.is_member_owner(member_id, (SELECT auth.uid()))
  );

-- ============================================================================
-- 2. F1: BRANCH-SCOPED STAFF MEMBER PAYMENTS RPC (U11)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_member_payments_for_staff_v1(
  p_gym_id uuid,
  p_member_id uuid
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
  v_uid uuid := (SELECT auth.uid());
  v_member_branch uuid;
  v_has_current_scope boolean := false;
  v_has_historical_scope boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_gym_id IS NULL OR p_member_id IS NULL THEN
    RAISE EXCEPTION 'Gym ID and Member ID are required' USING ERRCODE = '22023';
  END IF;

  SELECT m.branch_id
  INTO v_member_branch
  FROM public.members m
  WHERE m.id = p_member_id
    AND m.gym_id = p_gym_id;

  IF v_member_branch IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  v_has_current_scope := public.has_gym_role(
    p_gym_id,
    ARRAY['owner', 'partner', 'manager', 'staff'],
    v_member_branch,
    true
  );

  IF v_has_current_scope IS NOT TRUE THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.payments p2
      WHERE p2.gym_id = p_gym_id
        AND p2.member_id = p_member_id
        AND public.has_gym_role(
          p_gym_id,
          ARRAY['owner', 'partner', 'manager', 'staff'],
          p2.branch_id,
          true
        )
    )
    INTO v_has_historical_scope;
  END IF;

  IF v_has_current_scope IS NOT TRUE AND v_has_historical_scope IS NOT TRUE THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.member_id,
    p.membership_id,
    p.amount,
    p.payment_method,
    p.payment_status,
    p.payment_date,
    p.notes,
    p.created_at
  FROM public.payments p
  WHERE p.gym_id = p_gym_id
    AND p.member_id = p_member_id
    AND public.has_gym_role(
      p_gym_id,
      ARRAY['owner', 'partner', 'manager', 'staff'],
      p.branch_id,
      true
    )
  ORDER BY p.payment_date DESC, p.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_payments_for_staff_v1(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_member_payments_for_staff_v1(uuid, uuid) TO authenticated, service_role;

-- ============================================================================
-- 3. F1: PURPOSE-LIMITED DESTINATION SERVICING & DUES SUMMARY RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_member_servicing_summary_v1(
  p_gym_id uuid,
  p_member_id uuid
) RETURNS TABLE (
  membership_id uuid,
  plan_id uuid,
  plan_name text,
  catalog_price numeric,
  duration_days integer,
  start_date date,
  end_date date,
  status text,
  agreed_fee numeric,
  opening_paid_amount numeric,
  opening_due_amount numeric,
  verified_paid_total numeric,
  remaining_due numeric,
  is_balance_known boolean,
  is_imported boolean,
  branch_id uuid,
  is_transferred_contract boolean,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_member_branch uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_gym_id IS NULL OR p_member_id IS NULL THEN
    RAISE EXCEPTION 'Gym ID and Member ID are required' USING ERRCODE = '22023';
  END IF;

  SELECT m.branch_id
  INTO v_member_branch
  FROM public.members m
  WHERE m.id = p_member_id
    AND m.gym_id = p_gym_id;

  IF v_member_branch IS NULL
     OR NOT (public.has_gym_role(
       p_gym_id,
       ARRAY['owner', 'partner', 'manager', 'staff'],
       v_member_branch,
       true
     ) IS TRUE) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH verified_sums AS (
    SELECT
      p.membership_id AS ms_id,
      COALESCE(SUM(p.amount), 0)::numeric AS total_verified
    FROM public.payments p
    WHERE p.gym_id = p_gym_id
      AND p.member_id = p_member_id
      AND p.membership_id IS NOT NULL
      AND p.payment_status IN ('paid', 'partial')
    GROUP BY p.membership_id
  )
  SELECT
    ms.id AS membership_id,
    ms.plan_id,
    COALESCE(mp.name, 'Standard Membership')::text AS plan_name,
    COALESCE(mp.price, 0)::numeric AS catalog_price,
    COALESCE(mp.duration_days, 30)::integer AS duration_days,
    ms.start_date,
    ms.end_date,
    ms.status,
    ms.agreed_fee,
    ms.opening_paid_amount,
    ms.opening_due_amount,
    round(COALESCE(vs.total_verified, 0), 2) AS verified_paid_total,
    CASE
      WHEN ms.is_imported IS TRUE THEN
        CASE
          WHEN ms.opening_due_amount IS NOT NULL THEN
            GREATEST(0, round(ms.opening_due_amount - COALESCE(vs.total_verified, 0), 2))
          WHEN ms.agreed_fee IS NOT NULL AND ms.opening_paid_amount IS NOT NULL THEN
            GREATEST(0, round(ms.agreed_fee - ms.opening_paid_amount - COALESCE(vs.total_verified, 0), 2))
          ELSE NULL::numeric
        END
      ELSE
        CASE
          WHEN COALESCE(ms.agreed_fee, mp.price) IS NOT NULL THEN
            GREATEST(0, round(COALESCE(ms.agreed_fee, mp.price) - COALESCE(ms.opening_paid_amount, 0) - COALESCE(vs.total_verified, 0), 2))
          WHEN ms.opening_due_amount IS NOT NULL THEN
            GREATEST(0, round(ms.opening_due_amount - COALESCE(vs.total_verified, 0), 2))
          ELSE NULL::numeric
        END
    END AS remaining_due,
    CASE
      WHEN ms.is_imported IS TRUE THEN
        (ms.opening_due_amount IS NOT NULL OR (ms.agreed_fee IS NOT NULL AND ms.opening_paid_amount IS NOT NULL))
      ELSE
        (COALESCE(ms.agreed_fee, mp.price) IS NOT NULL OR ms.opening_due_amount IS NOT NULL)
    END AS is_balance_known,
    ms.is_imported,
    COALESCE(ms.branch_id, v_member_branch) AS branch_id,
    (COALESCE(ms.branch_id, v_member_branch) IS DISTINCT FROM v_member_branch) AS is_transferred_contract,
    ms.created_at
  FROM public.memberships ms
  LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
  LEFT JOIN verified_sums vs ON vs.ms_id = ms.id
  WHERE ms.member_id = p_member_id
    AND ms.gym_id = p_gym_id
  ORDER BY ms.start_date DESC, ms.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_servicing_summary_v1(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_member_servicing_summary_v1(uuid, uuid) TO authenticated;

-- ============================================================================
-- 4. F1: NARROW HISTORICAL MEMBER LABEL/REFERENCE PROJECTION (ADDENDUM B)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_historical_financial_member_refs_v1(
  p_gym_id uuid,
  p_member_ids uuid[]
) RETURNS TABLE (
  member_id uuid,
  member_label text,
  reference_code text,
  is_transferred boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_gym_id IS NULL THEN
    RAISE EXCEPTION 'Gym ID is required' USING ERRCODE = '22023';
  END IF;

  IF p_member_ids IS NULL OR cardinality(p_member_ids) = 0 THEN
    RETURN;
  END IF;

  IF cardinality(p_member_ids) > 500 THEN
    RAISE EXCEPTION 'Maximum 500 member references per request' USING ERRCODE = '22023';
  END IF;

  IF NOT (public.has_gym_role(
    p_gym_id,
    ARRAY['owner', 'partner', 'manager', 'staff'],
    NULL,
    true
  ) IS TRUE) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    m.id AS member_id,
    m.full_name::text AS member_label,
    ('#' || upper(left(m.id::text, 8)))::text AS reference_code,
    (NOT (public.has_gym_role(
      p_gym_id,
      ARRAY['owner', 'partner', 'manager', 'staff'],
      m.branch_id,
      true
    ) IS TRUE)) AS is_transferred
  FROM public.members m
  WHERE m.gym_id = p_gym_id
    AND m.id = ANY(p_member_ids)
    AND (
      EXISTS (
        SELECT 1
        FROM public.payments p
        WHERE p.gym_id = p_gym_id
          AND p.member_id = m.id
          AND public.has_gym_role(
            p_gym_id,
            ARRAY['owner', 'partner', 'manager', 'staff'],
            p.branch_id,
            true
          )
      )
      OR EXISTS (
        SELECT 1
        FROM public.memberships ms
        WHERE ms.gym_id = p_gym_id
          AND ms.member_id = m.id
          AND public.has_gym_role(
            p_gym_id,
            ARRAY['owner', 'partner', 'manager', 'staff'],
            COALESCE(ms.branch_id, m.branch_id),
            true
          )
      )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_historical_financial_member_refs_v1(uuid, uuid[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_historical_financial_member_refs_v1(uuid, uuid[]) TO authenticated;

-- ============================================================================
-- 5. F2: ACTIVE-ONLY is_member_owner + INACTIVE RECEIPT-ONLY PROJECTION
-- ============================================================================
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
      AND m.status = 'active'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_member_owner(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_member_owner(uuid, uuid) TO authenticated, service_role;

-- Status-aware member workspace discovery for active portals & inactive receipt-only portals
CREATE OR REPLACE FUNCTION public.get_member_receipt_workspaces_v1()
RETURNS TABLE (
  gym_id uuid,
  gym_name text,
  member_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT DISTINCT ON (g.id)
    g.id AS gym_id,
    g.name::text AS gym_name,
    m.status::text AS member_status
  FROM public.members m
  JOIN public.branches b ON b.id = m.branch_id
  JOIN public.gyms g ON g.id = b.gym_id
  WHERE m.user_id = v_uid
    AND m.status IN ('active', 'inactive')
    AND NOT EXISTS (
      SELECT 1
      FROM public.members ms
      JOIN public.branches bs ON bs.id = ms.branch_id
      WHERE ms.user_id = v_uid
        AND bs.gym_id = g.id
        AND ms.status = 'suspended'
    )
  ORDER BY g.id, CASE WHEN m.status = 'active' THEN 1 ELSE 2 END ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_receipt_workspaces_v1() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_member_receipt_workspaces_v1() TO authenticated;

-- Strict field-allowlisted receipt RPC for active or inactive (never suspended) linked members
CREATE OR REPLACE FUNCTION public.get_member_receipts_v1(
  p_gym_id uuid
) RETURNS TABLE (
  payment_id uuid,
  receipt_number text,
  gym_name text,
  plan_name text,
  membership_start_date date,
  membership_end_date date,
  amount numeric,
  currency text,
  payment_date date,
  payment_method text,
  payment_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_has_suspended boolean := false;
  v_has_eligible boolean := false;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT
    BOOL_OR(m.status = 'suspended'),
    BOOL_OR(m.status IN ('active', 'inactive'))
  INTO v_has_suspended, v_has_eligible
  FROM public.members m
  JOIN public.branches b ON b.id = m.branch_id
  WHERE b.gym_id = p_gym_id
    AND m.user_id = v_uid;

  IF COALESCE(v_has_suspended, false) THEN
    RAISE EXCEPTION 'Member account is suspended' USING ERRCODE = '42501';
  END IF;

  IF NOT COALESCE(v_has_eligible, false) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id AS payment_id,
    ('#' || upper(left(p.id::text, 8)))::text AS receipt_number,
    g.name::text AS gym_name,
    COALESCE(mp.name, 'Membership Fee')::text AS plan_name,
    ms.start_date AS membership_start_date,
    ms.end_date AS membership_end_date,
    p.amount,
    'INR'::text AS currency,
    p.payment_date,
    p.payment_method::text,
    p.payment_status::text
  FROM public.payments p
  JOIN public.members m ON m.id = p.member_id
  JOIN public.branches b ON b.id = m.branch_id
  JOIN public.gyms g ON g.id = p.gym_id
  LEFT JOIN public.memberships ms ON ms.id = p.membership_id AND ms.member_id = m.id AND ms.gym_id = p_gym_id
  LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
  WHERE p.gym_id = p_gym_id
    AND b.gym_id = p_gym_id
    AND m.user_id = v_uid
    AND m.status IN ('active', 'inactive')
  ORDER BY p.payment_date DESC, p.created_at DESC, p.id DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_receipts_v1(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_member_receipts_v1(uuid) TO authenticated;

COMMIT;
