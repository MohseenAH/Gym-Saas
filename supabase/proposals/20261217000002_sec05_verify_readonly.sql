-- ============================================================================
-- GymApra V2 — SEC-05 (R1) Read-Only Database Verification Queries
-- Run manually in staging/production after applying
-- 20261217000001_sec05_secure_storage_architecture.sql.
-- ============================================================================

-- 1. Verify four private storage buckets and limits
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id IN ('gym-assets', 'member-avatars', 'expense-receipts', 'profile-avatars')
ORDER BY id;

-- 2. Verify gyms.logo_url and storage_orphans table exist
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE (table_schema = 'public' AND table_name = 'gyms' AND column_name = 'logo_url')
   OR (table_schema = 'public' AND table_name = 'storage_orphans')
ORDER BY table_name, ordinal_position;

-- 3. Verify storage_orphans RLS enabled + zero effective anon/authenticated privileges
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced,
  has_table_privilege('anon', 'public.storage_orphans', 'SELECT') AS anon_select,
  has_table_privilege('authenticated', 'public.storage_orphans', 'SELECT') AS auth_select,
  has_table_privilege('authenticated', 'public.storage_orphans', 'INSERT') AS auth_insert,
  has_table_privilege('authenticated', 'public.storage_orphans', 'UPDATE') AS auth_update,
  has_table_privilege('authenticated', 'public.storage_orphans', 'DELETE') AS auth_delete
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'storage_orphans';

-- 4. Verify effective INSERT/UPDATE column privileges for authenticated
SELECT
  'gyms.logo_url' AS target,
  has_column_privilege('authenticated', 'public.gyms', 'logo_url', 'UPDATE') AS auth_update,
  has_column_privilege('authenticated', 'public.gyms', 'name', 'UPDATE') AS non_attachment_update
UNION ALL
SELECT
  'members.avatar_url',
  has_column_privilege('authenticated', 'public.members', 'avatar_url', 'UPDATE'),
  has_column_privilege('authenticated', 'public.members', 'full_name', 'UPDATE')
UNION ALL
SELECT
  'members.avatar_url (INSERT)',
  has_column_privilege('authenticated', 'public.members', 'avatar_url', 'INSERT'),
  has_column_privilege('authenticated', 'public.members', 'full_name', 'INSERT')
UNION ALL
SELECT
  'profiles.avatar_url',
  has_column_privilege('authenticated', 'public.profiles', 'avatar_url', 'UPDATE'),
  has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE')
UNION ALL
SELECT
  'profiles.avatar_url (INSERT)',
  has_column_privilege('authenticated', 'public.profiles', 'avatar_url', 'INSERT'),
  has_column_privilege('authenticated', 'public.profiles', 'full_name', 'INSERT');

-- 5. Verify storage path integrity triggers exist on all 4 tables
SELECT event_object_table, trigger_name, event_manipulation, action_timing
FROM information_schema.triggers
WHERE event_object_schema = 'public'
  AND trigger_name LIKE 'trg_sec05_%'
ORDER BY event_object_table, event_manipulation;

-- 6. Verify effective RPC execution privileges for anon and authenticated
SELECT
  p.proname AS function_name,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'set_gym_logo_v1',
    'set_member_avatar_v1',
    'set_profile_avatar_v1',
    'attach_expense_receipt_v1',
    'claim_storage_object_for_deletion_v1',
    '_enforce_storage_path_integrity'
  )
ORDER BY p.proname;

-- 7. Verify ALL storage.objects policies regardless of name (must be SELECT-only for authenticated)
SELECT policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
ORDER BY policyname;
