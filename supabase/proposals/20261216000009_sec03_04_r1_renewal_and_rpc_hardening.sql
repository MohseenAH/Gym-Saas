-- ============================================================================
-- GymApra V2 — SEC-03/04-R1: Corrective Operational Integration Migration
-- Status: CANDIDATE PROPOSAL — DO NOT AUTO-EXECUTE WITHOUT OWNER REVIEW
-- Dependencies (must be applied in order):
--   1. supabase/proposals/20261216000001_sec02_quick_manual_checkin_v1.sql
--   2. supabase/proposals/20261216000008_sec03_04_unified_atomic_rollout.sql
-- Preserves: 20261216000008 untouched; existing 4-status membership model
--            ('active', 'expired', 'frozen', 'cancelled'); all SEC-02/03/04 rules.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- ============================================================================
-- 1. Membership-Level Historical Provenance (replaces member-level inference)
-- ============================================================================
ALTER TABLE public.memberships
  ADD COLUMN IF NOT EXISTS is_imported boolean NOT NULL DEFAULT false;

-- Quick import writes member.imported_at and the contract's created_at with
-- the same transaction timestamp. A fee alone proves neither origin nor dues.
-- 000008 assignments always write request_fingerprint, even without a key.
-- Stop before backfill on conflicting evidence or unidentifiable legacy rows.
DO $provenance$
DECLARE
  v_ambiguous uuid[];
BEGIN
  SELECT array_agg(id) INTO v_ambiguous
  FROM (
    SELECT ms.id
    FROM public.memberships ms
    JOIN public.members m ON m.id = ms.member_id
    WHERE CASE
      WHEN ms.is_imported OR ms.opening_paid_amount IS NOT NULL OR ms.opening_due_amount IS NOT NULL
        THEN ms.request_fingerprint IS NOT NULL OR ms.idempotency_key IS NOT NULL
      WHEN m.imported_at IS NULL THEN false
      WHEN ms.request_fingerprint IS NOT NULL THEN ms.agreed_fee IS NULL
      ELSE ms.idempotency_key IS NOT NULL OR m.migration_row_id IS NULL
        OR ms.created_at IS DISTINCT FROM m.imported_at
        OR EXISTS (
          SELECT 1 FROM public.memberships other
          WHERE other.member_id = ms.member_id AND other.id <> ms.id
            AND (other.is_imported OR other.opening_paid_amount IS NOT NULL
                 OR other.opening_due_amount IS NOT NULL OR other.created_at = m.imported_at)
        )
    END
    ORDER BY ms.id LIMIT 20
  ) AS review;
  IF v_ambiguous IS NOT NULL THEN
    RAISE EXCEPTION 'Ambiguous membership provenance. Review membership IDs (first 20): %', v_ambiguous
      USING ERRCODE = '23514', HINT = 'Reconcile against the original import and assignment records before retrying.';
  END IF;
END;
$provenance$;

UPDATE public.memberships ms
SET is_imported = true
FROM public.members m
WHERE ms.member_id = m.id AND ms.is_imported IS FALSE
  AND ms.request_fingerprint IS NULL AND ms.idempotency_key IS NULL
  AND (
    ms.opening_paid_amount IS NOT NULL
    OR ms.opening_due_amount IS NOT NULL
    OR (m.migration_row_id IS NOT NULL AND ms.created_at = m.imported_at)
  );

-- ============================================================================
-- 2. Protect Membership Provenance & Historical Financials via Integrity Trigger
-- ============================================================================
CREATE OR REPLACE FUNCTION public._enforce_operational_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member_gym uuid;
  v_member_branch uuid;
  v_branch_gym uuid;
  v_branch_active boolean;
  v_plan_gym uuid;
  v_ms_member uuid;
  v_ms_gym uuid;
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF TG_TABLE_NAME = 'members' THEN
    IF TG_OP = 'UPDATE' AND NEW.gym_id IS DISTINCT FROM OLD.gym_id THEN
      RAISE EXCEPTION 'members.gym_id is immutable' USING ERRCODE = '42501';
    END IF;
    SELECT b.gym_id, b.is_active INTO v_branch_gym, v_branch_active
    FROM public.branches b WHERE b.id = NEW.branch_id;
    IF v_branch_gym IS NULL OR v_branch_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Member branch must belong to member gym' USING ERRCODE = '23514';
    END IF;
    IF (TG_OP = 'INSERT' OR NEW.branch_id IS DISTINCT FROM OLD.branch_id) AND v_branch_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Cannot assign member to an inactive branch' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'memberships' THEN
    IF TG_OP = 'UPDATE' THEN
      IF NEW.gym_id IS DISTINCT FROM OLD.gym_id
         OR NEW.member_id IS DISTINCT FROM OLD.member_id
         OR NEW.is_imported IS DISTINCT FROM OLD.is_imported
         OR NEW.opening_paid_amount IS DISTINCT FROM OLD.opening_paid_amount
         OR NEW.opening_due_amount IS DISTINCT FROM OLD.opening_due_amount THEN
        RAISE EXCEPTION 'Membership tenant, member, provenance, and historical opening balances are immutable' USING ERRCODE = '42501';
      END IF;

      IF (OLD.is_imported IS TRUE OR OLD.opening_paid_amount IS NOT NULL OR OLD.opening_due_amount IS NOT NULL)
         AND (NEW.plan_id IS DISTINCT FROM OLD.plan_id OR NEW.agreed_fee IS DISTINCT FROM OLD.agreed_fee) THEN
        RAISE EXCEPTION 'Historical imported membership plan and agreed_fee cannot be modified' USING ERRCODE = '42501';
      END IF;

      IF NEW.plan_id IS NOT DISTINCT FROM OLD.plan_id AND NEW.agreed_fee IS DISTINCT FROM OLD.agreed_fee THEN
        RAISE EXCEPTION 'Membership agreed_fee cannot be modified without an authorized plan switch' USING ERRCODE = '42501';
      END IF;

      IF NEW.plan_id IS DISTINCT FROM OLD.plan_id THEN
        PERFORM 1
        FROM public.membership_plans mp
        WHERE mp.id = NEW.plan_id
          AND mp.branch_id = NEW.branch_id
          AND mp.is_active IS TRUE
          AND round(mp.price, 2) = round(coalesce(NEW.agreed_fee, -1), 2);
        IF NOT FOUND THEN
          RAISE EXCEPTION 'New plan must be active in target branch and match agreed_fee' USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;

    SELECT m.gym_id, m.branch_id INTO v_member_gym, v_member_branch
    FROM public.members m WHERE m.id = NEW.member_id;
    IF v_member_gym IS NULL OR v_member_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Membership must match member gym' USING ERRCODE = '23514';
    END IF;
    IF NEW.branch_id IS NULL THEN
      NEW.branch_id := v_member_branch;
    END IF;

    SELECT b.gym_id, b.is_active INTO v_branch_gym, v_branch_active
    FROM public.branches b WHERE b.id = NEW.branch_id;
    IF v_branch_gym IS NULL OR v_branch_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Membership branch must belong to membership gym' USING ERRCODE = '23514';
    END IF;
    IF (TG_OP = 'INSERT' OR NEW.branch_id IS DISTINCT FROM OLD.branch_id) AND v_branch_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Cannot create or move membership on an inactive branch' USING ERRCODE = '23514';
    END IF;

    SELECT b.gym_id INTO v_plan_gym
    FROM public.membership_plans mp
    JOIN public.branches b ON b.id = mp.branch_id
    WHERE mp.id = NEW.plan_id;
    IF v_plan_gym IS NULL OR v_plan_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Membership plan must belong to the same gym' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'payments' THEN
    IF TG_OP = 'INSERT' THEN
      IF v_uid IS NOT NULL AND NEW.created_by IS DISTINCT FROM v_uid THEN
        NEW.created_by := v_uid;
      END IF;
      NEW.status := NEW.payment_status;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.gym_id IS DISTINCT FROM OLD.gym_id
         OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
         OR NEW.member_id IS DISTINCT FROM OLD.member_id
         OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
         OR NEW.created_by IS DISTINCT FROM OLD.created_by
         OR NEW.amount IS DISTINCT FROM OLD.amount
         OR NEW.payment_date IS DISTINCT FROM OLD.payment_date THEN
        RAISE EXCEPTION 'Historical payment tenant, member, amount, date, and actor are immutable' USING ERRCODE = '42501';
      END IF;
      NEW.status := NEW.payment_status;
    END IF;

    SELECT b.gym_id, b.is_active INTO v_branch_gym, v_branch_active
    FROM public.branches b WHERE b.id = NEW.branch_id;
    IF v_branch_gym IS NULL OR v_branch_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Payment branch must belong to payment gym' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'INSERT' AND v_branch_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Cannot record payment on an inactive branch' USING ERRCODE = '23514';
    END IF;

    SELECT m.gym_id INTO v_member_gym FROM public.members m WHERE m.id = NEW.member_id;
    IF v_member_gym IS NULL OR v_member_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Payment member must belong to payment gym' USING ERRCODE = '23514';
    END IF;

    IF NEW.membership_id IS NOT NULL THEN
      SELECT ms.member_id, ms.gym_id INTO v_ms_member, v_ms_gym
      FROM public.memberships ms WHERE ms.id = NEW.membership_id;
      IF v_ms_member IS DISTINCT FROM NEW.member_id OR v_ms_gym IS DISTINCT FROM NEW.gym_id THEN
        RAISE EXCEPTION 'Payment membership does not match member and gym' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'expenses' THEN
    IF TG_OP = 'INSERT' THEN
      IF v_uid IS NOT NULL AND NEW.created_by IS DISTINCT FROM v_uid THEN
        NEW.created_by := v_uid;
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.gym_id IS DISTINCT FROM OLD.gym_id
         OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
         OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'Expense tenant, branch, and actor are immutable' USING ERRCODE = '42501';
      END IF;
    END IF;
    SELECT b.gym_id, b.is_active INTO v_branch_gym, v_branch_active
    FROM public.branches b WHERE b.id = NEW.branch_id;
    IF v_branch_gym IS NULL OR v_branch_gym IS DISTINCT FROM NEW.gym_id THEN
      RAISE EXCEPTION 'Expense branch must belong to expense gym' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'INSERT' AND v_branch_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Cannot record expense on an inactive branch' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. Membership-Level Balance Classification (_compute_membership_due_locked)
