-- FINAL-B incremental proposal. Apply once after FINAL-A, with owner approval.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Fail before installing the replacement path against an incompatible baseline.
DO $baseline$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
      WHERE tgrelid='public.invitations'::regclass AND tgname='trg_sec03_invitations_immutable'
      AND tgfoid='public._enforce_identity_immutability()'::regprocedure AND tgenabled IN ('O','A'))
    OR to_regprocedure('public.accept_staff_invitation_v2(text)') IS NULL
    OR to_regprocedure('public.can_manage_gym_user(uuid,uuid,text)') IS NULL
    OR to_regprocedure('public.create_owner_account_v2(text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Required identity protections missing';
  END IF;
END $baseline$;

ALTER TABLE public.accounts
  ADD COLUMN paid_ends_at timestamptz,
  ADD COLUMN pilot_redeemed_at timestamptz;
REVOKE INSERT, UPDATE, DELETE ON public.accounts FROM PUBLIC, anon, authenticated;

-- No limit is configured until explicitly approved. Overrides are per account.
CREATE TABLE public.plan_limits (
  tier text PRIMARY KEY CHECK (tier IN ('starter','pro','enterprise')),
  branches integer CHECK (branches >= 0),
  members integer CHECK (members >= 0),
  staff integer CHECK (staff >= 0)
);
INSERT INTO public.plan_limits(tier) VALUES ('starter'),('pro'),('enterprise');
CREATE TABLE public.account_limits (
  account_id uuid PRIMARY KEY REFERENCES public.accounts ON DELETE CASCADE,
  branches integer CHECK (branches >= 0),
  members integer CHECK (members >= 0),
  staff integer CHECK (staff >= 0)
);
CREATE TABLE public.subscription_events (
  request_id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES public.accounts ON DELETE CASCADE,
  operation text NOT NULL CHECK (operation IN ('activate','extend','pilot')),
  tier text NOT NULL CHECK (tier IN ('starter','pro')),
  ends_at timestamptz NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid NOT NULL
);
-- No seed codes. Issuance requires an explicit recipient and an approved duration.
CREATE TABLE public.pilot_grants (
  code_hash text PRIMARY KEY CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  recipient_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  valid_until timestamptz NOT NULL CHECK (isfinite(valid_until)),
  duration_days integer NOT NULL CHECK (duration_days > 0),
  revoked_at timestamptz,
  redeemed_at timestamptz,
  account_id uuid UNIQUE REFERENCES public.accounts ON DELETE CASCADE,
  CHECK ((account_id IS NULL) = (redeemed_at IS NULL))
);
ALTER TABLE public.plan_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pilot_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plan_limits, public.account_limits, public.subscription_events,
  public.pilot_grants FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.plan_limits, public.account_limits, public.subscription_events,
  public.pilot_grants TO service_role;
GRANT INSERT, UPDATE, DELETE ON public.account_limits TO service_role;
GRANT INSERT (code_hash,recipient_id,valid_until,duration_days), UPDATE (revoked_at) ON public.pilot_grants TO service_role;

CREATE FUNCTION public._account_terms_v1(p_account_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'tier',a.subscription_tier,
    'kind',CASE WHEN a.paid_ends_at IS NOT NULL THEN 'paid'
                WHEN a.pilot_redeemed_at IS NOT NULL THEN 'pilot'
                WHEN a.subscription_tier = 'starter' THEN 'trial' ELSE 'legacy' END,
    'ends_at',coalesce(a.paid_ends_at,a.trial_ends_at),
    'as_of',now(),
    'is_active',coalesce(a.paid_ends_at,a.trial_ends_at)>now(),
    'limits',jsonb_build_object('branches',coalesce(o.branches,l.branches),
      'members',coalesce(o.members,l.members),'staff',coalesce(o.staff,l.staff))
  )
  FROM public.accounts a JOIN public.plan_limits l ON l.tier=a.subscription_tier
  LEFT JOIN public.account_limits o ON o.account_id=a.id WHERE a.id=p_account_id
$$;

CREATE FUNCTION public.workspace_entitlements_v1(p_gym_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_account uuid;
BEGIN
  SELECT a.id INTO v_account FROM public.accounts a JOIN public.gyms g ON g.account_id=a.id
    WHERE g.id=p_gym_id AND a.owner_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
  RETURN public._account_terms_v1(v_account);
END $$;

-- No browser access. Absolute end dates and immutable request IDs make retry safe.
CREATE FUNCTION public.manage_subscription_v1(p_account_id uuid,p_request_id uuid,
  p_operation text,p_tier text,p_ends_at timestamptz,p_operator_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a public.accounts; e public.subscription_events;
BEGIN
  SELECT * INTO STRICT a FROM public.accounts WHERE id=p_account_id FOR UPDATE;
  SELECT * INTO e FROM public.subscription_events WHERE request_id=p_request_id;
  IF FOUND THEN
    IF e.operation='pilot' OR (e.account_id,e.operation,e.tier,e.ends_at,e.actor_id)
      IS DISTINCT FROM (p_account_id,p_operation,p_tier,p_ends_at,p_operator_id) THEN
      RAISE EXCEPTION 'Request conflict' USING ERRCODE='22023';
    END IF;
    RETURN public._account_terms_v1(a.id);
  END IF;
  IF p_operator_id IS NULL OR p_request_id IS NULL OR p_tier IS NULL OR p_tier NOT IN ('starter','pro') OR p_ends_at IS NULL
     OR NOT isfinite(p_ends_at) OR p_ends_at<=now() OR p_operation IS NULL
     OR p_operation NOT IN ('activate','extend') OR a.subscription_tier='enterprise'
     OR (p_operation='extend' AND (a.paid_ends_at IS NULL OR a.subscription_tier<>p_tier))
     OR (p_operation='activate' AND a.paid_ends_at>now())
     OR p_ends_at<=coalesce(a.paid_ends_at,a.trial_ends_at,'-infinity'::timestamptz) THEN
    RAISE EXCEPTION 'Invalid subscription transition' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.subscription_events(request_id,account_id,operation,tier,ends_at,actor_id)
    VALUES(p_request_id,a.id,p_operation,p_tier,p_ends_at,p_operator_id);
  UPDATE public.accounts SET subscription_tier=p_tier,paid_ends_at=p_ends_at,updated_at=now() WHERE id=a.id;
  RETURN public._account_terms_v1(a.id);
END $$;

CREATE OR REPLACE FUNCTION public.redeem_pilot_code_v1(p_gym_id uuid,p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a public.accounts; v_grant public.pilot_grants; v_end timestamptz;
BEGIN
  SELECT ac.* INTO a FROM public.accounts ac JOIN public.gyms g ON g.account_id=ac.id
    WHERE g.id=p_gym_id AND ac.owner_id=auth.uid() FOR UPDATE OF ac;
  IF NOT FOUND THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
  IF a.pilot_redeemed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Pilot already redeemed' USING ERRCODE='22023';
  END IF;
  IF a.subscription_tier<>'starter' OR a.paid_ends_at IS NOT NULL OR p_code IS NULL
     OR octet_length(p_code)<>64 OR p_code !~ '^[A-F0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid or expired pilot code' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_grant FROM public.pilot_grants
    WHERE code_hash=encode(sha256(convert_to(p_code,'UTF8')),'hex')
    AND recipient_id=auth.uid() AND redeemed_at IS NULL AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND OR v_grant.valid_until<=clock_timestamp() THEN
    RAISE EXCEPTION 'Invalid or expired pilot code' USING ERRCODE='22023';
  END IF;
  v_end:=greatest(a.trial_ends_at,now()+make_interval(days=>v_grant.duration_days));
  UPDATE public.pilot_grants SET redeemed_at=now(),account_id=a.id WHERE code_hash=v_grant.code_hash;
  UPDATE public.accounts SET trial_ends_at=v_end,subscription_tier='pro',pilot_redeemed_at=now(),updated_at=now() WHERE id=a.id;
  INSERT INTO public.subscription_events(request_id,account_id,operation,tier,ends_at,actor_id)
    VALUES(gen_random_uuid(),a.id,'pilot','pro',v_end,auth.uid());
  RETURN jsonb_build_object('success',true,'subscription_tier','pro','trial_ends_at',v_end);
END $$;

-- Keep the verified SEC-03 provisioning lock, identity checks and 14-day default.
CREATE FUNCTION public.onboard_workspace_v1(p_full_name text,p_gym_name text,p_phone text,
  p_branch_name text,p_code text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_result jsonb; v_existing boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('create_owner_account:' || auth.uid()::text));
  v_existing:=EXISTS(SELECT 1 FROM public.accounts WHERE owner_id=auth.uid());
  v_result:=public.create_owner_account_v2(p_full_name,p_gym_name,p_phone);
  IF NOT v_existing AND nullif(btrim(p_branch_name),'') IS NOT NULL THEN
    UPDATE public.branches SET name=btrim(p_branch_name)
      WHERE id=(v_result->>'branch_id')::uuid AND gym_id=(v_result->>'gym_id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Branch provisioning failed'; END IF;
  END IF;
  IF p_code IS NOT NULL THEN
    PERFORM public.redeem_pilot_code_v1((v_result->>'gym_id')::uuid,p_code);
  END IF;
  RETURN v_result;
END $$;

-- Serialize capacity checks per account across all its gyms, including RPC/import paths.
-- AFTER sees the actual final row, including the effect of ON CONFLICT.
CREATE FUNCTION public.enforce_capacity_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid; v_key text:=TG_ARGV[0]; v_limit integer; v_used bigint; v_terms jsonb;
BEGIN
  IF v_key='branches' THEN
    IF NEW.is_active IS NOT TRUE OR (TG_OP='UPDATE' AND OLD.is_active AND OLD.gym_id=NEW.gym_id) THEN RETURN NULL; END IF;
  ELSIF v_key='staff' THEN
    IF NEW.status<>'active' OR NEW.role='owner' OR
      (TG_OP='UPDATE' AND OLD.status='active' AND OLD.role<>'owner' AND OLD.gym_id=NEW.gym_id) THEN RETURN NULL; END IF;
  ELSE
    IF TG_OP='UPDATE' AND OLD.gym_id=NEW.gym_id THEN RETURN NULL; END IF;
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Fresh snapshots require READ COMMITTED' USING ERRCODE='25000';
  END IF;
  SELECT a.id INTO STRICT v_id FROM public.accounts a JOIN public.gyms g ON g.account_id=a.id
    WHERE g.id=NEW.gym_id FOR NO KEY UPDATE OF a;
  v_terms:=public._account_terms_v1(v_id);
  IF v_terms IS NULL THEN RAISE EXCEPTION 'Missing account policy'; END IF;
  v_limit:=(v_terms->'limits'->>v_key)::integer;
  IF v_limit IS NULL THEN RETURN NULL; END IF;
  IF v_key='branches' THEN
    SELECT count(*) INTO v_used FROM public.branches b JOIN public.gyms g ON g.id=b.gym_id
      WHERE g.account_id=v_id AND b.is_active;
  ELSIF v_key='members' THEN
    SELECT count(*) INTO v_used FROM public.members m JOIN public.gyms g ON g.id=m.gym_id WHERE g.account_id=v_id;
  ELSE
    SELECT count(*) INTO v_used FROM public.gym_users u JOIN public.gyms g ON g.id=u.gym_id
      WHERE g.account_id=v_id AND u.role<>'owner' AND u.status='active';
  END IF;
  IF v_used>v_limit THEN RAISE EXCEPTION 'Account limit reached for %',v_key USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER capacity_branches AFTER INSERT OR UPDATE OF is_active,gym_id ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.enforce_capacity_v1('branches');
CREATE TRIGGER capacity_members AFTER INSERT OR UPDATE OF gym_id ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.enforce_capacity_v1('members');
CREATE TRIGGER capacity_staff AFTER INSERT OR UPDATE OF status,role,gym_id ON public.gym_users
  FOR EACH ROW EXECUTE FUNCTION public.enforce_capacity_v1('staff');

-- Role and scope are one transaction. Preserve guarded suspension, removal and revocation.
REVOKE INSERT, UPDATE ON public.gym_users FROM PUBLIC, anon, authenticated;
GRANT UPDATE(status) ON public.gym_users TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.user_branch_access FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.update_staff_access_v1(p_gym_id uuid,p_gym_user_id uuid,p_role text,p_branch_ids uuid[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE u public.gym_users; v_ids uuid[];
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Fresh snapshots require READ COMMITTED' USING ERRCODE='25000';
  END IF;
  -- Serialize caller authority and the target change in stable membership order.
  IF public.is_gym_owner_or_partner(p_gym_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Staff change denied' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.gym_users WHERE gym_id=p_gym_id
    AND (id=p_gym_user_id OR (user_id=auth.uid() AND role='partner')) ORDER BY id FOR UPDATE;
  SELECT * INTO u FROM public.gym_users WHERE id=p_gym_user_id AND gym_id=p_gym_id FOR UPDATE;
  IF NOT FOUND OR public.can_manage_gym_user(p_gym_id,u.user_id,u.role) IS NOT TRUE
    OR public.can_manage_gym_user(p_gym_id,u.user_id,p_role) IS NOT TRUE THEN
    RAISE EXCEPTION 'Staff change denied' USING ERRCODE='42501';
  END IF;
  IF p_role='partner' THEN v_ids:='{}';
  ELSE
    SELECT array_agg(b.id ORDER BY b.id) INTO v_ids FROM
      (SELECT id FROM public.branches WHERE gym_id=p_gym_id AND is_active
        AND id=ANY(p_branch_ids) ORDER BY id FOR SHARE) b;
    IF v_ids IS NULL OR cardinality(v_ids)<>cardinality(p_branch_ids) THEN
      RAISE EXCEPTION 'Invalid branch assignment' USING ERRCODE='22023';
    END IF;
  END IF;
  UPDATE public.gym_users SET role=p_role,updated_at=now() WHERE id=u.id;
  DELETE FROM public.user_branch_access WHERE gym_user_id=u.id;
  INSERT INTO public.user_branch_access(gym_user_id,branch_id) SELECT u.id,unnest(v_ids);
  RETURN true;
END $$;

-- Verification of the token stays public. Acceptance requires an authenticated user.
REVOKE EXECUTE ON FUNCTION public.accept_invitation(text),public.accept_staff_invitation_v2(text) FROM PUBLIC,anon,service_role;
REVOKE UPDATE, DELETE ON public.invitations FROM PUBLIC, anon, authenticated;
GRANT UPDATE(status) ON public.invitations TO authenticated;
CREATE POLICY staff_revoke_only ON public.invitations AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (type='staff' AND status='pending') WITH CHECK (type='staff' AND status='revoked');
-- Limit a recipient to one live invitation from the same gym. No global quota.
CREATE FUNCTION public.prevent_duplicate_invite_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Fresh snapshots require READ COMMITTED' USING ERRCODE='25000';
  END IF;
  IF NEW.type='staff' AND NEW.status='pending' THEN
    -- BEFORE triggers precede RLS WITH CHECK. Do not expose existence to a denied caller.
    IF auth.uid() IS NOT NULL AND public.is_gym_owner(NEW.gym_id,auth.uid()) IS NOT TRUE THEN
      PERFORM 1 FROM public.gym_users WHERE gym_id=NEW.gym_id AND user_id=auth.uid()
        AND status='active' AND role='partner' FOR SHARE;
      IF NOT FOUND OR NEW.role NOT IN ('manager','staff','trainer') THEN
        RAISE EXCEPTION 'Invitation denied' USING ERRCODE='42501';
      END IF;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.gym_id::text || lower(btrim(NEW.email)),0));
    IF EXISTS(SELECT 1 FROM public.invitations i WHERE i.gym_id=NEW.gym_id AND i.type='staff'
      AND i.status='pending' AND i.expires_at>now() AND lower(btrim(i.email))=lower(btrim(NEW.email))) THEN
      RAISE EXCEPTION 'Pending invitation already exists' USING ERRCODE='23505';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prevent_duplicate_invite BEFORE INSERT ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION public.prevent_duplicate_invite_v1();
REVOKE ALL ON FUNCTION public.prevent_duplicate_invite_v1() FROM PUBLIC,anon,authenticated,service_role;

CREATE POLICY staff_new_only ON public.invitations AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (status='pending' AND accepted_at IS NULL AND expires_at>now()
    AND expires_at<=now()+interval '7 days' AND token_hash ~ '^[0-9a-f]{64}$'
    AND email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    AND lower(email) !~ '@(wa[.]invite|invite[.]local)$'
    AND (role='partner' OR (cardinality(branch_ids)>0 AND NOT EXISTS(
      SELECT 1 FROM unnest(branch_ids) AS ids(bid) WHERE NOT EXISTS(
        SELECT 1 FROM public.branches b WHERE b.id=ids.bid AND b.gym_id=invitations.gym_id AND b.is_active)))));

CREATE FUNCTION public.rotate_staff_invitation_v1(p_gym_id uuid,p_invitation_id uuid,p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE i public.invitations; replacement_id uuid; matched integer;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Fresh snapshots require READ COMMITTED' USING ERRCODE='25000';
  END IF;
  IF public.is_gym_owner_or_partner(p_gym_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501';
  END IF;
  -- Serialize with suspension/removal before locking the old invitation.
  SELECT * INTO i FROM public.invitations WHERE id=p_invitation_id AND gym_id=p_gym_id
    AND type='staff' AND status='pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.gym_users gu JOIN auth.users au ON au.id=gu.user_id
    WHERE gu.gym_id=p_gym_id AND gu.role<>'owner' AND
      (gu.user_id IN (auth.uid(),i.invited_by) OR lower(btrim(au.email))=lower(btrim(i.email)))
    ORDER BY gu.id FOR SHARE OF gu;
  SELECT * INTO i FROM public.invitations WHERE id=p_invitation_id AND gym_id=p_gym_id
    AND type='staff' AND status='pending' AND expires_at>now() FOR UPDATE;
  IF NOT FOUND OR i.expires_at<=clock_timestamp() OR i.role IS NULL
    OR i.role NOT IN ('partner','manager','staff','trainer') OR i.accepted_at IS NOT NULL
    OR public.is_gym_owner_or_partner(p_gym_id) IS NOT TRUE OR
    (public.is_gym_owner(p_gym_id,auth.uid()) IS NOT TRUE AND i.role NOT IN ('manager','staff','trainer')) THEN
    RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501';
  END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' OR p_token_hash=i.token_hash
    OR i.email IS NULL OR i.email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    OR lower(i.email) ~ '@(wa[.]invite|invite[.]local)$' THEN
    RAISE EXCEPTION 'Create a new invitation with a verified recipient' USING ERRCODE='22023';
  END IF;
  IF i.role<>'partner' AND coalesce(cardinality(i.branch_ids),0)=0 THEN
    RAISE EXCEPTION 'Missing invitation scope' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.branches WHERE gym_id=i.gym_id AND is_active
    AND id=ANY(i.branch_ids) ORDER BY id FOR SHARE;
  GET DIAGNOSTICS matched = ROW_COUNT;
  IF matched<>coalesce(cardinality(i.branch_ids),0) THEN
    RAISE EXCEPTION 'Invalid invitation scope' USING ERRCODE='22023';
  END IF;

  -- SEC-03 fixes token_hash and invited_by for the lifetime of a row.
  -- Any insertion error rolls back this status change and preserves the original link.
  UPDATE public.invitations SET status='revoked' WHERE id=i.id AND status='pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
  INSERT INTO public.invitations(gym_id,type,email,phone,role,branch_ids,token_hash,status,invited_by,expires_at)
    VALUES(i.gym_id,'staff',i.email,i.phone,i.role,i.branch_ids,p_token_hash,'pending',auth.uid(),now()+interval '7 days')
    RETURNING id INTO replacement_id;
  RETURN jsonb_build_object('invitation_id',replacement_id,'replaced_id',i.id,'role',i.role);
END $$;

-- Prevent previous pending links from restoring access after removal/reactivation.
CREATE FUNCTION public.revoke_staff_links_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='DELETE' OR NEW.status='suspended' OR (OLD.role='partner' AND NEW.role<>'partner') THEN
    UPDATE public.invitations SET status='revoked'
      WHERE gym_id=OLD.gym_id AND type='staff' AND status='pending'
        AND (invited_by=OLD.user_id OR lower(btrim(email))=
          (SELECT lower(btrim(u.email)) FROM auth.users u WHERE u.id=OLD.user_id));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER revoke_staff_links AFTER DELETE OR UPDATE OF status,role ON public.gym_users
  FOR EACH ROW EXECUTE FUNCTION public.revoke_staff_links_v1();

-- R1 locks an invitation before looking for a membership. Suspension and removal
-- take the reverse order. Prelock the recipient and inviter before calling R1,
-- then recheck the token under the invitation lock in the original implementation.
ALTER FUNCTION public.accept_invitation(text) RENAME TO _accept_invitation_r1;
REVOKE ALL ON FUNCTION public._accept_invitation_r1(text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.accept_invitation(p_token_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_gym uuid; v_by uuid;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Fresh snapshots require READ COMMITTED' USING ERRCODE='25000';
  END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT gym_id,invited_by INTO v_gym,v_by FROM public.invitations
    WHERE token_hash=p_token_hash AND status='pending' AND expires_at>clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid or expired invitation'; END IF;
  PERFORM 1 FROM public.gym_users WHERE gym_id=v_gym AND role<>'owner'
    AND user_id IN (auth.uid(),v_by) ORDER BY id FOR UPDATE;
  RETURN public._accept_invitation_r1(p_token_hash);
END $$;
REVOKE ALL ON FUNCTION public.accept_invitation(text) FROM PUBLIC,anon,authenticated,service_role;
-- Explicitly bind the existing public v2 entry point to the new locking wrapper.
CREATE OR REPLACE FUNCTION public.accept_staff_invitation_v2(p_token_hash text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.accept_invitation(p_token_hash);
$$;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text),public.accept_staff_invitation_v2(text) TO authenticated;

-- Keep the verified SEC-03 acceptance RPC and prevent legacy synthetic recipients.
CREATE FUNCTION public.check_staff_recipient_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.type='staff' AND NEW.status='accepted' AND OLD.status='pending' AND
     (NEW.expires_at<=clock_timestamp() OR lower(btrim(NEW.email)) ~ '@(wa[.]invite|invite[.]local)$'
      OR NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL
        AND lower(btrim(u.email))=lower(btrim(NEW.email)))) THEN
    RAISE EXCEPTION 'Verified recipient required' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_staff_recipient BEFORE UPDATE OF status ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION public.check_staff_recipient_v1();

REVOKE ALL ON FUNCTION public._account_terms_v1(uuid),public.enforce_capacity_v1(),
  public.revoke_staff_links_v1(),public.check_staff_recipient_v1(),
  public.manage_subscription_v1(uuid,uuid,text,text,timestamptz,uuid),
  public.workspace_entitlements_v1(uuid),public.redeem_pilot_code_v1(uuid,text),
  public.onboard_workspace_v1(text,text,text,text,text),public.update_staff_access_v1(uuid,uuid,text,uuid[]),
  public.rotate_staff_invitation_v1(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.manage_subscription_v1(uuid,uuid,text,text,timestamptz,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.workspace_entitlements_v1(uuid),public.redeem_pilot_code_v1(uuid,text),
  public.onboard_workspace_v1(text,text,text,text,text),public.update_staff_access_v1(uuid,uuid,text,uuid[]),
  public.rotate_staff_invitation_v1(uuid,uuid,text) TO authenticated;
-- Fail the atomic proposal if inherited grants can bypass the protected paths.
-- Do not silently change any inherited role or grant outside this proposal.
DO $guard$
DECLARE who text;
BEGIN
  FOREACH who IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF has_any_column_privilege(who,'public.accounts','UPDATE,INSERT')
       OR has_table_privilege(who,'public.accounts','DELETE,TRUNCATE')
       OR has_any_column_privilege(who,'public.user_branch_access','INSERT,UPDATE')
       OR has_table_privilege(who,'public.user_branch_access','DELETE,TRUNCATE')
       OR has_any_column_privilege(who,'public.gym_users','INSERT')
       OR has_table_privilege(who,'public.invitations','DELETE,TRUNCATE')
       OR has_column_privilege(who,'public.invitations','token_hash','SELECT')
       OR EXISTS (SELECT 1 FROM pg_attribute WHERE attnum>0 AND NOT attisdropped
         AND attrelid IN ('public.invitations'::regclass,'public.gym_users'::regclass)
         AND (attname<>'status' OR who='anon') AND has_column_privilege(who,attrelid,attnum,'UPDATE'))
       OR has_function_privilege(who,'public._accept_invitation_r1(text)','EXECUTE')
       OR has_function_privilege(who,'public.manage_subscription_v1(uuid,uuid,text,text,timestamptz,uuid)','EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_class WHERE oid IN ('public.plan_limits'::regclass,
           'public.account_limits'::regclass,'public.subscription_events'::regclass,'public.pilot_grants'::regclass)
         AND (has_any_column_privilege(who,oid,'SELECT,INSERT,UPDATE,REFERENCES')
           OR has_table_privilege(who,oid,'DELETE,TRUNCATE,TRIGGER'))) THEN
      RAISE EXCEPTION 'Unsafe effective FINAL-B privileges for %',who USING ERRCODE='42501';
    END IF;
  END LOOP;
END $guard$;
COMMIT;
