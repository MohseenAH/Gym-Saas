-- P2-A. Expect 6, 8 and 5 rows respectively, all ok. PostgreSQL 17+.
WITH expected(signature, browser, signed_in, service) AS (
  VALUES ('public.create_owner_account(text,text,text)',false,false,true),
         ('public.create_owner_account_v2(text,text,text)',false,false,true),
         ('public.onboard_workspace_v1(text,text,text,text,text)',false,true,false),
         ('public.verify_invitation_token(text)',true,true,true),
         ('public.verify_invitation_token_v2(text)',true,true,true),
         ('public.claim_storage_object_for_deletion_v1(text,text,uuid,text,uuid,text,uuid)',false,false,true)
)
SELECT e.signature, coalesce(p.prosecdef AND p.proconfig @> ARRAY['search_path=""']
       AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
       AND has_function_privilege('anon', p.oid, 'EXECUTE') = e.browser
       AND has_function_privilege('authenticated', p.oid, 'EXECUTE') = e.signed_in
       AND has_function_privilege('service_role', p.oid, 'EXECUTE') = e.service, false) AS ok
FROM expected e LEFT JOIN pg_proc p ON p.oid = to_regprocedure(e.signature)
ORDER BY 1;

SELECT privilege, has_table_privilege('service_role', 'public.storage_orphans', privilege)
       = (privilege IN ('SELECT','INSERT','UPDATE','DELETE')) AS ok
FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) privilege;

SELECT target, coalesce(c.relrowsecurity
       AND NOT EXISTS (SELECT FROM pg_policy WHERE polrelid = c.oid)
       AND NOT EXISTS (SELECT FROM (VALUES ('anon'),('authenticated')) roles(who)
         WHERE has_table_privilege(who,c.oid,'SELECT,INSERT,UPDATE,DELETE,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN')
            OR has_any_column_privilege(who,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')),false) AS ok
FROM unnest(ARRAY['account_limits','plan_limits','pilot_grants','subscription_events','storage_orphans']) target
LEFT JOIN pg_class c ON c.relnamespace='public'::regnamespace AND c.relname=target;
