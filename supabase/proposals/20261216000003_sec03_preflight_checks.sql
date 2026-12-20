-- ============================================================================
-- GymApra V2 — SEC-03.1 Preflight Compatibility & Data-Hygiene Checks (READ-ONLY)
-- Run BEFORE applying SEC-03A, SEC-03B, SEC-03C.
-- Expected result for every anomaly query: 0 rows.
-- ============================================================================

-- 1. Accounts missing owner_id
SELECT id, subscription_tier, created_at
FROM public.accounts
WHERE owner_id IS NULL;

-- 2. Gyms missing account_id or pointing to missing account
SELECT g.id, g.name, g.account_id
FROM public.gyms g
LEFT JOIN public.accounts a ON a.id = g.account_id
WHERE a.id IS NULL;

-- 3. Active non-owner/non-partner staff with zero active branch assignments
SELECT gu.id AS gym_user_id, gu.gym_id, gu.user_id, gu.role, gu.status
FROM public.gym_users gu
WHERE gu.status = 'active'
  AND gu.role IN ('manager', 'staff', 'trainer')
  AND NOT EXISTS (
    SELECT 1
    FROM public.user_branch_access uba
    JOIN public.branches b ON b.id = uba.branch_id
    WHERE uba.gym_user_id = gu.id
      AND b.gym_id = gu.gym_id
      AND b.is_active IS TRUE
  );

-- 4. Cross-gym branch assignments in user_branch_access (must be 0)
SELECT uba.id, uba.gym_user_id, gu.gym_id AS user_gym_id, uba.branch_id, b.gym_id AS branch_gym_id
FROM public.user_branch_access uba
JOIN public.gym_users gu ON gu.id = uba.gym_user_id
JOIN public.branches b ON b.id = uba.branch_id
WHERE gu.gym_id <> b.gym_id;

-- 5. Pending invitations with missing/empty email, invalid type, or unsupported role
SELECT id, gym_id, type, role, email, invited_by, status, expires_at
FROM public.invitations
WHERE status = 'pending'
  AND (
    role NOT IN ('partner', 'manager', 'staff', 'trainer', 'member')
    OR role = 'owner'
    OR (type = 'staff' AND (email IS NULL OR btrim(email) = ''))
  );

-- 6. Cross-gym or null gym_id/branch_id inconsistencies on operational tables
SELECT 'members' AS table_name, count(*) AS mismatch_count
FROM public.members m
JOIN public.branches b ON b.id = m.branch_id
WHERE m.gym_id IS DISTINCT FROM b.gym_id
UNION ALL
SELECT 'memberships', count(*)
FROM public.memberships ms
JOIN public.members m ON m.id = ms.member_id
WHERE ms.gym_id IS DISTINCT FROM m.gym_id
   OR ms.branch_id IS DISTINCT FROM m.branch_id
UNION ALL
SELECT 'payments', count(*)
FROM public.payments p
JOIN public.branches b ON b.id = p.branch_id
WHERE p.gym_id IS DISTINCT FROM b.gym_id
UNION ALL
SELECT 'expenses', count(*)
FROM public.expenses e
JOIN public.branches b ON b.id = e.branch_id
WHERE e.gym_id IS DISTINCT FROM b.gym_id
UNION ALL
SELECT 'attendance', count(*)
FROM public.attendance a
JOIN public.branches b ON b.id = a.branch_id
WHERE a.gym_id IS DISTINCT FROM b.gym_id;

-- 7. Live notices policy names verification
SELECT policyname, cmd, permissive, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'notices'
ORDER BY policyname;

-- 8. Live follow_up_scripts policies check
SELECT policyname, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = 'follow_up_scripts'
ORDER BY policyname;
