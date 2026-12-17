-- ============================================================================
-- GymApra V2 — SEC-03/04-R1 Read-Only Database Verification Queries
-- Run manually after applying 20261216000008 + 20261216000009.
-- ============================================================================

-- 1. Confirm memberships.is_imported column, default, and provenance reconciliation counts
SELECT
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'memberships'
  AND column_name = 'is_imported';

SELECT
  is_imported,
  count(*) AS row_count
FROM public.memberships
GROUP BY is_imported
ORDER BY is_imported;

-- No historical rows should be marked live, or fingerprinted assignments
-- marked historical. Both counts must be zero following 000009.
SELECT
  count(*) FILTER (WHERE NOT ms.is_imported AND (
    ms.opening_paid_amount IS NOT NULL OR ms.opening_due_amount IS NOT NULL
    OR (m.imported_at IS NOT NULL AND ms.request_fingerprint IS NULL)
  )) AS unresolved_contracts,
  count(*) FILTER (WHERE ms.is_imported AND (
    ms.request_fingerprint IS NOT NULL OR ms.idempotency_key IS NOT NULL
  )) AS conflicting_contracts
FROM public.memberships ms JOIN public.members m ON m.id = ms.member_id;

-- 2. Confirm R1 functions security attributes & search_path
SELECT
  p.proname,
  pg_get_function_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    '_enforce_operational_integrity',
    '_compute_membership_due_locked',
    'renew_membership_v1',
    'record_payment_v1',
    'verify_or_reject_payment_v1',
    'assign_membership_v1',
    'update_membership_v1',
    'manage_membership_v1',
    'quick_enroll_member_v1',
    'quick_import_members_v1',
    'accept_invitation',
    'accept_staff_invitation_v2',
    'accept_member_claim_v2'
  )
ORDER BY p.proname;

-- 3. Confirm routine privileges (PUBLIC/anon zero execute; internal helpers & accept_member_claim_v2 revoked)
SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name IN (
    '_enforce_operational_integrity',
    '_compute_membership_due_locked',
    'renew_membership_v1',
    'record_payment_v1',
    'verify_or_reject_payment_v1',
    'update_membership_v1',
    'quick_import_members_v1',
    'quick_enroll_member_v1',
    'accept_invitation',
    'accept_staff_invitation_v2',
    'accept_member_claim_v2',
    'get_member_payments_for_staff_v1',
    'get_trainer_members_v1',
    'get_trainer_membership_eligibility_v1'
  )
ORDER BY routine_name, grantee;

-- 4. Confirm protected tables allow SELECT-only (no INSERT/UPDATE/DELETE) for authenticated
SELECT table_name, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND grantee = 'authenticated'
  AND table_name IN ('accounts', 'attendance', 'expenses', 'memberships', 'payments')
ORDER BY table_name, privilege_type;

-- 5. Confirm ZERO table privileges for anon
SELECT table_name, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND grantee = 'anon'
ORDER BY table_name;

-- 6. Confirm existing memberships_status_check and members_status_check remain intact
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid IN ('public.memberships'::regclass, 'public.members'::regclass)
  AND conname IN ('memberships_status_check', 'members_status_check')
ORDER BY conname;
