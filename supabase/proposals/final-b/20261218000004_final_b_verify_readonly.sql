BEGIN READ ONLY;
-- Expect fourteen rows. All boolean checks must be true.
WITH expected(signature,app,privileged) AS (VALUES
 ('public.accept_invitation(text)',true,false),
 ('public.accept_staff_invitation_v2(text)',true,false),
 ('public._accept_invitation_r1(text)',false,false),
 ('public.prevent_duplicate_invite_v1()',false,false),
 ('public.workspace_entitlements_v1(uuid)',true,false),
 ('public.onboard_workspace_v1(text,text,text,text,text)',true,false),
 ('public.redeem_pilot_code_v1(uuid,text)',true,false),
 ('public.update_staff_access_v1(uuid,uuid,text,uuid[])',true,false),
 ('public.rotate_staff_invitation_v1(uuid,uuid,text)',true,false),
 ('public.manage_subscription_v1(uuid,uuid,text,text,timestamptz,uuid)',false,true),
 ('public._account_terms_v1(uuid)',false,false),
 ('public.enforce_capacity_v1()',false,false),
 ('public.check_staff_recipient_v1()',false,false),
 ('public.revoke_staff_links_v1()',false,false)
)
SELECT signature,p.prosecdef, p.proconfig @> ARRAY['search_path=""'] AS locked_path,
  NOT has_function_privilege('public',p.oid,'EXECUTE') AS public_denied,
  NOT has_function_privilege('anon',p.oid,'EXECUTE') AS anon_denied,
  has_function_privilege('authenticated',p.oid,'EXECUTE')=app AS app_ok,
  has_function_privilege('service_role',p.oid,'EXECUTE')=privileged AS service_ok
FROM expected LEFT JOIN pg_proc p ON p.oid=to_regprocedure(signature) ORDER BY signature;

-- Four RLS tables. Each role check includes inherited and PUBLIC privileges.
SELECT relname,relrowsecurity,
  NOT EXISTS (SELECT 1 FROM unnest(ARRAY['public','anon','authenticated']) AS r(who)
    WHERE has_any_column_privilege(who,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      OR has_table_privilege(who,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) AS protected,
  has_table_privilege('service_role',c.oid,'SELECT') AS verifier_read,
  NOT has_table_privilege('service_role',c.oid,'TRUNCATE,TRIGGER,REFERENCES')
    AND has_table_privilege('service_role',c.oid,'DELETE')=(relname='account_limits')
    AND NOT EXISTS (
      SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped AND (
        has_column_privilege('service_role',c.oid,a.attnum,'INSERT') <>
          (relname='account_limits' OR (relname='pilot_grants' AND a.attname IN ('code_hash','recipient_id','valid_until','duration_days')))
        OR has_column_privilege('service_role',c.oid,a.attnum,'UPDATE') <>
          (relname='account_limits' OR (relname='pilot_grants' AND a.attname='revoked_at'))
      )
    ) AS service_writes_scoped
FROM pg_class c WHERE relnamespace='public'::regnamespace
  AND relname IN ('pilot_grants','subscription_events','account_limits','plan_limits');

-- Expect zero rows. Column ACLs can independently grant writes even without table grants.
WITH targets(t) AS (VALUES ('public.accounts'),('public.gym_users'),('public.invitations'),('public.user_branch_access')),
roles(who) AS (VALUES ('public'),('anon'),('authenticated'))
SELECT who,t,attname,privilege FROM targets CROSS JOIN roles
CROSS JOIN pg_attribute CROSS JOIN (VALUES ('INSERT'),('UPDATE'),('REFERENCES')) AS priv(privilege)
WHERE attrelid=t::regclass AND attnum>0 AND NOT attisdropped
  AND has_column_privilege(who,t,attnum,privilege)
  AND NOT (who='authenticated' AND (
    (t='public.invitations' AND privilege='INSERT') OR
    (t IN ('public.gym_users','public.invitations') AND privilege='UPDATE' AND attname='status')))
UNION ALL
SELECT who,t,'*',privilege FROM targets CROSS JOIN roles
CROSS JOIN (VALUES ('DELETE'),('TRUNCATE'),('TRIGGER')) AS priv(privilege)
WHERE has_table_privilege(who,t,privilege)
  AND NOT (who='authenticated' AND t='public.gym_users' AND privilege='DELETE');

-- Every check true. Status-only writes must still be usable under RLS.
SELECT (SELECT count(*)=3 FROM pg_policies WHERE schemaname='public' AND tablename='invitations'
    AND policyname IN ('invitations_insert','invitations_select','invitations_update') AND permissive='PERMISSIVE') AS invitation_policies,
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.invitations'::regclass
    AND tgname='trg_sec03_invitations_immutable' AND tgenabled IN ('O','A')
    AND tgfoid='public._enforce_identity_immutability()'::regprocedure) AS immutable_invites,
  pg_get_functiondef('public.accept_staff_invitation_v2(text)'::regprocedure)
    LIKE '%public.accept_invitation(p_token_hash)%' AS v2_wrapper,
  pg_get_functiondef('public.accept_invitation(text)'::regprocedure)
    LIKE '%public._accept_invitation_r1(p_token_hash)%' AS r1_wrapper,
  current_setting('transaction_isolation')='read committed' AS isolation_ok,
  NOT has_function_privilege('anon','public.accept_staff_invitation_v2(text)','EXECUTE') AS acceptance_protected,
  has_function_privilege('authenticated','public.accept_staff_invitation_v2(text)','EXECUTE') AS acceptance_available,
  has_column_privilege('authenticated','public.invitations','status','UPDATE') AS revoke_available,
  NOT has_column_privilege('authenticated','public.invitations','token_hash','SELECT') AS hash_hidden,
  has_column_privilege('authenticated','public.gym_users','status','UPDATE') AS suspension_available,
  has_table_privilege('authenticated','public.gym_users','DELETE') AS removal_available,
  has_table_privilege('authenticated','public.invitations','INSERT') AS invitation_available,
  pg_get_functiondef('public.create_owner_account(text,text,text)'::regprocedure) ILIKE '%14 days%' AS trial_present,
  (SELECT count(*)=4 AND bool_and(relrowsecurity) FROM pg_class WHERE oid IN
   ('public.accounts'::regclass,'public.gym_users'::regclass,'public.user_branch_access'::regclass,'public.invitations'::regclass)) AS identity_rls;
-- Expect six enabled triggers, two restrictive policies and three plan rows with null defaults.
SELECT tgrelid::regclass,tgname,tgenabled FROM pg_trigger WHERE tgrelid IN
 ('public.branches'::regclass,'public.members'::regclass,'public.gym_users'::regclass,'public.invitations'::regclass)
 AND tgname IN ('prevent_duplicate_invite','capacity_branches','capacity_members','capacity_staff','check_staff_recipient','revoke_staff_links');
SELECT policyname,permissive FROM pg_policies WHERE schemaname='public' AND tablename='invitations'
 AND policyname IN ('staff_revoke_only','staff_new_only');
SELECT tier,branches,members,staff FROM public.plan_limits ORDER BY tier;
COMMIT;
