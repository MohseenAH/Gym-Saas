import { roundMoney } from "@/lib/utils/membership-dues";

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
  currentDue: number | null;
  isBalanceKnown: boolean;
}

export interface MigratedBalancesSummary {
  rowCount: number;
  historicalPaidTotal: number;
  remainingDueTotal: number;
  unpaidCount: number;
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
  let historicalPaidTotal = 0;
  let remainingDueTotal = 0;
  let unpaidCount = 0;

  for (const row of rows) {
    if (row.openingPaidAmount !== null && row.openingPaidAmount > 0) {
      historicalPaidTotal += row.openingPaidAmount;
    }
    if (row.isBalanceKnown && row.currentDue !== null && row.currentDue > 0) {
      remainingDueTotal += row.currentDue;
      unpaidCount += 1;
    }
  }

  return {
    rowCount: rows.length,
    historicalPaidTotal: roundMoney(historicalPaidTotal),
    remainingDueTotal: roundMoney(remainingDueTotal),
    unpaidCount,
  };
}
