-- ============================================================================
-- GymApra V2 — SEC-05 (R1 Hardened): Secure Storage Architecture & Policies
-- Status: CANDIDATE PROPOSAL — DO NOT AUTO-EXECUTE IN PRODUCTION
-- Dependencies:
--   - 20261216000008_sec03_04_unified_atomic_rollout.sql
--   - 20261216000009_sec03_04_r1_renewal_and_rpc_hardening.sql
-- R1 Changes from initial SEC-05 proposal:
--   1. Revoke direct client INSERT/UPDATE privileges on attachment columns
--      (gyms.logo_url, members.avatar_url, profiles.avatar_url) while
--      preserving non-attachment column updates.
--   2. Enforce physical storage.objects existence and non-pending-orphan check
--      inside _enforce_storage_path_integrity() BEFORE persistence.
--   3. Add authorized, concurrency-safe SECURITY DEFINER CAS RPCs:
--      set_gym_logo_v1, set_member_avatar_v1, set_profile_avatar_v1.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ----------------------------------------------------------------------------
-- 1. Private Storage Buckets (strictly private, WebP-only, bounded sizes)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('gym-assets',       'gym-assets',       false, 512000,  ARRAY['image/webp']),
  ('member-avatars',   'member-avatars',   false, 512000,  ARRAY['image/webp']),
  ('expense-receipts', 'expense-receipts', false, 1048576, ARRAY['image/webp']),
  ('profile-avatars',  'profile-avatars',  false, 256000,  ARRAY['image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ----------------------------------------------------------------------------
-- 2. Database Persistence Additions & Column-Level Privilege Lockdown
-- ----------------------------------------------------------------------------
ALTER TABLE public.gyms
  ADD COLUMN IF NOT EXISTS logo_url text;

-- Durable orphan tracking table (service-role managed only; no client access)
CREATE TABLE IF NOT EXISTS public.storage_orphans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL CHECK (bucket_id IN ('gym-assets', 'member-avatars', 'expense-receipts', 'profile-avatars')),
  object_path text NOT NULL,
  gym_id uuid REFERENCES public.gyms(id) ON DELETE CASCADE,
  entity_type text NOT NULL CHECK (entity_type IN ('gym_logo', 'member_avatar', 'expense_receipt', 'profile_avatar')),
  entity_id uuid NOT NULL,
  reason text NOT NULL,
  retry_count integer NOT NULL DEFAULT 0,
  last_error text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cleaned', 'skipped_referenced')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cleaned_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_storage_orphans_pending_unique
  ON public.storage_orphans (bucket_id, object_path)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_storage_orphans_status_created
  ON public.storage_orphans (status, created_at);

ALTER TABLE public.storage_orphans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storage_orphans FROM PUBLIC, anon, authenticated;

-- Lock down direct attachment column writes while preserving legitimate field updates
REVOKE UPDATE ON TABLE public.gyms FROM authenticated;
GRANT UPDATE (name, slug, phone, email, address, updated_at) ON TABLE public.gyms TO authenticated;

REVOKE INSERT (avatar_url), UPDATE (avatar_url) ON TABLE public.members FROM authenticated;

REVOKE INSERT, UPDATE ON TABLE public.profiles FROM authenticated;
GRANT INSERT (id, full_name, phone, created_at, updated_at) ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name, phone, updated_at) ON TABLE public.profiles TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Path, Physical Storage Existence, Non-Orphan & Financial Evidence Trigger
--    Acquires per-object advisory lock to serialize with deletion claims.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._enforce_storage_path_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'gyms' THEN
    IF NEW.logo_url IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.logo_url IS DISTINCT FROM OLD.logo_url) THEN
      IF NEW.logo_url !~ ('^' || NEW.id::text || '/logos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$') THEN
        RAISE EXCEPTION 'Invalid gym logo storage path' USING ERRCODE = '22023';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtext('storage_obj:gym-assets:' || NEW.logo_url));
      IF NOT EXISTS (
        SELECT 1 FROM storage.objects o
        WHERE o.bucket_id = 'gym-assets' AND o.name = NEW.logo_url
      ) THEN
        RAISE EXCEPTION 'Referenced gym logo object does not exist in storage' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.storage_orphans so
        WHERE so.bucket_id = 'gym-assets' AND so.object_path = NEW.logo_url AND so.status = 'pending'
      ) THEN
        RAISE EXCEPTION 'Cannot attach a cleanup-pending gym logo object' USING ERRCODE = '22023';
      END IF;
    END IF;

  ELSIF TG_TABLE_NAME = 'members' THEN
    IF NEW.avatar_url IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url) THEN
      IF NEW.avatar_url !~ ('^' || NEW.gym_id::text || '/' || NEW.id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$') THEN
        RAISE EXCEPTION 'Invalid member avatar storage path' USING ERRCODE = '22023';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtext('storage_obj:member-avatars:' || NEW.avatar_url));
      IF NOT EXISTS (
        SELECT 1 FROM storage.objects o
        WHERE o.bucket_id = 'member-avatars' AND o.name = NEW.avatar_url
      ) THEN
        RAISE EXCEPTION 'Referenced member avatar object does not exist in storage' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.storage_orphans so
        WHERE so.bucket_id = 'member-avatars' AND so.object_path = NEW.avatar_url AND so.status = 'pending'
      ) THEN
        RAISE EXCEPTION 'Cannot attach a cleanup-pending member avatar object' USING ERRCODE = '22023';
      END IF;
    END IF;

  ELSIF TG_TABLE_NAME = 'profiles' THEN
    IF NEW.avatar_url IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url) THEN
      IF NEW.avatar_url !~ ('^' || NEW.id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$') THEN
        RAISE EXCEPTION 'Invalid profile avatar storage path' USING ERRCODE = '22023';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtext('storage_obj:profile-avatars:' || NEW.avatar_url));
      IF NOT EXISTS (
        SELECT 1 FROM storage.objects o
        WHERE o.bucket_id = 'profile-avatars' AND o.name = NEW.avatar_url
      ) THEN
        RAISE EXCEPTION 'Referenced profile avatar object does not exist in storage' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.storage_orphans so
        WHERE so.bucket_id = 'profile-avatars' AND so.object_path = NEW.avatar_url AND so.status = 'pending'
      ) THEN
        RAISE EXCEPTION 'Cannot attach a cleanup-pending profile avatar object' USING ERRCODE = '22023';
      END IF;
    END IF;

  ELSIF TG_TABLE_NAME = 'expenses' THEN
    IF TG_OP = 'UPDATE' AND OLD.receipt_url IS NOT NULL AND NEW.receipt_url IS DISTINCT FROM OLD.receipt_url THEN
      RAISE EXCEPTION 'Expense receipt evidence cannot be overwritten or removed once attached' USING ERRCODE = '42501';
    END IF;
    IF NEW.receipt_url IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.receipt_url IS DISTINCT FROM OLD.receipt_url) THEN
      IF NEW.receipt_url !~ ('^' || NEW.gym_id::text || '/' || NEW.id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$') THEN
        RAISE EXCEPTION 'Invalid expense receipt storage path' USING ERRCODE = '22023';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtext('storage_obj:expense-receipts:' || NEW.receipt_url));
      IF NOT EXISTS (
        SELECT 1 FROM storage.objects o
        WHERE o.bucket_id = 'expense-receipts' AND o.name = NEW.receipt_url
      ) THEN
        RAISE EXCEPTION 'Referenced expense receipt object does not exist in storage' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.storage_orphans so
        WHERE so.bucket_id = 'expense-receipts' AND so.object_path = NEW.receipt_url AND so.status = 'pending'
      ) THEN
        RAISE EXCEPTION 'Cannot attach a cleanup-pending expense receipt object' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public._enforce_storage_path_integrity() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_sec05_gyms_storage_path ON public.gyms;
