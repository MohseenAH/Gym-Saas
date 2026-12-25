-- FINAL-A. Supersedes the unapplied Batch 05-E offers proposal. Requires SEC-02 through SEC-05.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.attendance
  ADD COLUMN is_override boolean,
  ADD COLUMN override_reason text,
  ADD CONSTRAINT attendance_reason_check CHECK (
    CASE WHEN is_override IS TRUE THEN override_reason IS NOT NULL
      AND override_reason ~ '[^[:space:]]' AND length(override_reason) <= 300
    ELSE override_reason IS NULL END
  );
-- Historical rows remain NULL. Keep SEC-02 authorization and conflict semantics.
CREATE OR REPLACE FUNCTION public.quick_manual_checkin_v1(p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_is_override boolean, p_override_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_is_owner boolean := false;
  v_role text;
  v_gym_user_id uuid;
  v_gu_status text;
  v_can_override boolean := false;
  v_member record;
  v_ms record;
  v_check_in_id uuid;
  v_check_in_time timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_gym_id IS NULL OR p_branch_id IS NULL OR p_member_id IS NULL THEN
    RAISE EXCEPTION 'Invalid input parameters' USING ERRCODE = '22023';
  END IF;

  PERFORM 1
  FROM public.branches b
  WHERE b.id = p_branch_id
    AND b.gym_id = p_gym_id
    AND b.is_active IS TRUE
  FOR SHARE OF b;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permission denied or target unavailable'
      USING ERRCODE = '42501';
  END IF;

  -- Lock the selected account/gym when using account-owner authority.
  PERFORM 1
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE g.id = p_gym_id AND a.owner_id = v_uid
  FOR SHARE OF g, a;
  v_is_owner := FOUND;

  IF v_is_owner THEN
    v_role := 'owner';
  ELSE
    BEGIN
      SELECT gu.id, gu.role, gu.status
      INTO STRICT v_gym_user_id, v_role, v_gu_status
      FROM public.gym_users gu
      WHERE gu.gym_id = p_gym_id
        AND gu.user_id = v_uid
      FOR SHARE OF gu;
    EXCEPTION
      WHEN no_data_found OR too_many_rows THEN
        RAISE EXCEPTION 'Permission denied or target unavailable'
          USING ERRCODE = '42501';
    END;

    -- An owner role row alone is not proof of account ownership.
    IF v_gu_status IS DISTINCT FROM 'active'
       OR v_role IS NULL
       OR v_role NOT IN ('partner', 'manager', 'staff', 'trainer') THEN
      RAISE EXCEPTION 'Permission denied or target unavailable'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_role IS NULL OR v_role NOT IN ('owner', 'partner', 'manager', 'staff', 'trainer') THEN
    RAISE EXCEPTION 'Permission denied or target unavailable'
      USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('owner', 'partner') THEN
    -- Hold the actual assignment row against concurrent revocation.
    PERFORM 1
    FROM public.user_branch_access uba
    WHERE uba.gym_user_id = v_gym_user_id
      AND uba.branch_id = p_branch_id
    FOR SHARE OF uba;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Permission denied or target unavailable'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT m.id, m.branch_id, m.gym_id, m.status
  INTO v_member
  FROM public.members m
  WHERE m.id = p_member_id
    AND m.branch_id = p_branch_id
    AND (m.gym_id IS NULL OR m.gym_id = p_gym_id)
  FOR SHARE OF m;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permission denied or target unavailable'
      USING ERRCODE = '42501';
  END IF;

  IF v_member.status IS DISTINCT FROM 'active' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Member account is inactive or suspended. Check-in is not permitted.',
      'is_expired', false,
      'is_upcoming', false
    );
  END IF;

  v_can_override := v_role IN ('owner', 'partner', 'manager');
  IF coalesce(p_is_override, false) AND NOT v_can_override THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Grace overrides require Manager or Owner authorization.',
      'is_expired', false,
      'is_upcoming', false,
      'needs_manager_override', true
    );
  END IF;

  -- Reject inconsistent active contract scope rather than treating it as
  -- absence of a contract and allowing a grace override. Legacy NULL IDs
  -- inherit the verified member scope; non-NULL IDs must match.
  PERFORM 1
  FROM public.memberships ms
  WHERE ms.member_id = p_member_id
    AND ms.status = 'active'
    AND ms.end_date >= v_today
    AND (
      (ms.gym_id IS NOT NULL AND ms.gym_id IS DISTINCT FROM p_gym_id)
      OR (ms.branch_id IS NOT NULL AND ms.branch_id IS DISTINCT FROM p_branch_id)
    )
  FOR SHARE OF ms;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Membership requires branch or gym reconciliation before check-in.',
      'is_expired', false,
      'is_upcoming', false
    );
  END IF;

  SELECT ms.id, ms.status, ms.start_date, ms.end_date
  INTO v_ms
  FROM public.memberships ms
  WHERE ms.member_id = p_member_id
    AND ms.status = 'active'
    AND ms.end_date >= v_today
    AND (ms.gym_id IS NULL OR ms.gym_id = p_gym_id)
    AND (ms.branch_id IS NULL OR ms.branch_id = p_branch_id)
  ORDER BY
    CASE WHEN ms.start_date IS NULL OR ms.start_date <= v_today THEN 0 ELSE 1 END ASC,
    CASE WHEN ms.start_date > v_today THEN ms.start_date ELSE NULL END ASC NULLS LAST,
    ms.end_date DESC,
    ms.id
  LIMIT 1
  FOR SHARE OF ms;

  IF FOUND AND v_ms.start_date IS NOT NULL AND v_ms.start_date > v_today THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Membership starts on %s. Early check-in is not permitted.', to_char(v_ms.start_date, 'YYYY-MM-DD')),
      'is_expired', false,
      'is_upcoming', true,
      'plan_start_date', to_char(v_ms.start_date, 'YYYY-MM-DD')
    );
  END IF;

  IF v_ms.id IS NULL THEN
    v_can_override := v_role IN ('owner', 'partner', 'manager');

    IF NOT coalesce(p_is_override, false) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'No active membership plan on record',
        'is_expired', true,
        'is_upcoming', false,
        'needs_manager_override', NOT v_can_override
      );
    ELSIF NOT v_can_override THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Grace overrides require Manager or Owner authorization.',
        'is_expired', true,
        'is_upcoming', false,
        'needs_manager_override', true
      );
    END IF;
  END IF;

  IF p_is_override AND (nullif(btrim(p_override_reason), '') IS NULL
      OR p_override_reason !~ '[^[:space:]]' OR length(p_override_reason) > 300) THEN
    RETURN jsonb_build_object('success',false,'error','Override reason required (maximum 300 characters)');
  END IF;
  INSERT INTO public.attendance (
    gym_id,
    branch_id,
    member_id,
    check_in_date,
    check_in_method,
    verified_by, is_override, override_reason
  ) VALUES (
    p_gym_id,
    p_branch_id,
    p_member_id,
    v_today,
    'staff_manual',
    v_uid, coalesce(p_is_override,false), CASE WHEN p_is_override THEN btrim(p_override_reason) END
  )
  ON CONFLICT (member_id, check_in_date) DO NOTHING
  RETURNING id, check_in_time INTO v_check_in_id, v_check_in_time;

  IF v_check_in_id IS NULL THEN
    SELECT a.id, a.check_in_time
    INTO v_check_in_id, v_check_in_time
    FROM public.attendance a
    WHERE a.member_id = p_member_id
      AND a.check_in_date = v_today
      AND a.branch_id = p_branch_id
      AND (a.gym_id IS NULL OR a.gym_id = p_gym_id)
    LIMIT 1;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'Unable to record attendance'
      );
    END IF;

    RETURN jsonb_build_object(
      'success', true,
      'already_checked_in', true,
      'check_in_id', v_check_in_id,
      'check_in_time', v_check_in_time,
      'message', 'Member is already checked in for today'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'already_checked_in', false,
    'check_in_id', v_check_in_id,
    'check_in_time', v_check_in_time
  );
