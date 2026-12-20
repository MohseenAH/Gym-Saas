-- ============================================================================
-- GymApra V2 — FINAL-SEC-P1 Read-Only Database Verification Queries
-- Run manually in PostgreSQL / Supabase SQL Editor after applying
-- 20261218000005_final_sec_p1.sql. Zero writes.
-- ============================================================================

-- 1. Verify FINAL-SEC-P1 function definitions, SECURITY DEFINER, pinned search_path, and role grants
SELECT
  n.nspname AS schema_name, p.proname AS function_name,
  pg_get_userbyid(p.proowner) AS owner_name, p.provolatile,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer,
  p.proconfig AS function_config,
  has_function_privilege('public', p.oid, 'EXECUTE') AS public_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_execute,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE (n.nspname = 'gymapra_p1_private' AND p.proname = '_can_staff_view_membership')
   OR (n.nspname = 'public' AND p.proname IN (
    'get_member_payments_for_staff_v1',
    'get_member_servicing_summary_v1',
    'get_historical_financial_member_refs_v1',
    'is_member_owner',
    'get_member_receipt_workspaces_v1',
    'get_member_receipts_v1'
  ))
ORDER BY p.proname, args;

-- 2. Verify memberships_select and all member-scoped RLS policies cleanly reference status-aware helpers
SELECT
  schemaname,
  tablename,
  policyname,
  cmd,
  roles,
  qual,
  with_check
FROM pg_policies
WHERE (schemaname = 'storage' AND tablename = 'objects')
   OR (schemaname = 'public'
  AND tablename IN (
    'gyms',
    'branches',
    'members',
    'membership_plans',
    'memberships',
    'payments',
    'attendance',
    'notices'
  ))
ORDER BY tablename, policyname;

-- 3. Verify get_member_receipts_v1 output columns and review the field allowlists including authorized names and identifiers
SELECT
  p.proname,
  pg_get_function_result(p.oid) AS result_signature
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'get_member_receipts_v1',
    'get_member_servicing_summary_v1',
    'get_historical_financial_member_refs_v1',
    'get_member_receipt_workspaces_v1'
  )
ORDER BY p.proname;

-- 4. Actual policy dependencies, including any Storage consumer. Expect 1 and 4.
SELECT p.proname AS helper_name, count(pol.oid)::int AS dependent_policy_or_object_count,
       array_agg(ns.nspname || '.' || c.relname || '.' || pol.polname ORDER BY c.relname) AS policies
FROM pg_proc p
LEFT JOIN pg_depend d ON d.refclassid = 'pg_proc'::regclass AND d.refobjid = p.oid
  AND d.classid = 'pg_policy'::regclass AND d.deptype = 'n'
LEFT JOIN pg_policy pol ON pol.oid = d.objid
LEFT JOIN pg_class c ON c.oid = pol.polrelid
LEFT JOIN pg_namespace ns ON ns.oid = c.relnamespace
WHERE p.oid IN ('public.is_member_owner(uuid,uuid)'::regprocedure,
                'gymapra_p1_private._can_staff_view_membership(uuid)'::regprocedure)
GROUP BY p.oid, p.proname ORDER BY p.proname;

-- 5. Verify status check constraint compatibility and zero orphaned status-null rows
SELECT
  (SELECT count(*) FROM public.members WHERE status IS NULL) AS null_member_status_rows,
  (SELECT count(*) FROM public.memberships WHERE gym_id IS NULL) AS null_membership_gym_rows,
  (SELECT count(*) FROM public.payments WHERE gym_id IS NULL OR branch_id IS NULL) AS null_payment_scope_rows;

-- 6. All effective checks must pass. Review externally configured API schemas separately.
SELECT NOT EXISTS (SELECT FROM pg_proc WHERE proname = '_can_staff_view_membership'
                   AND pronamespace = 'public'::regnamespace) AS no_public_overload,
       has_schema_privilege('authenticated', n.oid, 'USAGE') AS policy_usage,
       NOT has_schema_privilege('authenticated', n.oid, 'CREATE') AS no_client_create,
       NOT has_schema_privilege('anon', n.oid, 'USAGE,CREATE') AS anon_denied,
       NOT has_schema_privilege('service_role', n.oid, 'USAGE,CREATE') AS service_denied,
       NOT EXISTS (SELECT FROM aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner)))
                   WHERE grantee = 0) AS public_denied,
       (r.rolsuper OR r.rolbypassrls) AS nonrecursive_owner
FROM pg_namespace n JOIN pg_proc p ON p.pronamespace=n.oid
JOIN pg_roles r ON r.oid=p.proowner
WHERE p.oid='gymapra_p1_private._can_staff_view_membership(uuid)'::regprocedure;

-- 7. Expect zero matching exposure settings. No settings is NOT proof of API configuration.
WITH config AS (
  SELECT current_setting('pgrst.db_schemas', true) AS schemas
  UNION ALL
  SELECT split_part(setting, '=', 2)
  FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) setting
  WHERE s.setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname=current_database()))
    AND setting LIKE 'pgrst.db_schemas=%'
)
SELECT count(schemas)::int AS visible_settings,
       count(*) FILTER (WHERE 'gymapra_p1_private' = ANY(string_to_array(translate(schemas, ' "', ''), ',')))::int AS exposed_settings
FROM config;
