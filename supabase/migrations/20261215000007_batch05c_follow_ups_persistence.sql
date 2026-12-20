-- GymApra V2 — Batch 05-C.2: Follow-ups Persistence, Atomic RPC & Security Hardening
-- Candidate Migration (DO NOT execute automatically; requires owner review and approval)

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ============================================================================
-- 1. Core Follow-up Tables (Retained 3-Table Architecture)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.follow_up_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id uuid NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  membership_id uuid REFERENCES public.memberships(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (event_type IN ('initiated', 'outcome_logged')),
  channel text NOT NULL CHECK (channel IN ('call', 'whatsapp', 'desk', 'promise')),
  outcome text NOT NULL CHECK (char_length(btrim(outcome)) BETWEEN 2 AND 160),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  next_follow_up_date date,
  promise_date date,
  promise_amount numeric(12,2),
  recorded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key text CHECK (idempotency_key IS NULL OR char_length(btrim(idempotency_key)) BETWEEN 1 AND 160),
  request_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fu_activities_initiated_contract CHECK (
    event_type <> 'initiated' OR (
      channel IN ('call', 'whatsapp')
      AND next_follow_up_date IS NULL
      AND promise_date IS NULL
      AND promise_amount IS NULL
      AND (
        (channel = 'call' AND outcome = 'Call dialer opened (initiated)')
        OR (channel = 'whatsapp' AND outcome = 'WhatsApp opened (initiated)')
      )
    )
  ),
  CONSTRAINT fu_activities_promise_contract CHECK (
    (channel <> 'promise' AND promise_date IS NULL AND promise_amount IS NULL)
    OR (channel = 'promise' AND event_type = 'outcome_logged' AND promise_date IS NOT NULL)
  ),
  CONSTRAINT fu_activities_promise_amount_contract CHECK (
    promise_amount IS NULL OR (promise_amount > 0 AND promise_date IS NOT NULL)
  ),
  CONSTRAINT fu_activities_idempotency_hash_contract CHECK (
    idempotency_key IS NULL OR request_hash IS NOT NULL
  )
);

