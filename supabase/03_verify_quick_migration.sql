-- Read-only structural verification after stages 01 and 02.
-- Does not test authenticated behavior or execute the RPC.
SELECT table_name,column_name,data_type,is_nullable,column_default
FROM information_schema.columns
WHERE table_schema='public' AND (
 (table_name='members' AND column_name IN ('joining_date','imported_at','migration_row_id')) OR
 (table_name='memberships' AND column_name IN ('agreed_fee','opening_paid_amount','opening_due_amount')))
ORDER BY table_name,column_name;

SELECT c.conrelid::regclass AS relation,c.conname,pg_get_constraintdef(c.oid) AS definition,c.convalidated
FROM pg_constraint c WHERE c.conname IN (
 'members_migration_metadata_check','memberships_agreed_fee_nonnegative','memberships_opening_paid_nonnegative',
 'memberships_opening_due_nonnegative','memberships_opening_amounts_consistent')
ORDER BY c.conname;

SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='uq_members_gym_migration_row';

SELECT p.oid::regprocedure AS rpc,p.prosecdef AS security_definer,p.proconfig AS configuration,
 has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='quick_import_members_v1';

SELECT 'members' AS relation,count(*) AS total_rows,count(*) FILTER (WHERE imported_at IS NOT NULL) AS imported_rows FROM public.members
UNION ALL SELECT 'memberships',count(*),count(*) FILTER (WHERE agreed_fee IS NOT NULL OR opening_paid_amount IS NOT NULL OR opening_due_amount IS NOT NULL) FROM public.memberships
UNION ALL SELECT 'payments',count(*),NULL::bigint FROM public.payments;
