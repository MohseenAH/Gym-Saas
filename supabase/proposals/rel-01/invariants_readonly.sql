-- Run in a fresh read-only-capable session with visibility of all five tables.
-- row_security=off raises an error if a policy would filter the inventory.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL row_security = off;
SET LOCAL statement_timeout = '30s';
WITH starter AS (
  SELECT g.id, a.owner_id FROM public.gyms g JOIN public.accounts a ON a.id=g.account_id
  WHERE a.subscription_tier='starter'
), owner_checks AS (
  SELECT s.id, s.owner_id IS NULL OR EXISTS (
    SELECT FROM public.gym_users u WHERE u.gym_id=s.id AND u.role='owner'
    AND u.status='active' AND u.user_id IS DISTINCT FROM s.owner_id
  ) AS invalid FROM starter s
)
SELECT 'gym account' AS check_name, count(*) AS examined,
       count(*) FILTER (WHERE a.id IS NULL) AS violations
FROM public.gyms g LEFT JOIN public.accounts a ON a.id=g.account_id
UNION ALL SELECT 'branch gym', count(*), count(*) FILTER (WHERE g.id IS NULL)
FROM public.branches b LEFT JOIN public.gyms g ON g.id=b.gym_id
UNION ALL SELECT 'accepted invitation timestamp', count(*), count(*) FILTER (WHERE accepted_at IS NULL)
FROM public.invitations WHERE status='accepted'
UNION ALL SELECT 'single effective Starter owner', count(*), count(*) FILTER (WHERE invalid) FROM owner_checks
UNION ALL SELECT 'attendance member/day', coalesce(sum(n),0)::bigint, count(*) FILTER (WHERE n>1)
FROM (SELECT count(*) AS n FROM public.attendance GROUP BY member_id,check_in_date) days;
COMMIT;
