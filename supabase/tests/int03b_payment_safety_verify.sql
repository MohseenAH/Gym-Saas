-- ============================================================================
-- INT-03B — Copy-Paste Staging SQL Verification Script (Rollback-Safe)
-- ============================================================================
-- Purpose: Verify DB-level payment safety guards and scoped staff lookup on
--          an ISOLATED STAGING database after applying:
--            supabase/migrations/20261229000001_int03b_payment_safety_and_staff_contracts.sql
--
-- IMPORTANT:
--   - Execute ONLY on staging / disposable test DB (NEVER production).
--   - Every test runs inside BEGIN ... ROLLBACK so no test records persist.
--   - Replace placeholder UUIDs below with isolated staging fixture IDs
--     before running each scenario.
--   - Concurrency test (two parallel sessions racing the last rupee due)
--     must be executed in two separate psql / SQL editor sessions and is
--     marked PENDING STAGING EXECUTION.
-- ============================================================================

-- 1. Verify function signatures, privileges (incl. service_role), and payments RLS posture
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS security_definer,
  p.proconfig AS config,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'record_payment_v1',
    'verify_or_reject_payment_v1',
    'get_staff_payment_contracts_v1',
    'assign_membership_v1'
  )
ORDER BY p.proname;
-- Expected:
--   security_definer  = true
--   config            = {search_path=}
--   anon_exec         = false
--   auth_exec         = true
--   service_role_exec = true

-- 1b. Verify public.payments has RLS enabled and ZERO authenticated INSERT/UPDATE/DELETE policies
SELECT c.relrowsecurity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'payments';
-- Expected: relrowsecurity = true

SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'payments'
  AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
  AND 'authenticated' = ANY(roles);
-- Expected: 0 rows