--    Uses ms.is_imported (never m.imported_at) so live contracts for imported
--    members compute dues strictly from agreed_fee - verified payments.
-- ============================================================================
CREATE OR REPLACE FUNCTION public._compute_membership_due_locked(
  p_membership_id uuid
) RETURNS TABLE (
  membership_id uuid,
  gym_id uuid,
  branch_id uuid,
  member_id uuid,
  agreed_fee numeric,
  opening_paid numeric,
  opening_due numeric,
  verified_paid numeric,
  remaining_due numeric,
  is_unknown_history boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ms record;
  v_verified numeric := 0;
  v_agreed numeric;
  v_op_paid numeric;
  v_rem numeric;
  v_unknown boolean := false;
BEGIN
  SELECT ms.id, ms.gym_id, ms.branch_id, ms.member_id, ms.is_imported,
         ms.agreed_fee, ms.opening_paid_amount, ms.opening_due_amount,
         mp.price AS plan_price
  INTO v_ms
  FROM public.memberships ms
  LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
  WHERE ms.id = p_membership_id
  FOR UPDATE OF ms;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT COALESCE(SUM(p.amount), 0) INTO v_verified
  FROM public.payments p
  WHERE p.membership_id = v_ms.id
    AND p.payment_status IN ('paid', 'partial');

  IF v_ms.is_imported IS TRUE THEN
    IF v_ms.opening_due_amount IS NOT NULL THEN
      v_rem := GREATEST(0, round(v_ms.opening_due_amount - v_verified, 2));
    ELSIF v_ms.agreed_fee IS NOT NULL AND v_ms.opening_paid_amount IS NOT NULL THEN
      v_rem := GREATEST(0, round(v_ms.agreed_fee - v_ms.opening_paid_amount - v_verified, 2));
    ELSE
      v_unknown := true;
      v_rem := NULL;
    END IF;
  ELSE
    v_agreed := COALESCE(v_ms.agreed_fee, v_ms.plan_price);
    v_op_paid := COALESCE(v_ms.opening_paid_amount, 0);
    IF v_agreed IS NOT NULL THEN
      v_rem := GREATEST(0, round(v_agreed - v_op_paid - v_verified, 2));
    ELSIF v_ms.opening_due_amount IS NOT NULL THEN
      v_rem := GREATEST(0, round(v_ms.opening_due_amount - v_verified, 2));
    END IF;
  END IF;

  RETURN QUERY SELECT v_ms.id, v_ms.gym_id, v_ms.branch_id, v_ms.member_id,
    v_ms.agreed_fee, v_ms.opening_paid_amount, v_ms.opening_due_amount,
    round(v_verified, 2), v_rem, v_unknown;
END;
$$;

-- ============================================================================
-- 4. Update update_membership_v1 to respect is_imported provenance & 4-status model
-- ============================================================================
CREATE OR REPLACE FUNCTION public.update_membership_v1(
  p_gym_id uuid, p_membership_id uuid, p_operation text,
  p_start_date date DEFAULT NULL, p_end_date date DEFAULT NULL,
  p_new_plan_id uuid DEFAULT NULL, p_notes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_member_id uuid;
  v_ms record;
  v_plan record;
  v_due record;
  v_new_start date;
  v_new_end date;
  v_new_status text;
  v_new_fee numeric;
  v_new_plan uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_membership_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;
  IF p_operation NOT IN ('adjust_dates', 'change_plan') THEN
    RAISE EXCEPTION 'Unsupported update operation' USING ERRCODE = '22023';
  END IF;

  -- Consistent lock order: resolve member_id -> per-member advisory lock -> memberships FOR UPDATE -> membership_plans FOR SHARE
  SELECT ms.member_id INTO v_member_id FROM public.memberships ms WHERE ms.id = p_membership_id AND ms.gym_id = p_gym_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:membership:' || v_member_id::text, 0));

  SELECT id, gym_id, branch_id, member_id, plan_id, start_date, end_date, status,
         is_imported, agreed_fee, opening_paid_amount, opening_due_amount, notes
  INTO v_ms FROM public.memberships WHERE id = p_membership_id AND gym_id = p_gym_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_ms.branch_id, false) THEN
    RAISE EXCEPTION 'Owner, partner, or manager authorization required for privileged plan or date updates' USING ERRCODE = '42501';
  END IF;
  IF v_ms.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot modify a cancelled membership contract' USING ERRCODE = '22023';
  END IF;

  v_new_plan := v_ms.plan_id;
  v_new_fee := v_ms.agreed_fee;
  v_new_start := COALESCE(p_start_date, v_ms.start_date);
  v_new_end := COALESCE(p_end_date, v_ms.end_date);

  IF p_operation = 'change_plan' THEN
    IF v_ms.is_imported IS TRUE OR v_ms.opening_paid_amount IS NOT NULL OR v_ms.opening_due_amount IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot switch plan on an imported historical contract' USING ERRCODE = '42501';
    END IF;
    SELECT mp.id, mp.name, mp.duration_days, mp.price, mp.is_active, mp.branch_id INTO v_plan
    FROM public.membership_plans mp WHERE mp.id = p_new_plan_id FOR SHARE OF mp;
    IF NOT FOUND OR v_plan.is_active IS NOT TRUE OR v_plan.branch_id IS DISTINCT FROM v_ms.branch_id THEN
      RAISE EXCEPTION 'New plan is inactive or belongs to a different branch' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO v_due FROM public._compute_membership_due_locked(v_ms.id);
    IF coalesce(v_due.verified_paid, 0) > round(v_plan.price, 2) THEN
      RAISE EXCEPTION 'Verified payments exceed new plan fee' USING ERRCODE = '22023';
    END IF;
    v_new_plan := v_plan.id;
    v_new_fee := round(v_plan.price, 2);
    v_new_start := v_ms.start_date;
    v_new_end := v_new_start + (v_plan.duration_days - 1);
  END IF;

  IF v_new_end < v_new_start THEN
    RAISE EXCEPTION 'End date cannot precede start date' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.memberships other
    WHERE other.member_id = v_ms.member_id AND other.id <> v_ms.id AND other.status = 'active'
      AND daterange(other.start_date, other.end_date, '[]') && daterange(v_new_start, v_new_end, '[]')
  ) THEN
    RAISE EXCEPTION 'Updated dates overlap with another active membership contract' USING ERRCODE = '23505';
  END IF;

  v_new_status := CASE WHEN v_ms.status = 'frozen' THEN 'frozen' WHEN v_new_end >= v_today THEN 'active' ELSE 'expired' END;

  UPDATE public.memberships
  SET plan_id = v_new_plan, agreed_fee = v_new_fee, start_date = v_new_start, end_date = v_new_end,
      status = v_new_status, notes = COALESCE(p_notes, v_ms.notes), updated_at = now()
  WHERE id = v_ms.id;

  RETURN jsonb_build_object('success', true, 'membership_id', v_ms.id, 'start_date', v_new_start, 'end_date', v_new_end, 'status', v_new_status);
