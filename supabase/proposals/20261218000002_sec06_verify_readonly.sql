-- ============================================================================
-- GymApra V2 — SEC-06 / FINAL-A Read-Only Database Verification Queries
-- Run manually in staging/production after applying
-- 20261218000001_sec06_persistence.sql.
-- ============================================================================

-- 1. Verify attendance override columns and check constraint
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'attendance'
  AND column_name IN ('is_override', 'override_reason')
ORDER BY column_name;

SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.attendance'::regclass
  AND conname = 'attendance_reason_check';

-- 2. Verify memberships.cancellation_reason column and constraint
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'memberships'
  AND column_name = 'cancellation_reason';

-- 3. Verify public.offers RLS enabled, policies, trigger, and column privileges
SELECT c.relname, c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'offers';

SELECT policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'offers'
ORDER BY policyname;

SELECT trigger_name, event_manipulation, action_timing
FROM information_schema.triggers
WHERE event_object_schema = 'public' AND event_object_table = 'offers';

SELECT
  has_table_privilege('anon', 'public.offers', 'SELECT') AS anon_select,
  has_table_privilege('authenticated', 'public.offers', 'DELETE') AS auth_delete,
  has_column_privilege('authenticated', 'public.offers', 'created_by', 'INSERT') AS auth_insert_created_by,
  has_column_privilege('authenticated', 'public.offers', 'gym_id', 'UPDATE') AS auth_update_gym_id,
  has_column_privilege('authenticated', 'public.offers', 'removed', 'UPDATE') AS auth_update_removed,
  has_table_privilege('authenticated', 'public.accounts', 'UPDATE') AS auth_accounts_update;

-- 4. Verify effective SEC-06 RPC execution privileges
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'quick_manual_checkin_v1',
    'manage_membership_v1',
    'validate_offer_tenant_integrity',
    'redeem_pilot_code_v1'
  )
ORDER BY p.proname, args;
