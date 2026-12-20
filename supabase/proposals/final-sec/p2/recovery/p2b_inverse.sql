-- P2-B inverse only. Restore the ten original names. Retain all P1 objects.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog;
DO $p2b$
DECLARE
  restoring constant boolean := true;
  src constant text := CASE WHEN restoring THEN 'gymapra_p1_private' ELSE 'public' END;
  dst constant text := CASE WHEN restoring THEN 'public' ELSE 'gymapra_p1_private' END;
  names constant text[] := ARRAY[
    'can_manage_gym_user','can_view_member_avatar_v1','can_view_profile',
    'has_branch_access','has_branch_read_access','has_follow_up_role','has_gym_role',
    'is_gym_owner','is_gym_owner_or_partner','is_gym_staff'
  ];
  match_calls constant text := '\m' || src || '[.](' || array_to_string(names,'|') || ')\(';
  moved oid[] := '{}';
  callers oid[] := '{}';
  expected text[] := '{}';
  entry record;
  fn pg_proc%ROWTYPE;
  id oid;
  sig text;
  body text;
  original_acl aclitem[];
  policy_links jsonb;
BEGIN
  IF to_regprocedure('gymapra_p1_private._can_staff_view_membership(uuid)') IS NULL
    OR NOT has_schema_privilege('authenticated','gymapra_p1_private','USAGE')
    OR has_schema_privilege('authenticated','gymapra_p1_private','CREATE')
    OR has_schema_privilege('anon','gymapra_p1_private','USAGE,CREATE')
    OR has_schema_privilege('service_role','gymapra_p1_private','USAGE,CREATE')
    OR NOT (SELECT rolbypassrls OR rolsuper FROM pg_roles WHERE rolname=current_user)
    OR (SELECT nspowner FROM pg_namespace WHERE nspname='gymapra_p1_private') <> current_user::regrole
  THEN RAISE EXCEPTION 'P2-B unexpected P1 namespace or owner'; END IF;

  -- The deployment operator must independently confirm that PostgREST does not
