-- ============================================================================
-- READ-ONLY VERIFICATION + DEFERRED PROPOSAL — Batch 05-F:
-- Duplicate Index Inspection & Conditional Cleanup (DO NOT AUTO-EXECUTE)
-- ============================================================================
-- Run SECTION 1 first in a read-only SQL session to inspect actual index
-- definitions, validity, uniqueness, constraint ownership, and scan stats.
-- Execute SECTION 2 ONLY AFTER confirming each dropped index is an identical,
-- non-unique, non-constraint-owned duplicate of its surviving counterpart.

-- ----------------------------------------------------------------------------
-- SECTION 1: Read-Only Verification Query (Safe to run anytime)
-- ----------------------------------------------------------------------------
SELECT
  ns.nspname AS schema_name,
  tbl.relname AS table_name,
  idx.relname AS index_name,
  i.indisunique AS is_unique,
  i.indisprimary AS is_primary,
  i.indisvalid AS is_valid,
  i.indisready AS is_ready,
  con.conname AS owning_constraint,
  con.contype AS constraint_type,
  pg_size_pretty(pg_relation_size(idx.oid)) AS index_size,
  COALESCE(stat.idx_scan, 0) AS index_scans,
  pg_get_indexdef(idx.oid) AS index_definition
FROM pg_index i
JOIN pg_class idx ON idx.oid = i.indexrelid
JOIN pg_class tbl ON tbl.oid = i.indrelid
JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
LEFT JOIN pg_constraint con ON con.conindid = idx.oid
LEFT JOIN pg_stat_user_indexes stat ON stat.indexrelid = idx.oid
WHERE ns.nspname = 'public'
  AND (
    (tbl.relname = 'attendance' AND idx.relname IN ('idx_attendance_member', 'idx_attendance_member_id'))
    OR (tbl.relname = 'branches' AND idx.relname IN ('idx_branches_gym', 'idx_branches_gym_id'))
    OR (tbl.relname = 'gym_users' AND idx.relname IN ('idx_gym_users_gym', 'idx_gym_users_gym_id'))
    OR (tbl.relname = 'gyms' AND idx.relname IN ('idx_gyms_account', 'idx_gyms_account_id'))
    OR (tbl.relname = 'invitations' AND idx.relname IN ('idx_invitations_gym', 'idx_invitations_gym_id'))
    OR (tbl.relname = 'members' AND idx.relname IN ('idx_members_branch', 'idx_members_branch_id', 'idx_members_user', 'idx_members_user_id'))
    OR (tbl.relname = 'membership_plans' AND idx.relname IN ('idx_membership_plans_branch', 'idx_plans_branch_id'))
    OR (tbl.relname = 'memberships' AND idx.relname IN ('idx_memberships_member', 'idx_memberships_member_id'))
    OR (tbl.relname = 'notices' AND idx.relname IN ('idx_notices_gym', 'idx_notices_gym_id'))
    OR (tbl.relname = 'payments' AND idx.relname IN ('idx_payments_branch', 'idx_payments_branch_id', 'idx_payments_member', 'idx_payments_member_id'))
  )
ORDER BY tbl.relname, idx.relname;

-- ----------------------------------------------------------------------------
-- SECTION 2: Guarded Cleanup Migration (Run ONLY after verifying Section 1)
-- Checks indkey/indclass/indcollation/indexprs/indpred equality, indisvalid,
-- NOT indisunique, and zero pg_constraint ownership before dropping duplicate.
-- ----------------------------------------------------------------------------
/*
DO $$
DECLARE
  v_pair RECORD;
  v_drop_oid OID;
BEGIN
  FOR v_pair IN
    SELECT *
    FROM (VALUES
      ('attendance', 'idx_attendance_member', 'idx_attendance_member_id'),
      ('branches', 'idx_branches_gym', 'idx_branches_gym_id'),
      ('gym_users', 'idx_gym_users_gym', 'idx_gym_users_gym_id'),
      ('gyms', 'idx_gyms_account', 'idx_gyms_account_id'),
      ('invitations', 'idx_invitations_gym', 'idx_invitations_gym_id'),
      ('members', 'idx_members_branch', 'idx_members_branch_id'),
      ('members', 'idx_members_user', 'idx_members_user_id'),
      ('membership_plans', 'idx_membership_plans_branch', 'idx_plans_branch_id'),
      ('memberships', 'idx_memberships_member', 'idx_memberships_member_id'),
      ('notices', 'idx_notices_gym', 'idx_notices_gym_id'),
      ('payments', 'idx_payments_branch', 'idx_payments_branch_id'),
      ('payments', 'idx_payments_member', 'idx_payments_member_id')
    ) AS pairs(table_name, keep_idx, drop_idx)
  LOOP
    SELECT drop_idx_cls.oid
    INTO v_drop_oid
    FROM pg_class tbl
    JOIN pg_namespace ns ON ns.oid = tbl.relnamespace AND ns.nspname = 'public'
    JOIN pg_index keep_i ON keep_i.indrelid = tbl.oid AND keep_i.indisvalid AND keep_i.indisready
    JOIN pg_class keep_idx_cls ON keep_idx_cls.oid = keep_i.indexrelid AND keep_idx_cls.relname = v_pair.keep_idx
    JOIN pg_index drop_i ON drop_i.indrelid = tbl.oid
    JOIN pg_class drop_idx_cls ON drop_idx_cls.oid = drop_i.indexrelid AND drop_idx_cls.relname = v_pair.drop_idx
    LEFT JOIN pg_constraint con ON con.conindid = drop_idx_cls.oid
    WHERE tbl.relname = v_pair.table_name
      AND con.oid IS NULL
      AND drop_i.indisunique = false
      AND drop_i.indisprimary = false
      AND keep_i.indkey = drop_i.indkey
      AND keep_i.indclass = drop_i.indclass
      AND keep_i.indcollation = drop_i.indcollation
      AND COALESCE(pg_get_expr(keep_i.indexprs, tbl.oid), '') = COALESCE(pg_get_expr(drop_i.indexprs, tbl.oid), '')
      AND COALESCE(pg_get_expr(keep_i.indpred, tbl.oid), '') = COALESCE(pg_get_expr(drop_i.indpred, tbl.oid), '')
      AND keep_idx_cls.relam = drop_idx_cls.relam;

    IF v_drop_oid IS NOT NULL THEN
      EXECUTE format('DROP INDEX IF EXISTS public.%I', v_pair.drop_idx);
    END IF;
  END LOOP;
END $$;
*/
