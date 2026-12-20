-- ============================================================================
-- GymApra V2 — SEC-04: Financial Integrity RPCs, Quick Migration Alignment & Verify
-- Status: CANDIDATE PROPOSAL — DO NOT AUTO-EXECUTE WITHOUT OWNER REVIEW
-- Order: Execute 4th (after SEC-03A, SEC-03B, SEC-03C)
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Ensure payment_idempotency & expense void/idempotency columns exist
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS request_fingerprint text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_gym_idempotency
  ON public.payments (gym_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_gym_idempotency
  ON public.expenses (gym_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 1. Atomic Payment Recording RPC (Overpayment Guard + Row Lock + Idempotency)
--    Authoritative semantics: payment_status AND status kept in lockstep.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_payment_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_member_id uuid,
  p_membership_id uuid DEFAULT NULL,
  p_amount numeric DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_payment_status text DEFAULT 'paid',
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
  v_amount numeric := round(p_amount, 2);
  v_idem_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
  v_existing record;
  v_member record;
  v_ms record;
  v_verified_paid numeric := 0;
  v_agreed numeric;
  v_opening_paid numeric := 0;
  v_remaining_due numeric;
  v_payment_id uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL OR p_member_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and target identifiers required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], p_branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to record payment in this branch' USING ERRCODE = '42501';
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

  v_fingerprint := encode(
    sha256(
      convert_to(
        jsonb_build_object(
          'branch_id', p_branch_id,
          'member_id', p_member_id,
          'membership_id', p_membership_id,
          'amount', v_amount,
          'payment_method', p_payment_method,
          'payment_status', p_payment_status,
          'payment_date', v_pay_date
        )::text,
        'UTF8'
      )
    ),
    'hex'
  );

  IF v_idem_key IS NOT NULL THEN
    SELECT id, request_fingerprint, branch_id, member_id, membership_id, amount, payment_method, payment_status, payment_date
    INTO v_existing
    FROM public.payments
    WHERE gym_id = p_gym_id
      AND idempotency_key = v_idem_key
    FOR UPDATE;

    IF FOUND THEN
      IF v_existing.request_fingerprint IS NOT NULL AND v_existing.request_fingerprint IS DISTINCT FROM v_fingerprint THEN
        RAISE EXCEPTION 'Idempotency key conflict: request parameters differ from original payment' USING ERRCODE = '23505';
      END IF;
      RETURN jsonb_build_object('success', true, 'payment_id', v_existing.id, 'is_duplicate', true);
    END IF;
  END IF;

  SELECT m.id, m.branch_id, m.gym_id, m.imported_at
  INTO v_member
  FROM public.members m
  WHERE m.id = p_member_id AND m.gym_id = p_gym_id
  FOR SHARE OF m;

  IF NOT FOUND OR v_member.branch_id IS DISTINCT FROM p_branch_id THEN
    RAISE EXCEPTION 'Member does not belong to target gym and branch' USING ERRCODE = '23514';
  END IF;

  IF p_membership_id IS NOT NULL THEN
    SELECT ms.id, ms.member_id, ms.gym_id, ms.agreed_fee, ms.opening_paid_amount, ms.opening_due_amount, mp.price AS plan_price
    INTO v_ms
    FROM public.memberships ms
    LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
    WHERE ms.id = p_membership_id AND ms.member_id = p_member_id AND ms.gym_id = p_gym_id
    FOR UPDATE OF ms;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Target membership not found for member' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT ms.id, ms.member_id, ms.gym_id, ms.agreed_fee, ms.opening_paid_amount, ms.opening_due_amount, mp.price AS plan_price
    INTO v_ms
    FROM public.memberships ms
    LEFT JOIN public.membership_plans mp ON mp.id = ms.plan_id
    WHERE ms.member_id = p_member_id
      AND ms.gym_id = p_gym_id
      AND ms.status IN ('active', 'expired')
    ORDER BY ms.end_date DESC
    LIMIT 1
    FOR UPDATE OF ms;
  END IF;

  IF v_ms.id IS NOT NULL THEN
    SELECT COALESCE(SUM(p.amount), 0)
    INTO v_verified_paid
    FROM public.payments p
    WHERE p.membership_id = v_ms.id
      AND p.payment_status IN ('paid', 'partial');

    -- Preserve unknown historical balances (imported without agreed_fee/opening_due)
    IF v_member.imported_at IS NOT NULL AND v_ms.agreed_fee IS NULL AND v_ms.opening_due_amount IS NULL THEN
      v_remaining_due := NULL;
    ELSE
      v_agreed := COALESCE(v_ms.agreed_fee, v_ms.plan_price);
      v_opening_paid := COALESCE(v_ms.opening_paid_amount, 0);
      IF v_agreed IS NOT NULL THEN
        v_remaining_due := GREATEST(0, round(v_agreed - v_opening_paid - v_verified_paid, 2));
      ELSIF v_ms.opening_due_amount IS NOT NULL THEN
        v_remaining_due := GREATEST(0, round(v_ms.opening_due_amount - v_verified_paid, 2));
      END IF;
    END IF;

    IF v_remaining_due IS NOT NULL AND p_payment_status IN ('paid', 'partial') AND v_amount > (v_remaining_due + 0.01) THEN
      RAISE EXCEPTION 'Payment amount exceeds known outstanding dues (% remaining)', v_remaining_due USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.payments (
    gym_id, branch_id, member_id, membership_id,
    amount, payment_method, payment_status, status,
    payment_date, notes, created_by, idempotency_key, request_fingerprint
  ) VALUES (
    p_gym_id, p_branch_id, p_member_id, v_ms.id,
    v_amount, p_payment_method, p_payment_status, p_payment_status,
    v_pay_date, nullif(btrim(coalesce(p_notes, '')), ''), v_uid, v_idem_key, v_fingerprint
  )
  RETURNING id INTO v_payment_id;

  RETURN jsonb_build_object(
    'success', true,
    'payment_id', v_payment_id,
    'membership_id', v_ms.id,
    'is_duplicate', false
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Privileged Payment Verification / Rejection RPC (Owner/Partner/Manager ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_or_reject_payment_v1(
  p_gym_id uuid,
  p_payment_id uuid,
  p_action text,
  p_rejection_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pay record;
  v_new_notes text;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_payment_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid verification action' USING ERRCODE = '22023';
  END IF;

  SELECT id, gym_id, branch_id, member_id, payment_status, notes
  INTO v_pay
  FROM public.payments
  WHERE id = p_payment_id AND gym_id = p_gym_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record not found' USING ERRCODE = 'P0002';
  END IF;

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

    UPDATE public.payments
    SET payment_status = 'paid',
        status = 'paid',
        updated_at = now()
    WHERE id = v_pay.id;

    RETURN jsonb_build_object('success', true, 'approved', true, 'member_id', v_pay.member_id);
  END IF;

  IF v_pay.payment_status = 'paid' THEN
    RAISE EXCEPTION 'Cannot reject a verified paid payment' USING ERRCODE = '22023';
  END IF;

  v_new_notes := btrim(coalesce(v_pay.notes, '') || ' [REJECTED: ' || coalesce(nullif(btrim(p_rejection_reason), ''), 'Declined by manager') || ']');

  UPDATE public.payments
  SET payment_status = 'rejected',
      status = 'rejected',
      notes = v_new_notes,
      updated_at = now()
  WHERE id = v_pay.id;

  RETURN jsonb_build_object('success', true, 'rejected', true, 'member_id', v_pay.member_id);
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Privileged Membership Lifecycle RPC (Freeze / Unfreeze / Cancel)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_membership_v1(
  p_gym_id uuid,
  p_membership_id uuid,
  p_action text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ms record;
  v_new_status text;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_membership_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('freeze', 'unfreeze', 'cancel') THEN
    RAISE EXCEPTION 'Unsupported lifecycle action' USING ERRCODE = '22023';
  END IF;

  SELECT id, gym_id, branch_id, member_id, status
  INTO v_ms
  FROM public.memberships
  WHERE id = p_membership_id AND gym_id = p_gym_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Membership not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_ms.branch_id, false) THEN
    RAISE EXCEPTION 'Owner, partner, or manager authorization required for membership lifecycle changes' USING ERRCODE = '42501';
  END IF;

  v_new_status := CASE p_action
    WHEN 'freeze' THEN 'frozen'
    WHEN 'unfreeze' THEN 'active'
    WHEN 'cancel' THEN 'cancelled'
  END;

  PERFORM set_config('app.allow_privileged_membership_lifecycle', '1', true);

  UPDATE public.memberships
  SET status = v_new_status,
      updated_at = now()
  WHERE id = v_ms.id;

  RETURN jsonb_build_object('success', true, 'membership_id', v_ms.id, 'status', v_new_status);
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Atomic Expense Create / Update / Non-Destructive Void RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_expense_v1(
  p_gym_id uuid,
  p_branch_id uuid,
  p_category text,
  p_amount numeric,
  p_expense_date date,
  p_payment_method text DEFAULT 'cash',
  p_description text DEFAULT NULL,
  p_receipt_url text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_amount numeric := round(p_amount, 2);
  v_idem_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_existing_id uuid;
  v_expense_id uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and branch required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], p_branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to record expenses in this branch' USING ERRCODE = '42501';
  END IF;

  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 10000000 THEN
    RAISE EXCEPTION 'Expense amount must be greater than 0' USING ERRCODE = '22023';
  END IF;

  IF v_idem_key IS NOT NULL THEN
    SELECT id INTO v_existing_id
    FROM public.expenses
    WHERE gym_id = p_gym_id AND idempotency_key = v_idem_key
    FOR UPDATE;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'expense_id', v_existing_id, 'is_duplicate', true);
    END IF;
  END IF;

  INSERT INTO public.expenses (
    gym_id, branch_id, category, amount, expense_date,
    payment_method, description, receipt_url, status, created_by, idempotency_key
  ) VALUES (
    p_gym_id, p_branch_id, p_category, v_amount, p_expense_date,
    p_payment_method, nullif(btrim(coalesce(p_description, '')), ''), p_receipt_url,
    'recorded', v_uid, v_idem_key
  )
  RETURNING id INTO v_expense_id;

  RETURN jsonb_build_object('success', true, 'expense_id', v_expense_id, 'is_duplicate', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.void_expense_v1(
  p_gym_id uuid,
  p_expense_id uuid,
  p_reason text DEFAULT 'Voided by administrator'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_exp record;
  v_reason text := left(coalesce(nullif(btrim(p_reason), ''), 'Voided by administrator'), 300);
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_expense_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and identifiers required' USING ERRCODE = '42501';
  END IF;

  SELECT id, gym_id, branch_id, status
  INTO v_exp
  FROM public.expenses
  WHERE id = p_expense_id AND gym_id = p_gym_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense record not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_exp.branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to void expenses in this branch' USING ERRCODE = '42501';
  END IF;

  IF v_exp.status = 'voided' THEN
    RETURN jsonb_build_object('success', true, 'already_voided', true);
  END IF;

  UPDATE public.expenses
  SET status = 'voided',
      voided_at = now(),
      voided_by = v_uid,
      void_reason = v_reason,
      updated_by = v_uid,
      updated_at = now()
  WHERE id = v_exp.id;

  RETURN jsonb_build_object('success', true, 'voided', true);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. Align Quick Migration RPC (quick_import_members_v1) with True Ownership
--    Owner (accounts.owner_id) OR active Manager with branch access; Partner denied
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.quick_import_members_v1_check_auth(
  p_gym_id uuid,
  p_branch_id uuid
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_gym_user_id uuid;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_branch_id IS NULL THEN
    RETURN FALSE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.branches b
    WHERE b.id = p_branch_id AND b.gym_id = p_gym_id AND b.is_active IS TRUE
  ) THEN
    RETURN FALSE;
  END IF;

  IF public.is_gym_owner(p_gym_id, v_uid) THEN
    RETURN TRUE;
  END IF;

  SELECT gu.id INTO v_gym_user_id
  FROM public.gym_users gu
  WHERE gu.gym_id = p_gym_id
    AND gu.user_id = v_uid
    AND gu.status = 'active'
    AND gu.role = 'manager';

  IF v_gym_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.user_branch_access uba
    WHERE uba.gym_user_id = v_gym_user_id
      AND uba.branch_id = p_branch_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_payment_v1(uuid, uuid, uuid, uuid, numeric, text, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_payment_v1(uuid, uuid, uuid, uuid, numeric, text, text, date, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.verify_or_reject_payment_v1(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_or_reject_payment_v1(uuid, uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.manage_membership_v1(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_membership_v1(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.create_expense_v1(uuid, uuid, text, numeric, date, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_expense_v1(uuid, uuid, text, numeric, date, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.void_expense_v1(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_expense_v1(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.quick_import_members_v1_check_auth(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quick_import_members_v1_check_auth(uuid, uuid) TO authenticated;

COMMIT;

-- ============================================================================
-- POST-DEPLOYMENT VERIFICATION QUERIES (Run manually after 04 -> 05 -> 06 -> 07)
-- ============================================================================
-- 1. Zero anon table privileges:
-- SELECT table_name, privilege_type FROM information_schema.table_privileges
-- WHERE grantee = 'anon' AND table_schema = 'public';
--
-- 2. accounts, attendance, expenses have SELECT-only for authenticated:
-- SELECT table_name, privilege_type FROM information_schema.table_privileges
-- WHERE grantee = 'authenticated' AND table_schema = 'public'
--   AND table_name IN ('accounts', 'attendance', 'expenses') ORDER BY table_name;
--
-- 3. payments has SELECT-only for authenticated (mutations via record_payment_v1 / verify_or_reject_payment_v1):
-- SELECT privilege_type FROM information_schema.table_privileges
-- WHERE grantee = 'authenticated' AND table_schema = 'public' AND table_name = 'payments';
--
-- 4. _get_gym_owner_id & get_member_branch_id have zero client execute grants & zero RLS references:
-- SELECT routine_name, grantee, privilege_type FROM information_schema.routine_privileges
-- WHERE routine_schema = 'public' AND routine_name IN ('_get_gym_owner_id', 'get_member_branch_id');
-- SELECT tablename, policyname FROM pg_policies
-- WHERE schemaname = 'public' AND (qual ILIKE '%_get_gym_owner_id%' OR with_check ILIKE '%_get_gym_owner_id%' OR qual ILIKE '%get_member_branch_id%');
-- ============================================================================
