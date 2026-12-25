-- GymApra V2 — Batch 05-D Candidate Proposal: Non-Destructive Expense Void & RLS Hardening
-- Candidate Migration (DO NOT execute automatically; requires owner review and approval)

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1. Non-destructive void & idempotency audit columns on public.expenses
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS idempotency_key text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'expenses_status_check' AND conrelid = 'public.expenses'::regclass
  ) THEN
    ALTER TABLE public.expenses
      ADD CONSTRAINT expenses_status_check
      CHECK (status IN ('recorded', 'voided'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'expenses_void_audit_consistency' AND conrelid = 'public.expenses'::regclass
  ) THEN
    ALTER TABLE public.expenses
      ADD CONSTRAINT expenses_void_audit_consistency
      CHECK (
        (status = 'recorded' AND voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL)
        OR (
          status = 'voided'
          AND voided_at IS NOT NULL
          AND voided_by IS NOT NULL
          AND char_length(btrim(COALESCE(void_reason, ''))) BETWEEN 3 AND 300
        )
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_gym_idempotency
  ON public.expenses (gym_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2. Replace permissive expenses_staff_all (closed to manager/partner/owner; no DELETE)
REVOKE ALL ON TABLE public.expenses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.expenses TO authenticated;

DROP POLICY IF EXISTS "expenses_staff_all" ON public.expenses;
DROP POLICY IF EXISTS "expenses_select_authorized" ON public.expenses;
DROP POLICY IF EXISTS "expenses_insert_authorized" ON public.expenses;
DROP POLICY IF EXISTS "expenses_update_authorized" ON public.expenses;

CREATE POLICY "expenses_select_authorized" ON public.expenses
  FOR SELECT USING (
    public.has_branch_access(branch_id)
    AND EXISTS (
      SELECT 1 FROM public.gym_users gu
      WHERE gu.gym_id = public.expenses.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner', 'manager')
    )
  );

CREATE POLICY "expenses_insert_authorized" ON public.expenses
  FOR INSERT WITH CHECK (
    public.has_branch_access(branch_id)
    AND created_by = auth.uid()
    AND status = 'recorded'
    AND EXISTS (
      SELECT 1 FROM public.gym_users gu
      WHERE gu.gym_id = public.expenses.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner', 'manager')
    )
  );

CREATE POLICY "expenses_update_authorized" ON public.expenses
  FOR UPDATE
  USING (
    public.has_branch_access(branch_id)
    AND status = 'recorded'
    AND EXISTS (
      SELECT 1 FROM public.gym_users gu
      WHERE gu.gym_id = public.expenses.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner', 'manager')
    )
  )
  WITH CHECK (
    public.has_branch_access(branch_id)
    AND updated_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.gym_users gu
      WHERE gu.gym_id = public.expenses.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner', 'manager')
    )
  );

-- 3. Non-destructive void RPC preserving audit trail
CREATE OR REPLACE FUNCTION public.void_expense_v1(
  p_gym_id uuid,
  p_expense_id uuid,
  p_branch_id uuid,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_row record;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_expense_id IS NULL OR p_branch_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and expense context required' USING ERRCODE = '42501';
  END IF;

  IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 3 OR char_length(v_clean_reason) > 300 THEN
    RAISE EXCEPTION 'Void reason must be between 3 and 300 characters' USING ERRCODE = '22023';
  END IF;

  IF NOT public.has_branch_access(p_branch_id, v_uid)
     OR NOT EXISTS (
       SELECT 1 FROM public.gym_users gu
       WHERE gu.gym_id = p_gym_id AND gu.user_id = v_uid
         AND gu.status = 'active' AND gu.role IN ('owner', 'partner', 'manager')
     ) THEN
    RAISE EXCEPTION 'Not authorized to void expenses in this branch' USING ERRCODE = '42501';
  END IF;

  UPDATE public.expenses
  SET status = 'voided',
      voided_at = now(),
      voided_by = v_uid,
      void_reason = v_clean_reason,
      updated_by = v_uid,
      updated_at = now()
  WHERE id = p_expense_id
    AND gym_id = p_gym_id
    AND branch_id = p_branch_id
    AND status = 'recorded'
  RETURNING id, voided_at INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recorded expense not found in target branch/gym' USING ERRCODE = '23503';
  END IF;

  RETURN jsonb_build_object('expense_id', v_row.id, 'status', 'voided', 'voided_at', v_row.voided_at);
END;
$function$;

REVOKE ALL ON FUNCTION public.void_expense_v1(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_expense_v1(uuid, uuid, uuid, text) TO authenticated;

COMMIT;
