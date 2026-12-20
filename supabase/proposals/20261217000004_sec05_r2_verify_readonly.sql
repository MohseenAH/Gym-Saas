-- ============================================================================
-- GymApra V2 — SEC-05-R2 Read-Only Verification Queries
-- Run manually after applying 20261217000003_sec05_r2_trainer_avatar_access.sql.
-- ============================================================================

-- 1. Verify can_view_member_avatar_v1 exists and is SECURITY DEFINER
SELECT
  p.proname,
  p.prosecdef AS security_definer,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'can_view_member_avatar_v1';

-- 2. Verify sec05_member_avatars_select uses can_view_member_avatar_v1 and remains SELECT-only
SELECT policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
  AND policyname = 'sec05_member_avatars_select';