CREATE TRIGGER trg_sec05_gyms_storage_path
  BEFORE INSERT OR UPDATE ON public.gyms
  FOR EACH ROW EXECUTE FUNCTION public._enforce_storage_path_integrity();

DROP TRIGGER IF EXISTS trg_sec05_members_storage_path ON public.members;
CREATE TRIGGER trg_sec05_members_storage_path
  BEFORE INSERT OR UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public._enforce_storage_path_integrity();

DROP TRIGGER IF EXISTS trg_sec05_profiles_storage_path ON public.profiles;
CREATE TRIGGER trg_sec05_profiles_storage_path
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public._enforce_storage_path_integrity();

DROP TRIGGER IF EXISTS trg_sec05_expenses_storage_path ON public.expenses;
CREATE TRIGGER trg_sec05_expenses_storage_path
  BEFORE INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public._enforce_storage_path_integrity();

-- ----------------------------------------------------------------------------
-- 4. Controlled, Authorized CAS Attachment RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_gym_logo_v1(
  p_gym_id uuid,
  p_new_path text DEFAULT NULL,
  p_expected_previous_path text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_gym record;
  v_new text := nullif(btrim(coalesce(p_new_path, '')), '');
  v_expected text := nullif(btrim(coalesce(p_expected_previous_path, '')), '');
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and gym identifier required' USING ERRCODE = '42501';
  END IF;

  SELECT id, logo_url INTO v_gym
  FROM public.gyms
  WHERE id = p_gym_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gym workspace not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_gym_owner(p_gym_id, v_uid) IS TRUE) THEN
    RAISE EXCEPTION 'Only the gym account owner can manage gym branding' USING ERRCODE = '42501';
  END IF;

  IF v_gym.logo_url IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION 'Concurrent gym logo update detected' USING ERRCODE = '23505';
  END IF;

  UPDATE public.gyms
  SET logo_url = v_new,
      updated_at = now()
  WHERE id = p_gym_id;

  RETURN jsonb_build_object('success', true, 'gym_id', p_gym_id, 'logo_path', v_new);
