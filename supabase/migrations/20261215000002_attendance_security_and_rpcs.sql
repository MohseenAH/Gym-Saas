-- GymApra V2 — Batch 03-B1: Attendance Security Hardening, Audit Columns & Atomic RPCs
-- Candidate Migration (Ordered after 20261215000001_qm02_payment_idempotency_and_enroll_concurrency.sql)
-- Do NOT execute directly against production without owner review and 05_inspect_attendance_live_db.sql output.
--
-- Features:
--   1. Adds nullable audit columns (is_override, override_reason, membership_id) on public.attendance
--      without backfilling legacy NULLs as false.
--   2. Adds internal private helper public._eval_attendance_membership(...) for deterministic contract ranking.
--   3. Adds atomic SECURITY DEFINER RPCs:
--        - public.record_attendance_checkin_v1(...)
--        - public.undo_attendance_checkin_v1(...)
--        - public.member_self_checkin_v1(...)
--        - public.get_attendance_register_v1(...)
--        - public.get_attendance_history_v1(...)
--   4. Hardens direct attendance RLS policies immediately to close member_portal eligibility bypass,
--      inactive/wrong-branch inserts, arbitrary updates, and historical deletions while preserving
--      rolling-deploy compatibility with legacy callers prior to full RPC cutover.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ============================================================================
-- 1. Attendance Audit Columns & Constraints (Preserving Legacy Unknown State)
-- ============================================================================
ALTER TABLE public.attendance
  ADD COLUMN IF NOT EXISTS is_override boolean,
  ADD COLUMN IF NOT EXISTS override_reason text,
  ADD COLUMN IF NOT EXISTS membership_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'attendance_membership_id_fkey'
      AND conrelid = 'public.attendance'::regclass
  ) THEN
    ALTER TABLE public.attendance
      ADD CONSTRAINT attendance_membership_id_fkey
      FOREIGN KEY (membership_id) REFERENCES public.memberships(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'attendance_override_reason_consistency'
      AND conrelid = 'public.attendance'::regclass
  ) THEN
    -- Legacy rows have is_override IS NULL AND override_reason IS NULL -> passes cleanly.
    -- New overrides (is_override = true) require a trimmed 1..300 char reason.
    -- Non-overrides (false) and legacy (NULL) must have override_reason IS NULL.
    ALTER TABLE public.attendance
      ADD CONSTRAINT attendance_override_reason_consistency
      CHECK (
        (is_override IS TRUE AND override_reason IS NOT NULL AND char_length(btrim(override_reason)) BETWEEN 1 AND 300)
        OR (is_override IS DISTINCT FROM true AND override_reason IS NULL)
      );
  END IF;
END $$;

COMMENT ON COLUMN public.attendance.is_override IS
  'TRUE if recorded via authorized expired-membership override; FALSE if valid membership; NULL for pre-migration legacy rows whose override state was not stored.';

COMMENT ON COLUMN public.attendance.override_reason IS
  'Mandatory 1-300 char reason persisted when is_override = true; NULL otherwise.';

COMMENT ON COLUMN public.attendance.membership_id IS
  'Snapshot reference to the evaluated memberships row at check-in time (nullable for legacy or no-membership rows).';

CREATE INDEX IF NOT EXISTS idx_attendance_membership_id
  ON public.attendance (membership_id)
  WHERE membership_id IS NOT NULL;

