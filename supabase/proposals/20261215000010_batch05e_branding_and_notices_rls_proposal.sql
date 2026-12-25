-- ============================================================================
-- UNEXECUTED PROPOSAL — Batch 05-E / Batch 06:
--   1. Coordinated Gym Logo & Private Branding Storage Bucket
--   2. Notices RLS Hardening (Capability + Branch + Member Expiry Filtering)
--   3. Optional Payment Verifier Attribution Columns
-- Target: Owner Review / Consolidated Batch 06 Execution (DO NOT auto-execute)
-- ============================================================================

-- 1. Gym logo column + private Storage coordination
ALTER TABLE public.gyms
  ADD COLUMN IF NOT EXISTS logo_url TEXT;

INSERT INTO storage.buckets (id, name, public)
VALUES ('gym-assets', 'gym-assets', false)
ON CONFLICT (id) DO NOTHING;

-- Owner-only branding upload/update/delete under path: gyms/<gym_id>/branding/...
CREATE POLICY "gym_assets_owner_write" ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'gym-assets'
    AND (storage.foldername(name))[1] = 'gyms'
    AND EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id::text = (storage.foldername(name))[2]
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role = 'owner'
    )
  )
  WITH CHECK (
    bucket_id = 'gym-assets'
    AND (storage.foldername(name))[1] = 'gyms'
    AND EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id::text = (storage.foldername(name))[2]
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role = 'owner'
    )
  );

-- Authenticated gym staff + active gym members can request signed URLs / read objects in their gym folder
CREATE POLICY "gym_assets_tenant_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'gym-assets'
    AND (storage.foldername(name))[1] = 'gyms'
    AND (
      EXISTS (
        SELECT 1
        FROM public.gym_users gu
        WHERE gu.gym_id::text = (storage.foldername(name))[2]
          AND gu.user_id = auth.uid()
          AND gu.status = 'active'
      )
      OR EXISTS (
        SELECT 1
        FROM public.members m
        JOIN public.branches b ON b.id = m.branch_id
        WHERE b.gym_id::text = (storage.foldername(name))[2]
          AND m.user_id = auth.uid()
          AND m.status = 'active'
      )
    )
  );

-- 2. Notices RLS Hardening (fixes permissive notices_staff_all and un-expired notices_member_select)
DROP POLICY IF EXISTS "notices_staff_all" ON public.notices;
DROP POLICY IF EXISTS "notices_member_select" ON public.notices;

CREATE POLICY "notices_staff_select" ON public.notices
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = notices.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND (
          gu.role IN ('owner', 'partner')
          OR notices.branch_id IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.user_branch_access uba
            WHERE uba.gym_user_id = gu.id
              AND uba.branch_id = notices.branch_id
          )
        )
    )
  );

CREATE POLICY "notices_manager_insert" ON public.notices
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = notices.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner', 'manager', 'staff')
        AND (
          gu.role IN ('owner', 'partner')
          OR (
            notices.branch_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.user_branch_access uba
              WHERE uba.gym_user_id = gu.id
                AND uba.branch_id = notices.branch_id
            )
          )
        )
    )
  );

CREATE POLICY "notices_manager_update" ON public.notices
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = notices.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner', 'manager', 'staff')
        AND (
          gu.role IN ('owner', 'partner')
          OR (
            notices.branch_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.user_branch_access uba
              WHERE uba.gym_user_id = gu.id
                AND uba.branch_id = notices.branch_id
            )
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = notices.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner', 'manager', 'staff')
        AND (
          gu.role IN ('owner', 'partner')
          OR (
            notices.branch_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.user_branch_access uba
              WHERE uba.gym_user_id = gu.id
                AND uba.branch_id = notices.branch_id
            )
          )
        )
    )
  );

CREATE POLICY "notices_manager_delete" ON public.notices
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.gym_users gu
      WHERE gu.gym_id = notices.gym_id
        AND gu.user_id = auth.uid()
        AND gu.status = 'active'
        AND gu.role IN ('owner', 'partner', 'manager', 'staff')
        AND (
          gu.role IN ('owner', 'partner')
          OR (
            notices.branch_id IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM public.user_branch_access uba
              WHERE uba.gym_user_id = gu.id
                AND uba.branch_id = notices.branch_id
            )
          )
        )
    )
  );

CREATE POLICY "notices_member_select" ON public.notices
  FOR SELECT TO authenticated
  USING (
    is_active = true
    AND published_at <= now()
    AND (expires_at IS NULL OR expires_at >= now())
    AND EXISTS (
      SELECT 1
      FROM public.members m
      JOIN public.branches b ON b.id = m.branch_id
      WHERE m.user_id = auth.uid()
        AND m.status = 'active'
        AND b.gym_id = notices.gym_id
        AND (notices.branch_id IS NULL OR notices.branch_id = m.branch_id)
    )
  );

-- 3. Payment verifier attribution columns (avoids conflating created_by with verifier on portal UPI approvals)
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
