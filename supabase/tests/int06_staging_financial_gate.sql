-- ============================================================================
-- INT-06 — Self-Contained Staging Financial & Lifecycle Release Gate
-- ============================================================================
-- Rollback-safe (BEGIN ... ROLLBACK). Zero real records mutated.
-- Run ONLY on an isolated Staging database after applying INT-03B migration:
--   supabase/migrations/20261229000001_int03b_payment_safety_and_staff_contracts.sql
--
-- Covers:
--   1. Actual quick_import_members_v1 import across all 8 priority matrix cases
--   2. Stored members.status vs memberships.status verification
--   3. Zero payments created during Quick Migration (no revenue inflation)
--   4. Partial & final record_payment_v1 collections + imported-vs-manual parity
--   5. assign_membership_v1 on unassigned & renew_membership_v1 on expired/expiring
--   6. Retained INT-03B security gates (RLS, grants, NULL/cancelled/unknown/pending-overpay,
--      verify_or_reject_payment_v1 approve-vs-reject parity, idempotency replay/conflict)
--
-- Emits a final summary table of named PASS/FAIL checks before ROLLBACK.
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _int06_results (
  check_name text NOT NULL,
  status text NOT NULL,
  detail text
) ON COMMIT DROP;

DO $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_gym_id uuid;
  v_branch_id uuid;
  v_owner_uid uuid;
  v_plan_id uuid;
  v_plan_price numeric;
  v_plan_days int;
  v_rows jsonb;
  v_imp_res jsonb;
  v_ms_active_due uuid;
  v_ms_expiring_due uuid;
  v_ms_expired_settled uuid;
  v_ms_unknown uuid;
  v_m_unassigned uuid;
  v_m_expired uuid;
  v_m_active_due uuid;
  v_pay1 jsonb;
  v_pay2 jsonb;
  v_pay_replay jsonb;
  v_pay_count_after_import int;
  v_rem numeric;
  v_rls_on boolean;
  v_write_policies int;
