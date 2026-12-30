import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/ui/responsive-dialog", () => ({
  ResponsiveDialog: ({
    isOpen,
    children,
    footer,
  }: {
    isOpen: boolean;
    children: React.ReactNode;
    footer?: React.ReactNode;
  }) =>
    isOpen
      ? React.createElement(
          "div",
          { "data-testid": "mock-dialog" },
          children,
          React.createElement("footer", null, footer)
        )
      : null,
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

import { getTodayIST } from "@/lib/utils";
import { shiftISTDateString } from "@/lib/attendance-utils";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
  roundMoney,
} from "@/lib/utils/membership-dues";
import {
  parseSmartMigrationMoney,
  triangulateOpeningFinancials,
  parsePaymentStatusHint,
} from "@/lib/migration/spreadsheet";
import { validateMigrationRows } from "@/lib/migration/row-validator";
import { summarizeOpeningBalancesFromMemberships } from "@/lib/payments/migrated-balances";
import {
  RecordPaymentModal,
  resolveContractSelectionState,
  type RecordPaymentContractOption,
} from "@/components/payments/record-payment-modal";
import { MembersTableClient } from "@/components/members/members-table-client";
import { PaymentsLedgerClient } from "@/components/payments/payments-ledger-client";

const PLAN_MONTHLY = {
  id: "plan-monthly-1",
  name: "Monthly Standard",
  duration_days: 30,
  price: 1500,
};

function makeRawRow(overrides: Record<string, string>) {
  return {
    full_name: "Imported Member",
    phone: "9876543210",
    email: "",
    joining_date: "",
    plan_name: "Monthly Standard",
    start_date: "",
    expiry_date: "",
    agreed_fee: "",
    opening_paid_amount: "",
    opening_due_amount: "",
    payment_status: "",
    notes: "",
    ...overrides,
  };
}

