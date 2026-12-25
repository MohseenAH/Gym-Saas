-- ============================================================================
-- UNEXECUTED PROPOSAL — Batch 05-E: Shared Promotional Offers Persistence
-- Target: Deferred for Batch 06 / Owner SQL Review (DO NOT auto-execute)
-- ============================================================================
-- Replaces browser-local localStorage offer drafts (gymapra_offers_${gymId})
-- with tenant-isolated, RLS-protected database persistence while keeping
-- promotional offers informational and decoupled from billing/invoices.

CREATE TABLE IF NOT EXISTS public.offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id UUID NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 100),
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage', 'flat')),
  discount_value NUMERIC(10, 2) NOT NULL CHECK (discount_value > 0),
  max_discount_amount NUMERIC(10, 2) CHECK (max_discount_amount IS NULL OR max_discount_amount > 0),
  applicable_plan_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  applicable_branch_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  target_audience TEXT NOT NULL DEFAULT 'all' CHECK (target_audience IN ('all', 'new_members', 'renewals')),
  usage_limit INTEGER CHECK (usage_limit IS NULL OR usage_limit > 0),
  valid_from DATE,
  valid_until DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT offers_percentage_cap_check CHECK (
    discount_type <> 'percentage' OR discount_value <= 100
  ),
  CONSTRAINT offers_date_range_check CHECK (
    valid_from IS NULL OR valid_until IS NULL OR valid_until >= valid_from
  )
);

CREATE INDEX IF NOT EXISTS idx_offers_gym_active
  ON public.offers (gym_id, is_active, valid_until);

CREATE OR REPLACE FUNCTION public.validate_offer_tenant_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invalid_branch_count INTEGER;
  v_invalid_plan_count INTEGER;
BEGIN
  IF array_length(NEW.applicable_branch_ids, 1) IS NOT NULL THEN
    SELECT COUNT(*) INTO v_invalid_branch_count
    FROM unnest(NEW.applicable_branch_ids) AS b_id
    LEFT JOIN public.branches b ON b.id = b_id AND b.gym_id = NEW.gym_id
    WHERE b.id IS NULL;

    IF v_invalid_branch_count > 0 THEN
      RAISE EXCEPTION 'Offer references branch outside target gym';
    END IF;
  END IF;

  IF array_length(NEW.applicable_plan_ids, 1) IS NOT NULL THEN
    SELECT COUNT(*) INTO v_invalid_plan_count
    FROM unnest(NEW.applicable_plan_ids) AS p_id
    LEFT JOIN public.membership_plans mp ON mp.id = p_id
    LEFT JOIN public.branches b ON b.id = mp.branch_id AND b.gym_id = NEW.gym_id
    WHERE mp.id IS NULL OR b.id IS NULL;

    IF v_invalid_plan_count > 0 THEN
      RAISE EXCEPTION 'Offer references membership plan outside target gym';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.created_by := COALESCE(auth.uid(), NEW.created_by);
    NEW.updated_by := auth.uid();
  ELSE
    NEW.updated_by := auth.uid();
    NEW.updated_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_offers_tenant_integrity ON public.offers;
CREATE TRIGGER trg_offers_tenant_integrity
  BEFORE INSERT OR UPDATE ON public.offers
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_offer_tenant_integrity();

ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.offers FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.offers TO authenticated;

CREATE POLICY "offers_staff_select" ON public.offers
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = offers.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND (
          gu.role IN ('owner', 'partner')
          OR array_length(offers.applicable_branch_ids, 1) IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.user_branch_access uba
            WHERE uba.gym_user_id = gu.id
              AND uba.branch_id = ANY (offers.applicable_branch_ids)
          )
        )
    )
  );

CREATE POLICY "offers_manager_insert" ON public.offers
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = offers.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner')
    )
  );

CREATE POLICY "offers_manager_update" ON public.offers
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = offers.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = offers.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner')
    )
  );
