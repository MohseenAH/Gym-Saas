-- ============================================================================
-- UNEXECUTED PROPOSAL — Batch 05-F: Authorized Reporting Aggregation RPC
-- Target: Deferred for high-volume gyms (>50k rows); DO NOT AUTO-EXECUTE
-- ============================================================================
-- Computes server-side date-bounded aggregates in PostgreSQL with explicit
-- authentication, role capability, and branch-access checks so multi-year
-- attendance/payment/expense datasets do not rely solely on client memory.

CREATE OR REPLACE FUNCTION public.get_gym_analytics_summary_v1(
  p_gym_id UUID,
  p_branch_id UUID DEFAULT NULL,
  p_start_date DATE DEFAULT (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')))::date,
  p_end_date DATE DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_gym_user_id UUID;
  v_allowed_branches UUID[];
  v_can_financial BOOLEAN := false;
  v_collections NUMERIC(14, 2) := 0;
  v_expenses NUMERIC(14, 2) := 0;
  v_checkins BIGINT := 0;
  v_unique_visitors BIGINT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'Invalid reporting date range' USING ERRCODE = '22023';
  END IF;

  -- Check owner account or active gym_users row
  IF EXISTS (
    SELECT 1
    FROM public.gyms g
    JOIN public.accounts a ON a.id = g.account_id
    WHERE g.id = p_gym_id AND a.owner_id = v_uid
  ) THEN
    v_role := 'owner';
  ELSE
    SELECT gu.id, gu.role
    INTO v_gym_user_id, v_role
    FROM public.gym_users gu
    WHERE gu.gym_id = p_gym_id
      AND gu.user_id = v_uid
      AND gu.status = 'active';

    IF v_role IS NULL THEN
      RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Reports capability gate (excludes trainer and staff)
  IF v_role NOT IN ('owner', 'partner', 'manager') THEN
    RAISE EXCEPTION 'Permission denied: reports:view required' USING ERRCODE = '42501';
  END IF;

  v_can_financial := v_role IN ('owner', 'partner', 'manager');

  -- Resolve authorized branches (fail closed when non-owner/partner has zero branch grants)
  IF v_role IN ('owner', 'partner') THEN
    SELECT COALESCE(array_agg(b.id), '{}'::uuid[])
    INTO v_allowed_branches
    FROM public.branches b
    WHERE b.gym_id = p_gym_id AND b.is_active = true;
  ELSE
    SELECT COALESCE(array_agg(uba.branch_id), '{}'::uuid[])
    INTO v_allowed_branches
    FROM public.user_branch_access uba
    JOIN public.branches b ON b.id = uba.branch_id
    WHERE uba.gym_user_id = v_gym_user_id
      AND b.gym_id = p_gym_id
      AND b.is_active = true;
  END IF;

  IF p_branch_id IS NOT NULL THEN
    IF NOT (p_branch_id = ANY (v_allowed_branches)) THEN
      RAISE EXCEPTION 'Permission denied: branch outside authorized scope' USING ERRCODE = '42501';
    END IF;
    v_allowed_branches := ARRAY[p_branch_id];
  END IF;

  IF COALESCE(array_length(v_allowed_branches, 1), 0) = 0 THEN
    RETURN jsonb_build_object(
      'collections', 0,
      'expenses', 0,
      'net_cash_flow', 0,
      'check_ins', 0,
      'unique_visitors', 0
    );
  END IF;

  SELECT COUNT(*), COUNT(DISTINCT a.member_id)
  INTO v_checkins, v_unique_visitors
  FROM public.attendance a
  WHERE a.branch_id = ANY (v_allowed_branches)
    AND a.check_in_date BETWEEN p_start_date AND p_end_date;

  IF v_can_financial THEN
    SELECT COALESCE(GREATEST(0, SUM(
      CASE
        WHEN p.payment_status IN ('paid', 'partial') THEN p.amount
        WHEN p.payment_status = 'refunded' THEN -p.amount
        ELSE 0
      END
    )), 0)
    INTO v_collections
    FROM public.payments p
    WHERE p.gym_id = p_gym_id
      AND p.branch_id = ANY (v_allowed_branches)
      AND p.payment_date BETWEEN p_start_date AND p_end_date;

    SELECT COALESCE(SUM(e.amount), 0)
    INTO v_expenses
    FROM public.expenses e
    WHERE e.gym_id = p_gym_id
      AND e.branch_id = ANY (v_allowed_branches)
      AND e.expense_date BETWEEN p_start_date AND p_end_date
      AND COALESCE(e.status, 'recorded') NOT IN ('voided', 'cancelled', 'canceled', 'deleted', 'archived');
  END IF;

  RETURN jsonb_build_object(
    'collections', v_collections,
    'expenses', v_expenses,
    'net_cash_flow', v_collections - v_expenses,
    'check_ins', v_checkins,
    'unique_visitors', v_unique_visitors
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_gym_analytics_summary_v1(UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_gym_analytics_summary_v1(UUID, UUID, DATE, DATE) TO authenticated;
