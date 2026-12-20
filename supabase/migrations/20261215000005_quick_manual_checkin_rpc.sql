-- GymApra — Dedicated Atomic Manual Check-In RPC
-- Corrected review candidate. NOT YET APPROVED FOR LIVE DEPLOYMENT.
-- Confirm capabilities.ts and isMembershipValidForAttendance before execution.
-- Conservative policy choices: active members only; trainer excluded until
-- attendance:record capability is confirmed. No branch-access fallback.
-- No new tables, columns or indexes. Previously deferred migrations are excluded.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.quick_manual_checkin_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_member_id uuid,
  p_is_override boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_is_owner boolean := false;
  v_role text;
  v_gu_status text;
  v_can_override boolean := false;
  v_member_status text;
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

  -- 1. Verify the active branch belongs to the selected gym.
  -- Hold a shared row lock until the transaction ends to prevent a concurrent
  -- branch reassignment/deactivation during this check-in.
  PERFORM 1
  FROM public.branches b
  WHERE b.id = p_branch_id
    AND b.gym_id = p_gym_id
    AND b.is_active IS TRUE
  FOR SHARE OF b;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permission denied: target branch inactive or outside gym'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Resolve the caller's role from the database, not from client input.
  SELECT EXISTS (
    SELECT 1
    FROM public.gyms g
    JOIN public.accounts a ON a.id = g.account_id
    WHERE g.id = p_gym_id
      AND a.owner_id = v_uid
  ) INTO v_is_owner;

  IF v_is_owner THEN
    v_role := 'owner';
  ELSE
    BEGIN
      SELECT gu.role, gu.status
      INTO STRICT v_role, v_gu_status
      FROM public.gym_users gu
      WHERE gu.gym_id = p_gym_id
        AND gu.user_id = v_uid
      FOR SHARE OF gu;
    EXCEPTION
      WHEN no_data_found OR too_many_rows THEN
        RAISE EXCEPTION 'Permission denied: no unambiguous staff access to this gym workspace'
          USING ERRCODE = '42501';
    END;

    IF v_gu_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'Permission denied: staff account is suspended or inactive'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Provisional allowlist: verify against capabilities.ts before deployment.
  -- Trainer is intentionally excluded until its capability is confirmed.
  IF v_role IS NULL OR v_role NOT IN ('owner', 'partner', 'manager', 'staff') THEN
    RAISE EXCEPTION 'Permission denied: missing attendance:record capability'
      USING ERRCODE = '42501';
  END IF;

  -- Apply the existing database branch boundary even for direct RPC callers.
  -- Staff without branch assignments do not receive implicit access.
  -- 4. Membership selection: prefer a started active plan; otherwise pick
  -- the earliest upcoming active plan. This follows the candidate policy
  -- and the fallback query's non-null end_date requirement.
  -- Confirm the full membership utility's semantics before deployment.
  SELECT ms.id, ms.status, ms.start_date, ms.end_date
  INTO v_ms
  FROM public.memberships ms
  WHERE ms.member_id = p_member_id
    AND ms.status = 'active'
    AND ms.end_date >= v_today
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

  -- 5. Insert using the existing unique daily attendance constraint.
  -- Caller identity is derived from auth.uid(), never a client parameter.
  INSERT INTO public.attendance (
    gym_id,
    branch_id,
    member_id,
    check_in_date,
    check_in_method,
    verified_by
  ) VALUES (
    p_gym_id,
    p_branch_id,
    p_member_id,
    v_today,
    'staff_manual',
    v_uid
  )
  ON CONFLICT (member_id, check_in_date) DO NOTHING
  RETURNING id, check_in_time INTO v_check_in_id, v_check_in_time;

  IF v_check_in_id IS NULL THEN
    -- A member may have checked in at another branch before transferring.
    -- Never return another branch's attendance ID or timestamp.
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
$function$;

REVOKE ALL ON FUNCTION public.quick_manual_checkin_v1(uuid, uuid, uuid, boolean)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.quick_manual_checkin_v1(uuid, uuid, uuid, boolean)
  TO authenticated;

COMMIT;
