-- Confirm the target project independently before connecting. A database name
-- or a read-only transaction alone does not identify a Supabase project.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog;
SELECT current_database(), current_user, current_setting('server_version_num') AS server_version,
       current_setting('transaction_read_only') AS read_only, current_setting('pgrst.db_schemas', true) AS exposed_schemas,
       to_regclass('supabase_migrations.schema_migrations') AS history;
-- If history exists, run separately in a read-only session.
-- SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;

SELECT n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) AS owner, c.relacl,
       (SELECT jsonb_agg(jsonb_build_array(a.attname, format_type(a.atttypid,a.atttypmod),
          a.attnotnull, a.attacl, encode(sha256(convert_to(pg_get_expr(d.adbin,d.adrelid),'UTF8')),'hex')) ORDER BY a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p') ORDER BY 1,2;

SELECT p.oid::regprocedure::text AS signature, pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef, p.provolatile, p.proacl,
       has_function_privilege('anon',p.oid,'execute') AS anon_exec,
       has_function_privilege('authenticated',p.oid,'execute') AS auth_exec,
       has_function_privilege('service_role',p.oid,'execute') AS service_exec,
       encode(sha256(convert_to(replace(pg_get_functiondef(p.oid),chr(13),''),'UTF8')),'hex') AS definition_sha256
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname IN ('public','gymapra_p1_private') AND p.prokind='f'
  AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid='pg_proc'::regclass
                  AND d.objid=p.oid AND d.deptype='e') ORDER BY 1;

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname IN ('public','storage','auth') ORDER BY 1,2,3;
SELECT conrelid::regclass::text AS relation, conname, convalidated, pg_get_constraintdef(oid)
FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2;
SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public'
AND indexdef LIKE 'CREATE UNIQUE%' ORDER BY 1,2;
SELECT t.tgrelid::regclass::text AS relation,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid)
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname IN ('public','storage','auth') ORDER BY 1,2;
SELECT enumtypid::regtype::text,enumlabel FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
WHERE t.typnamespace='public'::regnamespace ORDER BY 1,enumsortorder;
SELECT nspname,nspacl FROM pg_namespace WHERE nspname IN ('public','gymapra_p1_private');
SELECT id,public,file_size_limit,allowed_mime_types FROM storage.buckets ORDER BY id;
COMMIT;