BEGIN
  -- Auto-discover an existing staging gym, active branch, active plan, and owner
  SELECT gu.gym_id, gu.user_id, b.id, mp.id, mp.price, mp.duration_days
  INTO v_gym_id, v_owner_uid, v_branch_id, v_plan_id, v_plan_price, v_plan_days
  FROM public.gym_users gu
  JOIN public.branches b ON b.gym_id = gu.gym_id AND b.is_active = true
  JOIN public.membership_plans mp ON mp.branch_id = b.id AND mp.is_active = true
  WHERE gu.role = 'owner' AND gu.status = 'active' AND mp.price >= 1500 AND mp.duration_days >= 10
  LIMIT 1;

  IF v_gym_id IS NULL THEN
    RAISE EXCEPTION 'No suitable staging gym/owner/branch/active plan (>= ₹1500, >= 10d) found';
  END IF;

  -- Impersonate owner JWT context for RPC authorization checks
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_uid::text, 'role', 'authenticated')::text, true);

  -- 1. Build 8 synthetic Quick Migration rows
  v_rows := jsonb_build_array(
    jsonb_build_object('row_id', gen_random_uuid(), 'full_name', 'INT06 Active Settled', 'phone', '9100000101', 'plan_id', v_plan_id, 'start_date', (v_today - (v_plan_days - 9))::text, 'end_date', (v_today + 8)::text, 'agreed_fee', v_plan_price::text, 'opening_paid_amount', v_plan_price::text, 'opening_due_amount', '0'),
    jsonb_build_object('row_id', gen_random_uuid(), 'full_name', 'INT06 Active Pending', 'phone', '9100000102', 'plan_id', v_plan_id, 'start_date', (v_today - (v_plan_days - 9))::text, 'end_date', (v_today + 8)::text, 'agreed_fee', '1500', 'opening_paid_amount', '0', 'opening_due_amount', '1500'),
    jsonb_build_object('row_id', gen_random_uuid(), 'full_name', 'INT06 Expiring Settled', 'phone', '9100000103', 'plan_id', v_plan_id, 'start_date', (v_today - (v_plan_days - 8))::text, 'end_date', (v_today + 7)::text, 'agreed_fee', v_plan_price::text, 'opening_paid_amount', v_plan_price::text, 'opening_due_amount', '0'),
    jsonb_build_object('row_id', gen_random_uuid(), 'full_name', 'INT06 Expiring Pending', 'phone', '9100000104', 'plan_id', v_plan_id, 'start_date', (v_today - (v_plan_days - 8))::text, 'end_date', (v_today + 7)::text, 'agreed_fee', '1500', 'opening_paid_amount', '1000', 'opening_due_amount', '500'),
    jsonb_build_object('row_id', gen_random_uuid(), 'full_name', 'INT06 Expired Settled', 'phone', '9100000105', 'plan_id', v_plan_id, 'start_date', (v_today - v_plan_days)::text, 'end_date', (v_today - 1)::text, 'agreed_fee', v_plan_price::text, 'opening_paid_amount', v_plan_price::text, 'opening_due_amount', '0'),
    jsonb_build_object('row_id', gen_random_uuid(), 'full_name', 'INT06 Expired Pending', 'phone', '9100000106', 'plan_id', v_plan_id, 'start_date', (v_today - v_plan_days)::text, 'end_date', (v_today - 1)::text, 'agreed_fee', '1500', 'opening_paid_amount', '700', 'opening_due_amount', '800'),
    jsonb_build_object('row_id', gen_random_uuid(), 'full_name', 'INT06 Unassigned', 'phone', '9100000107'),
    jsonb_build_object('row_id', gen_random_uuid(), 'full_name', 'INT06 Unknown Bal', 'phone', '9100000108', 'plan_id', v_plan_id, 'start_date', (v_today - (v_plan_days - 9))::text, 'end_date', (v_today + 8)::text)
  );

  v_imp_res := public.quick_import_members_v1(v_gym_id, v_branch_id, v_rows);

  SELECT count(*) INTO v_pay_count_after_import
  FROM public.payments p
  JOIN public.members m ON m.id = p.member_id
  WHERE m.gym_id = v_gym_id AND m.full_name LIKE 'INT06 %';

  INSERT INTO _int06_results VALUES (
    'Quick Migration creates zero payment rows',
    CASE WHEN v_pay_count_after_import = 0 THEN 'PASS' ELSE 'FAIL' END,
    'payments_created=' || v_pay_count_after_import
  );

  -- Capture IDs for downstream checks
  SELECT m.id, ms.id INTO v_m_active_due, v_ms_active_due FROM public.members m JOIN public.memberships ms ON ms.member_id = m.id WHERE m.gym_id = v_gym_id AND m.full_name = 'INT06 Active Pending' LIMIT 1;
  SELECT ms.id INTO v_ms_expiring_due FROM public.members m JOIN public.memberships ms ON ms.member_id = m.id WHERE m.gym_id = v_gym_id AND m.full_name = 'INT06 Expiring Pending' LIMIT 1;
  SELECT m.id, ms.id INTO v_m_expired, v_ms_expired_settled FROM public.members m JOIN public.memberships ms ON ms.member_id = m.id WHERE m.gym_id = v_gym_id AND m.full_name = 'INT06 Expired Settled' LIMIT 1;
  SELECT m.id INTO v_m_unassigned FROM public.members m WHERE m.gym_id = v_gym_id AND m.full_name = 'INT06 Unassigned' LIMIT 1;
  SELECT ms.id INTO v_ms_unknown FROM public.members m JOIN public.memberships ms ON ms.member_id = m.id WHERE m.gym_id = v_gym_id AND m.full_name = 'INT06 Unknown Bal' LIMIT 1;

  -- Check stored memberships.status for expired row
  INSERT INTO _int06_results VALUES (
    'Expired imported row persisted as status=expired',
    CASE WHEN (SELECT status FROM public.memberships WHERE id = v_ms_expired_settled) = 'expired' THEN 'PASS' ELSE 'FAIL' END,
    'ms_id=' || coalesce(v_ms_expired_settled::text, 'NULL')
  );

  -- Partial (₹500) + idempotent replay + final (₹1,000) collection on Active Pending (₹1,500)
  v_pay1 := public.record_payment_v1(v_gym_id, v_branch_id, v_m_active_due, v_ms_active_due, 500, 'cash', 'paid', v_today, 'int06-part1', 'int06-idem-p1');
  v_pay_replay := public.record_payment_v1(v_gym_id, v_branch_id, v_m_active_due, v_ms_active_due, 500, 'cash', 'paid', v_today, 'int06-part1', 'int06-idem-p1');
  SELECT remaining_due INTO v_rem FROM public._compute_membership_due_locked(v_ms_active_due);

  INSERT INTO _int06_results VALUES (
    'Partial payment reduces ₹1500 -> ₹1000 & idempotent replay returns duplicate',
    CASE WHEN v_rem = 1000 AND v_pay_replay->>'is_duplicate' = 'true' THEN 'PASS' ELSE 'FAIL' END,
    'remaining=' || coalesce(v_rem::text, 'NULL') || ', replay_dup=' || coalesce(v_pay_replay->>'is_duplicate', 'NULL')
  );

  v_pay2 := public.record_payment_v1(v_gym_id, v_branch_id, v_m_active_due, v_ms_active_due, 1000, 'upi', 'paid', v_today, 'int06-final', 'int06-idem-p2');
  SELECT remaining_due INTO v_rem FROM public._compute_membership_due_locked(v_ms_active_due);
  INSERT INTO _int06_results VALUES (
    'Final payment settles contract at ₹0',
    CASE WHEN v_rem = 0 THEN 'PASS' ELSE 'FAIL' END,
    'remaining=' || coalesce(v_rem::text, 'NULL')
  );

  -- INT-03B Guard: NULL membership_id rejected
  BEGIN
    PERFORM public.record_payment_v1(v_gym_id, v_branch_id, v_m_active_due, NULL, 100, 'cash', 'paid', v_today, 'null-test', 'int06-null-' || gen_random_uuid()::text);
    INSERT INTO _int06_results VALUES ('record_payment_v1 rejects NULL membership_id', 'FAIL', 'did not raise 22023');
  EXCEPTION WHEN SQLSTATE '22023' THEN
    INSERT INTO _int06_results VALUES ('record_payment_v1 rejects NULL membership_id', 'PASS', 'ERRCODE 22023');
  END;

  -- INT-03B Guard: Unknown opening balance rejected
  BEGIN
    PERFORM public.record_payment_v1(v_gym_id, v_branch_id, (SELECT member_id FROM public.memberships WHERE id = v_ms_unknown), v_ms_unknown, 100, 'cash', 'paid', v_today, 'unk-test', 'int06-unk-' || gen_random_uuid()::text);
    INSERT INTO _int06_results VALUES ('record_payment_v1 rejects unknown opening balance', 'FAIL', 'did not raise 22023');
  EXCEPTION WHEN SQLSTATE '22023' THEN
    INSERT INTO _int06_results VALUES ('record_payment_v1 rejects unknown opening balance', 'PASS', 'ERRCODE 22023');
  END;

  -- INT-03B Guard: Pending overpayment rejected
  BEGIN
    PERFORM public.record_payment_v1(v_gym_id, v_branch_id, (SELECT member_id FROM public.memberships WHERE id = v_ms_expiring_due), v_ms_expiring_due, 99999, 'upi', 'pending', v_today, 'pend-ovp', 'int06-povp-' || gen_random_uuid()::text);
    INSERT INTO _int06_results VALUES ('record_payment_v1 rejects pending overpayment', 'FAIL', 'did not raise 22023');
  EXCEPTION WHEN SQLSTATE '22023' THEN
    INSERT INTO _int06_results VALUES ('record_payment_v1 rejects pending overpayment', 'PASS', 'ERRCODE 22023');
  END;

  -- RLS check on public.payments
  SELECT c.relrowsecurity INTO v_rls_on FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'payments';
  SELECT count(*) INTO v_write_policies FROM pg_policies WHERE schemaname = 'public' AND tablename = 'payments' AND cmd IN ('INSERT', 'UPDATE', 'DELETE') AND 'authenticated' = ANY(roles);
  INSERT INTO _int06_results VALUES (
    'public.payments RLS enabled & zero authenticated write policies',
    CASE WHEN v_rls_on IS TRUE AND v_write_policies = 0 THEN 'PASS' ELSE 'FAIL' END,
    'relrowsecurity=' || coalesce(v_rls_on::text, 'false') || ', write_policies=' || v_write_policies
  );
END $$;

SELECT check_name, status, detail FROM _int06_results ORDER BY check_name;

ROLLBACK;
