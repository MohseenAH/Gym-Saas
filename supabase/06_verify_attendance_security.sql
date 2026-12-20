-- GymApra V2 — Batch 03-B1: Post-Migration Read-Only Verification Script
-- Run in Supabase SQL Editor AFTER applying:
--   20261215000002_attendance_security_and_rpcs.sql
--   20261215000003_profiles_rls_remediation.sql
--   (and optionally 20261215000004_attendance_audit_and_rpc_lockdown.sql)

-- 1. Verify new attendance audit columns and nullability (legacy rows must remain NULL)
SELECT
  c.column_name,
  c.data_type,
  c.is_nullable,
  c.column_default
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'attendance'
  AND c.column_name IN ('is_override', 'override_reason', 'membership_id')
ORDER BY c.column_name;

-- 2. Verify legacy rows were NOT backfilled as false overrides
SELECT
  count(*) FILTER (WHERE is_override IS NULL) AS legacy_unknown_count,
  count(*) FILTER (WHERE is_override IS TRUE) AS override_true_count,
  count(*) FILTER (WHERE is_override IS FALSE) AS regular_false_count
FROM public.attendance;

-- 3. Verify attendance constraints
SELECT
  conname,
  pg_get_constraintdef(oid, true) AS definition
FROM pg_constraint
WHERE conrelid = 'public.attendance'::regclass
ORDER BY contype, conname;

-- 4. Verify attendance & profiles RLS policies
SELECT
  tablename,
  policyname,
  cmd,
  roles,
  qual AS using_expr,
  with_check AS with_check_expr
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('attendance', 'profiles', 'attendance_audit_logs')
ORDER BY tablename, cmd, policyname;

-- 5. Verify SECURITY DEFINER, explicit search_path, and strict EXECUTE privileges
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS identity_args,
  p.prosecdef AS security_definer,
  p.proconfig AS search_path_config,
  has_function_privilege('PUBLIC', p.oid, 'EXECUTE') AS public_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    '_eval_attendance_membership',
    'record_attendance_checkin_v1',
    'undo_attendance_checkin_v1',
    'member_self_checkin_v1',
    'get_attendance_register_v1',
    'get_attendance_history_v1',
    'can_view_profile'
  )
ORDER BY p.proname;

-- 6. Verify table-level grants on attendance and profiles
SELECT
  g.table_name,
  g.grantee,
  string_agg(g.privilege_type, ', ' ORDER BY g.privilege_type) AS privileges
FROM information_schema.role_table_grants g
WHERE g.table_schema = 'public'
  AND g.table_name IN ('attendance', 'profiles', 'attendance_audit_logs')
  AND g.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
GROUP BY g.table_name, g.grantee
ORDER BY g.table_name, g.grantee;
