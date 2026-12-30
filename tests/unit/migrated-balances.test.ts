import { describe, it, expect } from "vitest";
import {
  buildVerifiedPaidByMembership,
  computeOpeningBalancesRecoveryMetrics,
  deriveOpeningBalancesLifecycleState,
  hasMigratedBalanceEvidence,
  isAuthoritativeImportedContract,
  summarizeMigratedBalances,
  summarizeOpeningBalancesFromMemberships,
  type MigratedBalanceRow,
} from "@/lib/payments/migrated-balances";
import { computeMembershipFinancials } from "@/lib/utils/membership-dues";

describe("Migrated balances separation & summary", () => {
  it("detects imported balance evidence strictly on is_imported contracts", () => {
    expect(
      hasMigratedBalanceEvidence({ isImported: false, agreedFee: 2000, openingPaidAmount: 1000 })
    ).toBe(false);
    expect(
      hasMigratedBalanceEvidence({ isImported: true, agreedFee: null, openingPaidAmount: null, openingDueAmount: null })
    ).toBe(false);
    expect(
      hasMigratedBalanceEvidence({ isImported: true, openingPaidAmount: 1500 })
    ).toBe(true);
    expect(
      hasMigratedBalanceEvidence({ isImported: true, openingDueAmount: 500 })
    ).toBe(true);
  });

  it("summarizes historical paid & remaining dues without affecting live payment totals", () => {
    const migratedRows: MigratedBalanceRow[] = [
      {
        membershipId: "ms-1",
        memberId: "m-1",
        memberName: "Rahul Sharma",
        memberPhone: "9876543210",
        branchId: "b-1",
        branchName: "Main",
        planName: "3 Months Plan",
        startDate: "2026-11-01",
        endDate: "2027-01-30",
        status: "active",
        agreedFee: 2500,
        openingPaidAmount: 1500,
        currentDue: 1000,
        isBalanceKnown: true,
      },
      {
        membershipId: "ms-2",
        memberId: "m-2",
        memberName: "Priya Patel",
        memberPhone: "9876543211",
        branchId: "b-1",
        branchName: "Main",
        planName: "1 Month Plan",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        status: "active",
        agreedFee: 1000,
        openingPaidAmount: 1000,
        currentDue: 0,
        isBalanceKnown: true,
      },
    ];

    const livePayments = [{ amount: 500, paymentStatus: "paid" }];
    const liveTotalCollected = livePayments.reduce((s, p) => s + p.amount, 0);

    const summary = summarizeMigratedBalances(migratedRows);
    expect(summary.rowCount).toBe(2);
    expect(summary.historicalPaidTotal).toBe(2500);
    expect(summary.remainingDueTotal).toBe(1000);
    expect(summary.unpaidCount).toBe(1);
    // Live cash collected remains strictly isolated from imported opening paid
    expect(liveTotalCollected).toBe(500);
  });

  it("handles subsequent live payments (single, multiple, partial, settled, overpayment clamped at 0) identically for Payments and Reports", () => {
    const memberships = [
      {
        id: "ms-partial",
        member_id: "m-1",
        status: "active",
        is_imported: true,
        agreed_fee: 3000,
        opening_paid_amount: 1000,
        opening_due_amount: 2000,
      },
      {
        id: "ms-settled",
        member_id: "m-2",
        status: "active",
        is_imported: true,
        agreed_fee: 2500,
        opening_paid_amount: 1000,
        opening_due_amount: 1500,
      },
      {
        id: "ms-overpaid",
        member_id: "m-3",
        status: "active",
        is_imported: true,
        agreed_fee: 2000,
        opening_paid_amount: 1500,
        opening_due_amount: 500,
      },
      {
        id: "ms-cancelled",
        member_id: "m-4",
        status: "cancelled",
        is_imported: true,
        agreed_fee: 1000,
        opening_paid_amount: 500,
        opening_due_amount: 500,
      },
    ];

    const livePayments = [
      // Partial payment on ms-partial (2000 -> 1200 remaining)
      { membership_id: "ms-partial", amount: 800, payment_status: "paid" },
      // Multiple payments settling ms-settled (1500 -> 0 remaining)
      { membership_id: "ms-settled", amount: 1000, payment_status: "partial" },
      { membership_id: "ms-settled", amount: 500, payment_status: "paid" },
      // Overpayment on ms-overpaid (500 -> clamped at 0, NEVER negative)
      { membership_id: "ms-overpaid", amount: 900, payment_status: "paid" },
      // Unverified payment must NOT reduce balance
      { membership_id: "ms-partial", amount: 500, payment_status: "pending" },
    ];

    // Reports shared helper
    const reportsSummary = summarizeOpeningBalancesFromMemberships({
      memberships,
      payments: livePayments,
    });

    // Payments path using the exact same verified map + computeMembershipFinancials + summarizeMigratedBalances
    const verifiedMap = buildVerifiedPaidByMembership(livePayments);
    const paymentsRows: MigratedBalanceRow[] = memberships
      .filter((ms) => ms.status !== "cancelled" && hasMigratedBalanceEvidence({
        isImported: ms.is_imported,
        agreedFee: ms.agreed_fee,
        openingPaidAmount: ms.opening_paid_amount,
        openingDueAmount: ms.opening_due_amount,
      }))
      .map((ms) => {
        const fin = computeMembershipFinancials({
          isMigrated: ms.is_imported,
          agreedFee: ms.agreed_fee,
          openingPaidAmount: ms.opening_paid_amount,
          openingDueAmount: ms.opening_due_amount,
          verifiedPaymentsTotal: verifiedMap.get(ms.id) || 0,
        });
        return {
          membershipId: ms.id,
          memberId: ms.member_id,
          memberName: "",
          memberPhone: "",
          branchId: "",
          branchName: "",
          planName: "",
          startDate: "",
          endDate: "",
          status: ms.status,
          agreedFee: fin.effectiveAgreedFee,
          openingPaidAmount: fin.openingPaidAmount,
          currentDue: fin.currentDue,
          isBalanceKnown: fin.isBalanceKnown,
        };
      });
    const paymentsSummary = summarizeMigratedBalances(paymentsRows);

    // Exact parity between Payments and Reports
    expect(reportsSummary).toEqual(paymentsSummary);
    expect(reportsSummary.rowCount).toBe(3); // cancelled excluded
    // Previously Collected = historical opening_paid_amount only (1000 + 1000 + 1500 = 3500)
    expect(reportsSummary.historicalPaidTotal).toBe(3500);
    // Still Pending = 1200 + 0 + 0 (clamped) = 1200
    expect(reportsSummary.remainingDueTotal).toBe(1200);
    expect(reportsSummary.unpaidCount).toBe(1);
    expect(reportsSummary.unconfirmedCount).toBe(0);

    // Live confirmed collections count each live payment exactly once, zero opening balances
    const liveCollected = livePayments
      .filter((p) => p.payment_status === "paid" || p.payment_status === "partial")
      .reduce((s, p) => s + p.amount, 0);
    expect(liveCollected).toBe(3200);
  });

  it("identifies authoritative imported contracts strictly by is_imported and excludes unknown rows from confirmed dues totals", () => {
    expect(isAuthoritativeImportedContract({ isImported: true })).toBe(true);
    expect(isAuthoritativeImportedContract({ isImported: false })).toBe(false);
    expect(isAuthoritativeImportedContract({ isImported: null })).toBe(false);
    expect(isAuthoritativeImportedContract({})).toBe(false);

    const summary = summarizeMigratedBalances([
      {
        membershipId: "ms-blank-imported",
        memberId: "m-1",
        memberName: "Asha",
        memberPhone: "9876543210",
        branchId: "b-1",
        branchName: "Main",
        planName: "Monthly",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        status: "active",
        agreedFee: null,
        openingPaidAmount: null,
        currentDue: null,
        isBalanceKnown: false,
      },
      {
        membershipId: "ms-known-due",
        memberId: "m-2",
        memberName: "Vikram",
        memberPhone: "9876543211",
        branchId: "b-1",
        branchName: "Main",
        planName: "Monthly",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        status: "active",
        agreedFee: 1500,
        openingPaidAmount: 500,
        currentDue: 1000,
        isBalanceKnown: true,
      },
    ]);

    expect(summary.rowCount).toBe(2);
    expect(summary.historicalPaidTotal).toBe(500);
    expect(summary.remainingDueTotal).toBe(1000);
    expect(summary.unpaidCount).toBe(1);
  });

  it("QM-04: derives all 5 Opening Balances lifecycle states fail-closed", () => {
    expect(
      deriveOpeningBalancesLifecycleState({
        hasAuthorizedImportedContracts: false,
        branchImportedCount: 0,
        isComplete: false,
        remainingDueTotal: 0,
        unconfirmedCount: 0,
        isBranchScoped: false,
      })
    ).toBe("unavailable");

    expect(
      deriveOpeningBalancesLifecycleState({
        hasAuthorizedImportedContracts: false,
        branchImportedCount: 0,
        isComplete: true,
        remainingDueTotal: 0,
        unconfirmedCount: 0,
        isBranchScoped: false,
      })
    ).toBe("hidden");

    expect(
      deriveOpeningBalancesLifecycleState({
        hasAuthorizedImportedContracts: true,
        branchImportedCount: 0,
        isComplete: true,
        remainingDueTotal: 0,
        unconfirmedCount: 0,
        isBranchScoped: true,
      })
    ).toBe("empty_branch");

    expect(
      deriveOpeningBalancesLifecycleState({
        hasAuthorizedImportedContracts: true,
        branchImportedCount: 7,
        isComplete: true,
        remainingDueTotal: 0,
        unconfirmedCount: 1,
        isBranchScoped: false,
      })
    ).toBe("in_progress");

    expect(
      deriveOpeningBalancesLifecycleState({
        hasAuthorizedImportedContracts: true,
        branchImportedCount: 7,
        isComplete: true,
        remainingDueTotal: 0,
        unconfirmedCount: 0,
        isBranchScoped: false,
      })
    ).toBe("completed");
  });

  it("QM-04: verifies QM-01 8-member case study (7 imported contracts), 99% cap, zero-dues safety, and transitions", () => {
    const baseRow = (id: string, overrides: Partial<MigratedBalanceRow>): MigratedBalanceRow => ({
      membershipId: id,
      memberId: `m-${id}`,
      memberName: id,
      memberPhone: "9800000000",
      branchId: "b-1",
      branchName: "Main",
      planName: "Monthly",
      startDate: "2026-12-04",
      endDate: "2027-01-02",
      status: "active",
      agreedFee: 3000,
      openingPaidAmount: 3000,
      openingDueAmount: 0,
      verifiedPaidPostImport: 0,
      currentDue: 0,
      isBalanceKnown: true,
      ...overrides,
    });

    // 7 imported contracts (Case 7 unassigned has zero contracts and is excluded)
    const caseRows: MigratedBalanceRow[] = [
      baseRow("c1", { openingPaidAmount: 3000, openingDueAmount: 0, currentDue: 0 }),
      baseRow("c2", { openingPaidAmount: 1500, openingDueAmount: 1500, currentDue: 1500 }),
      baseRow("c3", { openingPaidAmount: 3000, openingDueAmount: 0, currentDue: 0 }),
      baseRow("c4", { openingPaidAmount: 2500, openingDueAmount: 500, currentDue: 500 }),
      baseRow("c5", { openingPaidAmount: 3000, openingDueAmount: 0, currentDue: 0 }),
      baseRow("c6", { openingPaidAmount: 2200, openingDueAmount: 800, currentDue: 800 }),
      baseRow("c8", { agreedFee: null, openingPaidAmount: null, openingDueAmount: null, currentDue: null, isBalanceKnown: false }),
    ];

    const initial = computeOpeningBalancesRecoveryMetrics(caseRows);
    expect(initial.totalContracts).toBe(7);
    expect(initial.settledCount).toBe(3);
    expect(initial.pendingCount).toBe(3);
    expect(initial.unconfirmedCount).toBe(1);
    expect(initial.confirmedPreviouslyPaidTotal).toBe(15200);
    expect(initial.originalOpeningDues).toBe(2800);
    expect(initial.recoveredAmount).toBe(0);
    expect(initial.remainingDueTotal).toBe(2800);
    expect(initial.recoveryPct).toBe(0);
    expect(initial.recoveryMode).toBe("in_progress");

    // Partial ₹500 collection on c2
    const partial = computeOpeningBalancesRecoveryMetrics(
      caseRows.map((r) => (r.membershipId === "c2" ? { ...r, verifiedPaidPostImport: 500, currentDue: 1000 } : r))
    );
    expect(partial.recoveredAmount).toBe(500);
    expect(partial.remainingDueTotal).toBe(2300);
    expect(partial.recoveryMode).toBe("in_progress");

    // Final confirmed settlement while c8 remains unconfirmed -> STILL in_progress!
    const settledWithUnknown = computeOpeningBalancesRecoveryMetrics(
      caseRows.map((r) =>
        r.isBalanceKnown ? { ...r, verifiedPaidPostImport: r.openingDueAmount ?? 0, currentDue: 0 } : r
      )
    );
    expect(settledWithUnknown.remainingDueTotal).toBe(0);
    expect(settledWithUnknown.recoveryPct).toBe(100);
    expect(settledWithUnknown.recoveryMode).toBe("in_progress");

    // 99% cap: ₹49,900 / ₹50,000 (₹100 remaining) MUST display 99%, NEVER 100%
    const almostDone = computeOpeningBalancesRecoveryMetrics([
      baseRow("big", {
        agreedFee: 50000,
        openingPaidAmount: 0,
        openingDueAmount: 50000,
        verifiedPaidPostImport: 49900,
        currentDue: 100,
      }),
    ]);
    expect(almostDone.recoveryPct).toBe(99);
    expect(almostDone.recoveryMode).toBe("in_progress");

    // Zero original dues: recoveryPct = null (no division by zero)
    const zeroDues = computeOpeningBalancesRecoveryMetrics([
      baseRow("z1", { openingPaidAmount: 3000, openingDueAmount: 0, currentDue: 0 }),
    ]);
    expect(zeroDues.recoveryPct).toBeNull();
    expect(zeroDues.recoveryMode).toBe("no_opening_dues");

    // Zero confirmed dues + unconfirmed contract -> unconfirmed_only, recoveryPct = null
    const unconfirmedOnly = computeOpeningBalancesRecoveryMetrics([
      baseRow("u1", { agreedFee: null, openingPaidAmount: null, openingDueAmount: null, currentDue: null, isBalanceKnown: false }),
    ]);
    expect(unconfirmedOnly.recoveryPct).toBeNull();
    expect(unconfirmedOnly.recoveryMode).toBe("unconfirmed_only");
  });

  it("QM-05: matches QM-04 on 8-member case study and preserves partial & all-null imported histories", () => {
    const importedMemberships = [
      { id: "c1", member_id: "m1", status: "active", is_imported: true, agreed_fee: 3000, opening_paid_amount: 3000, opening_due_amount: 0 },
      { id: "c2", member_id: "m2", status: "active", is_imported: true, agreed_fee: 3000, opening_paid_amount: 1500, opening_due_amount: 1500 },
      { id: "c3", member_id: "m3", status: "active", is_imported: true, agreed_fee: 3000, opening_paid_amount: 3000, opening_due_amount: 0 },
      { id: "c4", member_id: "m4", status: "active", is_imported: true, agreed_fee: 3000, opening_paid_amount: 2500, opening_due_amount: 500 },
      { id: "c5", member_id: "m5", status: "expired", is_imported: true, agreed_fee: 3000, opening_paid_amount: 3000, opening_due_amount: 0 },
      { id: "c6", member_id: "m6", status: "expired", is_imported: true, agreed_fee: 3000, opening_paid_amount: 2200, opening_due_amount: 800 },
      { id: "c8", member_id: "m8", status: "active", is_imported: true, agreed_fee: null, opening_paid_amount: null, opening_due_amount: null },
      // Non-imported contract must be ignored
      { id: "live-1", member_id: "m9", status: "active", is_imported: false, agreed_fee: 5000, opening_paid_amount: null, opening_due_amount: null },
    ];

    const initial = summarizeOpeningBalancesFromMemberships({
      memberships: importedMemberships,
      payments: [],
    });
    expect(initial).toEqual({
      rowCount: 7,
      historicalPaidTotal: 15200,
      openingDueTotal: 2800,
      remainingDueTotal: 2800,
      unpaidCount: 3,
      unconfirmedCount: 1,
    });

    // After ₹2,800 verified post-import payments settle confirmed dues, unconfirmedCount MUST stay 1
    const settled = summarizeOpeningBalancesFromMemberships({
      memberships: importedMemberships,
      payments: [
        { membership_id: "c2", amount: 1500, payment_status: "paid" },
        { membership_id: "c4", amount: 500, payment_status: "partial" },
        { membership_id: "c6", amount: 800, payment_status: "paid" },
      ],
    });
    expect(settled.rowCount).toBe(7);
    expect(settled.openingDueTotal).toBe(2800);
    expect(settled.remainingDueTotal).toBe(0);
    expect(settled.unpaidCount).toBe(0);
    expect(settled.unconfirmedCount).toBe(1);

    // Partially known: Paid ₹1,500 + Due null -> keep ₹1,500 paid, unconfirmedCount = 1, zero fabricated dues
    const paidOnly = summarizeOpeningBalancesFromMemberships({
      memberships: [
        { id: "p1", member_id: "m1", status: "active", is_imported: true, agreed_fee: null, opening_paid_amount: 1500, opening_due_amount: null },
      ],
      payments: [],
    });
    expect(paidOnly).toEqual({
      rowCount: 1,
      historicalPaidTotal: 1500,
      openingDueTotal: 0,
      remainingDueTotal: 0,
      unpaidCount: 0,
      unconfirmedCount: 1,
    });

    // Partially known: Paid null + Due ₹500 -> keep ₹500 due, unconfirmedCount = 0, zero fabricated paid
    const dueOnly = summarizeOpeningBalancesFromMemberships({
      memberships: [
        { id: "d1", member_id: "m1", status: "active", is_imported: true, agreed_fee: null, opening_paid_amount: null, opening_due_amount: 500 },
      ],
      payments: [],
    });
    expect(dueOnly).toEqual({
      rowCount: 1,
      historicalPaidTotal: 0,
      openingDueTotal: 500,
      remainingDueTotal: 500,
      unpaidCount: 1,
      unconfirmedCount: 0,
    });

    // All-null imported contract -> included in rowCount and unconfirmedCount, excluded from ₹ totals
    const allNull = summarizeOpeningBalancesFromMemberships({
      memberships: [
        { id: "n1", member_id: "m1", status: "active", is_imported: true, agreed_fee: null, opening_paid_amount: null, opening_due_amount: null },
      ],
      payments: [],
    });
    expect(allNull).toEqual({
      rowCount: 1,
      historicalPaidTotal: 0,
      openingDueTotal: 0,
      remainingDueTotal: 0,
      unpaidCount: 0,
      unconfirmedCount: 1,
    });

    // New gym / empty branch -> 0
    const empty = summarizeOpeningBalancesFromMemberships({
      memberships: [],
      payments: [],
    });
    expect(empty.rowCount).toBe(0);
    expect(empty.unconfirmedCount).toBe(0);
  });
});
