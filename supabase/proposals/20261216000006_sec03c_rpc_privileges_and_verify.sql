-- ============================================================================
-- GymApra V2 — SEC-03C (SEC-03.2): Onboarding, Invitations & Attendance RPCs
-- Status: CANDIDATE PROPOSAL — DO NOT AUTO-EXECUTE WITHOUT OWNER REVIEW
-- Order: Execute 3rd (after SEC-03A and SEC-03B)
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ----------------------------------------------------------------------------
-- 1. Hardened Owner Onboarding RPC (Verified Email, Advisory Lock, Idempotent)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_owner_account(
  p_name text,
  p_gym_name text,
  p_phone text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_email_confirmed_at timestamptz;
  v_account_id uuid;
  v_gym_id uuid;
  v_branch_id uuid;
  v_clean_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_clean_gym text := nullif(btrim(coalesce(p_gym_name, '')), '');
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT u.email_confirmed_at INTO v_email_confirmed_at
  FROM auth.users u
  WHERE u.id = v_user_id;

  IF v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verified email address required before creating a gym workspace' USING ERRCODE = '42501';
  END IF;

  IF v_clean_name IS NULL OR v_clean_gym IS NULL THEN
    RAISE EXCEPTION 'Owner name and gym name are required' USING ERRCODE = '22023';
  END IF;

  -- Serialize concurrent onboarding retries for the same user
  PERFORM pg_advisory_xact_lock(hashtext('create_owner_account:' || v_user_id::text));

  INSERT INTO public.profiles (id, full_name, phone)
  VALUES (v_user_id, v_clean_name, p_phone)
  ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
      updated_at = now();

  -- Existing account compatibility: return existing workspace without altering tier/trial
  SELECT id INTO v_account_id
  FROM public.accounts
  WHERE owner_id = v_user_id
  ORDER BY created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF v_account_id IS NOT NULL THEN
    SELECT id INTO v_gym_id FROM public.gyms WHERE account_id = v_account_id ORDER BY created_at ASC LIMIT 1;
    IF v_gym_id IS NULL THEN
      INSERT INTO public.gyms (account_id, name, phone)
      VALUES (v_account_id, v_clean_gym, p_phone)
      RETURNING id INTO v_gym_id;
    END IF;

    SELECT id INTO v_branch_id FROM public.branches WHERE gym_id = v_gym_id ORDER BY created_at ASC LIMIT 1;
    IF v_branch_id IS NULL THEN
      INSERT INTO public.branches (gym_id, name)
      VALUES (v_gym_id, 'Main Branch')
      RETURNING id INTO v_branch_id;
    END IF;

    INSERT INTO public.gym_users (gym_id, user_id, role, status)
    VALUES (v_gym_id, v_user_id, 'owner', 'active')
    ON CONFLICT (gym_id, user_id) DO NOTHING;

    RETURN jsonb_build_object(
      'account_id', v_account_id,
      'gym_id', v_gym_id,
      'branch_id', v_branch_id
    );
  END IF;

  -- New business account: approved 14-day Starter trial
  INSERT INTO public.accounts (owner_id, subscription_tier, trial_ends_at)
  VALUES (v_user_id, 'starter', now() + interval '14 days')
  RETURNING id INTO v_account_id;

  INSERT INTO public.gyms (account_id, name, phone)
  VALUES (v_account_id, v_clean_gym, p_phone)
  RETURNING id INTO v_gym_id;

  INSERT INTO public.branches (gym_id, name)
  VALUES (v_gym_id, 'Main Branch')
  RETURNING id INTO v_branch_id;

  INSERT INTO public.gym_users (gym_id, user_id, role, status)
  VALUES (v_gym_id, v_user_id, 'owner', 'active')
  ON CONFLICT (gym_id, user_id) DO NOTHING;

  RETURN jsonb_build_object(
    'account_id', v_account_id,
    'gym_id', v_gym_id,
    'branch_id', v_branch_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_owner_account_v2(
  p_full_name text,
  p_gym_name text,
  p_phone text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN public.create_owner_account(p_full_name, p_gym_name, p_phone);
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Contain Legacy accept_invitation & Minimize verify_invitation_token
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accept_invitation(
  p_token_hash text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_inv record;
  v_existing record;
  v_gym_user_id uuid;
  v_branch_id uuid;
  v_inviter_authorized boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT email, email_confirmed_at
  INTO v_user_email, v_email_confirmed_at
  FROM auth.users
  WHERE id = v_user_id;

  IF v_user_email IS NULL OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verified email address required to accept invitation' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_inv
  FROM public.invitations
  WHERE token_hash = p_token_hash
    AND status = 'pending'
    AND expires_at > now()
  FOR UPDATE;

  IF v_inv IS NULL THEN
    RAISE EXCEPTION 'Invalid or expired invitation';
  END IF;

  IF v_inv.type <> 'staff' OR v_inv.role = 'member' THEN
    RAISE EXCEPTION 'Member portal claim is temporarily disabled pending Batch 07';
  END IF;

  IF v_inv.role NOT IN ('partner', 'manager', 'staff', 'trainer') THEN
    RAISE EXCEPTION 'Unsupported or privileged invitation role';
  END IF;

  IF v_inv.email IS NULL OR lower(btrim(v_inv.email)) <> lower(btrim(v_user_email)) THEN
    RAISE EXCEPTION 'Invitation email does not match authenticated user' USING ERRCODE = '42501';
  END IF;

  -- Role-appropriate current inviter authority (only true owner can invite partner)
  IF v_inv.role = 'partner' THEN
    v_inviter_authorized := (public._get_gym_owner_id(v_inv.gym_id) = v_inv.invited_by);
  ELSE
    SELECT (
      public._get_gym_owner_id(v_inv.gym_id) = v_inv.invited_by
      OR EXISTS (
        SELECT 1
        FROM public.gym_users gu_inv
        WHERE gu_inv.gym_id = v_inv.gym_id
          AND gu_inv.user_id = v_inv.invited_by
          AND gu_inv.role = 'partner'
          AND gu_inv.status = 'active'
      )
    ) INTO v_inviter_authorized;
  END IF;

  IF v_inviter_authorized IS NOT TRUE THEN
    RAISE EXCEPTION 'Inviter no longer holds authority for this invitation role' USING ERRCODE = '42501';
  END IF;

  IF public._get_gym_owner_id(v_inv.gym_id) = v_user_id THEN
    RAISE EXCEPTION 'Account owner cannot be modified via staff invitation' USING ERRCODE = '42501';
  END IF;

  SELECT id, status, role
  INTO v_existing
  FROM public.gym_users
  WHERE gym_id = v_inv.gym_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.status = 'suspended' THEN
      RAISE EXCEPTION 'Suspended staff cannot be reactivated via invitation' USING ERRCODE = '42501';
    END IF;
    RAISE EXCEPTION 'User already holds an active staff membership in this gym' USING ERRCODE = '42501';
  END IF;

  IF v_inv.role IN ('manager', 'staff', 'trainer') THEN
    IF v_inv.branch_ids IS NULL OR cardinality(v_inv.branch_ids) = 0 THEN
      RAISE EXCEPTION 'Branch-scoped staff invitations require at least one active branch';
    END IF;

    FOREACH v_branch_id IN ARRAY v_inv.branch_ids
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM public.branches b
        WHERE b.id = v_branch_id
          AND b.gym_id = v_inv.gym_id
          AND b.is_active IS TRUE
      ) THEN
        RAISE EXCEPTION 'Invitation contains an invalid or inactive branch assignment';
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.gym_users (gym_id, user_id, role, status)
  VALUES (v_inv.gym_id, v_user_id, v_inv.role, 'active')
  RETURNING id INTO v_gym_user_id;

  IF v_inv.role IN ('manager', 'staff', 'trainer') THEN
    FOREACH v_branch_id IN ARRAY v_inv.branch_ids
    LOOP
      INSERT INTO public.user_branch_access (gym_user_id, branch_id)
      VALUES (v_gym_user_id, v_branch_id)
      ON CONFLICT (gym_user_id, branch_id) DO NOTHING;
    END LOOP;
  END IF;

  UPDATE public.invitations
  SET status = 'accepted',
      accepted_at = now()
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'success', true,
    'type', 'staff',
    'gym_id', v_inv.gym_id,
    'role', v_inv.role
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_invitation_token(
  p_token_hash text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inv record;
  v_gym_name text;
BEGIN
  SELECT id, gym_id, type, role
  INTO v_inv
  FROM public.invitations
  WHERE token_hash = p_token_hash
    AND status = 'pending'
    AND expires_at > now();

  IF v_inv IS NULL THEN
    RETURN jsonb_build_object('valid', false, 'error', 'Invitation expired or not found');
  END IF;

  SELECT name INTO v_gym_name FROM public.gyms WHERE id = v_inv.gym_id;

  RETURN jsonb_build_object(
    'valid', true,
    'gym_name', v_gym_name,
    'type', v_inv.type,
    'role', v_inv.role
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_invitation_token_v2(
  p_token_hash text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN public.verify_invitation_token(p_token_hash);
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Secure Member Self-Check-In RPC (SEC-02 Parity + Atomic Duplicate Handling)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.member_self_checkin_v1(
  p_gym_id uuid,
  p_member_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_match_count integer;
  v_member record;
  v_existing record;
  v_ms record;
  v_inserted record;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Authentication required');
  END IF;

  IF p_member_id IS NOT NULL THEN
    SELECT m.id, m.branch_id, m.status, b.is_active AS branch_active
    INTO v_member
    FROM public.members m
    JOIN public.branches b ON b.id = m.branch_id
    WHERE m.id = p_member_id
      AND b.gym_id = p_gym_id
      AND m.user_id = v_uid
    FOR SHARE OF m;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Member profile not linked to your account in this gym');
    END IF;
  ELSE
    SELECT count(*)
    INTO v_match_count
    FROM public.members m
    JOIN public.branches b ON b.id = m.branch_id
    WHERE b.gym_id = p_gym_id
      AND m.user_id = v_uid;

    IF v_match_count = 0 THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'No member profile found for this gym');
    ELSIF v_match_count > 1 THEN
      RETURN jsonb_build_object('success', false, 'code', 'ambiguous', 'error', 'Multiple member profiles found; specify member');
    END IF;

    SELECT m.id, m.branch_id, m.status, b.is_active AS branch_active
    INTO v_member
    FROM public.members m
    JOIN public.branches b ON b.id = m.branch_id
    WHERE b.gym_id = p_gym_id
      AND m.user_id = v_uid
    FOR SHARE OF m;
  END IF;

  IF v_member.status <> 'active' OR v_member.branch_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'code', 'inactive', 'error', 'Active member and branch required to check in');
  END IF;

  SELECT ms.id, ms.start_date, ms.end_date
  INTO v_ms
  FROM public.memberships ms
  WHERE ms.member_id = v_member.id
    AND ms.gym_id = p_gym_id
    AND ms.status = 'active'
    AND ms.end_date >= v_today
  ORDER BY (ms.start_date <= v_today) DESC, ms.end_date DESC
  LIMIT 1
  FOR SHARE OF ms;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'expired', 'is_expired', true, 'error', 'No active membership found. Please renew before checking in.');
  END IF;

  IF v_ms.start_date > v_today THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'upcoming',
      'is_upcoming', true,
      'is_expired', false,
      'error', 'Membership starts on ' || to_char(v_ms.start_date, 'YYYY-MM-DD') || '. Early check-in is not permitted.'
    );
  END IF;

  -- Atomic insert with concurrent unique conflict handling
  INSERT INTO public.attendance (gym_id, branch_id, member_id, check_in_date, check_in_method)
  VALUES (p_gym_id, v_member.branch_id, v_member.id, v_today, 'member_portal')
  ON CONFLICT (member_id, check_in_date) DO NOTHING
  RETURNING id, check_in_time INTO v_inserted;

  IF v_inserted.id IS NULL THEN
    SELECT a.id, a.check_in_time
    INTO v_existing
    FROM public.attendance a
    WHERE a.member_id = v_member.id
      AND a.gym_id = p_gym_id
      AND a.check_in_date = v_today;

    RETURN jsonb_build_object(
      'success', true,
      'already_checked_in', true,
      'check_in_id', v_existing.id,
      'check_in_time', v_existing.check_in_time,
      'message', 'You have already checked in today!'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'already_checked_in', false,
    'check_in_id', v_inserted.id,
    'check_in_time', v_inserted.check_in_time,
    'message', 'Checked in successfully'
  );
END;
$function$;

-- ----------------------------------------------------------------------------
-- 4. Hardened Attendance Undo RPC (Locks auth + branch rows; same-day only)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.undo_attendance_checkin_v1(uuid, uuid, text);

CREATE OR REPLACE FUNCTION public.undo_attendance_checkin_v1(
  p_gym_id uuid,
  p_attendance_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_is_account_owner boolean := false;
  v_role text;
  v_gym_user_id uuid;
  v_att record;
  v_att_gym_id uuid;
  v_branch_active boolean;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_attendance_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Authentication and identifiers required');
  END IF;

  v_is_account_owner := (public._get_gym_owner_id(p_gym_id) = v_uid);

  IF v_is_account_owner THEN
    v_role := 'owner';
  ELSE
    SELECT gu.id, gu.role
    INTO v_gym_user_id, v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_uid
      AND gu.status = 'active'
      AND gu.role IN ('partner', 'manager')
    FOR SHARE OF gu;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Owner, partner, or manager access required to undo attendance');
    END IF;
  END IF;

  SELECT att.id, att.gym_id, att.branch_id, att.check_in_date
  INTO v_att
  FROM public.attendance att
  WHERE att.id = p_attendance_id
  FOR UPDATE OF att;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', true, 'code', 'already_removed', 'already_removed', true, 'attendance_id', p_attendance_id);
  END IF;

  SELECT b.gym_id, b.is_active
  INTO v_att_gym_id, v_branch_active
  FROM public.branches b
  WHERE b.id = v_att.branch_id
  FOR SHARE OF b;

  IF COALESCE(v_att.gym_id, v_att_gym_id) IS DISTINCT FROM p_gym_id OR v_att_gym_id IS DISTINCT FROM p_gym_id THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Attendance record does not belong to this gym');
  END IF;

  IF v_branch_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Cannot undo attendance in an inactive branch');
  END IF;

  IF v_role = 'manager' THEN
    PERFORM 1
    FROM public.user_branch_access uba
    WHERE uba.gym_user_id = v_gym_user_id
      AND uba.branch_id = v_att.branch_id
    FOR SHARE OF uba;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Branch access denied for attendance undo');
    END IF;
  END IF;

  IF v_att.check_in_date <> v_today THEN
    RETURN jsonb_build_object('success', false, 'code', 'date_locked', 'error', 'Only today''s attendance check-ins can be undone');
  END IF;

  DELETE FROM public.attendance WHERE id = p_attendance_id;

  RETURN jsonb_build_object('success', true, 'code', 'undone', 'attendance_id', p_attendance_id);
END;
$function$;

-- ----------------------------------------------------------------------------
-- 5. Restrict RPC Execute Privileges
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.accept_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_staff_invitation_v2(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_staff_invitation_v2(text) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_member_claim_v2(text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.verify_invitation_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_invitation_token(text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.verify_invitation_token_v2(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_invitation_token_v2(text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.create_owner_account(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_owner_account(text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.create_owner_account_v2(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_owner_account_v2(text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.member_self_checkin_v1(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.member_self_checkin_v1(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.undo_attendance_checkin_v1(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_attendance_checkin_v1(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.sync_gym_id_from_branch() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_memberships_gym_and_branch() FROM PUBLIC, anon, authenticated;

COMMIT;
