-- ============================================================================
-- GymApra V2 — SEC-05-R2: Trainer Assigned-Branch Member Avatar Viewing
-- Status: CANDIDATE INCREMENTAL PROPOSAL — DO NOT AUTO-EXECUTE
-- Dependencies:
--   - 20261216000008_sec03_04_unified_atomic_rollout.sql
--   - 20261217000001_sec05_secure_storage_architecture.sql (already applied to staging)
-- Purpose:
--   Resolves policy conflict where sec05_member_avatars_select queried
--   public.members directly under members_select RLS (which excludes trainers).
--   Preserves members_select RLS restriction while allowing assigned-branch
--   trainers to view member avatars via a narrowly scoped boolean helper.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 1. Narrowly scoped boolean helper (returns boolean only; exposes zero member rows)
CREATE OR REPLACE FUNCTION public.can_view_member_avatar_v1(
  p_gym_id uuid,
  p_member_id uuid,
  p_avatar_path text
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_branch_id uuid;
  v_current_avatar text;
BEGIN
  IF v_uid IS NULL OR p_gym_id IS NULL OR p_member_id IS NULL OR p_avatar_path IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT m.branch_id, m.avatar_url
  INTO v_branch_id, v_current_avatar
  FROM public.members m
  WHERE m.id = p_member_id
    AND m.gym_id = p_gym_id;

  IF v_branch_id IS NULL OR v_current_avatar IS DISTINCT FROM p_avatar_path THEN
    RETURN FALSE;
  END IF;

  RETURN public.has_gym_role(
    p_gym_id,
    ARRAY['owner', 'partner', 'manager', 'staff', 'trainer'],
    v_branch_id,
    false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_view_member_avatar_v1(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_member_avatar_v1(uuid, uuid, text) TO authenticated;

-- 2. Update sec05_member_avatars_select to use can_view_member_avatar_v1
DROP POLICY IF EXISTS "sec05_member_avatars_select" ON storage.objects;

CREATE POLICY "sec05_member_avatars_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'member-avatars'
    AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
    AND public.can_view_member_avatar_v1(
      ((storage.foldername(name))[1])::uuid,
      ((storage.foldername(name))[2])::uuid,
      name
    )
  );

COMMIT;