-- ============================================================================
-- 2. Private Membership Eligibility Evaluation Helper (Not Exposed to Clients)
-- ============================================================================
CREATE OR REPLACE FUNCTION public._eval_attendance_membership(
  p_member_id uuid,
  p_today date
) RETURNS TABLE (
  eligibility_code text,
  membership_id uuid,
  plan_name text,
  start_date date,
  end_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_row record;
BEGIN
  -- Deterministic single-row ranking over non-cancelled contracts for the member:
  --   1. Active contract covering p_today (longest end_date first)
  --   2. Active upcoming contract starting after p_today (earliest start_date first)
  --   3. Frozen contract (latest end_date first)
  --   4. Expired / completed / past-end active contract (latest end_date first)
  SELECT
    ms.id,
    ms.status,
    ms.start_date,
    ms.end_date,
    mp.name AS plan_name,
    CASE
      WHEN ms.status = 'active' AND ms.start_date <= p_today AND ms.end_date >= p_today THEN 1
      WHEN ms.status = 'active' AND ms.start_date > p_today THEN 2
      WHEN ms.status = 'frozen' THEN 3
      ELSE 4
    END AS rank_order
  INTO v_row
  FROM public.memberships ms
  LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
  WHERE ms.member_id = p_member_id
    AND ms.status IN ('active', 'frozen', 'expired', 'completed')
  ORDER BY
    CASE
      WHEN ms.status = 'active' AND ms.start_date <= p_today AND ms.end_date >= p_today THEN 1
      WHEN ms.status = 'active' AND ms.start_date > p_today THEN 2
      WHEN ms.status = 'frozen' THEN 3
      ELSE 4
    END ASC,
    CASE
      WHEN ms.status = 'active' AND ms.start_date > p_today THEN ms.start_date
      ELSE NULL
    END ASC NULLS LAST,
    ms.end_date DESC,
    ms.created_at DESC
  LIMIT 1
  FOR SHARE OF ms;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'no_membership'::text, NULL::uuid, NULL::text, NULL::date, NULL::date;
    RETURN;
  END IF;

  IF v_row.rank_order = 1 THEN
    RETURN QUERY SELECT 'eligible'::text, v_row.id, v_row.plan_name, v_row.start_date, v_row.end_date;
  ELSIF v_row.rank_order = 2 THEN
    RETURN QUERY SELECT 'membership_upcoming'::text, v_row.id, v_row.plan_name, v_row.start_date, v_row.end_date;
  ELSIF v_row.rank_order = 3 THEN
    RETURN QUERY SELECT 'membership_frozen'::text, v_row.id, v_row.plan_name, v_row.start_date, v_row.end_date;
  ELSE
    RETURN QUERY SELECT 'membership_expired'::text, v_row.id, v_row.plan_name, v_row.start_date, v_row.end_date;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public._eval_attendance_membership(uuid, date) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. Atomic Staff Check-In RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.record_attendance_checkin_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_member_id uuid,
  p_is_override boolean DEFAULT false,
  p_override_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_is_account_owner boolean := false;
  v_role text;
  v_gym_user_id uuid;
  v_branch_name text;
  v_member record;
  v_existing record;
  v_eval record;
  v_is_override boolean := false;
  v_reason text := NULL;
  v_inserted record;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL OR p_member_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'forbidden',
      'error', 'Authentication and valid identifiers required'
    );
  END IF;

  -- Verify gym, account ownership, and active target branch in single step
  SELECT
    b.name,
    (a.owner_id = v_uid)
  INTO v_branch_name, v_is_account_owner
  FROM public.branches b
  JOIN public.gyms g ON g.id = b.gym_id
  JOIN public.accounts a ON a.id = g.account_id
  WHERE b.id = p_branch_id
    AND b.gym_id = p_gym_id
    AND b.is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'forbidden',
      'error', 'Unauthorized gym or inactive branch'
    );
  END IF;

  IF v_is_account_owner THEN
    v_role := 'owner';
  ELSE
    SELECT gu.id, gu.role
    INTO v_gym_user_id, v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_uid
      AND gu.status = 'active'
      AND gu.role IN ('owner', 'partner', 'manager', 'staff', 'trainer');

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'forbidden',
        'error', 'Active staff permission required to record attendance'
      );
    END IF;

    -- Require explicit branch authorization for scoped roles (matches has_branch_access)
    IF v_role IN ('manager', 'staff', 'trainer') THEN
      PERFORM 1
      FROM public.user_branch_access uba
      WHERE uba.gym_user_id = v_gym_user_id
        AND uba.branch_id = p_branch_id;

      IF NOT FOUND THEN
        RETURN jsonb_build_object(
          'success', false,
          'code', 'forbidden',
          'error', 'Branch access required to record attendance'
        );
      END IF;
    END IF;
  END IF;

  -- Verify member belongs to p_gym_id AND p_branch_id (row-level FOR SHARE prevents concurrent branch transfer)
  SELECT m.id, m.branch_id, m.status
  INTO v_member
  FROM public.members m
  JOIN public.branches mb ON mb.id = m.branch_id
  WHERE m.id = p_member_id
    AND mb.gym_id = p_gym_id
  FOR SHARE OF m;

  IF NOT FOUND OR v_member.branch_id <> p_branch_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'forbidden',
      'error', 'Member not accessible in target branch'
    );
  END IF;

  -- Enforce active member status
  IF v_member.status = 'suspended' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'member_suspended',
      'error', 'Member account is suspended'
    );
  ELSIF v_member.status <> 'active' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'member_inactive',
      'error', 'Member account is inactive'
    );
  END IF;

  -- Fast idempotent check if member is already checked in today (IST)
  SELECT
    att.id,
    att.check_in_time,
    att.check_in_method,
    att.is_override,
    att.override_reason,
    att.membership_id
  INTO v_existing
  FROM public.attendance att
  WHERE att.member_id = p_member_id
    AND att.check_in_date = v_today;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'code', 'already_checked_in',
      'already_checked_in', true,
      'attendance_id', v_existing.id,
      'member_id', p_member_id,
      'branch_id', p_branch_id,
      'branch_name', v_branch_name,
      'check_in_date', v_today,
      'check_in_time', v_existing.check_in_time,
      'check_in_method', v_existing.check_in_method,
      'is_override', v_existing.is_override,
      'override_reason', v_existing.override_reason,
      'membership_id', v_existing.membership_id
    );
  END IF;

  -- Evaluate deterministic membership eligibility under FOR SHARE row lock
  SELECT *
  INTO v_eval
  FROM public._eval_attendance_membership(p_member_id, v_today);

  IF v_eval.eligibility_code = 'eligible' THEN
    v_is_override := false;
    v_reason := NULL;
  ELSIF v_eval.eligibility_code = 'membership_upcoming' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'membership_upcoming',
      'error', 'Membership starts on ' || v_eval.start_date::text || '. Early check-in is not permitted.',
      'start_date', v_eval.start_date
    );
  ELSIF v_eval.eligibility_code = 'membership_frozen' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'membership_frozen',
      'error', 'Membership is frozen. Unfreeze the plan before checking in.'
    );
  ELSIF v_eval.eligibility_code = 'no_membership' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'no_membership',
      'error', 'No active membership plan on record. Assign a plan before checking in.'
    );
  ELSE
    -- v_eval.eligibility_code = 'membership_expired'
    IF NOT coalesce(p_is_override, false) THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'membership_expired',
        'error', 'Membership expired on ' || coalesce(v_eval.end_date::text, 'record') || '. Please renew or use manager override.',
        'end_date', v_eval.end_date,
        'can_override', (v_role IN ('owner', 'partner', 'manager'))
      );
    END IF;

    IF v_role NOT IN ('owner', 'partner', 'manager') THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'override_not_permitted',
        'error', 'Owner, partner, or manager authorization required to override expired membership.'
      );
    END IF;

    v_reason := nullif(btrim(coalesce(p_override_reason, '')), '');
    IF v_reason IS NULL OR char_length(v_reason) > 300 THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'invalid_override_reason',
        'error', 'A non-empty override reason (up to 300 characters) is required.'
      );
    END IF;

    v_is_override := true;
  END IF;

  -- Conflict-safe insert enforcing one-check-in-per-member-per-IST-day invariant
  -- check_in_method is strictly server-authored ('staff_manual')
  INSERT INTO public.attendance (
    gym_id,
    branch_id,
    member_id,
    membership_id,
    check_in_date,
    check_in_method,
    verified_by,
    status,
    is_override,
    override_reason
  ) VALUES (
    p_gym_id,
    p_branch_id,
    p_member_id,
    v_eval.membership_id,
    v_today,
    'staff_manual',
    v_uid,
    'checked_in',
    v_is_override,
    v_reason
  )
  ON CONFLICT ON CONSTRAINT attendance_member_id_check_in_date_key DO NOTHING
  RETURNING
    id,
    check_in_time,
    check_in_method,
    is_override,
    override_reason,
    membership_id
  INTO v_inserted;

  IF NOT FOUND THEN
    -- Concurrent check-in won the race: return consistent already_checked_in response
    SELECT
      att.id,
      att.check_in_time,
      att.check_in_method,
      att.is_override,
      att.override_reason,
      att.membership_id
    INTO v_existing
    FROM public.attendance att
    WHERE att.member_id = p_member_id
      AND att.check_in_date = v_today;

    RETURN jsonb_build_object(
      'success', true,
      'code', 'already_checked_in',
      'already_checked_in', true,
      'attendance_id', v_existing.id,
      'member_id', p_member_id,
      'branch_id', p_branch_id,
      'branch_name', v_branch_name,
      'check_in_date', v_today,
      'check_in_time', v_existing.check_in_time,
      'check_in_method', v_existing.check_in_method,
      'is_override', v_existing.is_override,
      'override_reason', v_existing.override_reason,
      'membership_id', v_existing.membership_id
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'checked_in',
    'already_checked_in', false,
    'attendance_id', v_inserted.id,
    'member_id', p_member_id,
    'branch_id', p_branch_id,
    'branch_name', v_branch_name,
    'check_in_date', v_today,
    'check_in_time', v_inserted.check_in_time,
    'check_in_method', v_inserted.check_in_method,
    'is_override', v_inserted.is_override,
    'override_reason', v_inserted.override_reason,
    'membership_id', v_inserted.membership_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.record_attendance_checkin_v1(uuid, uuid, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_attendance_checkin_v1(uuid, uuid, uuid, boolean, text) TO authenticated;

-- ============================================================================
-- 4. Atomic Undo Check-In RPC (Same-Day IST + Ownership & Role Enforcement)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.undo_attendance_checkin_v1(
  p_gym_id uuid,
  p_attendance_id uuid,
  p_undo_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_is_account_owner boolean := false;
  v_role text;
  v_gym_user_id uuid;
  v_att record;
  v_att_gym_id uuid;
  v_reason text := nullif(btrim(coalesce(p_undo_reason, '')), '');
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_attendance_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'forbidden',
      'error', 'Authentication and identifiers required'
    );
  END IF;

  IF v_reason IS NOT NULL AND char_length(v_reason) > 300 THEN
    v_reason := left(v_reason, 300);
  END IF;

  -- Verify actor membership/role in target gym
  SELECT (a.owner_id = v_uid)
  INTO v_is_account_owner
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE g.id = p_gym_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'forbidden',
      'error', 'Workspace not found'
    );
  END IF;

  IF v_is_account_owner THEN
    v_role := 'owner';
  ELSE
    SELECT gu.id, gu.role
    INTO v_gym_user_id, v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_uid
      AND gu.status = 'active'
      AND gu.role IN ('owner', 'partner', 'manager', 'staff', 'trainer');

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'forbidden',
        'error', 'Staff access required to undo attendance'
      );
    END IF;
  END IF;

  -- Lock attendance row if it exists
  SELECT
    att.id,
    att.gym_id,
    att.branch_id,
    att.member_id,
    att.membership_id,
    att.check_in_date,
    att.check_in_time,
    att.check_in_method,
    att.verified_by,
    att.is_override,
    att.override_reason
  INTO v_att
  FROM public.attendance att
  WHERE att.id = p_attendance_id
  FOR UPDATE OF att;

  IF NOT FOUND THEN
    -- Idempotent behavior when already removed (for authorized gym staff)
    RETURN jsonb_build_object(
      'success', true,
      'code', 'already_removed',
      'already_removed', true,
      'attendance_id', p_attendance_id
    );
  END IF;

  -- Derive authoritative gym_id even if legacy row had null gym_id
  v_att_gym_id := coalesce(
    v_att.gym_id,
    (SELECT b.gym_id FROM public.branches b WHERE b.id = v_att.branch_id)
  );

  IF v_att_gym_id IS DISTINCT FROM p_gym_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'forbidden',
      'error', 'Attendance record does not belong to this gym'
    );
  END IF;

  -- Enforce branch authorization for scoped roles
  IF v_role IN ('manager', 'staff', 'trainer') THEN
    PERFORM 1
    FROM public.user_branch_access uba
    WHERE uba.gym_user_id = v_gym_user_id
      AND uba.branch_id = v_att.branch_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'forbidden',
        'error', 'Branch access required to undo this attendance record'
      );
    END IF;
  END IF;

  -- Strict same-day IST restriction
  IF v_att.check_in_date <> v_today THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'historical_undo_forbidden',
      'error', 'Only today''s attendance check-ins can be undone'
    );
  END IF;

  -- Ownership / role restriction:
  --   owner/partner/manager: can undo any same-day check-in in authorized branch scope
  --   staff/trainer: can undo only their own staff_manual check-in (never portal or colleagues')
  IF v_role IN ('staff', 'trainer') THEN
    IF v_att.check_in_method <> 'staff_manual' OR v_att.verified_by IS DISTINCT FROM v_uid THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'undo_not_permitted',
        'error', 'You can only undo your own same-day manual check-ins'
      );
    END IF;
  END IF;

  DELETE FROM public.attendance
  WHERE id = v_att.id;

  -- Persist immutable undo evidence if optional audit log table is deployed
  IF to_regclass('public.attendance_audit_logs') IS NOT NULL THEN
    INSERT INTO public.attendance_audit_logs (
      gym_id,
      branch_id,
      member_id,
      attendance_id,
      membership_id,
      action,
      actor_user_id,
      actor_role,
      check_in_date,
      original_check_in_time,
      original_check_in_method,
      original_verified_by,
      original_is_override,
      original_override_reason,
      action_reason
    ) VALUES (
      v_att_gym_id,
      v_att.branch_id,
      v_att.member_id,
      v_att.id,
      v_att.membership_id,
      'undo',
      v_uid,
      v_role,
      v_att.check_in_date,
      v_att.check_in_time,
      v_att.check_in_method,
      v_att.verified_by,
      v_att.is_override,
      v_att.override_reason,
      v_reason
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'undone',
    'already_removed', false,
    'attendance_id', v_att.id,
    'member_id', v_att.member_id,
    'branch_id', v_att.branch_id,
    'check_in_date', v_att.check_in_date,
    'check_in_time', v_att.check_in_time,
    'check_in_method', v_att.check_in_method
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.undo_attendance_checkin_v1(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.undo_attendance_checkin_v1(uuid, uuid, text) TO authenticated;

-- ============================================================================
-- 5. Member Self-Check-In RPC (Hardened Portal Compatibility, Zero Override)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.member_self_checkin_v1(
  p_gym_id uuid,
  p_member_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_match_count integer;
  v_member record;
  v_existing record;
  v_eval record;
  v_inserted record;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'forbidden',
      'error', 'Authentication required'
    );
  END IF;

  IF p_member_id IS NOT NULL THEN
    SELECT
      m.id,
      m.branch_id,
      m.status,
      b.name AS branch_name,
      b.is_active AS branch_active
    INTO v_member
    FROM public.members m
    JOIN public.branches b ON b.id = m.branch_id
    WHERE m.id = p_member_id
      AND b.gym_id = p_gym_id
      AND m.user_id = v_uid
    FOR SHARE OF m;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'forbidden',
        'error', 'Member profile not linked to your account in this gym'
      );
    END IF;
  ELSE
    SELECT count(*)
    INTO v_match_count
    FROM public.members m
    JOIN public.branches b ON b.id = m.branch_id
    WHERE b.gym_id = p_gym_id
      AND m.user_id = v_uid;

    IF v_match_count = 0 THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'forbidden',
        'error', 'No member profile found for this gym'
      );
    ELSIF v_match_count > 1 THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'ambiguous_member_profile',
        'error', 'Multiple member profiles are linked to this account. Please specify your branch profile or contact reception.'
      );
    END IF;

    SELECT
      m.id,
      m.branch_id,
      m.status,
      b.name AS branch_name,
      b.is_active AS branch_active
    INTO v_member
    FROM public.members m
    JOIN public.branches b ON b.id = m.branch_id
    WHERE b.gym_id = p_gym_id
      AND m.user_id = v_uid
    FOR SHARE OF m;
  END IF;

  IF NOT v_member.branch_active THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'forbidden',
      'error', 'Member branch is inactive'
    );
  END IF;

  IF v_member.status = 'suspended' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'member_suspended',
      'error', 'Your membership profile is suspended. Please contact reception.'
    );
  ELSIF v_member.status <> 'active' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'member_inactive',
      'error', 'Your membership profile is inactive. Please contact reception.'
    );
  END IF;

  -- Idempotent today check
  SELECT
    att.id,
    att.check_in_time,
    att.check_in_method,
    att.membership_id
  INTO v_existing
  FROM public.attendance att
  WHERE att.member_id = v_member.id
    AND att.check_in_date = v_today;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'code', 'already_checked_in',
      'already_checked_in', true,
      'attendance_id', v_existing.id,
      'member_id', v_member.id,
      'branch_id', v_member.branch_id,
      'branch_name', v_member.branch_name,
      'check_in_date', v_today,
      'check_in_time', v_existing.check_in_time,
      'check_in_method', v_existing.check_in_method,
      'membership_id', v_existing.membership_id
    );
  END IF;

  -- Strictly require current active membership (never override)
  SELECT *
  INTO v_eval
  FROM public._eval_attendance_membership(v_member.id, v_today);

  IF v_eval.eligibility_code <> 'eligible' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', v_eval.eligibility_code,
      'error', CASE v_eval.eligibility_code
        WHEN 'membership_upcoming' THEN 'Your membership starts on ' || v_eval.start_date::text || '.'
        WHEN 'membership_frozen' THEN 'Your membership is currently frozen.'
        WHEN 'membership_expired' THEN 'Your membership expired on ' || coalesce(v_eval.end_date::text, 'record') || '. Please renew at reception.'
        ELSE 'No active membership plan found. Please contact reception.'
      END,
      'start_date', v_eval.start_date,
      'end_date', v_eval.end_date
    );
  END IF;

  INSERT INTO public.attendance (
    gym_id,
    branch_id,
    member_id,
    membership_id,
    check_in_date,
    check_in_method,
    verified_by,
    status,
    is_override,
    override_reason
  ) VALUES (
    p_gym_id,
    v_member.branch_id,
    v_member.id,
    v_eval.membership_id,
    v_today,
    'member_portal',
    NULL,
    'checked_in',
    false,
    NULL
  )
  ON CONFLICT ON CONSTRAINT attendance_member_id_check_in_date_key DO NOTHING
  RETURNING id, check_in_time, check_in_method, membership_id
  INTO v_inserted;

  IF NOT FOUND THEN
    SELECT att.id, att.check_in_time, att.check_in_method, att.membership_id
    INTO v_existing
    FROM public.attendance att
    WHERE att.member_id = v_member.id
      AND att.check_in_date = v_today;

    RETURN jsonb_build_object(
      'success', true,
      'code', 'already_checked_in',
      'already_checked_in', true,
      'attendance_id', v_existing.id,
      'member_id', v_member.id,
      'branch_id', v_member.branch_id,
      'branch_name', v_member.branch_name,
      'check_in_date', v_today,
      'check_in_time', v_existing.check_in_time,
      'check_in_method', v_existing.check_in_method,
      'membership_id', v_existing.membership_id
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'checked_in',
    'already_checked_in', false,
    'attendance_id', v_inserted.id,
    'member_id', v_member.id,
    'branch_id', v_member.branch_id,
    'branch_name', v_member.branch_name,
    'check_in_date', v_today,
    'check_in_time', v_inserted.check_in_time,
    'check_in_method', v_inserted.check_in_method,
    'membership_id', v_inserted.membership_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.member_self_checkin_v1(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.member_self_checkin_v1(uuid, uuid) TO authenticated;

-- ============================================================================
-- 6. Compact Register & History Read RPCs (Bypasses 1,000-Row PostgREST Cap & Eliminates Global Profiles Scan)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_attendance_register_v1(
  p_gym_id uuid,
  p_branch_id uuid DEFAULT NULL,
  p_include_inactive boolean DEFAULT false,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT NULL,
  p_offset integer DEFAULT 0
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_is_account_owner boolean := false;
  v_role text;
  v_gym_user_id uuid;
  v_branch_ids uuid[];
  v_search_norm text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_search_digits text := nullif(regexp_replace(coalesce(p_search, ''), '[^0-9]', '', 'g'), '');
  v_total_count integer := 0;
  v_present_count integer := 0;
  v_members jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Authentication required');
  END IF;

  SELECT (a.owner_id = v_uid)
  INTO v_is_account_owner
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE g.id = p_gym_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Gym not found');
  END IF;

  IF v_is_account_owner THEN
    v_role := 'owner';
  ELSE
    SELECT gu.id, gu.role
    INTO v_gym_user_id, v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_uid
      AND gu.status = 'active'
      AND gu.role IN ('owner', 'partner', 'manager', 'staff', 'trainer');

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Staff access required');
    END IF;
  END IF;

  IF v_role IN ('owner', 'partner') THEN
    SELECT array_agg(b.id ORDER BY b.created_at ASC)
    INTO v_branch_ids
    FROM public.branches b
    WHERE b.gym_id = p_gym_id
      AND b.is_active = true
      AND (p_branch_id IS NULL OR b.id = p_branch_id);
  ELSE
    SELECT array_agg(b.id ORDER BY b.created_at ASC)
    INTO v_branch_ids
    FROM public.branches b
    JOIN public.user_branch_access uba ON uba.branch_id = b.id
    WHERE b.gym_id = p_gym_id
      AND b.is_active = true
      AND uba.gym_user_id = v_gym_user_id
      AND (p_branch_id IS NULL OR b.id = p_branch_id);
  END IF;

  IF v_branch_ids IS NULL OR array_length(v_branch_ids, 1) IS NULL THEN
    IF p_branch_id IS NOT NULL THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Branch not accessible');
    END IF;
    RETURN jsonb_build_object(
      'success', true,
      'code', 'ok',
      'today_date', v_today,
      'total_count', 0,
      'present_today_count', 0,
      'members', '[]'::jsonb
    );
  END IF;

  WITH scoped_members AS (
    SELECT
      m.id,
      m.full_name,
      m.phone,
      m.branch_id,
      b.name AS branch_name,
      m.status,
      m.avatar_url,
      att.id AS attendance_id,
      att.check_in_time,
      best_ms.id AS membership_id,
      best_ms.status AS ms_status,
      best_ms.start_date,
      best_ms.end_date,
      best_ms.plan_name,
      best_ms.rank_order
    FROM public.members m
    JOIN public.branches b ON b.id = m.branch_id
    LEFT JOIN public.attendance att
      ON att.member_id = m.id
     AND att.check_in_date = v_today
    LEFT JOIN LATERAL (
      SELECT
        ms.id,
        ms.status,
        ms.start_date,
        ms.end_date,
        mp.name AS plan_name,
        CASE
          WHEN ms.status = 'active' AND ms.start_date <= v_today AND ms.end_date >= v_today THEN 1
          WHEN ms.status = 'active' AND ms.start_date > v_today THEN 2
          WHEN ms.status = 'frozen' THEN 3
          ELSE 4
        END AS rank_order
      FROM public.memberships ms
      LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
      WHERE ms.member_id = m.id
        AND ms.status IN ('active', 'frozen', 'expired', 'completed')
      ORDER BY
        CASE
          WHEN ms.status = 'active' AND ms.start_date <= v_today AND ms.end_date >= v_today THEN 1
          WHEN ms.status = 'active' AND ms.start_date > v_today THEN 2
          WHEN ms.status = 'frozen' THEN 3
          ELSE 4
        END ASC,
        CASE
          WHEN ms.status = 'active' AND ms.start_date > v_today THEN ms.start_date
          ELSE NULL
        END ASC NULLS LAST,
        ms.end_date DESC,
        ms.created_at DESC
      LIMIT 1
    ) best_ms ON true
    WHERE m.branch_id = ANY(v_branch_ids)
      AND (p_include_inactive OR m.status = 'active')
  ),
  filtered_members AS (
    SELECT *
    FROM scoped_members sm
    WHERE v_search_norm IS NULL
       OR lower(sm.full_name) LIKE '%' || v_search_norm || '%'
       OR sm.id::text LIKE '%' || v_search_norm || '%'
       OR (v_search_digits IS NOT NULL AND regexp_replace(coalesce(sm.phone, ''), '[^0-9]', '', 'g') LIKE '%' || v_search_digits || '%')
  ),
  totals AS (
    SELECT
      (SELECT count(*)::integer FROM scoped_members) AS total_count,
      (SELECT count(*) FILTER (WHERE attendance_id IS NOT NULL)::integer FROM scoped_members) AS present_today_count
  ),
  paged AS (
    SELECT *
    FROM filtered_members
    ORDER BY (attendance_id IS NOT NULL) ASC, full_name ASC
    LIMIT p_limit
    OFFSET GREATEST(0, coalesce(p_offset, 0))
  )
  SELECT
    t.total_count,
    t.present_today_count,
    coalesce(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'fullName', p.full_name,
            'phone', p.phone,
            'branchId', p.branch_id,
            'branchName', p.branch_name,
            'status', p.status,
            'avatarUrl', p.avatar_url,
            'membershipId', p.membership_id,
            'planName', p.plan_name,
            'planStartDate', p.start_date,
            'planEndDate', p.end_date,
            'hasActiveMembership', (p.status = 'active' AND p.rank_order = 1),
            'isUpcoming', (p.rank_order = 2),
            'isFrozen', (p.rank_order = 3),
            'isExpired', (p.rank_order = 4 OR p.rank_order IS NULL),
            'checkedInToday', (p.attendance_id IS NOT NULL),
            'checkInTime', p.check_in_time,
            'attendanceId', p.attendance_id
          )
        )
        FROM paged p
      ),
      '[]'::jsonb
    )
  INTO v_total_count, v_present_count, v_members
  FROM totals t;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'ok',
    'today_date', v_today,
    'total_count', v_total_count,
    'present_today_count', v_present_count,
    'members', v_members
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_attendance_register_v1(uuid, uuid, boolean, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_attendance_register_v1(uuid, uuid, boolean, text, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_attendance_history_v1(
  p_gym_id uuid,
  p_branch_id uuid DEFAULT NULL,
  p_date date DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_target_date date := least(coalesce(p_date, (now() AT TIME ZONE 'Asia/Kolkata')::date), (now() AT TIME ZONE 'Asia/Kolkata')::date);
  v_is_account_owner boolean := false;
  v_role text;
  v_gym_user_id uuid;
  v_branch_ids uuid[];
  v_items jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Authentication required');
  END IF;

  SELECT (a.owner_id = v_uid)
  INTO v_is_account_owner
  FROM public.gyms g
  JOIN public.accounts a ON a.id = g.account_id
  WHERE g.id = p_gym_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Gym not found');
  END IF;

  IF v_is_account_owner THEN
    v_role := 'owner';
  ELSE
    SELECT gu.id, gu.role
    INTO v_gym_user_id, v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_uid
      AND gu.status = 'active'
      AND gu.role IN ('owner', 'partner', 'manager', 'staff', 'trainer');

    IF NOT FOUND THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Staff access required');
    END IF;
  END IF;

  IF v_role IN ('owner', 'partner') THEN
    SELECT array_agg(b.id)
    INTO v_branch_ids
    FROM public.branches b
    WHERE b.gym_id = p_gym_id
      AND b.is_active = true
      AND (p_branch_id IS NULL OR b.id = p_branch_id);
  ELSE
    SELECT array_agg(b.id)
    INTO v_branch_ids
    FROM public.branches b
    JOIN public.user_branch_access uba ON uba.branch_id = b.id
    WHERE b.gym_id = p_gym_id
      AND b.is_active = true
      AND uba.gym_user_id = v_gym_user_id
      AND (p_branch_id IS NULL OR b.id = p_branch_id);
  END IF;

  IF v_branch_ids IS NULL OR array_length(v_branch_ids, 1) IS NULL THEN
    IF p_branch_id IS NOT NULL THEN
      RETURN jsonb_build_object('success', false, 'code', 'forbidden', 'error', 'Branch not accessible');
    END IF;
    RETURN jsonb_build_object('success', true, 'code', 'ok', 'selected_date', v_target_date, 'records', '[]'::jsonb);
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', att.id,
        'memberId', att.member_id,
        'memberName', coalesce(m.full_name, 'Gym Member'),
        'memberPhone', coalesce(m.phone, ''),
        'branchId', att.branch_id,
        'branchName', coalesce(b.name, 'Main Branch'),
        'checkInDate', att.check_in_date,
        'checkInTime', att.check_in_time,
        'checkInMethod', att.check_in_method,
        'isOverride', att.is_override,
        'overrideReason', att.override_reason,
        'verifiedBy', att.verified_by,
        'verifiedByName', CASE
          WHEN att.check_in_method = 'member_portal' THEN 'Member Self Check-In'
          WHEN att.verified_by IS NULL THEN 'Reception Desk'
          ELSE coalesce(pr.full_name, 'Staff')
        END
      )
      ORDER BY att.check_in_time DESC
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.attendance att
  JOIN public.branches b ON b.id = att.branch_id
  LEFT JOIN public.members m ON m.id = att.member_id
  LEFT JOIN public.profiles pr ON pr.id = att.verified_by
  WHERE att.branch_id = ANY(v_branch_ids)
    AND att.check_in_date = v_target_date;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'ok',
    'today_date', v_today,
    'selected_date', v_target_date,
    'records', v_items
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_attendance_history_v1(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_attendance_history_v1(uuid, uuid, date) TO authenticated;

-- ============================================================================
-- 7. Immediate Attendance RLS Hardening (Rolling-Deploy Safe)
-- ============================================================================
-- Closes direct PostgREST vulnerabilities right away while preserving compatibility
-- with legacy server actions during application rollout. Once Batch 03-B2 deploys,
-- apply 20261215000004 to restrict all direct table mutations completely.

DROP POLICY IF EXISTS "attendance_insert" ON public.attendance;
DROP POLICY IF EXISTS "attendance_member_insert_own" ON public.attendance;
CREATE POLICY "attendance_insert" ON public.attendance
FOR INSERT TO authenticated
WITH CHECK (
  (
    -- Staff manual / desk path: requires active branch access, active member in matching branch,
    -- and either active valid contract OR owner/partner/manager override on expired contract.
    public.has_branch_access(branch_id, (SELECT auth.uid()))
    AND check_in_method IN ('staff_manual', 'kiosk_qr', 'biometric')
    AND EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.id = attendance.member_id
        AND m.branch_id = attendance.branch_id
        AND m.status = 'active'
    )
    AND (
      EXISTS (
        SELECT 1
        FROM public.memberships ms
        WHERE ms.member_id = attendance.member_id
          AND ms.status = 'active'
          AND ms.start_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date
          AND ms.end_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date
      )
      OR (
        is_override IS TRUE
        AND override_reason IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.branches b
          JOIN public.gyms g ON g.id = b.gym_id
          JOIN public.accounts a ON a.id = g.account_id
          WHERE b.id = attendance.branch_id
            AND (
              a.owner_id = (SELECT auth.uid())
              OR EXISTS (
                SELECT 1
                FROM public.gym_users gu
                WHERE gu.gym_id = b.gym_id
                  AND gu.user_id = (SELECT auth.uid())
                  AND gu.status = 'active'
                  AND gu.role IN ('owner', 'partner', 'manager')
              )
            )
        )
      )
    )
  )
  OR (
    -- Portal path: strictly requires own active member in matching branch + valid active contract today
    check_in_method = 'member_portal'
    AND (is_override IS DISTINCT FROM true)
    AND verified_by IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.members m
      JOIN public.memberships ms ON ms.member_id = m.id
      WHERE m.id = attendance.member_id
        AND m.branch_id = attendance.branch_id
        AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active'
        AND ms.status = 'active'
        AND ms.start_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date
        AND ms.end_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date
    )
  )
);