END;
$$;

-- ============================================================================
-- 5. Quick Migration explicitly sets is_imported = true on imported contracts
-- ============================================================================
CREATE OR REPLACE FUNCTION public.quick_import_members_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_rows jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_is_owner boolean := false;
  v_role text;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_row jsonb;
  v_index bigint;
  v_key uuid;
  v_name text;
  v_phone text;
  v_email text;
  v_notes text;
  v_join date;
  v_plan uuid;
  v_start date;
  v_end date;
  v_fee numeric;
  v_paid numeric;
  v_due numeric;
  v_field text;
  v_value text;
  v_member uuid;
  v_existing_branch uuid;
  v_results jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and destination required' USING ERRCODE = '42501';
  END IF;

  v_is_owner := COALESCE(public.is_gym_owner(p_gym_id, v_uid), false);
  IF v_is_owner IS NOT TRUE THEN
    SELECT gu.role INTO v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid
      AND gu.status = 'active' AND gu.role = 'manager'
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Import not permitted' USING ERRCODE = '42501';
    END IF;
  END IF;

  PERFORM 1 FROM public.branches b
  WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND b.is_active
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Destination not permitted' USING ERRCODE = '42501';
  END IF;
  IF v_is_owner IS NOT TRUE AND v_role = 'manager' THEN
    PERFORM 1 FROM public.user_branch_access uba
    JOIN public.gym_users gu ON gu.id = uba.gym_user_id
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid
      AND gu.status = 'active' AND uba.branch_id = p_branch_id
    FOR SHARE OF uba;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Destination not permitted' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Expected an array of import rows' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 500
     OR octet_length(p_rows::text) > 1000000 THEN
    RAISE EXCEPTION 'Import exceeds row or payload limit' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:quick-import:' || p_gym_id::text, 0));

  PERFORM 1 FROM public.membership_plans mp
  WHERE mp.branch_id = p_branch_id AND mp.is_active
  LIMIT 1 FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Create an active membership plan for this branch first' USING ERRCODE = '22023';
  END IF;

  FOR v_row, v_index IN
    SELECT x.value, x.ordinality FROM jsonb_array_elements(p_rows) WITH ORDINALITY AS x(value, ordinality)
  LOOP
    BEGIN
      IF jsonb_typeof(v_row) <> 'object' THEN RAISE EXCEPTION 'Invalid row' USING ERRCODE = 'GM001'; END IF;
      v_key := nullif(btrim(v_row->>'row_id'), '')::uuid;
      IF v_key IS NULL THEN RAISE EXCEPTION 'Missing stable row ID' USING ERRCODE = 'GM001'; END IF;
      SELECT m.id, m.branch_id INTO v_member, v_existing_branch
      FROM public.members m WHERE m.gym_id = p_gym_id AND m.migration_row_id = v_key;
      IF FOUND THEN
        IF v_existing_branch = p_branch_id THEN
          v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'row_id',v_key,'status','already_imported','member_id',v_member));
        ELSE
          v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'row_id',v_key,'status','skipped','reason','Import row already used'));
        END IF;
        CONTINUE;
      END IF;

      v_name := btrim(coalesce(v_row->>'full_name', ''));
      v_phone := regexp_replace(coalesce(v_row->>'phone',''), '[^0-9]', '', 'g');
      IF length(v_phone)=12 AND left(v_phone,2)='91' THEN v_phone := right(v_phone,10);
      ELSIF length(v_phone)=11 AND left(v_phone,1)='0' THEN v_phone := right(v_phone,10);
      END IF;
      v_email := nullif(lower(btrim(v_row->>'email')), '');
      v_notes := nullif(btrim(v_row->>'notes'), '');
      IF length(v_name) NOT BETWEEN 2 AND 100 OR v_phone !~ '^[6-9][0-9]{9}$'
         OR length(v_notes) > 500 OR length(v_email) > 254
         OR (v_email IS NOT NULL AND v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN
        RAISE EXCEPTION 'Invalid member information' USING ERRCODE = 'GM001';
      END IF;

      FOREACH v_field IN ARRAY ARRAY['agreed_fee','opening_paid_amount','opening_due_amount'] LOOP
        v_value := nullif(btrim(v_row->>v_field), '');
        IF v_value IS NOT NULL AND v_value !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' THEN
          RAISE EXCEPTION 'Invalid financial amount' USING ERRCODE = 'GM001';
        END IF;
      END LOOP;
      v_fee := nullif(btrim(v_row->>'agreed_fee'), '')::numeric;
      v_paid := nullif(btrim(v_row->>'opening_paid_amount'), '')::numeric;
      v_due := nullif(btrim(v_row->>'opening_due_amount'), '')::numeric;
      IF (v_fee IS NOT NULL AND v_paid IS NOT NULL AND v_paid > v_fee)
        OR (v_fee IS NOT NULL AND v_due IS NOT NULL AND v_due > v_fee)
        OR (v_fee IS NOT NULL AND v_paid IS NOT NULL AND v_due IS NOT NULL AND v_fee <> v_paid + v_due) THEN
        RAISE EXCEPTION 'Opening amounts do not reconcile' USING ERRCODE = 'GM001';
      END IF;

      FOREACH v_field IN ARRAY ARRAY['joining_date','start_date','end_date'] LOOP
        v_value := nullif(btrim(v_row->>v_field), '');
        IF v_value IS NOT NULL AND v_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Dates must be YYYY-MM-DD' USING ERRCODE = 'GM001';
        END IF;
      END LOOP;
      v_join := nullif(btrim(v_row->>'joining_date'), '')::date;
      v_start := nullif(btrim(v_row->>'start_date'), '')::date;
      v_end := nullif(btrim(v_row->>'end_date'), '')::date;
      v_plan := nullif(btrim(v_row->>'plan_id'), '')::uuid;
      IF v_join > v_today THEN RAISE EXCEPTION 'Joining date cannot be in the future' USING ERRCODE = 'GM001'; END IF;
      IF v_plan IS NULL THEN
        IF v_start IS NOT NULL OR v_end IS NOT NULL OR v_fee IS NOT NULL OR v_paid IS NOT NULL OR v_due IS NOT NULL THEN
          RAISE EXCEPTION 'Membership information requires a plan' USING ERRCODE = 'GM001';
        END IF;
      ELSE
        IF v_start IS NULL OR v_end IS NULL OR v_end < v_start THEN
          RAISE EXCEPTION 'Valid membership start and expiry dates required' USING ERRCODE = 'GM001';
        END IF;
        PERFORM 1 FROM public.membership_plans mp WHERE mp.id = v_plan AND mp.branch_id = p_branch_id AND mp.is_active FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Plan not available in destination branch' USING ERRCODE = 'GM001'; END IF;
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.members m JOIN public.branches b ON b.id = m.branch_id
        CROSS JOIN LATERAL (SELECT regexp_replace(m.phone,'[^0-9]','','g') AS digits) d
        WHERE b.gym_id = p_gym_id AND
          CASE WHEN length(d.digits)=12 AND left(d.digits,2)='91' THEN right(d.digits,10)
               WHEN length(d.digits)=11 AND left(d.digits,1)='0' THEN right(d.digits,10)
               ELSE d.digits END = v_phone
      ) THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'row_id',v_key,'status','skipped','reason','Possible duplicate in gym; review manually'));
        CONTINUE;
      END IF;

      INSERT INTO public.members (gym_id,branch_id,full_name,phone,email,notes,status,joining_date,imported_at,migration_row_id)
      VALUES (p_gym_id,p_branch_id,v_name,v_phone,v_email,v_notes,'active',v_join,now(),v_key)
      RETURNING id INTO v_member;
      IF v_plan IS NOT NULL THEN
        INSERT INTO public.memberships (gym_id,branch_id,member_id,plan_id,start_date,end_date,status,is_imported,agreed_fee,opening_paid_amount,opening_due_amount)
        VALUES (p_gym_id,p_branch_id,v_member,v_plan,v_start,v_end,
          CASE WHEN v_end < v_today THEN 'expired' ELSE 'active' END,
          true,v_fee,v_paid,v_due);
      END IF;
      v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'row_id',v_key,'status','imported','member_id',v_member));
    EXCEPTION
      WHEN SQLSTATE 'GM001' THEN v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'status','failed','reason',SQLERRM));
      WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'status','failed','reason','Invalid date, identifier or amount'));
      WHEN unique_violation OR foreign_key_violation OR check_violation OR not_null_violation THEN
        v_results := v_results || jsonb_build_array(jsonb_build_object('row_index',v_index,'status','failed','reason','Database rejected row; review and retry','code',SQLSTATE));
    END;
  END LOOP;
  RETURN v_results;
