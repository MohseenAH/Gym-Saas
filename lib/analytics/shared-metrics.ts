import {
  classifyMembershipLifecycle,
  roundMoney,
} from "@/lib/utils/membership-dues";
import { filterCountableExpenses } from "@/lib/expenses/expense-analytics";

export interface AnalyticsPaymentInput {
  id: string;
  amount: number | string;
  paymentMethod?: string | null;
  paymentStatus: string;
  paymentDate: string;
  membershipId?: string | null;
  branchId?: string | null;
}

export interface AnalyticsExpenseInput {
  id: string;
  amount: number | string;
  expenseDate: string;
  category?: string | null;
  paymentMethod?: string | null;
  branchId?: string | null;
  status?: string | null;
}

export interface AnalyticsMemberInput {
  id: string;
  status?: string | null;
  branchId?: string | null;
  createdDateIST?: string | null;
  joiningDateIST?: string | null;
  isMigrated?: boolean;
}

export interface AnalyticsMembershipInput {
  id: string;
  memberId: string;
  planId?: string | null;
  planName?: string | null;
  planPrice?: number | string | null;
  startDate: string;
  endDate: string;
  status: string;
  branchId?: string | null;
}

export function deduplicateById<T extends { id: string }>(
  rows: ReadonlyArray<T>
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    if (!row?.id || seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }
  return out;
}

/**
 * Shared cash-collection sum for Dashboard & Reports:
 * - Deduplicates transactions by unique `id`
 * - Adds confirmed collections (`paid`, `partial`)
 * - Subtracts explicit `refunded` records cleanly (`>= 0` floor)
 * - Excludes `pending` and `rejected` records
 */