-- Attendance records are immutable (insert + same-day undo delete only; never direct update)
DROP POLICY IF EXISTS "attendance_update" ON public.attendance;
CREATE POLICY "attendance_update" ON public.attendance
FOR UPDATE TO authenticated
USING (false)
WITH CHECK (false);

-- Direct delete restricted strictly to same-day IST, authorized branch, and ownership/manager rule
DROP POLICY IF EXISTS "attendance_delete" ON public.attendance;
CREATE POLICY "attendance_delete" ON public.attendance
FOR DELETE TO authenticated
USING (
  public.has_branch_access(branch_id, (SELECT auth.uid()))
  AND check_in_date = (now() AT TIME ZONE 'Asia/Kolkata')::date
  AND (
    EXISTS (
      SELECT 1
      FROM public.branches b
      JOIN public.gyms g ON g.id = b.gym_id
      JOIN public.accounts a ON a.id = g.account_id
      WHERE b.id = attendance.branch_id
        AND (
          a.owner_id = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1
            FROM public.gym_users gu
            WHERE gu.gym_id = b.gym_id
              AND gu.user_id = (SELECT auth.uid())
              AND gu.status = 'active'
              AND gu.role IN ('owner', 'partner', 'manager')
          )
        )
    )
    OR (
      check_in_method = 'staff_manual'
      AND verified_by = (SELECT auth.uid())
    )
  )
);

COMMIT;
