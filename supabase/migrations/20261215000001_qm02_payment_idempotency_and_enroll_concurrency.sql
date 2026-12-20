-- GymApra QM-02 Final Corrections (Candidate SQL for owner review/execution)
-- Do NOT re-execute QM-01 migrations (20261214000001 / 20261214000002).
-- 1. Restores database-enforced payment idempotency (public.payments.idempotency_key + unique index).
-- 2. Adds transactional public.quick_enroll_member_v1(...) sharing pg_advisory_xact_lock with
--    public.quick_import_members_v1(...) so concurrent manual registration and bulk import
--    serialize without destructive cleanup and without globally banning shared family phone numbers.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ============================================================================
-- 1. Payment Idempotency Protection
-- ============================================================================
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS idempotency_key text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'payments_idempotency_key_nonempty'
      AND conrelid = 'public.payments'::regclass
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_idempotency_key_nonempty
      CHECK (idempotency_key IS NULL OR char_length(btrim(idempotency_key)) BETWEEN 1 AND 255);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS payments_gym_idempotency_idx
  ON public.payments (gym_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

COMMENT ON COLUMN public.payments.idempotency_key IS
  'Client/server request idempotency token preventing duplicate payment writes across concurrent retries.';

-- ============================================================================
-- 2. Shared Transaction Lock & Atomic Manual Member Enrollment RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.quick_enroll_member_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_full_name text,
  p_phone text,
  p_email text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_joining_date date DEFAULT NULL,
  p_plan_id uuid DEFAULT NULL,
  p_start_date date DEFAULT NULL,
  p_discount numeric DEFAULT 0,
  p_amount_paid numeric DEFAULT 0,
  p_payment_method text DEFAULT 'cash',
  p_token_hash text DEFAULT NULL,
  p_allow_duplicate_phone boolean DEFAULT false,
  p_payment_idempotency_key text DEFAULT NULL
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
  v_name text;
  v_phone text;
  v_email text;
  v_notes text;
  v_payment_idem text;
  v_existing_member_id uuid;
  v_existing_member_name text;
  v_existing_payment record;
  v_plan record;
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

  -- Verify active branch belongs to gym
  PERFORM 1
  FROM public.branches b
  WHERE b.id = p_branch_id
    AND b.gym_id = p_gym_id
    AND b.is_active
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target branch is inactive or outside this gym' USING ERRCODE = '42501';
  END IF;

  -- Verify actor authorization (matches app members:manage + fail-closed branch access)
  SELECT EXISTS (
    SELECT 1
    FROM public.gyms g
    JOIN public.accounts a ON a.id = g.account_id
    WHERE g.id = p_gym_id AND a.owner_id = v_uid
  ) INTO v_is_owner;

  IF NOT v_is_owner THEN
    SELECT gu.role INTO v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_uid
      AND gu.status = 'active'
      AND gu.role IN ('owner', 'partner', 'manager', 'staff')
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Manual member enrollment not permitted' USING ERRCODE = '42501';
    END IF;

    IF v_role IN ('manager', 'staff') THEN
      PERFORM 1
      FROM public.user_branch_access uba
      JOIN public.gym_users gu ON gu.id = uba.gym_user_id
      WHERE gu.gym_id = p_gym_id
        AND gu.user_id = v_uid
        AND gu.status = 'active'
        AND uba.branch_id = p_branch_id
      FOR SHARE OF uba;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Branch access required for member enrollment' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- Canonical normalization & input checks
  v_name := btrim(coalesce(p_full_name, ''));
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  IF length(v_phone) = 12 AND left(v_phone, 2) = '91' THEN
    v_phone := right(v_phone, 10);
  ELSIF length(v_phone) = 11 AND left(v_phone, 1) = '0' THEN
    v_phone := right(v_phone, 10);
  END IF;

  v_email := nullif(lower(btrim(p_email)), '');
  v_notes := nullif(btrim(p_notes), '');
  v_payment_idem := nullif(btrim(p_payment_idempotency_key), '');

  IF length(v_name) NOT BETWEEN 2 AND 100 OR v_phone !~ '^[6-9][0-9]{9}$' THEN
    RAISE EXCEPTION 'Valid full name (2-100 chars) and 10-digit Indian mobile required' USING ERRCODE = '22023';
  END IF;

  IF v_notes IS NOT NULL AND length(v_notes) > 500 THEN
    RAISE EXCEPTION 'Notes cannot exceed 500 characters' USING ERRCODE = '22023';
  END IF;

  IF p_joining_date IS NOT NULL AND p_joining_date > v_today THEN
    RAISE EXCEPTION 'Joining date cannot be in the future' USING ERRCODE = '22023';
  END IF;

  -- Serialize with public.quick_import_members_v1 across branches of the same gym.
  -- Same advisory lock namespace avoids race conditions without adding a global unique
  -- phone constraint that would prohibit shared family phone numbers.
  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:quick-import:' || p_gym_id::text, 0));

  -- Check payment idempotency first if caller retried an enrollment with payment
  IF v_payment_idem IS NOT NULL THEN
    SELECT p.id, p.member_id, p.membership_id, p.amount,
           ms.start_date, ms.end_date, ms.agreed_fee,
           mp.name AS plan_name, mp.price AS plan_price, mp.duration_days
    INTO v_existing_payment
    FROM public.payments p
    LEFT JOIN public.memberships ms ON ms.id = p.membership_id
    LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
    WHERE p.gym_id = p_gym_id AND p.idempotency_key = v_payment_idem
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', true,
        'is_duplicate', true,
        'member_id', v_existing_payment.member_id,
        'membership_id', v_existing_payment.membership_id,
        'payment_id', v_existing_payment.id,
        'plan_name', v_existing_payment.plan_name,
        'plan_price', v_existing_payment.plan_price,
        'duration_days', v_existing_payment.duration_days,
        'start_date', v_existing_payment.start_date,
        'end_date', v_existing_payment.end_date,
        'pending_dues', GREATEST(
          0,
          round(coalesce(v_existing_payment.agreed_fee, v_existing_payment.plan_price, 0) - coalesce(v_existing_payment.amount, 0), 2)
        )
      );
    END IF;
  END IF;

  -- Pre-insert normalized phone collision check under transaction lock (never post-insert DELETE)
  IF NOT coalesce(p_allow_duplicate_phone, false) THEN
    SELECT m.id, m.full_name
    INTO v_existing_member_id, v_existing_member_name
    FROM public.members m
    JOIN public.branches b ON b.id = m.branch_id
    CROSS JOIN LATERAL (SELECT regexp_replace(m.phone, '[^0-9]', '', 'g') AS digits) d
    WHERE b.gym_id = p_gym_id
      AND CASE
            WHEN length(d.digits) = 12 AND left(d.digits, 2) = '91' THEN right(d.digits, 10)
            WHEN length(d.digits) = 11 AND left(d.digits, 1) = '0' THEN right(d.digits, 10)
            ELSE d.digits
          END = v_phone
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'DUPLICATE_PHONE',
        'error', format('A member with phone number %s already exists (%s).', v_phone, v_existing_member_name)
      );
    END IF;
  END IF;

  -- Validate optional membership plan & finances BEFORE any insert
  IF p_plan_id IS NOT NULL THEN
    SELECT mp.id, mp.name, mp.price, mp.duration_days, mp.is_active, mp.branch_id
    INTO v_plan
    FROM public.membership_plans mp
    WHERE mp.id = p_plan_id AND mp.is_active
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected membership plan is unavailable or inactive' USING ERRCODE = '22023';
    END IF;

    IF v_plan.branch_id IS DISTINCT FROM p_branch_id THEN
      RAISE EXCEPTION 'Selected plan does not belong to the chosen branch' USING ERRCODE = '22023';
    END IF;

    v_discount := round(coalesce(p_discount, 0), 2);
    IF v_discount < 0 OR v_discount > v_plan.price THEN
      RAISE EXCEPTION 'Discount must be between 0 and the plan price' USING ERRCODE = '22023';
    END IF;

    v_agreed_fee := GREATEST(0, round(v_plan.price - v_discount, 2));
    v_amount_paid := round(coalesce(p_amount_paid, 0), 2);

    IF v_amount_paid < 0 OR v_amount_paid > v_agreed_fee THEN
      RAISE EXCEPTION 'Amount paid cannot exceed agreed fee' USING ERRCODE = '22023';
    END IF;

    v_pending_dues := GREATEST(0, round(v_agreed_fee - v_amount_paid, 2));
    v_start := coalesce(p_start_date, v_today);
    v_end := v_start + (v_plan.duration_days - 1);
    v_contract_status := CASE WHEN v_end < v_today THEN 'expired' ELSE 'active' END;
  END IF;

  INSERT INTO public.members (
    gym_id, branch_id, full_name, phone, email, notes, status, joining_date
  ) VALUES (
    p_gym_id, p_branch_id, v_name, v_phone, v_email, v_notes, 'active', p_joining_date
  )
  RETURNING id INTO v_member_id;

  IF p_plan_id IS NOT NULL THEN
    INSERT INTO public.memberships (
      gym_id, branch_id, member_id, plan_id, start_date, end_date, status, agreed_fee, notes
    ) VALUES (
      p_gym_id,
      p_branch_id,
      v_member_id,
      v_plan.id,
      v_start,
      v_end,
      v_contract_status,
      v_agreed_fee,
      'Enrolled on ' || v_plan.name || CASE WHEN v_discount > 0 THEN ' (Discount: ₹' || v_discount::text || ')' ELSE '' END
    )
    RETURNING id INTO v_membership_id;

    IF v_amount_paid > 0 THEN
      IF coalesce(p_payment_method, 'cash') NOT IN ('cash', 'upi', 'card', 'bank_transfer', 'cheque', 'other') THEN
        RAISE EXCEPTION 'Invalid payment method' USING ERRCODE = '22023';
      END IF;

      v_payment_status := CASE WHEN v_amount_paid >= v_agreed_fee THEN 'paid' ELSE 'partial' END;

      INSERT INTO public.payments (
        gym_id, branch_id, member_id, membership_id, amount, payment_method,
        payment_status, payment_date, notes, created_by, idempotency_key
      ) VALUES (
        p_gym_id,
        p_branch_id,
        v_member_id,
        v_membership_id,
        v_amount_paid,
        coalesce(p_payment_method, 'cash'),
        v_payment_status,
        v_start,
        'Enrollment fee for ' || v_plan.name || CASE WHEN v_discount > 0 THEN ' (Discount: ₹' || v_discount::text || ')' ELSE '' END,
        v_uid,
        v_payment_idem
      )
      RETURNING id INTO v_payment_id;
    END IF;
  END IF;

  IF p_token_hash IS NOT NULL AND btrim(p_token_hash) <> '' THEN
    INSERT INTO public.invitations (
      gym_id, email, type, role, branch_ids, member_id, token_hash, status, invited_by
    ) VALUES (
      p_gym_id,
      coalesce(v_email, v_phone || '@placeholder.gym'),
      'member',
      'member',
      ARRAY[p_branch_id],
      v_member_id,
      btrim(p_token_hash),
      'pending',
      v_uid
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'is_duplicate', false,
    'member_id', v_member_id,
    'membership_id', v_membership_id,
    'payment_id', v_payment_id,
    'plan_name', CASE WHEN p_plan_id IS NOT NULL THEN v_plan.name ELSE NULL END,
    'plan_price', CASE WHEN p_plan_id IS NOT NULL THEN v_plan.price ELSE NULL END,
    'duration_days', CASE WHEN p_plan_id IS NOT NULL THEN v_plan.duration_days ELSE NULL END,
    'start_date', v_start,
    'end_date', v_end,
    'pending_dues', v_pending_dues
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.quick_enroll_member_v1(
  uuid, uuid, text, text, text, text, date, uuid, date, numeric, numeric, text, text, boolean, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.quick_enroll_member_v1(
  uuid, uuid, text, text, text, text, date, uuid, date, numeric, numeric, text, text, boolean, text
) TO authenticated;

COMMIT;