CREATE TABLE IF NOT EXISTS public.follow_up_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id uuid NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'contacted', 'promised', 'resolved')),
  last_channel text CHECK (last_channel IS NULL OR last_channel IN ('call', 'whatsapp', 'desk', 'promise')),
  last_outcome text CHECK (last_outcome IS NULL OR char_length(btrim(last_outcome)) BETWEEN 2 AND 160),
  last_note text CHECK (last_note IS NULL OR char_length(last_note) <= 500),
  next_follow_up_date date,
  promise_date date,
  promise_amount numeric(12,2),
  last_activity_at timestamptz,
  updated_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (gym_id, member_id),
  CONSTRAINT fu_states_promise_contract CHECK (
    promise_amount IS NULL OR (promise_amount > 0 AND promise_date IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.follow_up_scripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id uuid NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  script_key text CHECK (script_key IS NULL OR char_length(btrim(script_key)) BETWEEN 1 AND 80),
  category text NOT NULL CHECK (category IN ('expiry', 'renewal', 'outstanding_dues', 'promise_to_pay', 'welcome', 'general')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 70),
  template text NOT NULL CHECK (char_length(btrim(template)) BETWEEN 5 AND 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 2. Indexes
-- ============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS idx_fu_activities_idem
  ON public.follow_up_activities (gym_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fu_activities_gym_branch_created
  ON public.follow_up_activities (gym_id, branch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fu_activities_member_created
  ON public.follow_up_activities (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fu_activities_membership
  ON public.follow_up_activities (membership_id)
  WHERE membership_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fu_states_gym_branch_status
  ON public.follow_up_states (gym_id, branch_id, status);
CREATE INDEX IF NOT EXISTS idx_fu_states_promise_date
  ON public.follow_up_states (gym_id, promise_date)
  WHERE promise_date IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_fu_scripts_active_key
  ON public.follow_up_scripts (gym_id, script_key)
  WHERE script_key IS NOT NULL AND is_active = true;
CREATE INDEX IF NOT EXISTS idx_fu_scripts_gym_active_cat
  ON public.follow_up_scripts (gym_id, is_active, category);

-- ============================================================================
-- 3. Restrictive Operation-Level Role Helper (Caller-Bound, Fail-Closed)
-- ============================================================================
DROP FUNCTION IF EXISTS public.has_follow_up_role(uuid, text[], uuid);

CREATE OR REPLACE FUNCTION public.has_follow_up_role(
  p_gym_id uuid,
  p_allowed_roles text[]
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL
     OR p_gym_id IS NULL
     OR p_allowed_roles IS NULL
     OR cardinality(p_allowed_roles) = 0 THEN
    RETURN false;
  END IF;

  RETURN COALESCE(
    (
      'owner' = ANY(p_allowed_roles)
      AND EXISTS (
        SELECT 1
        FROM public.gyms g
        JOIN public.accounts a ON a.id = g.account_id
        WHERE g.id = p_gym_id
          AND a.owner_id = v_uid
      )
    )
    OR EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = p_gym_id
        AND gu.user_id = v_uid
        AND gu.status = 'active'
        AND gu.role = ANY(p_allowed_roles)
    ),
    false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.has_follow_up_role(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_follow_up_role(uuid, text[]) TO authenticated;

-- ============================================================================
-- 4. Relationship, Identity & Transfer Integrity Triggers
-- ============================================================================
CREATE OR REPLACE FUNCTION public._enforce_follow_up_activity_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_branch record;
  v_member record;
  v_membership record;
BEGIN
  IF v_uid IS NOT NULL AND NEW.recorded_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'recorded_by cannot differ from authenticated actor' USING ERRCODE = '42501';
  END IF;

  SELECT b.id, b.gym_id, b.is_active INTO v_branch
  FROM public.branches b
  WHERE b.id = NEW.branch_id;

  IF NOT FOUND OR v_branch.gym_id IS DISTINCT FROM NEW.gym_id OR NOT v_branch.is_active THEN
    RAISE EXCEPTION 'Target branch is inactive or outside target gym' USING ERRCODE = '42501';
  END IF;

  SELECT m.id, m.branch_id, m.status INTO v_member
  FROM public.members m
  WHERE m.id = NEW.member_id;

  IF NOT FOUND OR v_member.branch_id IS DISTINCT FROM NEW.branch_id THEN
    RAISE EXCEPTION 'Member does not belong to target branch' USING ERRCODE = '23503';
  END IF;

  IF v_member.status = 'archived' THEN
    RAISE EXCEPTION 'Cannot record follow-up activity for an archived member' USING ERRCODE = '22023';
  END IF;

  IF NEW.membership_id IS NOT NULL THEN
    SELECT
      ms.id,
      ms.member_id,
      COALESCE(ms.branch_id, m.branch_id) AS resolved_branch_id,
      COALESCE(ms.gym_id, b.gym_id) AS resolved_gym_id
    INTO v_membership
    FROM public.memberships ms
    JOIN public.members m ON m.id = ms.member_id
    JOIN public.branches b ON b.id = m.branch_id
    WHERE ms.id = NEW.membership_id;

    IF NOT FOUND
       OR v_membership.member_id IS DISTINCT FROM NEW.member_id
       OR v_membership.resolved_branch_id IS DISTINCT FROM NEW.branch_id
       OR v_membership.resolved_gym_id IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'membership_id does not belong to member/branch/gym context' USING ERRCODE = '23503';
    END IF;
  END IF;

  IF NEW.next_follow_up_date IS NOT NULL AND NEW.next_follow_up_date < v_today THEN
    RAISE EXCEPTION 'next_follow_up_date cannot be in the past' USING ERRCODE = '22023';
  END IF;

  IF NEW.promise_date IS NOT NULL AND NEW.promise_date < v_today THEN
    RAISE EXCEPTION 'promise_date cannot be in the past' USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public._enforce_follow_up_state_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_branch record;
  v_member_branch uuid;
BEGIN
  IF v_uid IS NOT NULL AND NEW.updated_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'updated_by cannot differ from authenticated actor' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.gym_id IS DISTINCT FROM OLD.gym_id THEN
    RAISE EXCEPTION 'Cannot move follow_up_state across gyms directly' USING ERRCODE = '42501';
  END IF;

  SELECT b.id, b.gym_id, b.is_active INTO v_branch
  FROM public.branches b
  WHERE b.id = NEW.branch_id;

  IF NOT FOUND OR v_branch.gym_id IS DISTINCT FROM NEW.gym_id THEN
    RAISE EXCEPTION 'Branch does not belong to gym' USING ERRCODE = '23503';
  END IF;

  IF (TG_OP = 'INSERT' OR NEW.branch_id IS DISTINCT FROM OLD.branch_id) AND NOT v_branch.is_active THEN
    RAISE EXCEPTION 'Cannot assign follow-up state to an inactive branch' USING ERRCODE = '42501';
  END IF;

  SELECT m.branch_id INTO v_member_branch
  FROM public.members m
  WHERE m.id = NEW.member_id;

  IF NOT FOUND OR v_member_branch IS DISTINCT FROM NEW.branch_id THEN
    RAISE EXCEPTION 'Member branch mismatch in follow_up_states' USING ERRCODE = '23503';
  END IF;

  IF NEW.next_follow_up_date IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.next_follow_up_date IS DISTINCT FROM OLD.next_follow_up_date)
     AND NEW.next_follow_up_date < v_today THEN
    RAISE EXCEPTION 'next_follow_up_date cannot be in the past' USING ERRCODE = '22023';
  END IF;

  IF NEW.promise_date IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.promise_date IS DISTINCT FROM OLD.promise_date)
     AND NEW.promise_date < v_today THEN
    RAISE EXCEPTION 'promise_date cannot be in the past' USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public._enforce_follow_up_script_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_uid IS NOT NULL AND (NEW.created_by IS DISTINCT FROM v_uid OR NEW.updated_by IS DISTINCT FROM v_uid) THEN
      RAISE EXCEPTION 'Script creator/updater must match authenticated user' USING ERRCODE = '42501';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.gym_id IS DISTINCT FROM OLD.gym_id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Script immutable audit columns cannot be altered' USING ERRCODE = '42501';
    END IF;
    IF v_uid IS NOT NULL AND NEW.updated_by IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'updated_by must match authenticated user' USING ERRCODE = '42501';
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;

-- Sync current follow_up_states row on intra-gym member branch transfer while
-- leaving historical follow_up_activities untouched for branch/staff audit trail.
CREATE OR REPLACE FUNCTION public._sync_follow_up_state_on_member_branch_transfer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_new_gym_id uuid;
BEGIN
  SELECT gym_id INTO v_new_gym_id FROM public.branches WHERE id = NEW.branch_id;
  IF v_new_gym_id IS NOT NULL THEN
    UPDATE public.follow_up_states
    SET branch_id = NEW.branch_id,
        updated_by = COALESCE(auth.uid(), updated_by),
        updated_at = now()
    WHERE member_id = NEW.id
      AND gym_id = v_new_gym_id
      AND branch_id IS DISTINCT FROM NEW.branch_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_fu_activities_integrity ON public.follow_up_activities;
CREATE TRIGGER trg_fu_activities_integrity
  BEFORE INSERT ON public.follow_up_activities
  FOR EACH ROW EXECUTE FUNCTION public._enforce_follow_up_activity_integrity();

DROP TRIGGER IF EXISTS trg_fu_states_integrity ON public.follow_up_states;
CREATE TRIGGER trg_fu_states_integrity
  BEFORE INSERT OR UPDATE ON public.follow_up_states
  FOR EACH ROW EXECUTE FUNCTION public._enforce_follow_up_state_integrity();

DROP TRIGGER IF EXISTS trg_fu_scripts_integrity ON public.follow_up_scripts;
CREATE TRIGGER trg_fu_scripts_integrity
  BEFORE INSERT OR UPDATE ON public.follow_up_scripts
  FOR EACH ROW EXECUTE FUNCTION public._enforce_follow_up_script_integrity();

DROP TRIGGER IF EXISTS trg_members_fu_state_branch_transfer ON public.members;
CREATE TRIGGER trg_members_fu_state_branch_transfer
  AFTER UPDATE OF branch_id ON public.members
  FOR EACH ROW
  WHEN (OLD.branch_id IS DISTINCT FROM NEW.branch_id)
  EXECUTE FUNCTION public._sync_follow_up_state_on_member_branch_transfer();

-- ============================================================================
-- 5. Atomic Transactional RPC (Activity + State + JSON Request Fingerprint)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.record_follow_up_activity_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_member_id uuid,
  p_event_type text,
  p_channel text,
  p_outcome text DEFAULT NULL,
  p_membership_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_next_follow_up_date date DEFAULT NULL,
  p_promise_date date DEFAULT NULL,
  p_promise_amount numeric DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_event_ts timestamptz;
  v_today date;
  v_safe_outcome text;
  v_clean_note text;
  v_idem text;
  v_promise_amt numeric(12,2);
  v_request_hash text;
  v_existing record;
  v_existing_state_status text;
  v_activity_id uuid;
  v_created_at timestamptz;
  v_is_resolution_outcome boolean := false;
  v_next_state_status text;
BEGIN
  IF v_uid IS NULL
     OR p_gym_id IS NULL
     OR p_branch_id IS NULL
     OR p_member_id IS NULL
     OR p_event_type IS NULL
     OR p_channel IS NULL THEN
    RAISE EXCEPTION 'Authentication, gym, branch, member, event, and channel required' USING ERRCODE = '42501';
  END IF;

  -- Fail closed on NULL or unauthorized role/branch
  IF COALESCE(public.has_follow_up_role(p_gym_id, ARRAY['owner','partner','manager','staff']), false) IS NOT TRUE
     OR COALESCE(public.has_branch_access(p_branch_id, v_uid), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Not authorized to record follow-up activity for this branch' USING ERRCODE = '42501';
  END IF;

  IF p_event_type NOT IN ('initiated', 'outcome_logged') THEN
    RAISE EXCEPTION 'Invalid follow-up event type' USING ERRCODE = '22023';
  END IF;

  IF p_channel NOT IN ('call', 'whatsapp', 'desk', 'promise') THEN
    RAISE EXCEPTION 'Invalid follow-up channel' USING ERRCODE = '22023';
  END IF;

  v_idem := NULLIF(btrim(COALESCE(p_idempotency_key, '')), '');
  IF v_idem IS NOT NULL THEN
    IF char_length(v_idem) > 160 THEN
      RAISE EXCEPTION 'idempotency_key cannot exceed 160 characters' USING ERRCODE = '22023';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('fu_idem:' || p_gym_id::text || ':' || v_idem));
  END IF;

  -- Serialize all concurrent writes for the same member within this gym
  PERFORM pg_advisory_xact_lock(hashtext('fu_member:' || p_gym_id::text || ':' || p_member_id::text));

  -- Capture clock_timestamp() after lock acquisition so serialized writes stay ordered
  v_event_ts := clock_timestamp();
  v_today := (v_event_ts AT TIME ZONE 'Asia/Kolkata')::date;

  -- Lock active branch and verify member & optional membership belong cleanly to it
  PERFORM 1
  FROM public.branches b
  WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND b.is_active
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target branch is inactive or outside this gym' USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.members m
  WHERE m.id = p_member_id AND m.branch_id = p_branch_id AND m.status IS DISTINCT FROM 'archived'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active member not found in authorized branch' USING ERRCODE = '23503';
  END IF;

  IF p_membership_id IS NOT NULL THEN
    PERFORM 1
    FROM public.memberships ms
    JOIN public.members m ON m.id = ms.member_id
    JOIN public.branches b ON b.id = m.branch_id
    WHERE ms.id = p_membership_id
      AND ms.member_id = p_member_id
      AND COALESCE(ms.branch_id, m.branch_id) = p_branch_id
      AND COALESCE(ms.gym_id, b.gym_id) = p_gym_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'membership_id does not match member/branch/gym' USING ERRCODE = '23503';
    END IF;
  END IF;

  IF p_event_type = 'initiated' THEN
    IF p_channel NOT IN ('call', 'whatsapp') THEN
      RAISE EXCEPTION 'Initiated event requires call or whatsapp channel' USING ERRCODE = '22023';
    END IF;
    IF p_next_follow_up_date IS NOT NULL OR p_promise_date IS NOT NULL OR p_promise_amount IS NOT NULL THEN
      RAISE EXCEPTION 'Initiated event cannot schedule follow-up or payment promises' USING ERRCODE = '22023';
    END IF;
    v_safe_outcome := CASE
      WHEN p_channel = 'whatsapp' THEN 'WhatsApp opened (initiated)'
      ELSE 'Call dialer opened (initiated)'
    END;
  ELSE
    v_safe_outcome := NULLIF(btrim(COALESCE(p_outcome, '')), '');
    IF v_safe_outcome IS NULL OR char_length(v_safe_outcome) < 2 OR char_length(v_safe_outcome) > 160 THEN
      RAISE EXCEPTION 'Outcome must be between 2 and 160 characters' USING ERRCODE = '22023';
    END IF;
    v_is_resolution_outcome := (
      p_channel <> 'promise'
      AND (
        lower(v_safe_outcome) IN (
          'confirmed renewal',
          'resolved',
          'promise resolved',
          'promise cancelled',
          'cancelled',
          'paid'
        )
        OR lower(v_safe_outcome) LIKE 'resolved%'
      )
    );
  END IF;

  v_clean_note := NULLIF(btrim(COALESCE(p_note, '')), '');
  IF v_clean_note IS NOT NULL AND char_length(v_clean_note) > 500 THEN
    RAISE EXCEPTION 'Note cannot exceed 500 characters' USING ERRCODE = '22023';
  END IF;

  IF p_next_follow_up_date IS NOT NULL AND p_next_follow_up_date < v_today THEN
    RAISE EXCEPTION 'next_follow_up_date cannot be in the past' USING ERRCODE = '22023';
  END IF;

  IF p_channel = 'promise' AND p_promise_date IS NULL THEN
    RAISE EXCEPTION 'Promise-to-pay requires promise_date' USING ERRCODE = '22023';
  END IF;

  IF p_promise_date IS NOT NULL AND p_channel <> 'promise' THEN
    RAISE EXCEPTION 'promise_date is only valid for promise channel' USING ERRCODE = '22023';
  END IF;

  IF p_promise_date IS NOT NULL AND p_promise_date < v_today THEN
    RAISE EXCEPTION 'promise_date cannot be in the past' USING ERRCODE = '22023';
  END IF;

  IF p_promise_amount IS NOT NULL THEN
    v_promise_amt := round(p_promise_amount, 2);
    IF v_promise_amt <= 0 OR p_promise_date IS NULL THEN
      RAISE EXCEPTION 'promise_amount must be positive and paired with promise_date' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_promise_amt := NULL;
  END IF;

  -- Unambiguous structured JSON request fingerprint including actor identity
  v_request_hash := md5(jsonb_build_object(
    'actor_id', v_uid,
    'gym_id', p_gym_id,
    'branch_id', p_branch_id,
    'member_id', p_member_id,
    'membership_id', p_membership_id,
    'event_type', p_event_type,
    'channel', p_channel,
    'outcome', v_safe_outcome,
    'note', v_clean_note,
    'next_follow_up_date', p_next_follow_up_date,
    'promise_date', p_promise_date,
    'promise_amount', v_promise_amt
  )::text);

  IF v_idem IS NOT NULL THEN
    SELECT id, created_at, request_hash
    INTO v_existing
    FROM public.follow_up_activities
    WHERE gym_id = p_gym_id AND idempotency_key = v_idem;

    IF FOUND THEN
      IF v_existing.request_hash IS DISTINCT FROM v_request_hash THEN
        RAISE EXCEPTION 'Idempotency key reused with conflicting payload' USING ERRCODE = '23505';
      END IF;

      SELECT status INTO v_existing_state_status
      FROM public.follow_up_states
      WHERE gym_id = p_gym_id AND member_id = p_member_id;

      RETURN jsonb_build_object(
        'activity_id', v_existing.id,
        'created_at', v_existing.created_at,
        'is_duplicate', true,
        'state_status', COALESCE(v_existing_state_status, 'pending')
      );
    END IF;
  END IF;

  INSERT INTO public.follow_up_activities (
    gym_id, branch_id, member_id, membership_id, event_type, channel,
    outcome, note, next_follow_up_date, promise_date, promise_amount,
    recorded_by, idempotency_key, request_hash, created_at
  ) VALUES (
    p_gym_id, p_branch_id, p_member_id, p_membership_id, p_event_type, p_channel,
    v_safe_outcome, v_clean_note, p_next_follow_up_date, p_promise_date, v_promise_amt,
    v_uid, v_idem, v_request_hash, v_event_ts
  )
  RETURNING id, created_at INTO v_activity_id, v_created_at;

  v_next_state_status := CASE
    WHEN p_event_type = 'initiated' THEN 'pending'
    WHEN p_channel = 'promise' THEN 'promised'
    WHEN v_is_resolution_outcome THEN 'resolved'
    ELSE 'contacted'
  END;

  -- Promise updates never alter payment balances; resolved/superseded promises are
  -- cleared or overwritten explicitly so stale promise_amount is never inherited.
  INSERT INTO public.follow_up_states (
    gym_id, branch_id, member_id, status, last_channel, last_outcome, last_note,
    next_follow_up_date, promise_date, promise_amount, last_activity_at, updated_by, updated_at
  ) VALUES (
    p_gym_id, p_branch_id, p_member_id, v_next_state_status, p_channel, v_safe_outcome,
    CASE WHEN p_event_type = 'outcome_logged' THEN v_clean_note ELSE NULL END,
    p_next_follow_up_date, p_promise_date, v_promise_amt, v_created_at, v_uid, v_created_at
  )
  ON CONFLICT (gym_id, member_id) DO UPDATE SET
    branch_id = EXCLUDED.branch_id,
    status = CASE
      WHEN p_event_type = 'initiated' AND public.follow_up_states.status <> 'pending'
        THEN public.follow_up_states.status
      WHEN p_event_type = 'outcome_logged'
           AND p_channel <> 'promise'
           AND NOT v_is_resolution_outcome
           AND public.follow_up_states.status = 'promised'
           AND public.follow_up_states.promise_date IS NOT NULL
           AND public.follow_up_states.promise_date >= v_today
           AND p_next_follow_up_date IS NULL
        THEN 'promised'
      ELSE EXCLUDED.status
    END,
    last_channel = EXCLUDED.last_channel,
    last_outcome = EXCLUDED.last_outcome,
    last_note = CASE
      WHEN p_event_type = 'outcome_logged' THEN EXCLUDED.last_note
      ELSE public.follow_up_states.last_note
    END,
    next_follow_up_date = CASE
      WHEN p_event_type = 'initiated'
        THEN public.follow_up_states.next_follow_up_date
      WHEN v_is_resolution_outcome
        THEN NULL
      WHEN p_channel = 'promise'
        THEN COALESCE(EXCLUDED.next_follow_up_date, public.follow_up_states.next_follow_up_date)
      ELSE EXCLUDED.next_follow_up_date
    END,
    promise_date = CASE
      WHEN p_event_type = 'initiated'
        THEN public.follow_up_states.promise_date
      WHEN p_channel = 'promise'
        THEN EXCLUDED.promise_date
      WHEN NOT v_is_resolution_outcome
           AND public.follow_up_states.status = 'promised'
           AND public.follow_up_states.promise_date IS NOT NULL
           AND public.follow_up_states.promise_date >= v_today
           AND p_next_follow_up_date IS NULL
        THEN public.follow_up_states.promise_date
      ELSE NULL
    END,
    promise_amount = CASE
      WHEN p_event_type = 'initiated'
        THEN public.follow_up_states.promise_amount
      WHEN p_channel = 'promise'
        -- Never inherit an unrelated previous amount when new promise omits promise_amount
        THEN EXCLUDED.promise_amount
      WHEN NOT v_is_resolution_outcome
           AND public.follow_up_states.status = 'promised'
           AND public.follow_up_states.promise_date IS NOT NULL
           AND public.follow_up_states.promise_date >= v_today
           AND p_next_follow_up_date IS NULL
        THEN public.follow_up_states.promise_amount
      ELSE NULL
    END,
    last_activity_at = GREATEST(
      COALESCE(public.follow_up_states.last_activity_at, EXCLUDED.last_activity_at),
      EXCLUDED.last_activity_at
    ),
    updated_by = v_uid,
    updated_at = v_created_at
  RETURNING status INTO v_next_state_status;

  RETURN jsonb_build_object(
    'activity_id', v_activity_id,
    'created_at', v_created_at,
    'is_duplicate', false,
    'state_status', v_next_state_status
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.record_follow_up_activity_v1(
  uuid, uuid, uuid, text, text, text, uuid, text, date, date, numeric, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_follow_up_activity_v1(
  uuid, uuid, uuid, text, text, text, uuid, text, date, date, numeric, text
) TO authenticated;

-- ============================================================================
-- 6. Privilege Hardening & Operation-Specific RLS (No Direct Activity/State Writes)
-- ============================================================================
REVOKE ALL ON TABLE public.follow_up_activities FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.follow_up_activities TO authenticated;

REVOKE ALL ON TABLE public.follow_up_states FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.follow_up_states TO authenticated;

REVOKE ALL ON TABLE public.follow_up_scripts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.follow_up_scripts TO authenticated;

ALTER TABLE public.follow_up_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follow_up_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follow_up_scripts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "fu_activities_select" ON public.follow_up_activities;
DROP POLICY IF EXISTS "fu_activities_insert" ON public.follow_up_activities;
CREATE POLICY "fu_activities_select" ON public.follow_up_activities
  FOR SELECT USING (
    public.has_branch_access(branch_id)
    AND public.has_follow_up_role(gym_id, ARRAY['owner','partner','manager','staff'])
  );

DROP POLICY IF EXISTS "fu_states_select" ON public.follow_up_states;
DROP POLICY IF EXISTS "fu_states_insert" ON public.follow_up_states;
DROP POLICY IF EXISTS "fu_states_update" ON public.follow_up_states;
CREATE POLICY "fu_states_select" ON public.follow_up_states
  FOR SELECT USING (
    public.has_branch_access(branch_id)
    AND public.has_follow_up_role(gym_id, ARRAY['owner','partner','manager','staff'])
  );

DROP POLICY IF EXISTS "fu_scripts_select" ON public.follow_up_scripts;
DROP POLICY IF EXISTS "fu_scripts_write" ON public.follow_up_scripts;
DROP POLICY IF EXISTS "fu_scripts_insert" ON public.follow_up_scripts;
DROP POLICY IF EXISTS "fu_scripts_update" ON public.follow_up_scripts;
CREATE POLICY "fu_scripts_select" ON public.follow_up_scripts
  FOR SELECT USING (
    public.has_follow_up_role(gym_id, ARRAY['owner','partner','manager','staff'])
  );
CREATE POLICY "fu_scripts_insert" ON public.follow_up_scripts
  FOR INSERT WITH CHECK (
    public.has_follow_up_role(gym_id, ARRAY['owner','partner','manager'])
    AND created_by = auth.uid()
    AND updated_by = auth.uid()
  );
CREATE POLICY "fu_scripts_update" ON public.follow_up_scripts
  FOR UPDATE
  USING (
    public.has_follow_up_role(gym_id, ARRAY['owner','partner','manager'])
  )
  WITH CHECK (
    public.has_follow_up_role(gym_id, ARRAY['owner','partner','manager'])
    AND updated_by = auth.uid()
  );

COMMIT;
```