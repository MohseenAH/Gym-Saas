import { computeMembershipFinancials, roundMoney } from "@/lib/utils/membership-dues";

export interface MigratedBalanceRow {
  membershipId: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  branchId: string;
  branchName: string;
  planName: string;
  startDate: string;
  endDate: string;
  status: string;
  agreedFee: number | null;
  openingPaidAmount: number | null;
  openingDueAmount?: number | null;
  verifiedPaidPostImport?: number;
  currentDue: number | null;
  isBalanceKnown: boolean;
}

export type OpeningBalancesLifecycleState =
  | "unavailable"
  | "hidden"
  | "empty_branch"
  | "in_progress"
  | "completed";

export interface OpeningBalancesRecoveryMetrics {
  totalContracts: number;
  settledCount: number;
  pendingCount: number;
  unconfirmedCount: number;
  confirmedPreviouslyPaidTotal: number;
  originalOpeningDues: number;
  recoveredAmount: number;
  remainingDueTotal: number;
  recoveryMode: "no_opening_dues" | "in_progress" | "completed" | "unconfirmed_only";
  recoveryPct: number | null;
}

/**
 * Derives the automatic Opening Balances lifecycle strictly from authoritative read state
 * and authorized imported contract counts. Fails closed to `"unavailable"` on incomplete reads.
 */
export function deriveOpeningBalancesLifecycleState(params: {
  hasAuthorizedImportedContracts: boolean;
  branchImportedCount: number;
  isComplete: boolean;
  remainingDueTotal: number;
  unconfirmedCount: number;
  isBranchScoped: boolean;
}): OpeningBalancesLifecycleState {
  if (!params.isComplete) return "unavailable";
  if (!params.hasAuthorizedImportedContracts) return "hidden";
  if (params.isBranchScoped && params.branchImportedCount === 0) return "empty_branch";
  if (params.branchImportedCount === 0) return "empty_branch";
  if (params.remainingDueTotal > 0 || params.unconfirmedCount > 0) return "in_progress";
  return "completed";
}

/**
 * Computes branch/scope Opening Balances recovery & distribution metrics strictly from
 * imported contract rows and verified (`paid`/`partial`) post-import payments linked directly
 * to those contracts. Never coerces unknown balances to 0 or divides by zero.
 */
export function computeOpeningBalancesRecoveryMetrics(
  rows: readonly MigratedBalanceRow[]
): OpeningBalancesRecoveryMetrics {
  let settledCount = 0;
  let pendingCount = 0;
  let unconfirmedCount = 0;
  let confirmedPreviouslyPaidTotal = 0;
  let originalOpeningDues = 0;
  let recoveredAmount = 0;
  let remainingDueTotal = 0;

  for (const row of rows) {
    if (row.openingPaidAmount !== null && Number.isFinite(row.openingPaidAmount) && row.openingPaidAmount > 0) {
      confirmedPreviouslyPaidTotal += row.openingPaidAmount;
    }

    if (!row.isBalanceKnown || row.currentDue === null || !Number.isFinite(row.currentDue)) {
      unconfirmedCount += 1;
      continue;
    }

    const postPaid = Math.max(0, Number(row.verifiedPaidPostImport ?? 0));
    const derivedOpeningDue =
      row.openingDueAmount !== undefined && row.openingDueAmount !== null && Number.isFinite(row.openingDueAmount)
        ? Math.max(0, row.openingDueAmount)
        : row.agreedFee !== null && row.openingPaidAmount !== null
          ? Math.max(0, roundMoney(row.agreedFee - row.openingPaidAmount))
          : Math.max(0, roundMoney(row.currentDue + postPaid));

    const effectiveRecovered = Math.min(derivedOpeningDue, roundMoney(postPaid));
    originalOpeningDues += derivedOpeningDue;
    recoveredAmount += effectiveRecovered;

    if (row.currentDue > 0) {
      pendingCount += 1;
      remainingDueTotal += row.currentDue;
    } else {
      settledCount += 1;
    }
  }

  originalOpeningDues = roundMoney(originalOpeningDues);
  recoveredAmount = roundMoney(recoveredAmount);
  remainingDueTotal = roundMoney(remainingDueTotal);
  confirmedPreviouslyPaidTotal = roundMoney(confirmedPreviouslyPaidTotal);

  let recoveryPct: number | null = null;
  let recoveryMode: OpeningBalancesRecoveryMetrics["recoveryMode"] = "no_opening_dues";

  if (originalOpeningDues === 0) {
    recoveryPct = null;
    recoveryMode = unconfirmedCount > 0 ? "unconfirmed_only" : "no_opening_dues";
  } else if (remainingDueTotal <= 0) {
    recoveryPct = 100;
    recoveryMode = unconfirmedCount > 0 ? "in_progress" : "completed";
  } else {
    recoveryPct = Math.min(
      99,
      Math.max(0, Math.round((recoveredAmount / originalOpeningDues) * 100))
    );
    recoveryMode = "in_progress";
  }

  return {
    totalContracts: rows.length,
    settledCount,
    pendingCount,
    unconfirmedCount,
    confirmedPreviouslyPaidTotal,
    originalOpeningDues,
    recoveredAmount,
    remainingDueTotal,
    recoveryMode,
    recoveryPct,
  };
}