export function sumNetConfirmedCollections(
  payments: ReadonlyArray<Pick<AnalyticsPaymentInput, "id" | "amount" | "paymentStatus">>
): number {
  let total = 0;
  for (const p of deduplicateById(payments)) {
    const amt = Number(p.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const status = (p.paymentStatus || "").toLowerCase();
    if (status === "paid" || status === "partial") {
      total += amt;
    } else if (status === "refunded") {
      total -= amt;
    }
  }
  return roundMoney(Math.max(0, total));
}

/**
 * Verified payments toward membership dues (`paid` / `partial` only; deduplicated).
 * Matches Batch 04 `computeMembershipFinancials` contract without treating refunds as credits.
 */
export function sumVerifiedPaymentsForDues(
  payments: ReadonlyArray<Pick<AnalyticsPaymentInput, "id" | "amount" | "paymentStatus" | "membershipId">>
): { totalPaid: number; paidByMembership: Map<string, number> } {
  let totalPaid = 0;
  const paidByMembership = new Map<string, number>();

  for (const p of deduplicateById(payments)) {
    const amt = Number(p.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const status = (p.paymentStatus || "").toLowerCase();
    if (status !== "paid" && status !== "partial") continue;
    totalPaid += amt;
    if (p.membershipId) {
      paidByMembership.set(
        p.membershipId,
        roundMoney((paidByMembership.get(p.membershipId) || 0) + amt)
      );
    }
  }

  return {
    totalPaid: roundMoney(totalPaid),
    paidByMembership,
  };
}

export interface PeriodFinancialSummary<
  TPay extends AnalyticsPaymentInput = AnalyticsPaymentInput,
  TExp extends AnalyticsExpenseInput = AnalyticsExpenseInput,
> {
  periodPayments: TPay[];
  countableExpenses: TExp[];
  totalCollections: number;
  totalExpenses: number;
  netCashFlow: number;
  cashFlowMarginPct: number | null;
  pendingCount: number;
  pendingAmount: number;
  refundedAmount: number;
}

/**
 * Computes consistent cash-basis revenue, countable expenses, and net cash flow
 * for any `[startDate, endDate]` IST calendar range.
 */
export function summarizePeriodFinancials<
  TPay extends AnalyticsPaymentInput,
  TExp extends AnalyticsExpenseInput,
>(
  payments: ReadonlyArray<TPay>,
  expenses: ReadonlyArray<TExp>,
  startDate: string,
  endDate: string
): PeriodFinancialSummary<TPay, TExp> {
  const periodPayments = deduplicateById(payments).filter(
    (p) => p.paymentDate >= startDate && p.paymentDate <= endDate
  );

  const rangeExpenses = expenses.filter(
    (e) => e.expenseDate >= startDate && e.expenseDate <= endDate
  );
  const countableExpenses = filterCountableExpenses(
    rangeExpenses.map((e) => ({
      ...e,
      amount: Number(e.amount),
    }))
  ) as unknown as TExp[];

  let pendingCount = 0;
  let pendingAmount = 0;
  let refundedAmount = 0;

  for (const p of periodPayments) {
    const amt = Number(p.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const status = (p.paymentStatus || "").toLowerCase();
    if (status === "pending") {
      pendingCount += 1;
      pendingAmount += amt;
    } else if (status === "refunded") {
      refundedAmount += amt;
    }
  }

  const totalCollections = sumNetConfirmedCollections(periodPayments);
  const totalExpenses = roundMoney(
    countableExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0)
  );
  const netCashFlow = roundMoney(totalCollections - totalExpenses);
  const cashFlowMarginPct =
    totalCollections > 0 ? (netCashFlow / totalCollections) * 100 : null;

  return {
    periodPayments,
    countableExpenses,
    totalCollections,
    totalExpenses,
    netCashFlow,
    cashFlowMarginPct,
    pendingCount,
    pendingAmount: roundMoney(pendingAmount),
    refundedAmount: roundMoney(refundedAmount),
  };
}

export interface OperationalSnapshotSummary {
  totalMembers: number;
  activeMembersCount: number;
  inactiveMembersCount: number;
  healthyActiveMembers: number;
  expiringSoonMembers: number;
  validActivePlanMembers: number;
  withoutValidPlanMembers: number;
  upcomingOnlyMembers: number;
  expiredOnlyMembers: number;
  cancelledOrFrozenOnlyMembers: number;
  unassignedMembers: number;
  trialMembers: number;
  activeContractsCount: number;
  popularPlans: Array<{ planName: string; count: number }>;
}

/**
 * Counts every member cleanly at most once even with multiple/overlapping historical contracts,
 * aligning Member directory, Memberships, Dashboard, Follow-ups, and Reports.
 */
export function summarizeOperationalSnapshot(params: {
  members: ReadonlyArray<AnalyticsMemberInput>;
  memberships: ReadonlyArray<AnalyticsMembershipInput>;
  todayIST: string;
}): OperationalSnapshotSummary {
  const uniqueMembers = deduplicateById(params.members);
  const uniqueMemberships = deduplicateById(params.memberships);

  const memberIds = new Set(uniqueMembers.map((m) => m.id));
  const bestActiveByMember = new Map<
    string,
    {
      endDate: string;
      isExpiringSoon: boolean;
      planName: string;
      isTrial: boolean;
    }
  >();
  const hasAnyContract = new Set<string>();
  const hasUpcomingContract = new Set<string>();
  const hasExpiredContract = new Set<string>();
  const hasTrialContract = new Set<string>();
  const activePlanMembers = new Map<string, Set<string>>();

  let activeContractsCount = 0;

  for (const ms of uniqueMemberships) {
    if (!ms.memberId) continue;
    hasAnyContract.add(ms.memberId);

    const lifecycle = classifyMembershipLifecycle({
      status: ms.status,
      startDate: ms.startDate,
      endDate: ms.endDate,
      todayIST: params.todayIST,
    });

    const planLabel = (ms.planName || "").trim() || "Standard Plan";
    const planPriceNum =
      ms.planPrice !== null && ms.planPrice !== undefined
        ? Number(ms.planPrice)
        : null;
    const isTrial =
      planPriceNum === 0 || planLabel.toLowerCase().includes("trial");

    if (lifecycle.isActiveNow) {
      activeContractsCount += 1;
      if (isTrial) {
        hasTrialContract.add(ms.memberId);
      }

      if (memberIds.has(ms.memberId)) {
        let set = activePlanMembers.get(planLabel);
        if (!set) {
          set = new Set<string>();
          activePlanMembers.set(planLabel, set);
        }
        set.add(ms.memberId);
      }

      const prev = bestActiveByMember.get(ms.memberId);
      if (!prev || ms.endDate > prev.endDate) {
        bestActiveByMember.set(ms.memberId, {
          endDate: ms.endDate,
          isExpiringSoon: lifecycle.isExpiringSoon,
          planName: planLabel,
          isTrial,
        });
      }
    } else if (lifecycle.isUpcoming) {
      hasUpcomingContract.add(ms.memberId);
      if (isTrial) {
        hasTrialContract.add(ms.memberId);
      }
    } else if (lifecycle.isExpired) {
      hasExpiredContract.add(ms.memberId);
    }
  }

  let activeMembersCount = 0;
  let healthyActiveMembers = 0;
  let expiringSoonMembers = 0;
  let withoutValidPlanMembers = 0;
  let upcomingOnlyMembers = 0;
  let expiredOnlyMembers = 0;
  let cancelledOrFrozenOnlyMembers = 0;
  let unassignedMembers = 0;
  let trialMembers = 0;

  for (const member of uniqueMembers) {
    if ((member.status || "inactive") === "active") {
      activeMembersCount += 1;
    }
    if (hasTrialContract.has(member.id)) {
      trialMembers += 1;
    }

    const activeContract = bestActiveByMember.get(member.id);
    if (activeContract) {
      if (activeContract.isExpiringSoon) {
        expiringSoonMembers += 1;
      } else {
        healthyActiveMembers += 1;
      }
    } else {
      withoutValidPlanMembers += 1;
      if (!hasAnyContract.has(member.id)) {
        unassignedMembers += 1;
      } else if (hasUpcomingContract.has(member.id)) {
        upcomingOnlyMembers += 1;
      } else if (hasExpiredContract.has(member.id)) {
        expiredOnlyMembers += 1;
      } else {
        cancelledOrFrozenOnlyMembers += 1;
      }
    }
  }

  const popularPlans = Array.from(activePlanMembers.entries())
    .map(([planName, memberSet]) => ({ planName, count: memberSet.size }))
    .sort((a, b) => b.count - a.count || a.planName.localeCompare(b.planName));

  const totalMembers = uniqueMembers.length;

  return {
    totalMembers,
    activeMembersCount,
    inactiveMembersCount: totalMembers - activeMembersCount,
    healthyActiveMembers,
    expiringSoonMembers,
    validActivePlanMembers: healthyActiveMembers + expiringSoonMembers,
    withoutValidPlanMembers,
    upcomingOnlyMembers,
    expiredOnlyMembers,
    cancelledOrFrozenOnlyMembers,
    unassignedMembers,
    trialMembers,
    activeContractsCount,
    popularPlans,
  };
}

/**
 * Filters new member registrations within [startDate, endDate] IST without inventing
 * joining dates for migrated members whose `joining_date` is NULL.
 */
export function countNewMembersInPeriod(
  members: ReadonlyArray<AnalyticsMemberInput>,
  startDate: string,
  endDate: string
): number {
  let count = 0;
  for (const m of deduplicateById(members)) {
    const effectiveJoinDate =
      m.joiningDateIST !== undefined && m.joiningDateIST !== null
        ? m.joiningDateIST
        : m.isMigrated
          ? ""
          : m.createdDateIST || "";
    if (
      effectiveJoinDate &&
      effectiveJoinDate >= startDate &&
      effectiveJoinDate <= endDate
    ) {
      count += 1;
    }
  }
  return count;
}
