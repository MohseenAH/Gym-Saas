-- GymApra V2 — Batch 03-B1: Optional Audit Log & Post-Deploy Strict RPC-Only Lockdown
-- Deployment Timing: Apply ONLY AFTER Batch 03-B2 application code (calling RPCs exclusively)
--                    is deployed across all running Next.js instances, and after owner approval
--                    of public.attendance_audit_logs.
-- Purpose:
--   1. Creates append-only public.attendance_audit_logs for immutable same-day Undo evidence
--      (automatically populated by undo_attendance_checkin_v1).
--   2. Revokes direct authenticated INSERT/UPDATE/DELETE privileges on public.attendance so all
--      check-ins and undos must execute through reviewed SECURITY DEFINER RPCs.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- ============================================================================
-- 1. Append-Only Attendance Audit Log Table (Undo Evidence)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.attendance_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gym_id uuid NOT NULL REFERENCES public.gyms(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  attendance_id uuid NOT NULL,
  membership_id uuid REFERENCES public.memberships(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('undo')),
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role text NOT NULL,
  check_in_date date NOT NULL,
  original_check_in_time timestamptz NOT NULL,
  original_check_in_method text NOT NULL,
  original_verified_by uuid,
  original_is_override boolean,
  original_override_reason text,
  action_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attendance_audit_logs_gym_created
  ON public.attendance_audit_logs (gym_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_audit_logs_member
  ON public.attendance_audit_logs (member_id, created_at DESC);

ALTER TABLE public.attendance_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.attendance_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attendance_audit_logs TO authenticated;
GRANT ALL ON TABLE public.attendance_audit_logs TO service_role;

DROP POLICY IF EXISTS "attendance_audit_logs_select" ON public.attendance_audit_logs;
CREATE POLICY "attendance_audit_logs_select" ON public.attendance_audit_logs
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.gyms g
    JOIN public.accounts a ON a.id = g.account_id
    WHERE g.id = attendance_audit_logs.gym_id
      AND (
        a.owner_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1
          FROM public.gym_users gu
          WHERE gu.gym_id = g.id
            AND gu.user_id = (SELECT auth.uid())
            AND gu.status = 'active'
            AND gu.role IN ('owner', 'partner', 'manager')
        )
      )
  )
);

-- ============================================================================
-- 2. Lock Down Direct Table Mutations on public.attendance (RPC-Only Writes)
-- ============================================================================
REVOKE INSERT, UPDATE, DELETE ON TABLE public.attendance FROM PUBLIC, anon, authenticated;
REVOKE SELECT ON TABLE public.attendance FROM PUBLIC, anon;

DROP POLICY IF EXISTS "attendance_insert" ON public.attendance;
CREATE POLICY "attendance_insert" ON public.attendance
FOR INSERT TO authenticated
WITH CHECK (false);

DROP POLICY IF EXISTS "attendance_update" ON public.attendance;
CREATE POLICY "attendance_update" ON public.attendance
FOR UPDATE TO authenticated
USING (false)
WITH CHECK (false);

DROP POLICY IF EXISTS "attendance_delete" ON public.attendance;
CREATE POLICY "attendance_delete" ON public.attendance
FOR DELETE TO authenticated
USING (false);

COMMIT;
