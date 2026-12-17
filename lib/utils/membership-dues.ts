/**
 * Shared financial balance & lifecycle helpers for GymApra V2.
 *
 * Financial contract (Decision 04 / Batch QM-01):
 * - Migrated memberships store migration-cutoff values in `agreed_fee`,
 *   `opening_paid_amount`, and `opening_due_amount` (nullable = unknown).
 * - Unknown opening balances MUST stay `null` (never coerced to 0).
 * - Current dues are derived dynamically from confirmed opening dues OR
 *   agreed fee minus known opening payments, adjusted for subsequent
 *   verified `payments` rows (`payment_status IN ('paid', 'partial')`).
 * - New manual enrollments, assignments, and renewals preserve `agreed_fee`
 *   with `opening_* = null`.
 * - Non-migrated legacy contracts (`agreed_fee = null`, `opening_* = null`)
 *   compute against `planPrice` without backfilling or overwriting DB history.
 */

export interface MembershipFinancialInputs {
  agreedFee?: number | string | null;
  openingPaidAmount?: number | string | null;
  openingDueAmount?: number | string | null;
  planPrice?: number | string | null;
  verifiedPaymentsTotal?: number;
  memberImportedAt?: string | null;
  membershipCreatedAt?: string | null;
  membershipNotes?: string | null;
  isMigrated?: boolean;
}

export interface MembershipFinancialState {
  isMigrated: boolean;
  effectiveAgreedFee: number | null;
  openingPaidAmount: number | null;
  openingDueAmount: number | null;
  subsequentVerifiedPaid: number;
  /**
   * Combined paid amount (opening_paid_amount + subsequent verified payments)
   * when opening payment baseline is known, or verified payments for live
   * contracts. Returns `null` when migrated contract has unknown payment baseline.
   */
  totalKnownPaid: number | null;
  /**
   * Current confirmed balance due in INR, or `null` when unknown.
   * Callers MUST NOT coerce `null` to `0`.
   */
  currentDue: number | null;
  isBalanceKnown: boolean;
}

export function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function parseNullableMoney(val: number | string | null | undefined): number | null {
  if (val === null || val === undefined || val === "") return null;
  const num = typeof val === "number" ? val : Number(String(val).trim());
  if (!Number.isFinite(num) || num < 0) return null;
  return roundMoney(num);
}

/** R1 supplies memberships.is_imported. Only legacy inputs need inference. */
export function isMigratedMembershipRecord(inputs: MembershipFinancialInputs): boolean {
  if (typeof inputs.isMigrated === "boolean") return inputs.isMigrated;
  if (
    parseNullableMoney(inputs.openingPaidAmount) !== null ||
    parseNullableMoney(inputs.openingDueAmount) !== null
  ) {
    return true;
  }

  if (!inputs.memberImportedAt) return false;
  // Missing evidence must not turn an unknown historical balance into a bill.
  if (parseNullableMoney(inputs.agreedFee) === null || !inputs.membershipCreatedAt) return true;
  const importedMs = Date.parse(inputs.memberImportedAt);
  const createdMs = Date.parse(inputs.membershipCreatedAt);
  return !Number.isFinite(importedMs) || !Number.isFinite(createdMs) || createdMs <= importedMs;
}

/**
 * Calculates current financial state & dues without fabricating 0 for unknown amounts.
 */