-- 2. Functional guard checks (inside rollback-safe transaction)
-- Replace the placeholders with valid staging UUIDs for an authenticated owner/manager session:
/*
BEGIN;

-- (a) Null membership_id MUST fail with ERRCODE 22023
DO $$
BEGIN
  PERFORM public.record_payment_v1(
    '<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid, '<MEMBER_ID>'::uuid, NULL,
    100, 'cash', 'paid', CURRENT_DATE, 'null-ms-test', 'int03b-null-' || gen_random_uuid()::text
  );
  RAISE EXCEPTION 'FAIL: record_payment_v1 allowed NULL p_membership_id';
EXCEPTION WHEN SQLSTATE '22023' THEN
  RAISE NOTICE 'PASS: NULL p_membership_id rejected (22023)';
END $$;

-- (b) Cancelled membership MUST fail with ERRCODE 22023
DO $$
BEGIN
  PERFORM public.record_payment_v1(
    '<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid, '<MEMBER_ID>'::uuid, '<CANCELLED_MS_ID>'::uuid,
    100, 'cash', 'paid', CURRENT_DATE, 'cancelled-ms-test', 'int03b-can-' || gen_random_uuid()::text
  );
  RAISE EXCEPTION 'FAIL: record_payment_v1 allowed cancelled membership';
EXCEPTION WHEN SQLSTATE '22023' THEN
  RAISE NOTICE 'PASS: cancelled membership rejected (22023)';
END $$;

-- (c) Frozen membership with known positive due MUST succeed
DO $$
DECLARE v_res jsonb;
BEGIN
  v_res := public.record_payment_v1(
    '<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid, '<MEMBER_ID>'::uuid, '<FROZEN_DUE_MS_ID>'::uuid,
    1, 'cash', 'paid', CURRENT_DATE, 'frozen-ms-test', 'int03b-frz-' || gen_random_uuid()::text
  );
  IF v_res->>'success' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'FAIL: frozen membership payment failed: %', v_res;
  END IF;
  RAISE NOTICE 'PASS: frozen membership with known due accepted';
END $$;

-- (d) Unknown opening balance contract MUST fail with ERRCODE 22023
DO $$
BEGIN
  PERFORM public.record_payment_v1(
    '<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid, '<MEMBER_ID>'::uuid, '<UNKNOWN_MS_ID>'::uuid,
    100, 'cash', 'paid', CURRENT_DATE, 'unknown-ms-test', 'int03b-unk-' || gen_random_uuid()::text
  );
  RAISE EXCEPTION 'FAIL: record_payment_v1 allowed unknown opening balance';
EXCEPTION WHEN SQLSTATE '22023' THEN
  RAISE NOTICE 'PASS: unknown opening balance rejected (22023)';
END $$;

-- (e) Overpayment MUST fail with ERRCODE 22023 for BOTH 'paid'/'partial' AND 'pending'
DO $$
BEGIN
  PERFORM public.record_payment_v1(
    '<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid, '<MEMBER_ID>'::uuid, '<KNOWN_DUE_MS_ID>'::uuid,
    9999999, 'cash', 'paid', CURRENT_DATE, 'overpay-paid-test', 'int03b-ovp-' || gen_random_uuid()::text
  );
  RAISE EXCEPTION 'FAIL: record_payment_v1 allowed paid overpayment';
EXCEPTION WHEN SQLSTATE '22023' THEN
  RAISE NOTICE 'PASS: paid overpayment rejected (22023)';
END $$;

DO $$
BEGIN
  PERFORM public.record_payment_v1(
    '<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid, '<MEMBER_ID>'::uuid, '<KNOWN_DUE_MS_ID>'::uuid,
    9999999, 'upi', 'pending', CURRENT_DATE, 'overpay-pending-test', 'int03b-ovp-pend-' || gen_random_uuid()::text
  );
  RAISE EXCEPTION 'FAIL: record_payment_v1 allowed pending overpayment';
EXCEPTION WHEN SQLSTATE '22023' THEN
  RAISE NOTICE 'PASS: pending overpayment rejected (22023)';
END $$;

-- (f) verify_or_reject_payment_v1 approve on cancelled / unknown MUST fail (22023);
--     reject on cancelled pending payment MUST succeed.
--     Verify with <PENDING_CANCELLED_PAY_ID> and <PENDING_UNKNOWN_PAY_ID>:
DO $$
BEGIN
  PERFORM public.verify_or_reject_payment_v1('<GYM_ID>'::uuid, '<PENDING_CANCELLED_PAY_ID>'::uuid, 'approve', NULL);
  RAISE EXCEPTION 'FAIL: approve allowed on cancelled membership';
EXCEPTION WHEN SQLSTATE '22023' THEN
  RAISE NOTICE 'PASS: approve on cancelled membership rejected (22023)';
END $$;

DO $$
DECLARE v_res jsonb;
BEGIN
  v_res := public.verify_or_reject_payment_v1('<GYM_ID>'::uuid, '<PENDING_CANCELLED_PAY_ID>'::uuid, 'reject', 'Historical invalid pending');
  IF v_res->>'rejected' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'FAIL: reject failed on cancelled pending payment: %', v_res;
  END IF;
  RAISE NOTICE 'PASS: reject on cancelled pending payment allowed';
END $$;

-- (g) get_staff_payment_contracts_v1 excludes cancelled, keeps frozen, keeps unknown NULL
SELECT count(*) AS cancelled_leaked
FROM public.get_staff_payment_contracts_v1('<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid)
WHERE status = 'cancelled';
-- Expected: 0

SELECT count(*) AS unknown_coerced_to_zero
FROM public.get_staff_payment_contracts_v1('<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid)
WHERE is_balance_known = false AND current_due IS NOT NULL;
-- Expected: 0

-- (h) Non-imported renewal (is_imported = false) for a migrated member (imported_at IS NOT NULL)
--     MUST return confirmed current_due (not NULL) and is_balance_known = true.
SELECT membership_id, current_due, is_balance_known
FROM public.get_staff_payment_contracts_v1('<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid)
WHERE membership_id = '<MIGRATED_MEMBER_RENEWAL_MS_ID>'::uuid;
-- Expected: is_balance_known = true AND current_due IS NOT NULL

-- (i) assign_membership_v1 nested-payment guard verification
--     Confirm prosrc contains verification of v_pay_res success/is_duplicate/membership_id/payment_id
SELECT (prosrc LIKE '%Assignment payment was not recorded against the new membership%') AS has_nested_guard
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'assign_membership_v1';
-- Expected: true

ROLLBACK;
*/

-- 3. Concurrency check — PENDING STAGING EXECUTION
-- Run simultaneously in two sessions against a known contract with ₹500 remaining:
--   Session A: SELECT public.record_payment_v1('<GYM>', '<BRANCH>', '<MEMBER>', '<MS>', 500, 'cash', 'paid', CURRENT_DATE, 'race-a', 'int03b-race-a');
--   Session B: SELECT public.record_payment_v1('<GYM>', '<BRANCH>', '<MEMBER>', '<MS>', 500, 'cash', 'paid', CURRENT_DATE, 'race-b', 'int03b-race-b');
-- Expected:
--   Exactly ONE succeeds; the second blocks on _compute_membership_due_locked FOR UPDATE
--   and then fails with ERRCODE 22023 ('Payment amount exceeds known outstanding dues (0.00 remaining)').
