-- GymApra QM-02 Read-Only Verification Query
-- Run after applying 20261215000001_qm02_payment_idempotency_and_enroll_concurrency.sql

SELECT
  c.column_name,
  c.data_type
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'payments'
  AND c.column_name = 'idempotency_key';

SELECT
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'payments'
  AND indexname = 'payments_gym_idempotency_idx';

SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS security_definer,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('quick_enroll_member_v1', 'quick_import_members_v1')
ORDER BY p.proname;
