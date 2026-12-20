-- P2-B read-only postflight. Expect 35, 10, 1, 1 rows, all ok.
-- API exposure must additionally be verified at the externally configured gateway.
WITH approved(signature, expected_sha) AS (VALUES
  ('public.assign_membership_v1(uuid,uuid,uuid,uuid,date,numeric,text,date,text,text)', 'e9509847c943d7956f4b87fa56116eefe2617805fce5991c45fd6b4bf1cae2aa'),
  ('public.attach_expense_receipt_v1(uuid,uuid,text)', 'b612eaa0bc50bf8058bc1e6067f46a863fe9ed65d4b87c291cae8991c6bf28bd'),
  ('gymapra_p1_private.can_manage_gym_user(uuid,uuid,text)', 'b35964dc1fabc62e79a2d313965716a1dcbd78bcf04ff6ff3143f440e920a0a0'),
  ('gymapra_p1_private.can_view_member_avatar_v1(uuid,uuid,text)', 'c25f10a7aea69c264acf21e55006bea1f36ce886f9417ec2dcc2ecf0e255b42c'),
  ('gymapra_p1_private.can_view_profile(uuid)', 'd3e04f05379d344efd0e01126077d8f4fa8eef85103a2df17f0a5ae632c268e0'),
  ('public.create_expense_v1(uuid,uuid,text,numeric,date,text,text,text,text)', 'f47ee5544807db35aedcef838ec56f695c62991d00ede04ad6ec364395e3a0c0'),
  ('public.get_historical_financial_member_refs_v1(uuid,uuid[])', '8c2ceada31a1cb97e93b9576c9d327127d3a37ea0decde67fe5e60a5df49af14'),
  ('public.get_member_payments_for_staff_v1(uuid,uuid)', '4129931e71d7166e1f84aca855453d8bec55d0cfdea9b9fc9ae2991c5dba8b8c'),
  ('public.get_member_servicing_summary_v1(uuid,uuid)', 'be937f0c5b6ea10b1ace815808250a7153f8d5cd126ad012a8a6f5c195abf7eb'),
  ('public.get_trainer_members_v1(uuid,uuid)', '75d30686fa278756fbdfa83e7149eac3acf9e72a820510bbd1e398be10b50bf3'),
  ('public.get_trainer_membership_eligibility_v1(uuid,uuid,uuid)', '61cc6465c393188916114e311d53f612e7574b5eebb7ad8c8436cec1f349401e'),
  ('gymapra_p1_private._can_staff_view_membership(uuid)', '6b7122d1de97a5692374f83bf00362fefb40980fbd8d5aba4c549aab510e4a26'),
  ('gymapra_p1_private.has_branch_access(uuid,uuid)', '62ff09d97ea6c180b28c1851a01754122592886b4b8578242f3ce0660a7f151e'),
  ('gymapra_p1_private.has_branch_read_access(uuid,uuid)', '957683b83ccd8155c2629509596847ee97ed260f121d5cf25907437515234423'),
  ('gymapra_p1_private.has_follow_up_role(uuid,text[])', '8f2017797c5d95d2c6c2645fcf85a9eb5f658305a812070e923c02837801310e'),
  ('gymapra_p1_private.has_gym_role(uuid,text[],uuid,boolean)', 'ee65a22012042b7d935b40fa2baa1728276b502cfa0f4c4d166522bdc1ed2b80'),
  ('gymapra_p1_private.is_gym_owner(uuid,uuid)', 'e5affb9750d2f967e597c81489cce54dfbb0de8f2aafe9d3c5fcd5935d162263'),
  ('gymapra_p1_private.is_gym_owner_or_partner(uuid)', 'd5ec9ea36d4bd9c4b6cf7bbc2b9d61422c21a35bf3a63b89780ff840143da788'),
  ('gymapra_p1_private.is_gym_staff(uuid,uuid)', '6eb91f3af03b56ed3de59f4313bfc9c3a36d3bd0b39f71368b897c9f12b85bb8'),
  ('public.manage_membership_v1(uuid,uuid,text)', '237f9262863e22469939e7bb58fadc9d8f0a6a24202456b3f4772517994f5ac9'),
  ('public.prevent_duplicate_invite_v1()', '0374327bfecd017cc9ec3ed5cf57804a81288c319849e73e90b58c799e9744ab'),
  ('public.quick_enroll_member_v1(uuid,uuid,text,text,text,text,date,uuid,date,numeric,numeric,text,text,boolean,text)', 'b1761e821c75c68026737959c52b31a31a651ea37bd8b942c59568ced3f22b12'),
  ('public.quick_import_members_v1(uuid,uuid,jsonb)', 'fc5f316924ae097e4149ef4380d62712e1aa67e73c6c6c645ceae5022155d701'),
  ('public.record_follow_up_activity_v1(uuid,uuid,uuid,text,text,text,uuid,text,date,date,numeric,text)', '528217852b7cfa5b2f31a83808d5a20e7bd520a1fa9de176804dad2b7c4802bf'),
  ('public.record_payment_v1(uuid,uuid,uuid,uuid,numeric,text,text,date,text,text)', 'dd55ffc5318b6023e0ccddaaaba4e6992fd64268e38b57fdadd43b44affa3a6e'),
  ('public.renew_membership_v1(uuid,uuid,uuid,uuid,date,numeric,numeric,text,date,text,text)', '9328a9d9bb93b25b318d65a3cdc3bc0e6582d506be33089f615b92c635cdb525'),
  ('public.rotate_staff_invitation_v1(uuid,uuid,text)', '3a432243df40934b1418e0b1b761445381081be9efb745ee83e7ba314ee6becd'),
  ('public.set_gym_logo_v1(uuid,text,text)', '9411c7420b282c65220f40e2e620d15f89a4a4b5c29605f1f81d7adc6aac0446'),
  ('public.set_member_avatar_v1(uuid,uuid,text,text)', '6f98e918503b9b551df08dd4fd954ddc6389275eec7886d4ab1b28fc7132c3bf'),
  ('public.update_expense_v1(uuid,uuid,uuid,text,numeric,date,text,text,text)', '3ce10425b28f7b5639c12b9f8ab286c868c76e94a1a99199e507bc45521f6f20'),
  ('public.update_membership_v1(uuid,uuid,text,date,date,uuid,text)', '23f18cb9fb0f4fad2215300e19c22d96d3b5f8cdd12749c9267fb3d8c4862f23'),
  ('public.update_staff_access_v1(uuid,uuid,text,uuid[])', '924a0a25127e95ee33173c763d9950df4a6986e59f1ce5b974d7436a1c6bb5a8'),
  ('public.validate_offer_tenant_integrity()', '6863e86bb3e381c02cae450442886b9dd9a5ca5310620c517ec7eee63d10d676'),
  ('public.verify_or_reject_payment_v1(uuid,uuid,text,text)', '3a3f509a75867de5f355484536eda692e72e178012a388522d085ea268f19af3'),
  ('public.void_expense_v1(uuid,uuid,text)', 'dd6efbfc65e257f854bfa2bca1da492cdd766ef1f8aa5ec171febbb756ebe3ed')
)
SELECT signature, coalesce(p.prosecdef = (p.proname <> 'validate_offer_tenant_integrity')
    AND p.proconfig @> ARRAY['search_path=""']
    AND p.proowner = (SELECT nspowner FROM pg_namespace WHERE nspname='gymapra_p1_private')
    AND encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')=expected_sha,false) AS ok
FROM approved LEFT JOIN pg_proc p ON p.oid=to_regprocedure(signature)
ORDER BY signature;

WITH helpers(name) AS (VALUES
  ('can_manage_gym_user'),
  ('can_view_member_avatar_v1'),
  ('can_view_profile'),
  ('has_branch_access'),
  ('has_branch_read_access'),
  ('has_follow_up_role'),
  ('has_gym_role'),
  ('is_gym_owner'),
  ('is_gym_owner_or_partner'),
  ('is_gym_staff')
)
SELECT h.name,
  (SELECT count(*)=1 FROM pg_proc p WHERE p.proname=h.name
    AND p.pronamespace='gymapra_p1_private'::regnamespace
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND has_function_privilege('service_role',p.oid,'EXECUTE')
    AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND NOT has_function_privilege('public',p.oid,'EXECUTE')
    AND EXISTS (SELECT FROM pg_depend d WHERE d.refobjid=p.oid AND d.refclassid='pg_proc'::regclass
      AND d.classid='pg_policy'::regclass))
  AND (SELECT count(*)=1 FROM pg_proc WHERE proname=h.name
    AND pronamespace IN ('public'::regnamespace,'gymapra_p1_private'::regnamespace)) AS ok
FROM helpers h ORDER BY h.name;

SELECT has_schema_privilege('authenticated',n.oid,'USAGE')
   AND NOT has_schema_privilege('authenticated',n.oid,'CREATE')
   AND NOT has_schema_privilege('service_role',n.oid,'USAGE,CREATE')
   AND NOT has_schema_privilege('anon',n.oid,'USAGE,CREATE')
   AND NOT EXISTS (SELECT FROM pg_proc WHERE pronamespace IN ('public'::regnamespace,
      'gymapra_p1_private'::regnamespace) AND prosrc ~* '\mpublic[.](can_manage_gym_user|can_view_member_avatar_v1|can_view_profile|has_branch_access|has_branch_read_access|has_follow_up_role|has_gym_role|is_gym_owner|is_gym_owner_or_partner|is_gym_staff)[[:space:]]*[(]')
   AND to_regprocedure('gymapra_p1_private._can_staff_view_membership(uuid)') IS NOT NULL AS ok
FROM pg_namespace n WHERE n.nspname='gymapra_p1_private';

WITH settings AS (
  SELECT current_setting('pgrst.db_schemas',true) AS schemas
  UNION ALL
  SELECT split_part(v,'=',2) FROM pg_db_role_setting r, LATERAL unnest(r.setconfig) v
  WHERE r.setdatabase IN (0,(SELECT oid FROM pg_database WHERE datname=current_database()))
    AND v LIKE 'pgrst.db_schemas=%'
)
SELECT count(schemas) AS visible_settings, count(*) FILTER (WHERE 'gymapra_p1_private'
  = ANY(string_to_array(translate(schemas,' "', ''),',')))=0 AS ok FROM settings;