END;
$function$;

-- ============================================================================
-- 6. Atomic Membership Renewal RPC (F-01)
--    - Preserves currently valid active contract status ('active') through end_date
--    - Uses date-derived upcoming stacking (start_date = current_end_date + 1)
--    - Requires stable p_idempotency_key and serializes via per-member advisory lock
--    - Marks new contract is_imported = false
-- ============================================================================
CREATE OR REPLACE FUNCTION public.renew_membership_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_member_id uuid,
  p_plan_id uuid,
  p_start_date date DEFAULT NULL,
  p_discount numeric DEFAULT 0,
  p_amount_paid numeric DEFAULT 0,
  p_payment_method text DEFAULT 'cash',
  p_payment_date date DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_pay_date date := COALESCE(p_payment_date, v_today);
  v_discount numeric;
  v_paid numeric;
  v_idem text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
  v_existing_ms record;
  v_existing_pay_id uuid;
  v_existing_pay_date date;
  v_existing_plan_name text;
  v_existing_stacked boolean := false;
  v_member record;
  v_plan record;
  v_current record;
  v_agreed_fee numeric;
  v_start_date date;
  v_end_date date;
  v_contract_status text;
  v_stacked boolean := false;
  v_new_ms_id uuid;
  v_pay_res jsonb;
  v_clean_notes text := nullif(btrim(coalesce(p_notes, '')), '');
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL OR p_member_id IS NULL OR p_plan_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and renewal identifiers required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], p_branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to renew memberships in this branch' USING ERRCODE = '42501';
  END IF;

  IF v_idem IS NULL OR length(v_idem) > 255 THEN
    RAISE EXCEPTION 'Renewal idempotency key is required (1 to 255 characters)' USING ERRCODE = '22023';
  END IF;

  IF coalesce(p_discount, 0)::text IN ('NaN', 'Infinity', '-Infinity')
     OR coalesce(p_amount_paid, 0)::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'Discount and payment amount must be finite numbers' USING ERRCODE = '22023';
  END IF;

  v_discount := round(coalesce(p_discount, 0), 2);
  v_paid := round(coalesce(p_amount_paid, 0), 2);

  IF v_discount < 0 OR v_paid < 0 OR v_paid > 10000000 THEN
    RAISE EXCEPTION 'Invalid renewal discount or payment amount' USING ERRCODE = '22023';
  END IF;

  IF p_payment_method NOT IN ('cash', 'upi', 'card', 'bank_transfer', 'cheque', 'other') THEN
    RAISE EXCEPTION 'Unsupported payment method' USING ERRCODE = '22023';
  END IF;

  v_fingerprint := encode(
    sha256(
      convert_to(
        jsonb_build_array(
          'gymapra:renewal:v1',
          v_uid,
          p_gym_id,
          p_branch_id,
          p_member_id,
          p_plan_id,
          p_start_date,
          v_discount,
          v_paid,
          p_payment_method,
          p_payment_date, -- an omitted collection date must replay across IST midnight
          v_clean_notes
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  -- Consistent lock order matching assign_membership_v1 / update_membership_v1 / manage_membership_v1:
  -- 1. Per-member advisory lock
  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:membership:' || p_member_id::text, 0));

  -- 2. Operation-level idempotency check (covers zero-payment and paid renewals)
  SELECT ms.id, ms.request_fingerprint, ms.start_date, ms.end_date, ms.plan_id, ms.agreed_fee
  INTO v_existing_ms
  FROM public.memberships ms
  WHERE ms.gym_id = p_gym_id
    AND ms.idempotency_key = v_idem
  FOR UPDATE OF ms;

  IF FOUND THEN
    IF v_existing_ms.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
      RAISE EXCEPTION 'Idempotency key conflict: renewal parameters differ from original request' USING ERRCODE = '23505';
    END IF;
    SELECT p.id, p.payment_date INTO v_existing_pay_id, v_existing_pay_date
    FROM public.payments p
    WHERE v_paid > 0 AND p.membership_id = v_existing_ms.id
      AND p.gym_id = p_gym_id AND p.idempotency_key = v_idem;
    SELECT mp.name INTO v_existing_plan_name
    FROM public.membership_plans mp
    WHERE mp.id = v_existing_ms.plan_id;
    SELECT EXISTS (
      SELECT 1
      FROM public.memberships prev
      WHERE prev.member_id = p_member_id
        AND prev.gym_id = p_gym_id
        AND prev.id <> v_existing_ms.id
        AND prev.status = 'active'
        AND prev.end_date = v_existing_ms.start_date - 1
    ) INTO v_existing_stacked;

    RETURN jsonb_build_object(
      'success', true,
      'is_duplicate', true,
      'membership_id', v_existing_ms.id,
      'payment_id', v_existing_pay_id,
      'payment_date', v_existing_pay_date,
      'start_date', v_existing_ms.start_date,
      'end_date', v_existing_ms.end_date,
      'agreed_fee', v_existing_ms.agreed_fee,
      'plan_name', v_existing_plan_name,
      'stacked', v_existing_stacked
    );
  END IF;

  -- 3. Lock member FOR SHARE and validate status against members_status_check ('active', 'inactive', 'suspended')
  SELECT m.id, m.branch_id, m.gym_id, m.status
  INTO v_member
  FROM public.members m
  WHERE m.id = p_member_id AND m.gym_id = p_gym_id
  FOR SHARE OF m;

  IF NOT FOUND OR v_member.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Member does not belong to target gym and branch' USING ERRCODE = '23514';
  END IF;

  IF v_member.status = 'suspended' THEN
    RAISE EXCEPTION 'Cannot renew membership for a suspended member' USING ERRCODE = '22023';
  END IF;

  -- 4. Lock plan FOR SHARE and validate price + duration consistently with Quick Enrollment
  SELECT mp.id, mp.name, mp.duration_days, mp.price, mp.is_active, mp.branch_id
  INTO v_plan
  FROM public.membership_plans mp
  WHERE mp.id = p_plan_id
  FOR SHARE OF mp;

  IF NOT FOUND OR v_plan.is_active IS NOT TRUE OR v_plan.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Selected membership plan is inactive or belongs to a different branch' USING ERRCODE = '23514';
  END IF;

  IF v_plan.price IS NULL
     OR v_plan.price::text IN ('NaN', 'Infinity', '-Infinity')
     OR v_plan.price < 0
     OR v_plan.duration_days IS NULL
     OR v_plan.duration_days < 1
     OR v_plan.duration_days > 3650 THEN
    RAISE EXCEPTION 'Selected plan has invalid price or duration' USING ERRCODE = '22023';
  END IF;

  IF v_discount > round(v_plan.price, 2) THEN
    RAISE EXCEPTION 'Discount cannot exceed plan price' USING ERRCODE = '22023';
  END IF;

  v_agreed_fee := GREATEST(0, round(v_plan.price - v_discount, 2));
  IF v_paid > v_agreed_fee THEN
    RAISE EXCEPTION 'Amount paid cannot exceed agreed renewal fee (% agreed)', v_agreed_fee USING ERRCODE = '22023';
  END IF;

  -- Match 000008 record_payment_v1 (key -> payment -> membership) and
  -- verify_or_reject_payment_v1 (payment -> membership). The nested call
  -- reuses these locks and remains responsible for validating collisions.
  IF v_paid > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext('pay_idem:' || p_gym_id::text || ':' || v_idem));
    PERFORM 1 FROM public.payments p
    WHERE p.gym_id = p_gym_id AND p.idempotency_key = v_idem
    FOR UPDATE OF p;
  END IF;

  -- 5. Lock member's active contracts deterministically and normalize stale expired rows
  PERFORM 1
  FROM public.memberships ms
  WHERE ms.member_id = p_member_id
    AND ms.gym_id = p_gym_id
    AND ms.status = 'active'
  ORDER BY ms.id ASC
  FOR UPDATE OF ms;

  UPDATE public.memberships
  SET status = 'expired',
      updated_at = now()
  WHERE member_id = p_member_id
    AND gym_id = p_gym_id
    AND status = 'active'
    AND end_date < v_today;

  -- Find latest ongoing or already-stacked active contract to stack cleanly after its end_date
  SELECT ms.id, ms.start_date, ms.end_date, ms.status
  INTO v_current
  FROM public.memberships ms
  WHERE ms.member_id = p_member_id
    AND ms.gym_id = p_gym_id
    AND ms.status = 'active'
    AND ms.end_date >= v_today
  ORDER BY ms.end_date DESC
  LIMIT 1;

  IF FOUND AND v_current.end_date IS NOT NULL THEN
    -- Keep v_current.status = 'active' untouched so attendance & dues remain valid through v_current.end_date
    v_start_date := v_current.end_date + 1;
    v_stacked := true;
  ELSE
    v_start_date := COALESCE(p_start_date, v_today);
    v_stacked := false;
  END IF;

  v_end_date := v_start_date + (v_plan.duration_days - 1);
  v_contract_status := CASE WHEN v_end_date < v_today THEN 'expired' ELSE 'active' END;

  -- Guard against any overlapping active contracts (including prepaid future contracts)
  IF EXISTS (
    SELECT 1
    FROM public.memberships other
    WHERE other.member_id = p_member_id
      AND other.gym_id = p_gym_id
      AND other.status = 'active'
      AND daterange(other.start_date, other.end_date, '[]') && daterange(v_start_date, v_end_date, '[]')
  ) THEN
    RAISE EXCEPTION 'Renewal dates overlap with another active membership contract' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.memberships (
    gym_id, branch_id, member_id, plan_id,
    start_date, end_date, status, is_imported, agreed_fee, notes,
    idempotency_key, request_fingerprint
  ) VALUES (
    p_gym_id, p_branch_id, p_member_id, v_plan.id,
    v_start_date, v_end_date, v_contract_status, false, v_agreed_fee,
    coalesce(v_clean_notes, 'Renewed with ' || v_plan.name || ' (' || to_char(v_start_date, 'YYYY-MM-DD') || ' to ' || to_char(v_end_date, 'YYYY-MM-DD') || ')'),
    v_idem, v_fingerprint
  )
  RETURNING id INTO v_new_ms_id;

  IF v_paid > 0 THEN
    v_pay_res := public.record_payment_v1(
      p_gym_id,
      p_branch_id,
      p_member_id,
      v_new_ms_id,
      v_paid,
      p_payment_method,
      CASE WHEN v_paid >= v_agreed_fee THEN 'paid' ELSE 'partial' END,
      v_pay_date,
      coalesce(v_clean_notes, 'Renewal fee for ' || v_plan.name),
      v_idem
    );
    -- A legacy payment without a fingerprint can be returned as a duplicate
    -- by 000008. It cannot pay for a contract that was just inserted.
    IF v_pay_res->>'success' IS DISTINCT FROM 'true'
       OR v_pay_res->>'is_duplicate' IS DISTINCT FROM 'false'
       OR v_pay_res->>'membership_id' IS DISTINCT FROM v_new_ms_id::text
       OR NULLIF(v_pay_res->>'payment_id', '') IS NULL THEN
      RAISE EXCEPTION 'Renewal payment was not recorded against the new membership' USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'is_duplicate', false,
    'membership_id', v_new_ms_id,
    'payment_id', CASE WHEN v_pay_res IS NOT NULL THEN v_pay_res->>'payment_id' ELSE NULL END,
    'payment_date', CASE WHEN v_paid > 0 THEN v_pay_date END,
    'start_date', v_start_date,
    'end_date', v_end_date,
    'agreed_fee', v_agreed_fee,
    'plan_name', v_plan.name,
    'stacked', v_stacked
  );
END;
$$;

-- ============================================================================
-- 7. Disable member invitation creation inside quick_enroll_member_v1
-- ============================================================================
CREATE OR REPLACE FUNCTION public.quick_enroll_member_v1(
  p_gym_id uuid, p_branch_id uuid, p_full_name text, p_phone text,
  p_email text DEFAULT NULL, p_notes text DEFAULT NULL, p_joining_date date DEFAULT NULL,
  p_plan_id uuid DEFAULT NULL, p_start_date date DEFAULT NULL, p_discount numeric DEFAULT 0,
  p_amount_paid numeric DEFAULT 0, p_payment_method text DEFAULT 'cash', p_token_hash text DEFAULT NULL,
  p_allow_duplicate_phone boolean DEFAULT false, p_payment_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_is_owner boolean := false;
  v_role text;
  v_name text;
  v_phone text;
  v_email text;
  v_notes text;
  v_payment_idem text;
  v_request_fingerprint text;
  v_existing_payment record;
  v_plan public.membership_plans%ROWTYPE;
  v_discount numeric(10,2) := 0;
  v_agreed_fee numeric(10,2) := 0;
  v_amount_paid numeric(10,2) := 0;
  v_pending_dues numeric(10,2) := 0;
  v_start date;
  v_end date;
  v_contract_status text;
  v_payment_status text;
  v_member_id uuid;
  v_membership_id uuid;
  v_payment_id uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and branch destination required' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.branches b WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND b.is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Target branch is inactive or outside this gym' USING ERRCODE = '42501'; END IF;

  v_is_owner := COALESCE(public.is_gym_owner(p_gym_id, v_uid), false);
  IF v_is_owner IS NOT TRUE THEN
    SELECT gu.role INTO v_role FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid AND gu.status = 'active'
      AND gu.role IN ('partner', 'manager', 'staff')
    FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Manual member enrollment not permitted' USING ERRCODE = '42501'; END IF;
    IF v_role IN ('manager', 'staff') THEN
      PERFORM 1 FROM public.user_branch_access uba JOIN public.gym_users gu ON gu.id = uba.gym_user_id
      WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid AND gu.status = 'active' AND uba.branch_id = p_branch_id
      FOR SHARE OF uba;
      IF NOT FOUND THEN RAISE EXCEPTION 'Branch access required for member enrollment' USING ERRCODE = '42501'; END IF;
    END IF;
  END IF;

  v_name := btrim(coalesce(p_full_name, ''));
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  IF length(v_phone) = 12 AND left(v_phone, 2) = '91' THEN v_phone := right(v_phone, 10);
  ELSIF length(v_phone) = 11 AND left(v_phone, 1) = '0' THEN v_phone := right(v_phone, 10);
  END IF;
  v_email := nullif(lower(btrim(p_email)), '');
  v_notes := nullif(btrim(p_notes), '');
  v_payment_idem := nullif(btrim(p_payment_idempotency_key), '');

  IF coalesce(p_discount, 0)::text IN ('NaN', 'Infinity', '-Infinity')
     OR coalesce(p_amount_paid, 0)::text IN ('NaN', 'Infinity', '-Infinity')
     OR coalesce(p_discount, 0) < 0 OR coalesce(p_amount_paid, 0) < 0 THEN
    RAISE EXCEPTION 'Invalid discount or payment amount' USING ERRCODE = '22023';
  END IF;
  IF p_plan_id IS NULL AND (coalesce(p_discount, 0) <> 0 OR coalesce(p_amount_paid, 0) <> 0) THEN
    RAISE EXCEPTION 'A membership plan is required for discounts or payments' USING ERRCODE = '22023';
  END IF;
  IF v_payment_idem IS NOT NULL AND length(v_payment_idem) > 255 THEN
    RAISE EXCEPTION 'Payment request key is too long' USING ERRCODE = '22023';
  END IF;
  IF round(coalesce(p_amount_paid, 0), 2) > 0 AND v_payment_idem IS NULL THEN
    RAISE EXCEPTION 'Payment request key is required for paid enrollment' USING ERRCODE = '22023';
  END IF;

  v_request_fingerprint := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    jsonb_build_array(
      'gymapra:enrollment:v2', v_uid, p_gym_id, p_branch_id, v_name, v_phone,
      v_email, v_notes, p_joining_date, p_plan_id, p_start_date,
      round(coalesce(p_discount, 0), 2), round(coalesce(p_amount_paid, 0), 2),
      coalesce(p_payment_method, 'cash'), coalesce(p_allow_duplicate_phone, false)
    )::text, 'UTF8')), 'hex');

  IF length(v_name) NOT BETWEEN 2 AND 100 OR v_phone !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Valid full name (2-100 chars) and 10-digit Indian mobile required' USING ERRCODE = '22023';
  END IF;
  IF v_notes IS NOT NULL AND length(v_notes) > 500 THEN RAISE EXCEPTION 'Notes cannot exceed 500 characters' USING ERRCODE = '22023'; END IF;
  IF p_joining_date IS NOT NULL AND p_joining_date > v_today THEN RAISE EXCEPTION 'Joining date cannot be in the future' USING ERRCODE = '22023'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:quick-import:' || p_gym_id::text, 0));

  IF v_payment_idem IS NOT NULL THEN
    SELECT p.id, p.member_id, p.membership_id, p.amount, p.branch_id, p.created_by, p.enrollment_request_fingerprint,
           m.id AS scoped_member_id, ms.id AS scoped_membership_id, mp.id AS scoped_plan_id,
           ms.start_date, ms.end_date, ms.agreed_fee, mp.name AS plan_name, mp.price AS plan_price, mp.duration_days
    INTO v_existing_payment
    FROM public.payments p
    LEFT JOIN public.members m ON m.id = p.member_id AND m.gym_id = p_gym_id AND m.branch_id = p_branch_id
    LEFT JOIN public.memberships ms ON ms.id = p.membership_id AND ms.gym_id = p_gym_id AND ms.branch_id = p_branch_id AND ms.member_id = m.id
    LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id AND mp.branch_id = p_branch_id
    WHERE p.gym_id = p_gym_id AND p.idempotency_key = v_payment_idem
    LIMIT 1;
    IF FOUND THEN
      IF v_existing_payment.branch_id IS DISTINCT FROM p_branch_id OR v_existing_payment.created_by IS DISTINCT FROM v_uid
         OR v_existing_payment.enrollment_request_fingerprint IS DISTINCT FROM v_request_fingerprint
         OR v_existing_payment.scoped_member_id IS NULL OR v_existing_payment.scoped_membership_id IS NULL
         OR v_existing_payment.scoped_plan_id IS NULL OR v_existing_payment.scoped_plan_id IS DISTINCT FROM p_plan_id THEN
        RETURN jsonb_build_object('success', false, 'code', 'IDEMPOTENCY_CONFLICT', 'error', 'Payment request key already used. Verify the original enrollment before retrying.');
      END IF;
      RETURN jsonb_build_object(
        'success', true, 'is_duplicate', true, 'member_id', v_existing_payment.member_id,
        'membership_id', v_existing_payment.membership_id, 'payment_id', v_existing_payment.id,
        'plan_name', v_existing_payment.plan_name, 'plan_price', v_existing_payment.plan_price,
        'duration_days', v_existing_payment.duration_days, 'start_date', v_existing_payment.start_date,
        'end_date', v_existing_payment.end_date,
        'pending_dues', GREATEST(0, round(coalesce(v_existing_payment.agreed_fee, v_existing_payment.plan_price, 0) - coalesce(v_existing_payment.amount, 0), 2))
      );
    END IF;
  END IF;

  IF NOT coalesce(p_allow_duplicate_phone, false) THEN
    PERFORM 1 FROM public.members m JOIN public.branches b ON b.id = m.branch_id
    CROSS JOIN LATERAL (SELECT regexp_replace(m.phone, '[^0-9]', '', 'g') AS digits) d
    WHERE b.gym_id = p_gym_id AND CASE WHEN length(d.digits)=12 AND left(d.digits,2)='91' THEN right(d.digits,10) WHEN length(d.digits)=11 AND left(d.digits,1)='0' THEN right(d.digits,10) ELSE d.digits END = v_phone
    LIMIT 1;
    IF FOUND THEN RETURN jsonb_build_object('success', false, 'code', 'DUPLICATE_PHONE', 'error', 'A member with this phone number already exists in this gym.'); END IF;
  END IF;

  IF p_plan_id IS NOT NULL THEN
    SELECT mp.* INTO v_plan FROM public.membership_plans mp WHERE mp.id = p_plan_id AND mp.is_active FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Selected membership plan is unavailable or inactive' USING ERRCODE = '22023'; END IF;
    IF v_plan.branch_id IS DISTINCT FROM p_branch_id THEN RAISE EXCEPTION 'Selected plan does not belong to the chosen branch' USING ERRCODE = '22023'; END IF;
    IF v_plan.price IS NULL OR v_plan.price::text IN ('NaN', 'Infinity', '-Infinity') OR v_plan.price < 0 OR v_plan.duration_days IS NULL OR v_plan.duration_days <= 0 OR v_plan.duration_days > 3650 THEN
      RAISE EXCEPTION 'Selected plan has invalid price or duration' USING ERRCODE = '22023';
    END IF;
    v_discount := round(coalesce(p_discount, 0), 2);
    IF v_discount < 0 OR v_discount > v_plan.price THEN RAISE EXCEPTION 'Discount must be between 0 and the plan price' USING ERRCODE = '22023'; END IF;
    v_agreed_fee := GREATEST(0, round(v_plan.price - v_discount, 2));
    v_amount_paid := round(coalesce(p_amount_paid, 0), 2);
    IF v_amount_paid < 0 OR v_amount_paid > v_agreed_fee THEN RAISE EXCEPTION 'Amount paid cannot exceed agreed fee' USING ERRCODE = '22023'; END IF;
    v_pending_dues := GREATEST(0, round(v_agreed_fee - v_amount_paid, 2));
    v_start := coalesce(p_start_date, v_today);
    v_end := v_start + (v_plan.duration_days - 1);
    v_contract_status := CASE WHEN v_end < v_today THEN 'expired' ELSE 'active' END;
  END IF;

  INSERT INTO public.members (gym_id, branch_id, full_name, phone, email, notes, status, joining_date)
  VALUES (p_gym_id, p_branch_id, v_name, v_phone, v_email, v_notes, 'active', p_joining_date)
  RETURNING id INTO v_member_id;

  IF p_plan_id IS NOT NULL THEN
    INSERT INTO public.memberships (gym_id, branch_id, member_id, plan_id, start_date, end_date, status, is_imported, agreed_fee, notes)
    VALUES (p_gym_id, p_branch_id, v_member_id, v_plan.id, v_start, v_end, v_contract_status, false, v_agreed_fee,
      'Enrolled on ' || v_plan.name || CASE WHEN v_discount > 0 THEN ' (Discount: ₹' || v_discount::text || ')' ELSE '' END)
    RETURNING id INTO v_membership_id;

    IF v_amount_paid > 0 THEN
      IF coalesce(p_payment_method, 'cash') NOT IN ('cash', 'upi', 'card', 'bank_transfer', 'cheque', 'other') THEN
        RAISE EXCEPTION 'Invalid payment method' USING ERRCODE = '22023';
      END IF;
      v_payment_status := CASE WHEN v_amount_paid >= v_agreed_fee THEN 'paid' ELSE 'partial' END;
      INSERT INTO public.payments (
        gym_id, branch_id, member_id, membership_id, amount, payment_method, payment_status, status, payment_date, notes, created_by, idempotency_key, enrollment_request_fingerprint
      ) VALUES (
        p_gym_id, p_branch_id, v_member_id, v_membership_id, v_amount_paid, coalesce(p_payment_method, 'cash'),
        v_payment_status, v_payment_status, v_today,
        'Enrollment fee for ' || v_plan.name || CASE WHEN v_discount > 0 THEN ' (Discount: ₹' || v_discount::text || ')' ELSE '' END,
        v_uid, v_payment_idem, v_request_fingerprint
      ) RETURNING id INTO v_payment_id;
    END IF;
  END IF;

  -- Member portal claim invitations are intentionally deferred pending Batch 07 (zero unusable invite rows written).
  PERFORM NULLIF(p_token_hash, '');

  RETURN jsonb_build_object(
    'success', true, 'is_duplicate', false, 'member_id', v_member_id, 'membership_id', v_membership_id, 'payment_id', v_payment_id,
    'plan_name', CASE WHEN p_plan_id IS NOT NULL THEN v_plan.name ELSE NULL END,
    'plan_price', CASE WHEN p_plan_id IS NOT NULL THEN v_plan.price ELSE NULL END,
    'duration_days', CASE WHEN p_plan_id IS NOT NULL THEN v_plan.duration_days ELSE NULL END,
    'start_date', v_start, 'end_date', v_end, 'pending_dues', v_pending_dues
  );