END;
$function$
;
REVOKE ALL ON FUNCTION public.quick_manual_checkin_v1(uuid,uuid,uuid,boolean,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.quick_manual_checkin_v1(uuid,uuid,uuid,boolean,text) TO authenticated;

-- Preserve old four-argument callers without providing a reason-free override path.
CREATE OR REPLACE FUNCTION public.quick_manual_checkin_v1(
  p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_is_override boolean DEFAULT false
) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.quick_manual_checkin_v1($1,$2,$3,$4,NULL::text);
$$;
REVOKE ALL ON FUNCTION public.quick_manual_checkin_v1(uuid,uuid,uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quick_manual_checkin_v1(uuid,uuid,uuid,boolean) TO authenticated;

ALTER TABLE public.memberships ADD COLUMN cancellation_reason text
  CHECK (length(cancellation_reason) BETWEEN 1 AND 500);
-- The original RPC authorizes the caller, takes the per-member lock and retains it until commit.
CREATE FUNCTION public.manage_membership_v1(
  p_gym_id uuid, p_membership_id uuid, p_action text, p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF p_action IS DISTINCT FROM 'cancel' OR length(p_reason) > 500 THEN
    RAISE EXCEPTION 'Invalid cancellation' USING ERRCODE = '22023';
  END IF;
  result := public.manage_membership_v1(p_gym_id,p_membership_id,p_action);
  IF result->>'success' IS DISTINCT FROM 'true' THEN RETURN result; END IF;
  UPDATE public.memberships SET cancellation_reason = nullif(btrim(p_reason),'')
    WHERE gym_id=p_gym_id AND id=p_membership_id AND status='cancelled';
  IF NOT FOUND THEN RAISE EXCEPTION 'Cancellation failed'; END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.manage_membership_v1(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.manage_membership_v1(uuid,uuid,text,text) TO authenticated;

CREATE TABLE public.offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 100),
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage', 'flat')),
  discount_value NUMERIC(10, 2) NOT NULL CHECK (discount_value > 0 AND discount_value <= 1000000),
  max_discount_amount NUMERIC(10, 2) CHECK (max_discount_amount IS NULL OR max_discount_amount > 0 AND max_discount_amount <> 'NaN'::numeric),
  applicable_plan_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  applicable_branch_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  target_audience TEXT NOT NULL DEFAULT 'all' CHECK (target_audience IN ('all', 'new_members', 'renewals')),
  usage_limit INTEGER CHECK (usage_limit IS NULL OR usage_limit > 0),
  valid_from DATE,
  valid_until DATE,
  removed boolean NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT offers_percentage_cap_check CHECK (
    discount_type <> 'percentage' OR discount_value <= 100
  ),
  CONSTRAINT offers_date_range_check CHECK (
    valid_from IS NULL OR valid_until IS NULL OR valid_until >= valid_from
  )
);

CREATE INDEX idx_offers_gym_active
  ON public.offers (gym_id, is_active, valid_until);

CREATE FUNCTION public.validate_offer_tenant_integrity()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_gym_role(NEW.gym_id,ARRAY['owner','partner'],NULL,false) THEN
    RAISE EXCEPTION 'Offer management denied' USING ERRCODE='42501';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.removed THEN
    RAISE EXCEPTION 'Removed offers cannot be modified' USING ERRCODE='42501';
  END IF;
  IF NEW.removed THEN
    NEW.is_active := false;
    NEW.updated_by := auth.uid();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  IF cardinality(NEW.applicable_branch_ids) <> (
    SELECT count(*) FROM public.branches b WHERE b.gym_id=NEW.gym_id AND b.is_active
      AND b.id=ANY(NEW.applicable_branch_ids)
  ) OR cardinality(NEW.applicable_plan_ids) <> (
    SELECT count(*) FROM public.membership_plans p JOIN public.branches b ON b.id=p.branch_id
    WHERE b.gym_id=NEW.gym_id AND b.is_active AND p.id=ANY(NEW.applicable_plan_ids)
      AND (cardinality(NEW.applicable_branch_ids)=0 OR b.id=ANY(NEW.applicable_branch_ids))
  ) THEN
    RAISE EXCEPTION 'Invalid offer branch or plan scope' USING ERRCODE='22023';
  END IF;
  IF TG_OP='INSERT' THEN NEW.created_by := auth.uid(); END IF;
  NEW.updated_by := auth.uid();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_offer_tenant_integrity() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER offers_integrity BEFORE INSERT OR UPDATE OF title,discount_type,discount_value,
  max_discount_amount,applicable_plan_ids,applicable_branch_ids,target_audience,usage_limit,
  valid_from,valid_until,is_active,removed ON public.offers
FOR EACH ROW EXECUTE FUNCTION public.validate_offer_tenant_integrity();

ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.offers FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT (gym_id,title,discount_type,discount_value,max_discount_amount,
  applicable_plan_ids,applicable_branch_ids,target_audience,usage_limit,valid_from,valid_until,is_active),
  UPDATE (removed,title,discount_type,discount_value,max_discount_amount,applicable_plan_ids,
  applicable_branch_ids,target_audience,usage_limit,valid_from,valid_until,is_active)
  ON public.offers TO authenticated;
GRANT SELECT ON public.offers TO service_role;
CREATE POLICY offer_read ON public.offers FOR SELECT TO authenticated USING (
  public.has_gym_role(gym_id,ARRAY['owner','partner'],NULL,false)
  OR (
    public.has_gym_role(gym_id,ARRAY['manager','staff'],NULL,false)
    AND NOT removed AND is_active AND (valid_from IS NULL OR valid_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    AND (valid_until IS NULL OR valid_until >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    AND NOT EXISTS (SELECT 1 FROM unnest(applicable_branch_ids) AS scoped(id)
      WHERE NOT public.has_gym_role(offers.gym_id,ARRAY['manager','staff'],scoped.id,false))
    AND cardinality(applicable_plan_ids) = (SELECT count(*) FROM public.membership_plans p
      WHERE p.id=ANY(offers.applicable_plan_ids)
      AND public.has_gym_role(offers.gym_id,ARRAY['manager','staff'],p.branch_id,false))
  )
);
CREATE POLICY offer_create ON public.offers FOR INSERT TO authenticated
  WITH CHECK (public.has_gym_role(gym_id,ARRAY['owner','partner'],NULL,false));
CREATE POLICY offer_edit ON public.offers FOR UPDATE TO authenticated
  USING (NOT removed AND public.has_gym_role(gym_id,ARRAY['owner','partner'],NULL,false))
  WITH CHECK (public.has_gym_role(gym_id,ARRAY['owner','partner'],NULL,false));

-- Owner-only workspace pilot code redemption RPC (accounts table remains SELECT-only for clients)
CREATE OR REPLACE FUNCTION public.redeem_pilot_code_v1(
  p_gym_id uuid,
  p_code text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_account_id uuid;
  v_trial_ends_at timestamptz;
  v_new_end timestamptz;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and gym identifier required' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_gym_owner(p_gym_id, v_uid) IS TRUE) THEN
    RAISE EXCEPTION 'Only the gym account owner can redeem a pilot code' USING ERRCODE = '42501';
  END IF;

  IF v_code NOT IN ('PILOT60', 'GYMAPRA60', 'PILOT-2026', 'EARLY-ACCESS') THEN
    RAISE EXCEPTION 'Invalid or expired pilot code' USING ERRCODE = '22023';
  END IF;

  SELECT a.id, a.trial_ends_at
  INTO v_account_id, v_trial_ends_at
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE g.id = p_gym_id
    AND a.owner_id = v_uid
  FOR UPDATE OF a;

  IF NOT FOUND OR v_account_id IS NULL THEN
    RAISE EXCEPTION 'Gym account not found' USING ERRCODE = 'P0002';
  END IF;

  v_new_end := greatest(coalesce(v_trial_ends_at, now()), now() + interval '60 days');

  UPDATE public.accounts
  SET trial_ends_at = v_new_end,
      subscription_tier = 'pro',
      updated_at = now()
  WHERE id = v_account_id;

  RETURN jsonb_build_object(
    'success', true,
    'subscription_tier', 'pro',
    'trial_ends_at', v_new_end
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_pilot_code_v1(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.redeem_pilot_code_v1(uuid, text) TO authenticated;
COMMIT;
