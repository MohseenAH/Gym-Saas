-- GymApra V2 — Batch 03-B1: Read-Only Live Database Inspection Script
-- Purpose: Inspect deployed attendance, profiles, authorization helpers, constraints,
--          indexes, triggers, RLS policies, grants, migrations, and audit tables
--          prior to applying Batch 03-B1 migrations.
-- Safety:  100% READ-ONLY. Selects from PostgreSQL catalogs and information_schema only.
--          Retrieves ZERO member/staff PII (no names, phones, emails, or row IDs).
-- Target:  Run in Supabase SQL Editor.

-- 1. Attendance table columns & data types
SELECT
  c.ordinal_position,
  c.column_name,
  c.data_type,
  c.udt_name,
  c.is_nullable,
  c.column_default
FROM information_schema.columns c
WHERE c.table_schema = 'public'
  AND c.table_name = 'attendance'
ORDER BY c.ordinal_position;

-- 2. Attendance, Members, and Memberships constraints (PK, UNIQUE, FK, CHECK)
SELECT
  con.conrelid::regclass::text AS table_name,
  con.conname AS constraint_name,
  con.contype AS constraint_type,
  con.convalidated AS is_validated,
  pg_get_constraintdef(con.oid, true) AS definition
FROM pg_constraint con
JOIN pg_class rel ON rel.oid = con.conrelid
JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
WHERE nsp.nspname = 'public'
  AND rel.relname IN ('attendance', 'members', 'memberships', 'gym_users', 'user_branch_access', 'profiles')
ORDER BY table_name, con.contype, con.conname;

-- 3. Attendance indexes, sizes, and catalog usage statistics
SELECT
  idx.tablename,
  idx.indexname,
  idx.indexdef,
  pg_size_pretty(pg_relation_size(stat.indexrelid)) AS index_size,
  stat.idx_scan,
  stat.idx_tup_read,
  stat.idx_tup_fetch,
  i.indisunique AS is_unique,
  i.indisprimary AS is_primary
FROM pg_indexes idx
LEFT JOIN pg_stat_user_indexes stat
  ON stat.schemaname = idx.schemaname
 AND stat.relname = idx.tablename
 AND stat.indexrelname = idx.indexname
LEFT JOIN pg_index i
  ON i.indexrelid = stat.indexrelid
WHERE idx.schemaname = 'public'
  AND idx.tablename IN ('attendance', 'memberships', 'members', 'profiles')
ORDER BY idx.tablename, idx.indexname;

-- 4. Attendance triggers & trigger functions
SELECT
  trg.tgname AS trigger_name,
  pg_get_triggerdef(trg.oid, true) AS trigger_definition,
  proc.proname AS function_name,
  proc.prosecdef AS security_definer,
  proc.proconfig AS function_config
FROM pg_trigger trg
JOIN pg_class rel ON rel.oid = trg.tgrelid
JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
JOIN pg_proc proc ON proc.oid = trg.tgfoid
WHERE nsp.nspname = 'public'
  AND rel.relname = 'attendance'
  AND NOT trg.tgisinternal
ORDER BY trg.tgname;

-- 5. RLS enablement status on key tables
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('attendance', 'profiles', 'members', 'memberships', 'gym_users', 'branches', 'accounts', 'gyms', 'user_branch_access')
ORDER BY c.relname;

-- 6. All RLS policies on attendance, profiles, members, memberships, user_branch_access
SELECT
  pol.schemaname,
  pol.tablename,
  pol.policyname,
  pol.permissive,
  pol.roles,
  pol.cmd,
  pol.qual AS using_expr,
  pol.with_check AS with_check_expr
FROM pg_policies pol
WHERE pol.schemaname = 'public'
  AND pol.tablename IN ('attendance', 'profiles', 'members', 'memberships', 'user_branch_access', 'gym_users')
ORDER BY pol.tablename, pol.cmd, pol.policyname;

-- 7. Relevant table grants across anon, authenticated, service_role
SELECT
  g.table_name,
  g.grantee,
  string_agg(g.privilege_type, ', ' ORDER BY g.privilege_type) AS privileges
FROM information_schema.role_table_grants g
WHERE g.table_schema = 'public'
  AND g.table_name IN ('attendance', 'profiles', 'members', 'memberships', 'gym_users', 'user_branch_access')
  AND g.grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
GROUP BY g.table_name, g.grantee
ORDER BY g.table_name, g.grantee;

-- 8. Existing authorization helpers, attendance RPCs, and execution privileges
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS identity_args,
  pg_get_userbyid(p.proowner) AS owner_role,
  p.prosecdef AS security_definer,
  p.proconfig AS config_settings,
  has_function_privilege('PUBLIC', p.oid, 'EXECUTE') AS public_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND (
    p.proname IN (
      'has_branch_access',
      'is_gym_owner',
      'is_gym_staff',
      'is_member_owner',
      'get_member_branch_id',
      'sync_gym_id_from_branch',
      'get_owner_dashboard_stats',
      'can_view_profile'
    )
    OR p.proname ILIKE '%attendance%'
    OR p.proname ILIKE '%checkin%'
    OR p.proname ILIKE '%check_in%'
  )
ORDER BY p.proname;

-- 9. Exact deployed definitions of auth & attendance helper functions
SELECT
  p.proname AS function_name,
  pg_get_functiondef(p.oid) AS function_definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND (
    p.proname IN (
      'has_branch_access',
      'is_gym_owner',
      'is_gym_staff',
      'is_member_owner',
      'get_member_branch_id',
      'sync_gym_id_from_branch',
      'get_owner_dashboard_stats'
    )
    OR p.proname ILIKE '%attendance%'
    OR p.proname ILIKE '%checkin%'
    OR p.proname ILIKE '%check_in%'
  )
ORDER BY p.proname;

-- 10. Existing audit-log infrastructure check (no PII)
SELECT
  t.table_name,
  t.table_type
FROM information_schema.tables t
WHERE t.table_schema = 'public'
  AND (t.table_name ILIKE '%audit%' OR t.table_name ILIKE '%log%' OR t.table_name ILIKE '%history%')
ORDER BY t.table_name;

-- 11. Applied Supabase migrations history (latest 30 entries)
SELECT
  version,
  name
FROM supabase_migrations.schema_migrations
ORDER BY version DESC
LIMIT 30;

-- 12. Approximate row counts only (zero PII, fast planner estimate via pg_class.reltuples)
SELECT
  c.relname AS table_name,
  c.reltuples::bigint AS approx_row_count,
  pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('attendance', 'members', 'memberships', 'profiles', 'gym_users', 'branches')
ORDER BY c.relname;

-- 13. Representative EXPLAIN plans (non-executing EXPLAIN only, dummy UUIDs, zero PII)
EXPLAIN (COSTS, BUFFERS)
SELECT id, branch_id, member_id, check_in_date, check_in_time, check_in_method, verified_by
FROM public.attendance
WHERE branch_id = '00000000-0000-0000-0000-000000000000'::uuid
  AND check_in_date = (now() AT TIME ZONE 'Asia/Kolkata')::date
ORDER BY check_in_time DESC;

EXPLAIN (COSTS, BUFFERS)
SELECT id, status, start_date, end_date
FROM public.memberships
WHERE member_id = '00000000-0000-0000-0000-000000000000'::uuid
  AND status = 'active'
  AND start_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date
  AND end_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date
ORDER BY end_date DESC
LIMIT 1;