END;
$function$;

-- ============================================================================
-- 8. Atomic Profile Provisioning inside Staff Invitation Acceptance
--    Ensures fresh verified staff users without pre-created public.profiles
--    do not fail gym_users_user_id_fkey when accepting invitations via RPC.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.accept_invitation(p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_user_email text;
  v_email_confirmed_at timestamptz;
  v_user_meta jsonb;
  v_full_name text;
  v_phone text;
  v_inv record;
  v_existing record;
  v_gym_user_id uuid;
  v_branch_id uuid;
  v_inviter_authorized boolean := false;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT email, email_confirmed_at, raw_user_meta_data
  INTO v_user_email, v_email_confirmed_at, v_user_meta
  FROM auth.users WHERE id = v_user_id;
  IF v_user_email IS NULL OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verified email address required to accept invitation' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_inv FROM public.invitations WHERE token_hash = p_token_hash AND status = 'pending' AND expires_at > now() FOR UPDATE;
  IF v_inv IS NULL THEN RAISE EXCEPTION 'Invalid or expired invitation'; END IF;
  IF v_inv.type <> 'staff' OR v_inv.role = 'member' THEN
    RAISE EXCEPTION 'Member portal claim is temporarily disabled pending Batch 07';
  END IF;
  IF v_inv.role NOT IN ('partner', 'manager', 'staff', 'trainer') THEN
    RAISE EXCEPTION 'Unsupported or privileged invitation role';
  END IF;
  IF v_inv.email IS NULL OR lower(btrim(v_inv.email)) <> lower(btrim(v_user_email)) THEN
    RAISE EXCEPTION 'Invitation email does not match authenticated user' USING ERRCODE = '42501';
  END IF;
  IF v_inv.role = 'partner' THEN
    v_inviter_authorized := (public._get_gym_owner_id(v_inv.gym_id) = v_inv.invited_by);
  ELSE
    SELECT (
      public._get_gym_owner_id(v_inv.gym_id) = v_inv.invited_by
      OR EXISTS (SELECT 1 FROM public.gym_users gu_inv WHERE gu_inv.gym_id = v_inv.gym_id AND gu_inv.user_id = v_inv.invited_by AND gu_inv.role = 'partner' AND gu_inv.status = 'active')
    ) INTO v_inviter_authorized;
  END IF;
  IF v_inviter_authorized IS NOT TRUE THEN RAISE EXCEPTION 'Inviter no longer holds authority for this invitation role' USING ERRCODE = '42501'; END IF;
  IF public._get_gym_owner_id(v_inv.gym_id) = v_user_id THEN RAISE EXCEPTION 'Account owner cannot be modified via staff invitation' USING ERRCODE = '42501'; END IF;

  SELECT id, status, role INTO v_existing FROM public.gym_users WHERE gym_id = v_inv.gym_id AND user_id = v_user_id FOR UPDATE;
  IF FOUND THEN
    IF v_existing.status = 'suspended' THEN RAISE EXCEPTION 'Suspended staff cannot be reactivated via invitation' USING ERRCODE = '42501'; END IF;
    RAISE EXCEPTION 'User already holds an active staff membership in this gym' USING ERRCODE = '42501';
  END IF;

  IF v_inv.role IN ('manager', 'staff', 'trainer') THEN
    IF v_inv.branch_ids IS NULL OR cardinality(v_inv.branch_ids) = 0 THEN
      RAISE EXCEPTION 'Branch-scoped staff invitations require at least one active branch';
    END IF;
    FOREACH v_branch_id IN ARRAY v_inv.branch_ids LOOP
      IF NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = v_branch_id AND b.gym_id = v_inv.gym_id AND b.is_active IS TRUE) THEN
        RAISE EXCEPTION 'Invitation contains an invalid or inactive branch assignment';
      END IF;
    END LOOP;
  END IF;

  v_full_name := COALESCE(
    NULLIF(btrim(v_user_meta->>'full_name'), ''),
    NULLIF(btrim(v_user_meta->>'name'), ''),
    NULLIF(split_part(v_user_email, '@', 1), ''),
    'Staff Member'
  );
  v_phone := NULLIF(btrim(v_user_meta->>'phone'), '');

  INSERT INTO public.profiles (id, full_name, phone)
  VALUES (v_user_id, v_full_name, v_phone)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.gym_users (gym_id, user_id, role, status) VALUES (v_inv.gym_id, v_user_id, v_inv.role, 'active') RETURNING id INTO v_gym_user_id;
  IF v_inv.role IN ('manager', 'staff', 'trainer') THEN
    FOREACH v_branch_id IN ARRAY v_inv.branch_ids LOOP
      INSERT INTO public.user_branch_access (gym_user_id, branch_id) VALUES (v_gym_user_id, v_branch_id) ON CONFLICT (gym_user_id, branch_id) DO NOTHING;
    END LOOP;
  END IF;
  UPDATE public.invitations SET status = 'accepted', accepted_at = now() WHERE id = v_inv.id;
  RETURN jsonb_build_object('success', true, 'type', 'staff', 'gym_id', v_inv.gym_id, 'role', v_inv.role);
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_staff_invitation_v2(p_token_hash text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.accept_invitation(p_token_hash);
$$;

-- ============================================================================
-- 9. Strict Function Privilege Lockdown
-- ============================================================================
REVOKE ALL ON FUNCTION public._enforce_operational_integrity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._compute_membership_due_locked(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.accept_member_claim_v2(text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.update_membership_v1(uuid, uuid, text, date, date, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_membership_v1(uuid, uuid, text, date, date, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.quick_import_members_v1(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quick_import_members_v1(uuid, uuid, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.renew_membership_v1(uuid, uuid, uuid, uuid, date, numeric, numeric, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renew_membership_v1(uuid, uuid, uuid, uuid, date, numeric, numeric, text, date, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.quick_enroll_member_v1(uuid, uuid, text, text, text, text, date, uuid, date, numeric, numeric, text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quick_enroll_member_v1(uuid, uuid, text, text, text, text, date, uuid, date, numeric, numeric, text, text, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_staff_invitation_v2(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_staff_invitation_v2(text) TO authenticated;

COMMIT;
