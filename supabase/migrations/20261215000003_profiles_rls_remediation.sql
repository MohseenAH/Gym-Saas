-- GymApra V2 — Batch 03-B1: Coordinated Profiles RLS Security Remediation
-- Purpose: Eliminates cross-tenant public.profiles exposure while preserving every legitimate
--          profile consumer (self onboarding/auth/settings/invites, staff roster, branch manager
--          attribution, payment collectors, and attendance verifier resolution including owners
--          without gym_users rows).
-- Safety:  Zero RLS recursion via STABLE SECURITY DEFINER helper with explicit search_path = ''.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- ============================================================================
-- 1. Non-Recursive Profile Visibility Helper
-- ============================================================================
CREATE OR REPLACE FUNCTION public.can_view_profile(
  p_profile_id uuid
) RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    (SELECT auth.uid()) IS NOT NULL
    AND p_profile_id IS NOT NULL
    AND (
      -- Fast path: always allow viewing own profile (auth, onboarding, settings, invites, portal self)
      p_profile_id = (SELECT auth.uid())
      OR EXISTS (
        -- Viewer is an account owner or active staff member of a gym where target profile
        -- is the account owner or a gym_users member (active or suspended for audit attribution).
        SELECT 1
        FROM public.gyms g
        JOIN public.accounts a ON a.id = g.account_id
        WHERE (
          a.owner_id = (SELECT auth.uid())
          OR EXISTS (
            SELECT 1
            FROM public.gym_users gu_viewer
            WHERE gu_viewer.gym_id = g.id
              AND gu_viewer.user_id = (SELECT auth.uid())
              AND gu_viewer.status = 'active'
          )
        )
        AND (
          a.owner_id = p_profile_id
          OR EXISTS (
            SELECT 1
            FROM public.gym_users gu_target
            WHERE gu_target.gym_id = g.id
              AND gu_target.user_id = p_profile_id
          )
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION public.can_view_profile(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_profile(uuid) TO authenticated;

-- ============================================================================
-- 2. Harden public.profiles RLS & Revoke Unneeded Anon Privileges
-- ============================================================================
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;

DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;

CREATE POLICY "profiles_select" ON public.profiles
FOR SELECT TO authenticated
USING (public.can_view_profile(id));

-- Preserve self-only write policies explicitly
DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
CREATE POLICY "profiles_insert" ON public.profiles
FOR INSERT TO authenticated
WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
CREATE POLICY "profiles_update" ON public.profiles
FOR UPDATE TO authenticated
USING (id = (SELECT auth.uid()))
WITH CHECK (id = (SELECT auth.uid()));

COMMIT;
