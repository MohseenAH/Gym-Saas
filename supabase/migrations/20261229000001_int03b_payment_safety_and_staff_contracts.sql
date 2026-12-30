-- ============================================================================
-- INT-03B — Database-Level Payment Safety & Scoped Staff Contract Lookup
-- ============================================================================
-- Hardens:
--   1. public.record_payment_v1        — requires explicit non-null membership_id,
--                                        rejects cancelled contracts (22023),
--                                        preserves frozen contracts as collectible,
--                                        rejects unknown opening balances (22023),
--                                        enforces overpayment cap (22023).
--   2. public.verify_or_reject_payment_v1 — enforces the exact same guards on
--                                        'approve' while keeping 'reject' allowed
--                                        on cancelled/invalid pending payments.
--   3. public.get_staff_payment_contracts_v1 — narrowly scoped branch-authorized
--                                        contract-dues projection for payments:record
--                                        roles without exposing payment ledger rows.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Atomic Payment Recording RPC (fail-closed on missing/cancelled/unknown contracts)
CREATE OR REPLACE FUNCTION public.record_payment_v1(
  p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_membership_id uuid DEFAULT NULL,
  p_amount numeric DEFAULT NULL, p_payment_method text DEFAULT 'cash', p_payment_status text DEFAULT 'paid',
  p_payment_date date DEFAULT NULL, p_notes text DEFAULT NULL, p_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_pay_date date := COALESCE(p_payment_date, v_today);
  v_amount numeric := round(p_amount, 2);
  v_idem_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
  v_existing record;
  v_member record;
  v_ms_status text;
  v_due record;
  v_payment_id uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL OR p_member_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and target identifiers required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], p_branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to record payment in this branch' USING ERRCODE = '42501';
  END IF;
  IF p_membership_id IS NULL THEN
    RAISE EXCEPTION 'Membership contract is required to record a payment' USING ERRCODE = '22023';
  END IF;
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 10000000 THEN
    RAISE EXCEPTION 'Payment amount must be between 0.01 and 10,000,000' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method NOT IN ('cash', 'upi', 'card', 'bank_transfer', 'cheque', 'other') THEN
    RAISE EXCEPTION 'Unsupported payment method' USING ERRCODE = '22023';
  END IF;
  IF p_payment_status NOT IN ('paid', 'partial', 'pending') THEN
    RAISE EXCEPTION 'Invalid initial payment status' USING ERRCODE = '22023';
  END IF;

  IF v_idem_key IS NOT NULL AND length(v_idem_key) > 255 THEN
    RAISE EXCEPTION 'Payment idempotency key must be 1 to 255 characters' USING ERRCODE = '22023';
  END IF;

  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'actor_id', v_uid, 'gym_id', p_gym_id, 'branch_id', p_branch_id, 'member_id', p_member_id,
    'membership_id', p_membership_id, 'amount', v_amount, 'payment_method', p_payment_method,
    'payment_status', p_payment_status, 'payment_date', v_pay_date, 'notes', nullif(btrim(coalesce(p_notes, '')), '')
  )::text, 'UTF8')), 'hex');

  IF v_idem_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('pay_idem:' || p_gym_id::text || ':' || v_idem_key));
    SELECT id, request_fingerprint, created_by, branch_id, member_id, membership_id, amount, payment_method, payment_status, payment_date
    INTO v_existing FROM public.payments WHERE gym_id = p_gym_id AND idempotency_key = v_idem_key FOR UPDATE;
    IF FOUND THEN
      IF v_existing.created_by IS DISTINCT FROM v_uid THEN
        RAISE EXCEPTION 'Idempotency key conflict: unauthorized actor scope' USING ERRCODE = '23505';
      END IF;
      IF v_existing.request_fingerprint IS NOT NULL THEN
        IF v_existing.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
          RAISE EXCEPTION 'Idempotency key conflict: request parameters differ from original payment' USING ERRCODE = '23505';
        END IF;
      ELSE
        IF v_existing.branch_id IS DISTINCT FROM p_branch_id
           OR v_existing.member_id IS DISTINCT FROM p_member_id
           OR v_existing.membership_id IS DISTINCT FROM p_membership_id
           OR round(v_existing.amount, 2) IS DISTINCT FROM v_amount
           OR v_existing.payment_method IS DISTINCT FROM p_payment_method
           OR v_existing.payment_status IS DISTINCT FROM p_payment_status
           OR v_existing.payment_date IS DISTINCT FROM v_pay_date THEN
          RAISE EXCEPTION 'Idempotency key conflict against legacy payment record' USING ERRCODE = '23505';
        END IF;
      END IF;
      RETURN jsonb_build_object('success', true, 'payment_id', v_existing.id, 'membership_id', v_existing.membership_id, 'is_duplicate', true);
    END IF;
  END IF;

  SELECT m.id, m.branch_id, m.gym_id INTO v_member
  FROM public.members m
  WHERE m.id = p_member_id AND m.gym_id = p_gym_id
  FOR SHARE OF m;
  IF NOT FOUND OR v_member.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Member does not belong to target gym and branch' USING ERRCODE = '23514';
  END IF;

  -- Lock explicit membership row via shared balance helper and read status directly from locked row.
  SELECT * INTO v_due FROM public._compute_membership_due_locked(p_membership_id);
  IF NOT FOUND OR v_due.member_id IS DISTINCT FROM p_member_id OR v_due.gym_id IS DISTINCT FROM p_gym_id OR v_due.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Target membership does not belong to member and branch' USING ERRCODE = '23514';
  END IF;

  SELECT ms.status INTO v_ms_status
  FROM public.memberships ms
  WHERE ms.id = p_membership_id;

  -- Cancelled contracts cannot accept payments; frozen contracts remain collectible per locked owner policy.
  IF v_ms_status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot record payment against a cancelled membership contract' USING ERRCODE = '22023';
  END IF;

  IF v_due.is_unknown_history IS TRUE OR v_due.remaining_due IS NULL THEN
    RAISE EXCEPTION 'Cannot record payment against a contract with an unknown opening balance' USING ERRCODE = '22023';
  END IF;

  IF v_amount > v_due.remaining_due THEN
    RAISE EXCEPTION 'Payment amount exceeds known outstanding dues (% remaining)', v_due.remaining_due USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.payments (
    gym_id, branch_id, member_id, membership_id, amount, payment_method, payment_status, status,
    payment_date, notes, created_by, idempotency_key, request_fingerprint
  ) VALUES (
    p_gym_id, p_branch_id, p_member_id, p_membership_id, v_amount, p_payment_method, p_payment_status, p_payment_status,
    v_pay_date, nullif(btrim(coalesce(p_notes, '')), ''), v_uid, v_idem_key, v_fingerprint
  ) RETURNING id INTO v_payment_id;

  RETURN jsonb_build_object('success', true, 'payment_id', v_payment_id, 'membership_id', p_membership_id, 'is_duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.record_payment_v1(uuid, uuid, uuid, uuid, numeric, text, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_payment_v1(uuid, uuid, uuid, uuid, numeric, text, text, date, text, text) TO authenticated, service_role;

-- 2. Payment Verification / Rejection RPC
CREATE OR REPLACE FUNCTION public.verify_or_reject_payment_v1(
  p_gym_id uuid, p_payment_id uuid, p_action text, p_rejection_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pay record;
  v_ms_status text;
  v_due record;
  v_new_notes text;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_payment_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid verification action' USING ERRCODE = '22023';
  END IF;

  SELECT id, gym_id, branch_id, member_id, membership_id, amount, payment_status, notes
  INTO v_pay FROM public.payments WHERE id = p_payment_id AND gym_id = p_gym_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment record not found' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_pay.branch_id, false) THEN
    RAISE EXCEPTION 'Owner, partner, or manager authorization required to verify payments' USING ERRCODE = '42501';
  END IF;

  IF p_action = 'approve' THEN
    IF v_pay.payment_status = 'paid' THEN
      RETURN jsonb_build_object('success', true, 'already_paid', true, 'member_id', v_pay.member_id);
    END IF;
    IF v_pay.payment_status <> 'pending' THEN
      RAISE EXCEPTION 'Only pending payments can be approved' USING ERRCODE = '22023';
    END IF;
    IF v_pay.membership_id IS NULL THEN
      RAISE EXCEPTION 'Membership contract is required to approve a payment' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_due FROM public._compute_membership_due_locked(v_pay.membership_id);
    IF NOT FOUND OR v_due.member_id IS DISTINCT FROM v_pay.member_id OR v_due.gym_id IS DISTINCT FROM p_gym_id OR v_due.branch_id IS DISTINCT FROM v_pay.branch_id THEN
      RAISE EXCEPTION 'Target membership does not belong to member and branch' USING ERRCODE = '23514';
    END IF;

    SELECT ms.status INTO v_ms_status
    FROM public.memberships ms
    WHERE ms.id = v_pay.membership_id;

    -- Cancelled contracts cannot be approved; frozen contracts remain collectible per locked owner policy.
    IF v_ms_status = 'cancelled' THEN
      RAISE EXCEPTION 'Cannot approve payment against a cancelled membership contract' USING ERRCODE = '22023';
    END IF;
    IF v_due.is_unknown_history IS TRUE OR v_due.remaining_due IS NULL THEN
      RAISE EXCEPTION 'Cannot approve payment against a contract with an unknown opening balance' USING ERRCODE = '22023';
    END IF;
    IF v_pay.amount > v_due.remaining_due THEN
      RAISE EXCEPTION 'Approval exceeds known outstanding dues (% remaining)', v_due.remaining_due USING ERRCODE = '22023';
    END IF;

    UPDATE public.payments
    SET payment_status = 'paid', status = 'paid', verified_by = v_uid, verified_at = now(), updated_at = now()
    WHERE id = v_pay.id;
    RETURN jsonb_build_object('success', true, 'approved', true, 'member_id', v_pay.member_id);
  END IF;

  -- Reject path remains allowed on cancelled/invalid/missing-contract historical pending payments.
  IF v_pay.payment_status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending payments can be rejected' USING ERRCODE = '22023';
  END IF;

  v_new_notes := btrim(coalesce(v_pay.notes, '') || ' [REJECTED: ' || coalesce(nullif(btrim(p_rejection_reason), ''), 'Declined by manager') || ']');
  UPDATE public.payments
  SET payment_status = 'rejected', status = 'rejected', notes = v_new_notes, verified_by = v_uid, verified_at = now(), updated_at = now()
  WHERE id = v_pay.id;
  RETURN jsonb_build_object('success', true, 'rejected', true, 'member_id', v_pay.member_id);
END;
$$;

REVOKE ALL ON FUNCTION public.verify_or_reject_payment_v1(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_or_reject_payment_v1(uuid, uuid, text, text) TO authenticated, service_role;

-- 3. Scoped Read-Only Staff Contract-Dues Lookup RPC (no ledger history / payment rows / notes)
CREATE OR REPLACE FUNCTION public.get_staff_payment_contracts_v1(
  p_gym_id uuid,
  p_branch_id uuid DEFAULT NULL
) RETURNS TABLE (
  membership_id uuid,
  member_id uuid,
  branch_id uuid,
  plan_name text,
  start_date date,
  end_date date,
  status text,
  is_imported boolean,
  current_due numeric,
  is_balance_known boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and gym identifier required' USING ERRCODE = '42501';
  END IF;

  IF p_branch_id IS NOT NULL THEN
    IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], p_branch_id, false) THEN
      RAISE EXCEPTION 'Unauthorized to view payment contracts in this branch' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], NULL, false) THEN
      RAISE EXCEPTION 'Unauthorized to view payment contracts in this gym' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN QUERY
  WITH verified_totals AS (
    SELECT p.membership_id, COALESCE(SUM(p.amount), 0) AS paid_total
    FROM public.payments p
    WHERE p.gym_id = p_gym_id
      AND p.membership_id IS NOT NULL
      AND p.payment_status IN ('paid', 'partial')
      AND (p_branch_id IS NULL OR p.branch_id = p_branch_id)
    GROUP BY p.membership_id
  )
  SELECT
    ms.id AS membership_id,
    ms.member_id,
    ms.branch_id,
    COALESCE(mp.name, 'Membership')::text AS plan_name,
    ms.start_date,
    ms.end_date,
    ms.status::text,
    COALESCE(ms.is_imported, false) AS is_imported,
    CASE
      WHEN COALESCE(ms.is_imported, false) THEN
        CASE
          WHEN ms.opening_due_amount IS NOT NULL THEN GREATEST(0, round(ms.opening_due_amount - COALESCE(vt.paid_total, 0), 2))
          WHEN ms.agreed_fee IS NOT NULL AND ms.opening_paid_amount IS NOT NULL THEN GREATEST(0, round(ms.agreed_fee - ms.opening_paid_amount - COALESCE(vt.paid_total, 0), 2))
          ELSE NULL
        END
      ELSE
        CASE
          WHEN COALESCE(ms.agreed_fee, mp.price) IS NOT NULL THEN GREATEST(0, round(COALESCE(ms.agreed_fee, mp.price) - COALESCE(ms.opening_paid_amount, 0) - COALESCE(vt.paid_total, 0), 2))
          WHEN ms.opening_due_amount IS NOT NULL THEN GREATEST(0, round(ms.opening_due_amount - COALESCE(vt.paid_total, 0), 2))
          ELSE NULL
        END
    END AS current_due,
    CASE
      WHEN COALESCE(ms.is_imported, false) THEN
        (ms.opening_due_amount IS NOT NULL OR (ms.agreed_fee IS NOT NULL AND ms.opening_paid_amount IS NOT NULL))
      ELSE
        (COALESCE(ms.agreed_fee, mp.price) IS NOT NULL OR ms.opening_due_amount IS NOT NULL)
    END AS is_balance_known
  FROM public.memberships ms
  JOIN public.members m ON m.id = ms.member_id AND m.gym_id = p_gym_id AND m.status = 'active'
  LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
  LEFT JOIN verified_totals vt ON vt.membership_id = ms.id
  WHERE ms.gym_id = p_gym_id
    AND ms.status <> 'cancelled'
    AND (
      (p_branch_id IS NOT NULL AND ms.branch_id = p_branch_id)
      OR (p_branch_id IS NULL AND public.has_branch_access(ms.branch_id, v_uid))
    )
  ORDER BY ms.member_id ASC, ms.start_date ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_staff_payment_contracts_v1(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_staff_payment_contracts_v1(uuid, uuid) TO authenticated, service_role;

-- 4. Atomic Membership Assignment RPC (nested-payment result verification matching renew_membership_v1)
CREATE OR REPLACE FUNCTION public.assign_membership_v1(
  p_gym_id uuid, p_branch_id uuid, p_member_id uuid, p_plan_id uuid,
  p_start_date date, p_amount_paid numeric DEFAULT 0, p_payment_method text DEFAULT 'cash',
  p_payment_date date DEFAULT NULL, p_notes text DEFAULT NULL, p_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_pay_date date := COALESCE(p_payment_date, v_today);
  v_paid numeric := round(coalesce(p_amount_paid, 0), 2);
  v_idem text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
  v_existing_ms record;
  v_existing_pay_id uuid;
  v_existing_plan_name text;
  v_member record;
  v_plan record;
  v_end_date date;
  v_status text;
  v_ms_id uuid;
  v_pay_res jsonb;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL OR p_member_id IS NULL OR p_plan_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and assignment identifiers required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], p_branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to assign memberships in this branch' USING ERRCODE = '42501';
  END IF;
  IF v_paid < 0 OR v_paid > 10000000 THEN
    RAISE EXCEPTION 'Invalid initial payment amount' USING ERRCODE = '22023';
  END IF;
  IF v_idem IS NOT NULL AND length(v_idem) > 255 THEN
    RAISE EXCEPTION 'Assignment idempotency key must be 1 to 255 characters' USING ERRCODE = '22023';
  END IF;

  v_fingerprint := encode(sha256(convert_to(jsonb_build_object(
    'actor_id', v_uid, 'gym_id', p_gym_id, 'branch_id', p_branch_id, 'member_id', p_member_id,
    'plan_id', p_plan_id, 'start_date', p_start_date, 'amount_paid', v_paid,
    'payment_method', p_payment_method, 'payment_date', v_pay_date, 'notes', nullif(btrim(coalesce(p_notes, '')), '')
  )::text, 'UTF8')), 'hex');

  -- Lock order: per-member advisory lock -> members -> membership_plans -> memberships -> payments
  PERFORM pg_advisory_xact_lock(hashtextextended('gymapra:membership:' || p_member_id::text, 0));

  IF v_idem IS NOT NULL THEN
    SELECT ms.id, ms.request_fingerprint, ms.start_date, ms.end_date, ms.plan_id
    INTO v_existing_ms
    FROM public.memberships ms
    WHERE ms.gym_id = p_gym_id AND ms.idempotency_key = v_idem
    FOR UPDATE OF ms;

    IF FOUND THEN
      IF v_existing_ms.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
        RAISE EXCEPTION 'Idempotency key conflict: assignment parameters differ from original request' USING ERRCODE = '23505';
      END IF;
      SELECT p.id INTO v_existing_pay_id FROM public.payments p WHERE p.membership_id = v_existing_ms.id ORDER BY p.created_at ASC LIMIT 1;
      SELECT mp.name INTO v_existing_plan_name FROM public.membership_plans mp WHERE mp.id = v_existing_ms.plan_id;
      RETURN jsonb_build_object(
        'success', true, 'is_duplicate', true, 'membership_id', v_existing_ms.id,
        'payment_id', v_existing_pay_id, 'start_date', v_existing_ms.start_date,
        'end_date', v_existing_ms.end_date, 'plan_name', v_existing_plan_name
      );
    END IF;
  END IF;

  SELECT m.id, m.branch_id, m.gym_id INTO v_member FROM public.members m WHERE m.id = p_member_id AND m.gym_id = p_gym_id FOR SHARE OF m;
  IF NOT FOUND OR v_member.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Member does not belong to target gym and branch' USING ERRCODE = '23514';
  END IF;

  SELECT mp.id, mp.name, mp.duration_days, mp.price, mp.is_active, mp.branch_id INTO v_plan
  FROM public.membership_plans mp WHERE mp.id = p_plan_id FOR SHARE OF mp;
  IF NOT FOUND OR v_plan.is_active IS NOT TRUE OR v_plan.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Selected plan is inactive or does not belong to target branch' USING ERRCODE = '23514';
  END IF;
  IF v_paid > round(v_plan.price, 2) THEN
    RAISE EXCEPTION 'Amount paid cannot exceed plan fee' USING ERRCODE = '22023';
  END IF;

  v_end_date := p_start_date + (v_plan.duration_days - 1);
  v_status := CASE WHEN v_end_date < v_today THEN 'expired' ELSE 'active' END;

  UPDATE public.memberships
  SET status = 'expired', updated_at = now()
  WHERE member_id = p_member_id AND gym_id = p_gym_id AND status = 'active' AND end_date < v_today;

  IF EXISTS (
    SELECT 1 FROM public.memberships other
    WHERE other.member_id = p_member_id AND other.gym_id = p_gym_id AND other.status = 'active'
      AND daterange(other.start_date, other.end_date, '[]') && daterange(p_start_date, v_end_date, '[]')
  ) THEN
    RAISE EXCEPTION 'Member already has an overlapping active membership contract' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.memberships (
    gym_id, branch_id, member_id, plan_id, start_date, end_date, status, agreed_fee, notes, idempotency_key, request_fingerprint
  ) VALUES (
    p_gym_id, p_branch_id, p_member_id, v_plan.id, p_start_date, v_end_date, v_status, round(v_plan.price, 2),
    coalesce(nullif(btrim(coalesce(p_notes, '')), ''), 'Contract assigned: ' || v_plan.name), v_idem, v_fingerprint
  ) RETURNING id INTO v_ms_id;

  IF v_paid > 0 THEN
    v_pay_res := public.record_payment_v1(
      p_gym_id, p_branch_id, p_member_id, v_ms_id, v_paid, p_payment_method,
      CASE WHEN v_paid >= round(v_plan.price, 2) THEN 'paid' ELSE 'partial' END,
      v_pay_date, coalesce(nullif(btrim(coalesce(p_notes, '')), ''), 'Initial payment for ' || v_plan.name), v_idem
    );
    -- Verify nested payment recorded cleanly against the newly inserted membership row.
    IF v_pay_res->>'success' IS DISTINCT FROM 'true'
       OR v_pay_res->>'is_duplicate' IS DISTINCT FROM 'false'
       OR v_pay_res->>'membership_id' IS DISTINCT FROM v_ms_id::text
       OR NULLIF(v_pay_res->>'payment_id', '') IS NULL THEN
      RAISE EXCEPTION 'Assignment payment was not recorded against the new membership' USING ERRCODE = '23505';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'success', true, 'is_duplicate', false, 'membership_id', v_ms_id,
    'payment_id', CASE WHEN v_pay_res IS NOT NULL THEN v_pay_res->>'payment_id' ELSE NULL END,
    'start_date', p_start_date, 'end_date', v_end_date, 'plan_name', v_plan.name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.assign_membership_v1(uuid, uuid, uuid, uuid, date, numeric, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_membership_v1(uuid, uuid, uuid, uuid, date, numeric, text, date, text, text) TO authenticated, service_role;

COMMIT;
