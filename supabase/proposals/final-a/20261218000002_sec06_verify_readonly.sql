-- FINAL-A postflight. SELECT only. Expect all true.
SELECT
  (SELECT relrowsecurity FROM pg_class WHERE oid='public.offers'::regclass) AS offers_rls,
  (SELECT count(*)=3 AND bool_and(cmd IN ('INSERT','UPDATE','SELECT'))
    FROM pg_policies WHERE schemaname='public' AND tablename='offers') AS offer_policies,
  NOT has_table_privilege('anon','public.offers','SELECT,INSERT,UPDATE,DELETE') AND
  NOT has_any_column_privilege('anon','public.offers','INSERT,UPDATE,SELECT') AS anonymous_denied,
  has_column_privilege('authenticated','public.offers','title','INSERT') AND
  has_column_privilege('authenticated','public.offers','is_active','UPDATE') AND
  NOT has_column_privilege('authenticated','public.offers','gym_id','UPDATE') AND
  NOT has_column_privilege('authenticated','public.offers','created_by','INSERT') AND
  NOT has_table_privilege('authenticated','public.offers','DELETE,TRUNCATE') AS restricted_writes,
  EXISTS (SELECT FROM pg_trigger WHERE tgrelid='public.offers'::regclass
    AND tgname='offers_integrity' AND tgenabled='O') AS offer_guard,
  (SELECT count(*)=3 FROM information_schema.columns WHERE table_schema='public'
    AND ((table_name='attendance' AND column_name IN ('is_override','override_reason'))
      OR (table_name='memberships' AND column_name='cancellation_reason'))) AS reason_columns,
  (SELECT count(*)=4 AND bool_and(NOT public) FROM storage.buckets
    WHERE id IN ('member-avatars','profile-avatars','gym-assets','expense-receipts')) AS private_buckets;

-- Expect four rows with secure path, definer, authenticated execution, and no anonymous execution.
SELECT p.oid::regprocedure AS signature,p.prosecdef,p.proconfig,
  has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated,
  has_function_privilege('anon',p.oid,'EXECUTE') AS anonymous,
  md5(pg_get_functiondef(p.oid)) AS definition_md5
FROM pg_proc p WHERE p.oid IN (
  'public.quick_manual_checkin_v1(uuid,uuid,uuid,boolean)'::regprocedure,
  'public.quick_manual_checkin_v1(uuid,uuid,uuid,boolean,text)'::regprocedure,
  'public.manage_membership_v1(uuid,uuid,text)'::regprocedure,
  'public.manage_membership_v1(uuid,uuid,text,text)'::regprocedure
) ORDER BY 1;

-- Expect zero integrity violations. Historical NULL override flags are unknown.
SELECT
  (SELECT count(*) FROM public.attendance WHERE is_override IS TRUE
    AND (override_reason IS NULL OR override_reason !~ '[^[:space:]]')) AS missing_reasons,
  (SELECT count(*) FROM public.memberships WHERE cancellation_reason IS NOT NULL
    AND status IS DISTINCT FROM 'cancelled') AS invalid_cancellations,
  (SELECT count(*) FROM public.offers o WHERE NOT o.removed AND (
    EXISTS (SELECT FROM unnest(o.applicable_branch_ids) a(id)
      WHERE NOT EXISTS (SELECT FROM public.branches b WHERE b.id=a.id AND b.gym_id=o.gym_id))
    OR EXISTS (SELECT FROM unnest(o.applicable_plan_ids) a(id)
      WHERE NOT EXISTS (SELECT FROM public.membership_plans p JOIN public.branches b ON b.id=p.branch_id
        WHERE p.id=a.id AND b.gym_id=o.gym_id
        AND (cardinality(o.applicable_branch_ids)=0 OR b.id=ANY(o.applicable_branch_ids))))
  )) AS invalid_scopes;