END;
$$;

REVOKE ALL ON FUNCTION public.set_gym_logo_v1(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_gym_logo_v1(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_member_avatar_v1(
  p_gym_id uuid,
  p_member_id uuid,
  p_new_path text DEFAULT NULL,
  p_expected_previous_path text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_member record;
  v_new text := nullif(btrim(coalesce(p_new_path, '')), '');
  v_expected text := nullif(btrim(coalesce(p_expected_previous_path, '')), '');
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_member_id IS NULL THEN
    RAISE EXCEPTION 'Authentication, gym, and member identifiers required' USING ERRCODE = '42501';
  END IF;

  SELECT id, gym_id, branch_id, avatar_url INTO v_member
  FROM public.members
  WHERE id = p_member_id AND gym_id = p_gym_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member record not found in this gym' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff'], v_member.branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to update this member photograph' USING ERRCODE = '42501';
  END IF;

  IF v_member.avatar_url IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION 'Concurrent member photo update detected' USING ERRCODE = '23505';
  END IF;

  UPDATE public.members
  SET avatar_url = v_new,
      updated_at = now()
  WHERE id = v_member.id AND gym_id = v_member.gym_id;

  RETURN jsonb_build_object('success', true, 'member_id', v_member.id, 'avatar_path', v_new);
END;
$$;

REVOKE ALL ON FUNCTION public.set_member_avatar_v1(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_member_avatar_v1(uuid, uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_profile_avatar_v1(
  p_new_path text DEFAULT NULL,
  p_expected_previous_path text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_profile record;
  v_new text := nullif(btrim(coalesce(p_new_path, '')), '');
  v_expected text := nullif(btrim(coalesce(p_expected_previous_path, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    EXISTS (SELECT 1 FROM public.gym_users gu WHERE gu.user_id = v_uid AND gu.status = 'active')
    OR EXISTS (SELECT 1 FROM public.accounts a WHERE a.owner_id = v_uid)
  ) THEN
    RAISE EXCEPTION 'Active workspace membership required' USING ERRCODE = '42501';
  END IF;

  SELECT id, avatar_url INTO v_profile
  FROM public.profiles
  WHERE id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile record not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_profile.avatar_url IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION 'Concurrent profile photo update detected' USING ERRCODE = '23505';
  END IF;

  UPDATE public.profiles
  SET avatar_url = v_new,
      updated_at = now()
  WHERE id = v_uid;

  RETURN jsonb_build_object('success', true, 'user_id', v_uid, 'avatar_path', v_new);
END;
$$;

REVOKE ALL ON FUNCTION public.set_profile_avatar_v1(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_profile_avatar_v1(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.attach_expense_receipt_v1(
  p_gym_id uuid,
  p_expense_id uuid,
  p_receipt_path text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_exp record;
  v_clean_path text := nullif(btrim(coalesce(p_receipt_path, '')), '');
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_expense_id IS NULL OR v_clean_path IS NULL THEN
    RAISE EXCEPTION 'Authentication, identifiers, and receipt path required' USING ERRCODE = '42501';
  END IF;

  SELECT id, gym_id, branch_id, status, receipt_url
  INTO v_exp
  FROM public.expenses
  WHERE id = p_expense_id AND gym_id = p_gym_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense record not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager'], v_exp.branch_id, false) THEN
    RAISE EXCEPTION 'Unauthorized to attach receipt to this expense' USING ERRCODE = '42501';
  END IF;

  IF v_exp.status <> 'recorded' THEN
    RAISE EXCEPTION 'Cannot attach receipt to a voided expense' USING ERRCODE = '22023';
  END IF;

  IF v_exp.receipt_url IS NOT NULL THEN
    RAISE EXCEPTION 'Expense receipt evidence already exists and cannot be overwritten' USING ERRCODE = '23505';
  END IF;

  UPDATE public.expenses
  SET receipt_url = v_clean_path,
      updated_by = v_uid,
      updated_at = now()
  WHERE id = v_exp.id
    AND receipt_url IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Concurrent receipt attachment conflict' USING ERRCODE = '23505';
  END IF;

  RETURN jsonb_build_object('success', true, 'expense_id', v_exp.id, 'receipt_path', v_clean_path);
END;
$$;

REVOKE ALL ON FUNCTION public.attach_expense_receipt_v1(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attach_expense_receipt_v1(uuid, uuid, text) TO authenticated;

-- Serialized tombstone claim for immediate deletion, compensation, and deferred cleanup
CREATE OR REPLACE FUNCTION public.claim_storage_object_for_deletion_v1(
  p_bucket_id text,
  p_object_path text,
  p_gym_id uuid DEFAULT NULL,
  p_entity_type text DEFAULT 'member_avatar',
  p_entity_id uuid DEFAULT NULL,
  p_reason text DEFAULT 'superseded_cleanup',
  p_actor_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_referenced boolean := false;
BEGIN
  IF p_bucket_id IS NULL OR p_object_path IS NULL THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'invalid_args');
  END IF;

  -- Serialize against _enforce_storage_path_integrity() on the exact same object
  PERFORM pg_advisory_xact_lock(hashtext('storage_obj:' || p_bucket_id || ':' || p_object_path));

  IF p_bucket_id = 'gym-assets' THEN
    SELECT EXISTS (SELECT 1 FROM public.gyms WHERE logo_url = p_object_path) INTO v_is_referenced;
  ELSIF p_bucket_id = 'member-avatars' THEN
    SELECT EXISTS (SELECT 1 FROM public.members WHERE avatar_url = p_object_path) INTO v_is_referenced;
  ELSIF p_bucket_id = 'profile-avatars' THEN
    SELECT EXISTS (SELECT 1 FROM public.profiles WHERE avatar_url = p_object_path) INTO v_is_referenced;
  ELSIF p_bucket_id = 'expense-receipts' THEN
    SELECT EXISTS (SELECT 1 FROM public.expenses WHERE receipt_url = p_object_path) INTO v_is_referenced;
  ELSE
    RETURN jsonb_build_object('claimed', false, 'reason', 'unknown_bucket');
  END IF;

  IF v_is_referenced THEN
    UPDATE public.storage_orphans
    SET status = 'skipped_referenced',
        cleaned_at = now()
    WHERE bucket_id = p_bucket_id
      AND object_path = p_object_path
      AND status = 'pending';
    RETURN jsonb_build_object('claimed', false, 'reason', 'still_referenced');
  END IF;

  INSERT INTO public.storage_orphans (
    bucket_id, object_path, gym_id, entity_type, entity_id, reason, created_by, status
  ) VALUES (
    p_bucket_id,
    p_object_path,
    p_gym_id,
    p_entity_type,
    coalesce(p_entity_id, '00000000-0000-0000-0000-000000000000'::uuid),
    p_reason,
    p_actor_id,
    'pending'
  )
  ON CONFLICT (bucket_id, object_path) WHERE status = 'pending'
  DO UPDATE SET
    reason = EXCLUDED.reason;

  RETURN jsonb_build_object('claimed', true);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_storage_object_for_deletion_v1(text, text, uuid, text, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_storage_object_for_deletion_v1(text, text, uuid, text, uuid, text, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Storage Objects RLS Policies
--    - Strictly SELECT-only for authenticated users per Role x Bucket x Branch.
--    - ZERO INSERT / UPDATE / DELETE policies for authenticated or anon so
--      direct browser uploads cannot bypass server-side Sharp validation.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "gym_assets_owner_write" ON storage.objects;
DROP POLICY IF EXISTS "gym_assets_tenant_read" ON storage.objects;
DROP POLICY IF EXISTS "sec05_gym_assets_select" ON storage.objects;
DROP POLICY IF EXISTS "sec05_member_avatars_select" ON storage.objects;
DROP POLICY IF EXISTS "sec05_expense_receipts_select" ON storage.objects;
DROP POLICY IF EXISTS "sec05_profile_avatars_select" ON storage.objects;

-- 5.1 gym-assets: Owner, Partner, Manager, Staff, Trainer (active) can view
CREATE POLICY "sec05_gym_assets_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'gym-assets'
    AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
    AND public.has_gym_role(((storage.foldername(name))[1])::uuid, ARRAY['owner', 'partner', 'manager', 'staff', 'trainer'], NULL, false)
  );

-- 5.2 member-avatars: Owner/Partner (all branches); Manager/Staff/Trainer (assigned branches)
CREATE POLICY "sec05_member_avatars_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'member-avatars'
    AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
    AND EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.id = ((storage.foldername(name))[2])::uuid
        AND m.gym_id = ((storage.foldername(name))[1])::uuid
        AND public.has_gym_role(m.gym_id, ARRAY['owner', 'partner', 'manager', 'staff', 'trainer'], m.branch_id, false)
    )
  );

-- 5.3 expense-receipts: Owner/Partner (all branches); Manager (assigned branches); Staff/Trainer denied
CREATE POLICY "sec05_expense_receipts_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'expense-receipts'
    AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
    AND EXISTS (
      SELECT 1
      FROM public.expenses e
      WHERE e.id = ((storage.foldername(name))[2])::uuid
        AND e.gym_id = ((storage.foldername(name))[1])::uuid
        AND public.has_gym_role(e.gym_id, ARRAY['owner', 'partner', 'manager'], e.branch_id, false)
    )
  );

-- 5.4 profile-avatars: Own avatar only for active authenticated users
CREATE POLICY "sec05_profile_avatars_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'profile-avatars'
    AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
    AND (storage.foldername(name))[1] = ((SELECT auth.uid())::text)
    AND (
      EXISTS (
        SELECT 1 FROM public.gym_users gu
        WHERE gu.user_id = (SELECT auth.uid()) AND gu.status = 'active'
      )
      OR EXISTS (
        SELECT 1 FROM public.accounts a
        WHERE a.owner_id = (SELECT auth.uid())
      )
    )
  );

COMMIT;