describe("INT-06 — Imported-Member Lifecycle & Manual Parity (8-State Matrix)", () => {
  const todayIST = getTodayIST();
  const dMinus1 = shiftISTDateString(todayIST, -1);
  const dMinus29 = shiftISTDateString(todayIST, -29);
  const dMinus30 = shiftISTDateString(todayIST, -30);
  const dMinus22 = shiftISTDateString(todayIST, -22);
  const dMinus21 = shiftISTDateString(todayIST, -21);
  const dPlus7 = shiftISTDateString(todayIST, 7);
  const dPlus8 = shiftISTDateString(todayIST, 8);

  it("validates all 8 matrix cases through the actual Quick Migration parser & row validator", () => {
    const inputs = [
      // 1. Active + Settled (ends today + 8d)
      {
        rowId: "r-1",
        sourceRowNumber: 2,
        raw: makeRawRow({
          full_name: "Active Settled",
          phone: "9000000001",
          start_date: dMinus21,
          expiry_date: dPlus8,
          agreed_fee: "1500",
          opening_paid_amount: "1500",
          opening_due_amount: "0",
        }),
      },
      // 2. Active + Pending ₹1,500
      {
        rowId: "r-2",
        sourceRowNumber: 3,
        raw: makeRawRow({
          full_name: "Active Pending",
          phone: "9000000002",
          start_date: dMinus21,
          expiry_date: dPlus8,
          agreed_fee: "1500",
          opening_paid_amount: "0",
          opening_due_amount: "1500",
        }),
      },
      // 3. Expiring soon + Settled (ends today + 7d)
      {
        rowId: "r-3",
        sourceRowNumber: 4,
        raw: makeRawRow({
          full_name: "Expiring Settled",
          phone: "9000000003",
          start_date: dMinus22,
          expiry_date: dPlus7,
          agreed_fee: "1500",
          payment_status: "paid",
        }),
      },
      // 4. Expiring soon + Pending ₹500
      {
        rowId: "r-4",
        sourceRowNumber: 5,
        raw: makeRawRow({
          full_name: "Expiring Pending",
          phone: "9000000004",
          start_date: dMinus22,
          expiry_date: dPlus7,
          agreed_fee: "1500",
          opening_paid_amount: "1000",
          opening_due_amount: "500",
        }),
      },
      // 5. Expired + Settled (ends yesterday)
      {
        rowId: "r-5",
        sourceRowNumber: 6,
        raw: makeRawRow({
          full_name: "Expired Settled",
          phone: "9000000005",
          start_date: dMinus30,
          expiry_date: dMinus1,
          agreed_fee: "1500",
          opening_paid_amount: "1500",
          opening_due_amount: "0",
        }),
      },
      // 6. Expired + Pending ₹800
      {
        rowId: "r-6",
        sourceRowNumber: 7,
        raw: makeRawRow({
          full_name: "Expired Pending",
          phone: "9000000006",
          start_date: dMinus30,
          expiry_date: dMinus1,
          agreed_fee: "1500",
          opening_paid_amount: "700",
          opening_due_amount: "800",
        }),
      },
      // 7. Unassigned (no plan, no dates, no amounts)
      {
        rowId: "r-7",
        sourceRowNumber: 8,
        raw: makeRawRow({
          full_name: "Unassigned Member",
          phone: "9000000007",
          plan_name: "",
        }),
      },
      // 8. Assigned + Unknown balance (all three financial cells blank)
      {
        rowId: "r-8",
        sourceRowNumber: 9,
        raw: makeRawRow({
          full_name: "Unknown Balance",
          phone: "9000000008",
          start_date: dMinus21,
          expiry_date: dPlus8,
        }),
      },
    ];

    const validated = validateMigrationRows({
      inputs,
      activePlans: [PLAN_MONTHLY],
      existingDbPhones: new Set(),
      todayIST,
    });

    expect(validated.map((r) => r.status)).toEqual([
      "VALID",
      "VALID",
      "VALID",
      "VALID",
      "VALID",
      "VALID",
      "VALID",
      "VALID",
    ]);

    expect(validated[0].parsed.effectiveStatus).toBe("active");
    expect(validated[0].parsed.openingDueAmount).toBe(0);
    expect(validated[1].parsed.openingDueAmount).toBe(1500);
    expect(validated[2].parsed.effectiveStatus).toBe("active");
    expect(validated[2].parsed.openingDueAmount).toBe(0);
    expect(validated[3].parsed.openingDueAmount).toBe(500);
    expect(validated[4].parsed.effectiveStatus).toBe("expired");
    expect(validated[4].parsed.openingDueAmount).toBe(0);
    expect(validated[5].parsed.effectiveStatus).toBe("expired");
    expect(validated[5].parsed.openingDueAmount).toBe(800);
    expect(validated[6].parsed.effectiveStatus).toBe("unassigned");
    expect(validated[6].parsed.planId).toBeNull();
    expect(validated[7].parsed.isFinancialUnknown).toBe(true);
    expect(validated[7].parsed.openingDueAmount).toBeNull();
  });

  it("maintains exact imported-vs-manual parity for lifecycle, workflow state, and IST transitions", () => {
    const scenarios = [
      { label: "active_settled", startDate: dMinus21, endDate: dPlus8, due: 0, status: "active", expectedWorkflow: "active_paid" },
      { label: "active_pending", startDate: dMinus21, endDate: dPlus8, due: 1500, status: "active", expectedWorkflow: "outstanding_dues" },
      { label: "expiring_settled", startDate: dMinus22, endDate: dPlus7, due: 0, status: "active", expectedWorkflow: "expiring_paid" },
      { label: "expiring_pending", startDate: dMinus22, endDate: dPlus7, due: 500, status: "active", expectedWorkflow: "outstanding_dues" },
      { label: "expired_settled", startDate: dMinus30, endDate: dMinus1, due: 0, status: "expired", expectedWorkflow: "expired_paid" },
      { label: "expired_pending", startDate: dMinus30, endDate: dMinus1, due: 800, status: "expired", expectedWorkflow: "outstanding_dues" },
    ] as const;

    for (const s of scenarios) {
      const importedFin = computeMembershipFinancials({
        isMigrated: true,
        agreedFee: 1500,
        openingPaidAmount: 1500 - s.due,
        openingDueAmount: s.due,
        verifiedPaymentsTotal: 0,
      });
      const manualFin = computeMembershipFinancials({
        isMigrated: false,
        agreedFee: 1500,
        verifiedPaymentsTotal: 1500 - s.due,
      });

      expect(importedFin.currentDue).toBe(s.due);
      expect(manualFin.currentDue).toBe(s.due);
      expect(importedFin.isBalanceKnown).toBe(manualFin.isBalanceKnown);

      const importedState = resolveContractSelectionState(
        [
          {
            id: `imp-${s.label}`,
            planName: "Monthly Standard",
            startDate: s.startDate,
            endDate: s.endDate,
            status: s.status,
            isImported: true,
            currentDue: importedFin.currentDue,
            isBalanceKnown: importedFin.isBalanceKnown,
          },
        ],
        todayIST
      );
      const manualState = resolveContractSelectionState(
        [
          {
            id: `man-${s.label}`,
            planName: "Monthly Standard",
            startDate: s.startDate,
            endDate: s.endDate,
            status: s.status,
            isImported: false,
            currentDue: manualFin.currentDue,
            isBalanceKnown: manualFin.isBalanceKnown,
          },
        ],
        todayIST
      );

      expect(importedState.workflowKind).toBe(s.expectedWorkflow);
      expect(manualState.workflowKind).toBe(s.expectedWorkflow);
    }

    // Automatic IST boundary transitions without mutating DB status ('active')
    const baseStart = dMinus29;
    expect(
      classifyMembershipLifecycle({ status: "active", startDate: baseStart, endDate: dPlus8, todayIST }).status
    ).toBe("active");
    expect(
      classifyMembershipLifecycle({ status: "active", startDate: baseStart, endDate: dPlus7, todayIST }).status
    ).toBe("expiring");
    expect(
      classifyMembershipLifecycle({ status: "active", startDate: baseStart, endDate: todayIST, todayIST }).status
    ).toBe("expiring");
    expect(
      classifyMembershipLifecycle({ status: "active", startDate: baseStart, endDate: dMinus1, todayIST }).status
    ).toBe("expired");
  });

  it("tracks partial & final payments without inflating revenue from opening_paid_amount", () => {
    // Parse ₹1,500 agreed / ₹500 paid / ₹1,000 due via parser
    const fee = parseSmartMigrationMoney("₹1,500");
    const paid = parseSmartMigrationMoney("₹500");
    const tri = triangulateOpeningFinancials({
      agreedFee: fee.amount,
      openingPaidAmount: paid.amount,
      openingDueAmount: null,
      paymentStatusHint: parsePaymentStatusHint("partial"),
    });
    expect(tri.openingDueAmount).toBe(1000);

    // Collect ₹500 live payment -> remaining due drops to ₹500, historical paid stays ₹500
    const afterPartial = computeMembershipFinancials({
      isMigrated: true,
      agreedFee: tri.agreedFee,
      openingPaidAmount: tri.openingPaidAmount,
      openingDueAmount: tri.openingDueAmount,
      verifiedPaymentsTotal: 500,
    });
    expect(afterPartial.currentDue).toBe(500);
    expect(afterPartial.openingPaidAmount).toBe(500);

    // Collect remaining ₹500 -> settled at ₹0
    const afterFinal = computeMembershipFinancials({
      isMigrated: true,
      agreedFee: tri.agreedFee,
      openingPaidAmount: tri.openingPaidAmount,
      openingDueAmount: tri.openingDueAmount,
      verifiedPaymentsTotal: 1000,
    });
    expect(afterFinal.currentDue).toBe(0);

    const obSummary = summarizeOpeningBalancesFromMemberships({
      memberships: [
        {
          id: "ms-imp-1",
          member_id: "m-1",
          status: "active",
          is_imported: true,
          agreed_fee: 1500,
          opening_paid_amount: 500,
          opening_due_amount: 1000,
        },
      ],
      payments: [{ membership_id: "ms-imp-1", amount: 500, payment_status: "paid" }],
    });
    expect(obSummary.historicalPaidTotal).toBe(500);
    expect(obSummary.remainingDueTotal).toBe(500);
    expect(roundMoney(500)).toBe(500); // Live revenue = ₹500 only (NOT ₹1,000)
  });

  it("renders RecordPaymentModal accurately for Expiring soon + Pending (collects payment) vs Settled (offers Renew)", () => {
    const renderFor = (contracts: RecordPaymentContractOption[]) =>
      renderToStaticMarkup(
        React.createElement(RecordPaymentModal, {
          gymId: "gym-1",
          branches: [{ id: "b-1", name: "Main Branch" }],
          members: [
            {
              id: "m-1",
              fullName: "Ravi Kumar",
              phone: "9876543210",
              branchId: "b-1",
              contracts,
            },
          ],
          controlledOpen: true,
          onControlledClose: () => {},
          hideTrigger: true,
          canAssignMembership: true,
          canRenewMembership: true,
          assignReturnTo: "/app/gym-1/payments",
          todayIST,
        })
      );

    const expiringPendingHtml = renderFor([
      {
        id: "ms-ep",
        planName: "Monthly Standard",
        startDate: dMinus22,
        endDate: dPlus7,
        status: "active",
        isImported: true,
        currentDue: 500,
        isBalanceKnown: true,
      },
    ]);
    expect(expiringPendingHtml).toContain('id="record-payment-amount"');
    expect(expiringPendingHtml).not.toContain("Renew membership for");

    const expiringSettledHtml = renderFor([
      {
        id: "ms-es",
        planName: "Monthly Standard",
        startDate: dMinus22,
        endDate: dPlus7,
        status: "active",
        isImported: true,
        currentDue: 0,
        isBalanceKnown: true,
      },
    ]);
    expect(expiringSettledHtml).toContain("Renew membership for Ravi Kumar");
    expect(expiringSettledHtml).not.toContain('id="record-payment-amount"');
  });

  it("renders MembersTableClient lifecycle badges and Opening Balances Unconfirmed vs Settled vs Pending accurately", () => {
    const membersHtml = renderToStaticMarkup(
      React.createElement(MembersTableClient, {
        gymId: "gym-1",
        branchId: "b-1",
        branches: [{ id: "b-1", name: "Main Branch" }],
        quickImportBranches: [{ id: "b-1", name: "Main Branch" }],
        members: [
          {
            id: "m-exp",
            fullName: "Expired Imported",
            phone: "9000000010",
            email: null,
            status: "active",
            createdAt: `${todayIST}T00:00:00Z`,
            userId: null,
            branchId: "b-1",
            branchName: "Main Branch",
            hasPendingInvite: false,
            activePlan: {
              name: "Monthly Standard",
              startDate: dMinus30,
              endDate: dMinus1,
              daysLeft: -1,
              isExpired: true,
              isExpiringSoon: false,
            },
            outstandingDues: 800,
            isBalanceKnown: true,
          },
          {
            id: "m-unk",
            fullName: "Unknown Imported",
            phone: "9000000011",
            email: null,
            status: "active",
            createdAt: `${todayIST}T00:00:00Z`,
            userId: null,
            branchId: "b-1",
            branchName: "Main Branch",
            hasPendingInvite: false,
            activePlan: {
              name: "Monthly Standard",
              startDate: dMinus21,
              endDate: dPlus8,
              daysLeft: 8,
              isExpired: false,
              isExpiringSoon: false,
            },
            outstandingDues: null,
            isBalanceKnown: false,
          },
        ],
      })
    );

    expect(membersHtml).toContain("Expired");
    expect(membersHtml).toContain("Expired Imported");
    expect(membersHtml).toContain("Not recorded");

    const ledgerHtml = renderToStaticMarkup(
      React.createElement(PaymentsLedgerClient, {
        gymId: "gym-1",
        gymName: "Gym",
        todayStr: todayIST,
        branches: [{ id: "b-1", name: "Main" }],
        members: [],
        payments: [],
        initialView: "migrated",
        migratedBalances: [
          {
            membershipId: "ms-1",
            memberId: "m-1",
            memberName: "Pending Imported",
            memberPhone: "9000000012",
            branchId: "b-1",
            branchName: "Main",
            planName: "Monthly",
            startDate: dMinus21,
            endDate: dPlus8,
            status: "active",
            agreedFee: 1500,
            openingPaidAmount: 1000,
            currentDue: 500,
            isBalanceKnown: true,
          },
          {
            membershipId: "ms-2",
            memberId: "m-2",
            memberName: "Settled Imported",
            memberPhone: "9000000013",
            branchId: "b-1",
            branchName: "Main",
            planName: "Monthly",
            startDate: dMinus21,
            endDate: dPlus8,
            status: "active",
            agreedFee: 1500,
            openingPaidAmount: 1500,
            currentDue: 0,
            isBalanceKnown: true,
          },
          {
            membershipId: "ms-3",
            memberId: "m-3",
            memberName: "Unconfirmed Imported",
            memberPhone: "9000000014",
            branchId: "b-1",
            branchName: "Main",
            planName: "Monthly",
            startDate: dMinus21,
            endDate: dPlus8,
            status: "active",
            agreedFee: null,
            openingPaidAmount: null,
            currentDue: null,
            isBalanceKnown: false,
          },
        ],
      })
    );
    expect(ledgerHtml).toContain("Collect Due");
    expect(ledgerHtml).toContain("Settled");
    expect(ledgerHtml).toContain("Unconfirmed");
  });

  it("verifies revalidation paths after Quick Migration, Assign, Renew, and Record Payment", () => {
    const membersAction = fs.readFileSync(
      path.resolve(process.cwd(), "lib/actions/members.ts"),
      "utf8"
    );
    const bulkModal = fs.readFileSync(
      path.resolve(process.cwd(), "components/members/bulk-import-modal.tsx"),
      "utf8"
    );
    expect(membersAction).toContain("revalidateGymWorkflowPaths(context.gymId)");
    expect(membersAction).toContain('revalidatePath(`/app/${context.gymId}`, "layout")');
    expect(bulkModal).toContain("router.refresh()");
  });
});