export function computeMembershipFinancials(
  inputs: MembershipFinancialInputs
): MembershipFinancialState {
  const agreedFee = parseNullableMoney(inputs.agreedFee);
  const openingPaidAmount = parseNullableMoney(inputs.openingPaidAmount);
  const openingDueAmount = parseNullableMoney(inputs.openingDueAmount);
  const planPrice = parseNullableMoney(inputs.planPrice);
  const subsequentVerifiedPaid = roundMoney(Math.max(0, Number(inputs.verifiedPaymentsTotal || 0)));

  const isMigrated = isMigratedMembershipRecord(inputs);

  if (isMigrated) {
    let baselineDue: number | null = null;
    if (openingDueAmount !== null) {
      baselineDue = openingDueAmount;
    } else if (agreedFee !== null && openingPaidAmount !== null) {
      baselineDue = Math.max(0, roundMoney(agreedFee - openingPaidAmount));
    }

    const currentDue =
      baselineDue !== null
        ? Math.max(0, roundMoney(baselineDue - subsequentVerifiedPaid))
        : null;

    let inferredOpeningPaid = openingPaidAmount;
    if (inferredOpeningPaid === null && agreedFee !== null && openingDueAmount !== null) {
      inferredOpeningPaid = Math.max(0, roundMoney(agreedFee - openingDueAmount));
    }

    const totalKnownPaid =
      inferredOpeningPaid !== null
        ? roundMoney(inferredOpeningPaid + subsequentVerifiedPaid)
        : null;

    return {
      isMigrated: true,
      effectiveAgreedFee: agreedFee,
      openingPaidAmount,
      openingDueAmount,
      subsequentVerifiedPaid,
      totalKnownPaid,
      currentDue,
      isBalanceKnown: currentDue !== null,
    };
  }

  // Non-migrated manual / legacy contracts
  const effectiveAgreedFee = agreedFee !== null ? agreedFee : planPrice;
  const currentDue =
    effectiveAgreedFee !== null
      ? Math.max(0, roundMoney(effectiveAgreedFee - subsequentVerifiedPaid))
      : null;

  return {
    isMigrated: false,
    effectiveAgreedFee,
    openingPaidAmount: null,
    openingDueAmount: null,
    subsequentVerifiedPaid,
    totalKnownPaid: subsequentVerifiedPaid,
    currentDue,
    isBalanceKnown: currentDue !== null,
  };
}

export type EffectiveMembershipLifecycle =
  | "active"
  | "expiring"
  | "expired"
  | "upcoming"
  | "frozen"
  | "cancelled";

export interface ClassifiedMembershipLifecycle {
  status: EffectiveMembershipLifecycle;
  daysLeft: number;
  daysUntilStart: number;
  isActiveNow: boolean;
  isUpcoming: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
}

/**
 * Classifies membership validity in calendar IST YYYY-MM-DD without timezone drift.
 * Handles future contracts (`startDate > todayIST`) accurately as `upcoming` so
 * they are never treated as currently active for attendance or expiring alerts.
 */
export function classifyMembershipLifecycle(params: {
  status?: string | null;
  startDate: string;
  endDate: string;
  todayIST: string;
}): ClassifiedMembershipLifecycle {
  const rawStatus = (params.status || "active").toLowerCase();
  const [ty, tm, td] = params.todayIST.split("-").map(Number);
  const [sy, sm, sd] = params.startDate.split("-").map(Number);
  const [ey, em, ed] = params.endDate.split("-").map(Number);

  const todayMs = Date.UTC(ty, tm - 1, td);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  const dayMs = 86400000;

  const daysLeft = Number.isFinite(endMs - todayMs)
    ? Math.round((endMs - todayMs) / dayMs)
    : 0;
  const daysUntilStart = Number.isFinite(startMs - todayMs)
    ? Math.round((startMs - todayMs) / dayMs)
    : 0;

  if (rawStatus === "frozen") {
    return {
      status: "frozen",
      daysLeft,
      daysUntilStart,
      isActiveNow: false,
      isUpcoming: false,
      isExpired: false,
      isExpiringSoon: false,
    };
  }

  if (rawStatus === "cancelled") {
    return {
      status: "cancelled",
      daysLeft,
      daysUntilStart,
      isActiveNow: false,
      isUpcoming: false,
      isExpired: false,
      isExpiringSoon: false,
    };
  }

  if (
    rawStatus === "expired" ||
    rawStatus === "renewed" ||
    rawStatus === "completed" ||
    params.endDate < params.todayIST
  ) {
    return {
      status: "expired",
      daysLeft,
      daysUntilStart,
      isActiveNow: false,
      isUpcoming: false,
      isExpired: true,
      isExpiringSoon: false,
    };
  }

  if (params.startDate > params.todayIST) {
    return {
      status: "upcoming",
      daysLeft,
      daysUntilStart,
      isActiveNow: false,
      isUpcoming: true,
      isExpired: false,
      isExpiringSoon: false,
    };
  }

  const isExpiringSoon = daysLeft >= 0 && daysLeft <= 7;
  return {
    status: isExpiringSoon ? "expiring" : "active",
    daysLeft,
    daysUntilStart,
    isActiveNow: true,
    isUpcoming: false,
    isExpired: false,
    isExpiringSoon,
  };
}