export interface MigratedBalancesSummary {
  rowCount: number;
  historicalPaidTotal: number;
  openingDueTotal: number;
  remainingDueTotal: number;
  unpaidCount: number;
  unconfirmedCount: number;
}

export function isAuthoritativeImportedContract(input: {
  isImported?: boolean | null;
}): boolean {
  return input.isImported === true;
}

/**
 * Checks whether an imported membership carries any recorded opening financial figure.
 */
export function hasMigratedBalanceEvidence(input: {
  isImported?: boolean | null;
  agreedFee?: number | string | null;
  openingPaidAmount?: number | string | null;
  openingDueAmount?: number | string | null;
}): boolean {
  if (!input.isImported) return false;
  const agreed = Number(input.agreedFee ?? 0);
  const paid = Number(input.openingPaidAmount ?? 0);
  const due = Number(input.openingDueAmount ?? 0);
  return (
    (Number.isFinite(agreed) && agreed > 0) ||
    (Number.isFinite(paid) && paid > 0) ||
    (Number.isFinite(due) && due > 0)
  );
}

/**
 * Summarizes migrated historical balances strictly separately from live `public.payments` totals.
 */
export function summarizeMigratedBalances(
  rows: readonly MigratedBalanceRow[]
): MigratedBalancesSummary {
  const metrics = computeOpeningBalancesRecoveryMetrics(rows);

  return {
    rowCount: metrics.totalContracts,
    historicalPaidTotal: metrics.confirmedPreviouslyPaidTotal,
    openingDueTotal: metrics.originalOpeningDues,
    remainingDueTotal: metrics.remainingDueTotal,
    unpaidCount: metrics.pendingCount,
    unconfirmedCount: metrics.unconfirmedCount,
  };
}

export interface OpeningBalancePaymentLike {
  membership_id?: string | null;
  amount?: number | string | null;
  payment_status?: string | null;
}

export interface OpeningBalanceMembershipLike {
  id: string;
  member_id: string;
  status?: string | null;
  is_imported?: boolean | null;
  agreed_fee?: number | string | null;
  opening_paid_amount?: number | string | null;
  opening_due_amount?: number | string | null;
  notes?: string | null;
  created_at?: string | null;
  planPrice?: number | string | null;
}

/**
 * Shared verified-payment accumulator used identically by Payments and Reports.
 * Counts only `paid` / `partial` live payments linked to a membership.
 */
export function buildVerifiedPaidByMembership(
  payments: readonly OpeningBalancePaymentLike[]
): Map<string, number> {
  const map = new Map<string, number>();
  for (const p of payments) {
    if (
      p.membership_id &&
      (p.payment_status === "paid" || p.payment_status === "partial")
    ) {
      map.set(
        p.membership_id,
        (map.get(p.membership_id) || 0) + Number(p.amount || 0)
      );
    }
  }
  return map;
}

/**
 * Shared Opening Balances summary calculator used by Reports so it always matches
 * Payments (`hasMigratedBalanceEvidence` + `computeMembershipFinancials` +
 * `summarizeMigratedBalances`) with zero formula drift.
 */
export function summarizeOpeningBalancesFromMemberships(params: {
  memberships: readonly OpeningBalanceMembershipLike[];
  payments: readonly OpeningBalancePaymentLike[];
  memberImportedAtById?: ReadonlyMap<string, string | null>;
}): MigratedBalancesSummary {
  const verifiedPaidByMembership = buildVerifiedPaidByMembership(params.payments);
  const rows: MigratedBalanceRow[] = [];

  for (const ms of params.memberships) {
    if (ms.status === "cancelled") continue;
    if (!isAuthoritativeImportedContract({ isImported: ms.is_imported })) {
      continue;
    }

    const verifiedPaid = verifiedPaidByMembership.get(ms.id) || 0;
    const financials = computeMembershipFinancials({
      isMigrated: ms.is_imported ?? undefined,
      agreedFee: ms.agreed_fee,
      openingPaidAmount: ms.opening_paid_amount,
      openingDueAmount: ms.opening_due_amount,
      planPrice: ms.planPrice ?? null,
      verifiedPaymentsTotal: verifiedPaid,
      memberImportedAt: params.memberImportedAtById?.get(ms.member_id) ?? null,
      membershipCreatedAt: ms.created_at ?? null,
      membershipNotes: ms.notes ?? null,
    });

    rows.push({
      membershipId: ms.id,
      memberId: ms.member_id,
      memberName: "",
      memberPhone: "",
      branchId: "",
      branchName: "",
      planName: "",
      startDate: "",
      endDate: "",
      status: ms.status || "active",
      agreedFee: financials.effectiveAgreedFee,
      openingPaidAmount: financials.openingPaidAmount,
      openingDueAmount: financials.openingDueAmount,
      verifiedPaidPostImport: verifiedPaid,
      currentDue: financials.currentDue,
      isBalanceKnown: financials.isBalanceKnown,
    });
  }

  return summarizeMigratedBalances(rows);
}
