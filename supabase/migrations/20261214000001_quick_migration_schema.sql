-- GymApra Quick Migration / stage 01. Apply to isolated test database first.
-- Based on deployed schema export 2026-12-14 17:30 UTC.
-- Additive only. No backfill of unknown financial information.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.members
  ADD COLUMN joining_date date,
  ADD COLUMN imported_at timestamptz,
  ADD COLUMN migration_row_id uuid,
  ADD CONSTRAINT members_migration_metadata_check CHECK (
    migration_row_id IS NULL OR (gym_id IS NOT NULL AND imported_at IS NOT NULL)
  );

ALTER TABLE public.memberships
  ADD COLUMN agreed_fee numeric(10,2),
  ADD COLUMN opening_paid_amount numeric(10,2),
  ADD COLUMN opening_due_amount numeric(10,2),
  ADD CONSTRAINT memberships_agreed_fee_nonnegative CHECK (
    agreed_fee BETWEEN 0 AND 99999999.99
  ),
  ADD CONSTRAINT memberships_opening_paid_nonnegative CHECK (
    opening_paid_amount BETWEEN 0 AND 99999999.99
  ),
  ADD CONSTRAINT memberships_opening_due_nonnegative CHECK (
    opening_due_amount BETWEEN 0 AND 99999999.99
  ),
  ADD CONSTRAINT memberships_opening_amounts_consistent CHECK (
    (agreed_fee IS NULL OR opening_paid_amount IS NULL OR opening_paid_amount <= agreed_fee)
    AND (agreed_fee IS NULL OR opening_due_amount IS NULL OR opening_due_amount <= agreed_fee)
    AND (agreed_fee IS NULL OR opening_paid_amount IS NULL OR opening_due_amount IS NULL
         OR agreed_fee = opening_paid_amount + opening_due_amount)
  );

-- Unique retry key, not a unique phone constraint. Shared family numbers remain possible.
CREATE UNIQUE INDEX uq_members_gym_migration_row
  ON public.members (gym_id, migration_row_id)
  WHERE migration_row_id IS NOT NULL;

COMMENT ON COLUMN public.members.joining_date IS 'Actual joining date if known; not the timestamp of import.';
COMMENT ON COLUMN public.members.imported_at IS 'When the record was migrated; NULL for non-imported and legacy records.';
COMMENT ON COLUMN public.members.migration_row_id IS 'Stable UUID assigned to a migration row for retry safety.';
COMMENT ON COLUMN public.memberships.agreed_fee IS 'Net agreed fee at assignment or import, after discounts. NULL means unknown.';
COMMENT ON COLUMN public.memberships.opening_paid_amount IS 'Confirmed amount collected before migration, not a new payment transaction. NULL means unknown.';
COMMENT ON COLUMN public.memberships.opening_due_amount IS 'Confirmed balance due at migration cutoff, not a mutable current balance. NULL means unknown or not applicable.';
COMMIT;
