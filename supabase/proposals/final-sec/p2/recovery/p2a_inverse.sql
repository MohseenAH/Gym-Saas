-- P2-A approved recovery only, restores prior grants.
-- No preview change. External consumers of both invitation names are unconfirmed.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog;

DO $p2a$
DECLARE
  f regprocedure;
  priv text;
  prior boolean := false;
  queue regclass := 'public.storage_orphans'::regclass;
BEGIN
  IF current_setting('server_version_num')::int < 170000
     OR to_regprocedure('gymapra_p1_private._can_staff_view_membership(uuid)') IS NULL
     OR NOT has_function_privilege('authenticated','public.onboard_workspace_v1(text,text,text,text,text)','EXECUTE')
     OR NOT (SELECT p.prosecdef AND has_function_privilege(p.proowner,
            'public.create_owner_account_v2(text,text,text)','EXECUTE')
            FROM pg_proc p WHERE oid='public.onboard_workspace_v1(text,text,text,text,text)'::regprocedure)
     OR NOT (SELECT p.prosecdef AND has_function_privilege(p.proowner,
            'public.create_owner_account(text,text,text)','EXECUTE')
            FROM pg_proc p WHERE oid='public.create_owner_account_v2(text,text,text)'::regprocedure)
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace
         AND proname IN ('create_owner_account','create_owner_account_v2')) <> 2 THEN
    RAISE EXCEPTION 'P2-A provisioning baseline mismatch';
  END IF;

  FOREACH f IN ARRAY ARRAY['public.create_owner_account(text,text,text)'::regprocedure,
                           'public.create_owner_account_v2(text,text,text)'::regprocedure] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('public', f, 'EXECUTE')
       OR has_function_privilege('authenticated', f, 'EXECUTE') <> prior
       OR NOT has_function_privilege('service_role', f, 'EXECUTE')
       OR (SELECT proowner <> current_user::regrole OR NOT prosecdef FROM pg_proc WHERE oid=f)
       OR (EXISTS (SELECT FROM pg_proc p, LATERAL aclexplode(p.proacl) a
                   WHERE p.oid=f AND a.grantee='authenticated'::regrole
                   AND a.grantor=p.proowner AND NOT a.is_grantable)) <> prior THEN
      RAISE EXCEPTION 'P2-A unexpected constructor grants for %', f;
    END IF;
  END LOOP;

  FOREACH priv IN ARRAY ARRAY['TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
    IF has_table_privilege('service_role', queue, priv) <> prior
       OR (EXISTS (SELECT FROM pg_class c, LATERAL aclexplode(c.relacl) a
                   WHERE c.oid=queue AND c.relowner=current_user::regrole
                   AND a.grantee='service_role'::regrole AND a.grantor=c.relowner
                   AND a.privilege_type=priv AND NOT a.is_grantable)) <> prior THEN
      RAISE EXCEPTION 'P2-A unexpected queue grant %', priv;
    END IF;
  END LOOP;

  GRANT EXECUTE ON FUNCTION public.create_owner_account(text,text,text),
    public.create_owner_account_v2(text,text,text) TO authenticated;
  GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON public.storage_orphans TO service_role;

  IF has_function_privilege('authenticated','public.create_owner_account(text,text,text)','EXECUTE') = prior
     OR has_function_privilege('authenticated','public.create_owner_account_v2(text,text,text)','EXECUTE') = prior
     OR has_any_column_privilege('service_role',queue,'REFERENCES') = prior
     OR EXISTS (SELECT FROM unnest(ARRAY['TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) v
                WHERE has_table_privilege('service_role',queue,v) = prior)
     OR EXISTS (SELECT FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) v
                WHERE NOT has_table_privilege('service_role',queue,v)) THEN
    RAISE EXCEPTION 'P2-A effective rights mismatch, including inherited privileges';
  END IF;
END $p2a$;
COMMIT;