-- expose this schema (external configuration is not always visible to SQL).
  IF EXISTS (
    SELECT FROM (
      SELECT current_setting('pgrst.db_schemas',true) AS schemas
      UNION ALL
      SELECT split_part(v,'=',2) FROM pg_db_role_setting r, LATERAL unnest(r.setconfig) v
      WHERE r.setdatabase IN (0,(SELECT oid FROM pg_database WHERE datname=current_database()))
        AND v LIKE 'pgrst.db_schemas=%'
    ) settings
    WHERE 'gymapra_p1_private' = ANY(string_to_array(translate(schemas,' "', ''),','))
  ) THEN RAISE EXCEPTION 'P2-B private schema listed for API exposure'; END IF;

  -- Explicit identity arguments and SHA-256 of CR-normalized prosrc before/after.
  -- Review drift instead of editing every routine found by a text search.
  FOR entry IN SELECT * FROM (VALUES
      ('public.assign_membership_v1(uuid,uuid,uuid,uuid,date,numeric,text,date,text,text)', false,
       '63d7494114f95775f911adc8dc8f72dcb675604fda985f882a1d21e215448b08', 'e9509847c943d7956f4b87fa56116eefe2617805fce5991c45fd6b4bf1cae2aa'),
      ('public.attach_expense_receipt_v1(uuid,uuid,text)', false,
       '7bcd607d69e71cab42ab1be71bad815f6041962a6e085466528c43453918dcb9', 'b612eaa0bc50bf8058bc1e6067f46a863fe9ed65d4b87c291cae8991c6bf28bd'),
      ('public.can_manage_gym_user(uuid,uuid,text)', true,
       'aba4d2866f2145b2f9a1def74355ad090423f46ae1ae0469206ba6ea2921fd2d', 'b35964dc1fabc62e79a2d313965716a1dcbd78bcf04ff6ff3143f440e920a0a0'),
      ('public.can_view_member_avatar_v1(uuid,uuid,text)', true,
       'd9e5b5b2c94a539e7bbd23e7b4ed4801bb6bb38041822e3f88461f4e020b1b6d', 'c25f10a7aea69c264acf21e55006bea1f36ce886f9417ec2dcc2ecf0e255b42c'),
      ('public.can_view_profile(uuid)', true,
       'd3e04f05379d344efd0e01126077d8f4fa8eef85103a2df17f0a5ae632c268e0', 'd3e04f05379d344efd0e01126077d8f4fa8eef85103a2df17f0a5ae632c268e0'),
      ('public.create_expense_v1(uuid,uuid,text,numeric,date,text,text,text,text)', false,
       'cb68fe5deb2e6376cb5bb5f3ed789a77f965e60213a214eeae333e65deb18d68', 'f47ee5544807db35aedcef838ec56f695c62991d00ede04ad6ec364395e3a0c0'),
      ('public.get_historical_financial_member_refs_v1(uuid,uuid[])', false,
       '165a99fc36125d9539c7c10799cef3f193a50dd9a14b5648b2f1253ed9fcb895', '8c2ceada31a1cb97e93b9576c9d327127d3a37ea0decde67fe5e60a5df49af14'),
      ('public.get_member_payments_for_staff_v1(uuid,uuid)', false,
       '39b4a4140be5a1a6141d2e7e89b718dd250ad1a442a4bc0d1da66a09a603856c', '4129931e71d7166e1f84aca855453d8bec55d0cfdea9b9fc9ae2991c5dba8b8c'),
      ('public.get_member_servicing_summary_v1(uuid,uuid)', false,
       'fdeed95e7e2933955384bb457039768a2e0f74cf6a4f21c9f18c7043440c05de', 'be937f0c5b6ea10b1ace815808250a7153f8d5cd126ad012a8a6f5c195abf7eb'),
      ('public.get_trainer_members_v1(uuid,uuid)', false,
       '8f4a0973743f664ca2cd8d113cd73092a41951c596240a8580fc14dcd8ac5fe4', '75d30686fa278756fbdfa83e7149eac3acf9e72a820510bbd1e398be10b50bf3'),
      ('public.get_trainer_membership_eligibility_v1(uuid,uuid,uuid)', false,
       'fb94b531a8cfb85a00095798aa7c80408b3c85241251f5cae58ae07edcee5bfb', '61cc6465c393188916114e311d53f612e7574b5eebb7ad8c8436cec1f349401e'),
      ('gymapra_p1_private._can_staff_view_membership(uuid)', false,
       '834bcd9672b846a3706f9c61a945e5edf425f8dd1ffb3cd6762871d3bdf4d30d', '6b7122d1de97a5692374f83bf00362fefb40980fbd8d5aba4c549aab510e4a26'),
      ('public.has_branch_access(uuid,uuid)', true,
       '1d81d139481a9c45a8b09a4c2c28d01ea2b94ae86fcacceab196906b2a8d2a79', '62ff09d97ea6c180b28c1851a01754122592886b4b8578242f3ce0660a7f151e'),
      ('public.has_branch_read_access(uuid,uuid)', true,
       'cafe347545a61ac124fb218fac05fba46bee35d60817fefe5f9149518e3e3a01', '957683b83ccd8155c2629509596847ee97ed260f121d5cf25907437515234423'),
      ('public.has_follow_up_role(uuid,text[])', true,
       '0764f763562e80cdea01e1946314f2c7d93ea3cb5b3de6fb077af4e5472b6001', '8f2017797c5d95d2c6c2645fcf85a9eb5f658305a812070e923c02837801310e'),
      ('public.has_gym_role(uuid,text[],uuid,boolean)', true,
       '16e9abc59e933e9d823bab4d03b856f6c91f18bd229fa089fff83e8cd9574e57', 'ee65a22012042b7d935b40fa2baa1728276b502cfa0f4c4d166522bdc1ed2b80'),
      ('public.is_gym_owner(uuid,uuid)', true,
       'e5affb9750d2f967e597c81489cce54dfbb0de8f2aafe9d3c5fcd5935d162263', 'e5affb9750d2f967e597c81489cce54dfbb0de8f2aafe9d3c5fcd5935d162263'),
      ('public.is_gym_owner_or_partner(uuid)', true,
       '38d64541e6fb0155e26079d8ca922a8d003677ffc06833a1dce55ef0d4b07ee1', 'd5ec9ea36d4bd9c4b6cf7bbc2b9d61422c21a35bf3a63b89780ff840143da788'),
      ('public.is_gym_staff(uuid,uuid)', true,
       'e0e92eac7e57c5d0abab09d9cebb17bf34bdf70b707e862ebbf61c1513de1059', '6eb91f3af03b56ed3de59f4313bfc9c3a36d3bd0b39f71368b897c9f12b85bb8'),
      ('public.manage_membership_v1(uuid,uuid,text)', false,
       '9526bad35a0915ad99517f8ba721184c08ba60e86294d18b1952aa44806a4c0c', '237f9262863e22469939e7bb58fadc9d8f0a6a24202456b3f4772517994f5ac9'),
      ('public.prevent_duplicate_invite_v1()', false,
       '44a7df21cb42804dc9c26defd8c36773f845474c5e98b959fe7ce1a28d5ca166', '0374327bfecd017cc9ec3ed5cf57804a81288c319849e73e90b58c799e9744ab'),
      ('public.quick_enroll_member_v1(uuid,uuid,text,text,text,text,date,uuid,date,numeric,numeric,text,text,boolean,text)', false,
       '8c69aaeba6751329d49837269de2d0a7dc02e7d714ec1ec568e5b336243bfc43', 'b1761e821c75c68026737959c52b31a31a651ea37bd8b942c59568ced3f22b12'),
      ('public.quick_import_members_v1(uuid,uuid,jsonb)', false,
       '0e3f9ed9a701b746af250cf4aff68dff8a8b7146d0c33fb299259789e9b5b96d', 'fc5f316924ae097e4149ef4380d62712e1aa67e73c6c6c645ceae5022155d701'),
      ('public.record_follow_up_activity_v1(uuid,uuid,uuid,text,text,text,uuid,text,date,date,numeric,text)', false,
       '34a4303ca3619c772bff99c2a7210bac333171b036a21baf46bc15742a4a90e8', '528217852b7cfa5b2f31a83808d5a20e7bd520a1fa9de176804dad2b7c4802bf'),
      ('public.record_payment_v1(uuid,uuid,uuid,uuid,numeric,text,text,date,text,text)', false,
       '06100eaf307f89dde86cf20db2f1b76a47e2fd6b6db8a82d513a69db6535510a', 'dd55ffc5318b6023e0ccddaaaba4e6992fd64268e38b57fdadd43b44affa3a6e'),
      ('public.renew_membership_v1(uuid,uuid,uuid,uuid,date,numeric,numeric,text,date,text,text)', false,
       '34435e2d3f88efcb0e86cfe503e60776d465578920cb9470f5f5f377771ad0a2', '9328a9d9bb93b25b318d65a3cdc3bc0e6582d506be33089f615b92c635cdb525'),
      ('public.rotate_staff_invitation_v1(uuid,uuid,text)', false,
       '03b6e4faa3225bb48421b8bf5da7bad8a6e0e6d37f6276629762bb7f4769f028', '3a432243df40934b1418e0b1b761445381081be9efb745ee83e7ba314ee6becd'),
      ('public.set_gym_logo_v1(uuid,text,text)', false,
       '8c38190b5e0caf08a8edfd2932e5ffce24932ceecd45e6f2cc07bd8495196453', '9411c7420b282c65220f40e2e620d15f89a4a4b5c29605f1f81d7adc6aac0446'),
      ('public.set_member_avatar_v1(uuid,uuid,text,text)', false,
       'b6c3791b4c4641f9704366ccc50a199e0fc221cff41f1e8a1a8c24ee6b3d45bb', '6f98e918503b9b551df08dd4fd954ddc6389275eec7886d4ab1b28fc7132c3bf'),
      ('public.update_expense_v1(uuid,uuid,uuid,text,numeric,date,text,text,text)', false,
       'bb6ce717a56188dccdd19f8108f8940d815ebb7d34b0a0ff82daf4a268af2254', '3ce10425b28f7b5639c12b9f8ab286c868c76e94a1a99199e507bc45521f6f20'),
      ('public.update_membership_v1(uuid,uuid,text,date,date,uuid,text)', false,
       'd90468d2e70ab4790ce450429422612b42c06fe01e3353455475eb7788a2d91e', '23f18cb9fb0f4fad2215300e19c22d96d3b5f8cdd12749c9267fb3d8c4862f23'),
      ('public.update_staff_access_v1(uuid,uuid,text,uuid[])', false,
       'b407ff2c70ea617f64941a4346a6e29cc283e4bb8969ee9d047302c87ce70ea5', '924a0a25127e95ee33173c763d9950df4a6986e59f1ce5b974d7436a1c6bb5a8'),
      ('public.validate_offer_tenant_integrity()', false,
       'db54c9be22e0d83f8e908cc4504c2d151e20a67536244069df4c08d5fc2dc20a', '6863e86bb3e381c02cae450442886b9dd9a5ca5310620c517ec7eee63d10d676'),
      ('public.verify_or_reject_payment_v1(uuid,uuid,text,text)', false,
       '47de61c099c2ae27e15e84dd3416a490a9495dcddd8f6a73e398b22116ddb979', '3a3f509a75867de5f355484536eda692e72e178012a388522d085ea268f19af3'),
      ('public.void_expense_v1(uuid,uuid,text)', false,
       'fc47ae118315f32c9662fcd045868b75003c6957ab397783e8f7e9ab9ee17d7b', 'dd6efbfc65e257f854bfa2bca1da492cdd766ef1f8aa5ec171febbb756ebe3ed')
    ) AS approved(signature, relocate, prior_sha, next_sha)
  LOOP
    sig := CASE WHEN entry.relocate THEN replace(entry.signature,'public.',src||'.')
                ELSE entry.signature END;
    SELECT * INTO fn FROM pg_proc WHERE oid=to_regprocedure(sig);
    IF NOT FOUND OR fn.proowner <> current_user::regrole
       OR fn.prosecdef IS DISTINCT FROM (fn.proname <> 'validate_offer_tenant_integrity')
       OR NOT coalesce(fn.proconfig @> ARRAY['search_path=""'],false)
       OR encode(sha256(convert_to(replace(fn.prosrc,chr(13),''),'UTF8')),'hex')
          <> (CASE WHEN restoring THEN entry.next_sha ELSE entry.prior_sha END)
    THEN RAISE EXCEPTION 'P2-B signature, owner, config or body drift on %',sig; END IF;

    IF entry.relocate THEN
      IF NOT (fn.proname=ANY(names))
         OR has_function_privilege('public',fn.oid,'EXECUTE')
         OR has_function_privilege('anon',fn.oid,'EXECUTE')
         OR NOT has_function_privilege('authenticated',fn.oid,'EXECUTE')
         OR NOT has_function_privilege('service_role',fn.oid,'EXECUTE')
         OR NOT EXISTS (SELECT FROM pg_depend WHERE refclassid='pg_proc'::regclass
                        AND refobjid=fn.oid AND classid='pg_policy'::regclass)
      THEN RAISE EXCEPTION 'P2-B unexpected ACL or missing policy on %',sig; END IF;
      moved := array_append(moved,fn.oid);
    END IF;
    callers := array_append(callers,fn.oid);
    expected := array_append(expected,CASE WHEN restoring THEN entry.prior_sha ELSE entry.next_sha END);
  END LOOP;

  IF cardinality(moved) <> 10 OR cardinality(callers) <> 35 OR EXISTS (
    SELECT FROM pg_proc p
    WHERE p.pronamespace IN ('public'::regnamespace,'gymapra_p1_private'::regnamespace)
      AND ((p.proname=ANY(names) AND p.oid<>ALL(moved))
        OR (p.prosrc ~* match_calls AND p.oid<>ALL(callers)))
  ) THEN RAISE EXCEPTION 'P2-B unexpected overload or dependent routine'; END IF;

  -- ALTER preserves the regprocedure OID used by each existing policy, including Storage.
  SELECT jsonb_agg(ARRAY[objid,refobjid] ORDER BY objid,refobjid) INTO policy_links
    FROM pg_depend WHERE classid='pg_policy'::regclass AND refclassid='pg_proc'::regclass
      AND refobjid=ANY(moved);
  FOREACH id IN ARRAY moved LOOP
    EXECUTE format('ALTER FUNCTION %s SET SCHEMA %I',id::regprocedure,dst);
  END LOOP;

  -- Stored SQL and PL/pgSQL sources still contain qualified names. Only rewrite
  -- the exact approved bodies, after moving all predicates, leaving the header intact.
  FOR i IN 1..cardinality(callers) LOOP
    SELECT * INTO STRICT fn FROM pg_proc WHERE oid=callers[i];
    original_acl := fn.proacl;
    body := regexp_replace(fn.prosrc,match_calls,dst||'.\1(','g');
    IF encode(sha256(convert_to(replace(body,chr(13),''),'UTF8')),'hex') <> expected[i]
    THEN RAISE EXCEPTION 'P2-B unexpected rewrite for %',fn.proname; END IF;
    IF body <> fn.prosrc THEN
      EXECUTE replace(pg_get_functiondef(fn.oid),fn.prosrc,body);
    END IF;
    IF NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=callers[i] AND p.prosrc=body
      AND p.proacl IS NOT DISTINCT FROM original_acl AND p.proowner=fn.proowner
      AND p.prosecdef=fn.prosecdef AND p.proconfig=fn.proconfig)
    THEN RAISE EXCEPTION 'P2-B unexpected function metadata change for %', fn.proname; END IF;
  END LOOP;

  IF EXISTS (SELECT FROM pg_proc WHERE oid=ANY(moved) AND pronamespace<>dst::regnamespace)
    OR EXISTS (SELECT FROM pg_proc WHERE oid=ANY(callers) AND prosrc ~* match_calls)
    OR policy_links IS DISTINCT FROM (
      SELECT jsonb_agg(ARRAY[objid,refobjid] ORDER BY objid,refobjid)
      FROM pg_depend WHERE classid='pg_policy'::regclass AND refclassid='pg_proc'::regclass
        AND refobjid=ANY(moved))
  THEN RAISE EXCEPTION 'P2-B failed dependency preservation'; END IF;
END $p2b$;
COMMIT;
