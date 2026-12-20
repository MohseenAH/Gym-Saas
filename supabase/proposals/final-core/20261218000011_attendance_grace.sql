-- FINAL-CORE-01. Apply after P1. Preserve the four-argument compatibility wrapper.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path = pg_catalog;
DO $guard$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.quick_manual_checkin_v1(uuid,uuid,uuid,boolean,text)'::regprocedure
      AND prosecdef AND encode(sha256(convert_to(replace(prosrc, chr(13), ''), 'UTF8')), 'hex') = 'd72475a74404db0b856405d223c2caa9cb648267e9d8334e2ed2dcb20445158d')
     OR to_regprocedure('gymapra_p1_private._can_staff_view_membership(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Expected FINAL-A attendance body and P1 baseline';
  END IF;
END $guard$;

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
      'error', 'Grace requires an owner, partner or assigned manager.',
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
    -- A missing current membership alone is not evidence of expiry.
    -- Keep the selected expired membership locked until the attendance write.
    PERFORM 1 FROM public.memberships ms
    WHERE ms.member_id = p_member_id
      AND ms.status IN ('expired', 'active')
      AND ms.end_date < v_today
      AND (ms.gym_id IS NULL OR ms.gym_id = p_gym_id)
      AND (ms.branch_id IS NULL OR ms.branch_id = p_branch_id)
    ORDER BY ms.end_date DESC, ms.id
    LIMIT 1 FOR SHARE OF ms;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false, 'error', 'No eligible membership. Grace requires an expired membership.',
        'is_expired', false, 'is_upcoming', false, 'needs_manager_override', false
      );
    END IF;
    IF NOT coalesce(p_is_override, false) THEN
      RETURN jsonb_build_object(
        'success', false, 'error', 'Membership expired. Authorized grace requires a reason.',
        'is_expired', true, 'is_upcoming', false, 'needs_manager_override', NOT v_can_override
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
COMMIT;
