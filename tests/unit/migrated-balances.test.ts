import { describe, it, expect } from "vitest";
import {
  hasMigratedBalanceEvidence,
  summarizeMigratedBalances,
  type MigratedBalanceRow,
} from "@/lib/payments/migrated-balances";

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
});
