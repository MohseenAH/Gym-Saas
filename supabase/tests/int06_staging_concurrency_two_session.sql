-- ============================================================================
-- INT-06 — Isolated Two-Session Staging Concurrency Verification Script
-- ============================================================================
-- Status: PENDING STAGING EXECUTION
-- Run ONLY on an isolated Staging database (NEVER production).
-- Cleans up only its own tagged synthetic records ('INT06_RACE_%').
-- ============================================================================

-- ----------------------------------------------------------------------------
-- STEP 1: SETUP (Run once in Tab A)
-- ----------------------------------------------------------------------------
-- Note the printed gym_id, branch_id, owner_uid, member_id, membership_id.
/*
DO $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_gym_id uuid;
  v_branch_id uuid;
  v_owner_uid uuid;
  v_plan_id uuid;
  v_member_id uuid;
  v_ms_id uuid;
BEGIN
  SELECT gu.gym_id, gu.user_id, b.id, mp.id
  INTO v_gym_id, v_owner_uid, v_branch_id, v_plan_id
  FROM public.gym_users gu
  JOIN public.branches b ON b.gym_id = gu.gym_id AND b.is_active = true
  JOIN public.membership_plans mp ON mp.branch_id = b.id AND mp.is_active = true
  WHERE gu.role = 'owner' AND gu.status = 'active'
  LIMIT 1;

  INSERT INTO public.members (gym_id, branch_id, full_name, phone, status, imported_at)
  VALUES (v_gym_id, v_branch_id, 'INT06_RACE_MEMBER', '9199990001', 'active', now())
  RETURNING id INTO v_member_id;

  INSERT INTO public.memberships (gym_id, branch_id, member_id, plan_id, start_date, end_date, status, is_imported, agreed_fee, opening_paid_amount, opening_due_amount)
  VALUES (v_gym_id, v_branch_id, v_member_id, v_plan_id, v_today - 10, v_today + 20, 'active', true, 1500, 0, 1500)
  RETURNING id INTO v_ms_id;

  RAISE NOTICE 'SETUP COMPLETE: gym_id=%, branch_id=%, owner_uid=%, member_id=%, ms_id=%',
    v_gym_id, v_branch_id, v_owner_uid, v_member_id, v_ms_id;
END $$;
*/

-- ----------------------------------------------------------------------------
-- STEP 2: RACE A vs B (Execute simultaneously in Tab A and Tab B)
-- ----------------------------------------------------------------------------
-- Tab A:
/*
SELECT set_config('request.jwt.claims', '{"sub":"<OWNER_UID>","role":"authenticated"}', true);
SELECT public.record_payment_v1(
  '<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid, '<MEMBER_ID>'::uuid, '<MS_ID>'::uuid,
  1000, 'cash', 'paid', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'INT06_RACE_A', 'int06-race-a'
);
*/

-- Tab B:
/*
SELECT set_config('request.jwt.claims', '{"sub":"<OWNER_UID>","role":"authenticated"}', true);
SELECT public.record_payment_v1(
  '<GYM_ID>'::uuid, '<BRANCH_ID>'::uuid, '<MEMBER_ID>'::uuid, '<MS_ID>'::uuid,
  1000, 'upi', 'paid', (now() AT TIME ZONE 'Asia/Kolkata')::date, 'INT06_RACE_B', 'int06-race-b'
);
*/
-- Expected: Exactly ONE succeeds (₹1,000 recorded, ₹500 remaining); the second
--           blocks on _compute_membership_due_locked FOR UPDATE and fails with
--           ERRCODE 22023 ('Payment amount exceeds known outstanding dues (500.00 remaining)').

-- ----------------------------------------------------------------------------
-- STEP 3: VERIFY (Run in Tab A)
-- ----------------------------------------------------------------------------
/*
SELECT count(*) AS confirmed_payments, COALESCE(sum(amount), 0) AS total_confirmed
FROM public.payments
WHERE notes IN ('INT06_RACE_A', 'INT06_RACE_B') AND payment_status IN ('paid', 'partial');
-- Expected: confirmed_payments = 1, total_confirmed = 1000.00
*/

-- ----------------------------------------------------------------------------
-- STEP 4: CLEANUP (Deletes ONLY tagged synthetic records)
-- ----------------------------------------------------------------------------
/*
DELETE FROM public.payments WHERE notes IN ('INT06_RACE_A', 'INT06_RACE_B');
DELETE FROM public.memberships WHERE member_id IN (SELECT id FROM public.members WHERE full_name = 'INT06_RACE_MEMBER');
DELETE FROM public.members WHERE full_name = 'INT06_RACE_MEMBER';
*/
