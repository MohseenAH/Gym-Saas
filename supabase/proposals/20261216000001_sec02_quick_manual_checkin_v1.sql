-- ============================================================================
-- GymApra V2 — SEC-02 Candidate Replacement: public.quick_manual_checkin_v1
-- Status: CANDIDATE FOR OWNER REVIEW & EXECUTION (DO NOT AUTO-EXECUTE)
-- ============================================================================
-- Fixes critical live vulnerabilities:
--   1. Enforces fail-closed `user_branch_access` for manager, staff, and trainer.
--   2. Enforces `public.members` existence, branch/gym match, and `active` status.
--   3. Allows routine attendance for `trainer` (per approved SEC-01 contract).
--   4. Restricts `p_is_override = true` exclusively to `owner`, `partner`, `manager`.
--   5. Preserves signature `quick_manual_checkin_v1(uuid, uuid, uuid, boolean)`,
--      single-RPC performance, IST date, `ON CONFLICT` handling, and response JSON.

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
  v_gym_user_id uuid;
  v_gu_status text;
  v_has_branch_grant boolean := false;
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

  -- 1. Lock & verify target branch is active and belongs to the selected gym
  PERFORM 1
  FROM public.branches b
  WHERE b.id = p_branch_id
    AND b.gym_id = p_gym_id
    AND b.is_active IS TRUE
  FOR SHARE OF b;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permission denied: target branch unavailable'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Resolve caller role strictly from selected gym ownership or active gym_users row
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
      SELECT gu.id, gu.role, gu.status
      INTO STRICT v_gym_user_id, v_role, v_gu_status
      FROM public.gym_users gu
      WHERE gu.gym_id = p_gym_id
        AND gu.user_id = v_uid
      FOR SHARE OF gu;
    EXCEPTION
      WHEN no_data_found OR too_many_rows THEN
        RAISE EXCEPTION 'Permission denied: workspace access unavailable'
          USING ERRCODE = '42501';
    END;

    IF v_gu_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'Permission denied: account is suspended or inactive'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Routine attendance permitted for owner, partner, manager, staff, and trainer
  IF v_role IS NULL OR v_role NOT IN ('owner', 'partner', 'manager', 'staff', 'trainer') THEN
    RAISE EXCEPTION 'Permission denied: missing attendance capability'
      USING ERRCODE = '42501';
  END IF;

  -- 3. Fail-closed branch authorization for branch-scoped roles
  IF v_role NOT IN ('owner', 'partner') THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.user_branch_access uba
      WHERE uba.gym_user_id = v_gym_user_id
        AND uba.branch_id = p_branch_id
    ) INTO v_has_branch_grant;

    IF NOT v_has_branch_grant THEN
      RAISE EXCEPTION 'Permission denied: no branch access'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 4. Lock & verify member belongs to target branch/gym and is active
  SELECT m.id, m.branch_id, m.gym_id, m.status
  INTO v_member
  FROM public.members m
  WHERE m.id = p_member_id
  FOR SHARE OF m;

  IF NOT FOUND
     OR v_member.branch_id IS DISTINCT FROM p_branch_id
     OR (v_member.gym_id IS NOT NULL AND v_member.gym_id IS DISTINCT FROM p_gym_id) THEN
    RAISE EXCEPTION 'Permission denied or member unavailable in target branch'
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

  -- 5. Membership selection: prefer active started plan; otherwise earliest upcoming plan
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

  -- 6. Atomic daily attendance insert using UNIQUE(member_id, check_in_date)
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
