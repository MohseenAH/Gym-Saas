import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemberProfileClient } from "@/components/members/member-profile-client";
import { PaymentSummaryCard } from "@/components/members/member-profile-overview-cards";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/lib/actions/attendance", () => ({
  staffCheckInAction: vi.fn(),
}));

vi.mock("@/lib/actions/payments", () => ({
  recordPaymentAction: vi.fn(),
}));

vi.mock("@/lib/actions/members", () => ({
  updateMemberAction: vi.fn(),
  renewMembershipAction: vi.fn(),
}));

const BASE_PROPS = {
  gymId: "gym-1",
  gymName: "Iron Foundry Gym",
  gymPhone: "9876543210",
  todayStr: "2026-12-24",
  permissions: {
    canManageMembers: true,
    canRecordPayments: true,
    canRecordAttendance: true,
  },
  member: {
    id: "ab12cd34-5678-90ef-1234-567890abcdef",
    fullName: "Aarav Sharma",
    phone: "+91 98220 11223",
    email: "aarav@example.com",
    branchId: "branch-1",
    branchName: "Kothrud",
    status: "active" as const,
    notes: "Morning batch",
    createdAt: "2026-06-01T00:00:00Z",
    userId: null,
  },
  branches: [
    { id: "branch-1", name: "Kothrud" },
    { id: "branch-2", name: "Baner" },
  ],
  plans: [
    {
      id: "plan-1",
      name: "Quarterly Strength",
      price: 4500,
      durationDays: 90,
      branchId: "branch-1",
    },
  ],
  activeMembership: {
    id: "mem-1",
    planId: "plan-1",
    planName: "Quarterly Strength",
    planPrice: 4500,
    durationDays: 90,
    startDate: "2026-10-01",
    endDate: "2026-12-29",
    status: "active",
    daysLeft: 5,
  },
  memberships: [
    {
      id: "mem-1",
      planId: "plan-1",
      planName: "Quarterly Strength",
      planPrice: 4500,
      durationDays: 90,
      startDate: "2026-10-01",
      endDate: "2026-12-29",
      status: "active",
      notes: null,
      createdAt: "2026-10-01T00:00:00Z",
    },
  ],
  payments: [
    {
      id: "pay-1",
      membershipId: "mem-1",
      amount: 3000,
      paymentMethod: "upi",
      paymentStatus: "partial",
      paymentDate: "2026-10-01",
      notes: null,
      createdAt: "2026-10-01T10:00:00Z",
    },
  ],
  attendance: [
    {
      id: "att-1",
      checkInDate: "2026-12-24",
      checkInTime: "2026-12-24T01:30:00Z",
      checkInMethod: "manual",
      branchName: "Kothrud",
    },
  ],
  totalPaid: 3000,
  outstandingDues: 1500,
  totalWorkouts: 14,
  currentMonthAttendance: 8,
};

describe("MemberProfileClient (Module 1)", () => {
  it("distinguishes missing payment data from zero and unrecorded historical balances", () => {
    const html = renderToStaticMarkup(createElement(MemberProfileClient, {
      ...BASE_PROPS, payments: [], totalPaid: null, isBalanceKnown: false, outstandingDues: 0,
    }));
    expect(html).toContain("Payment summary unavailable");
    expect(html).toContain("Attendance");
    expect(html).not.toMatch(/No dues|Opening balance not recorded|₹0/);
  });

  it("renders solid identity card, 3 tabs, and removes internal IDs, wallpaper, and portal boilerplate", () => {
    const html = renderToStaticMarkup(
      createElement(MemberProfileClient, BASE_PROPS)
    );

    expect(html).toContain("Aarav Sharma");
    expect(html).toContain("+91 98220 11223");
    expect(html).toContain("Expiring Soon");
    expect(html).toContain("Kothrud");
    expect(html).toContain("Edit profile");
    expect(html).toContain("Quarterly Strength");
    expect(html).toContain("5 days until expiry");
    expect(html).toContain("Outstanding balance");
    expect(html).toContain("1,500");

    // Strictly 3 tabs: Overview, Payments, Attendance
    expect(html).toContain("Overview");
    expect(html).toContain("Payments");
    expect(html).toContain("Attendance");
    expect(html).not.toContain("Full Member Activity");

    // Removed wallpaper, visible member code, portal account, DB pending strings
    expect(html).not.toContain("auth-gym-dumbbells.jpg");
    expect(html).not.toContain("#AB12CD34");
    expect(html).not.toContain("Copy Member ID");
    expect(html).not.toContain("Portal access not claimed");
    expect(html).not.toContain("DB pending");
  });

  it("omits branch badge on single-branch gyms and respects restricted access + read-only permissions", () => {
    const html = renderToStaticMarkup(
      createElement(MemberProfileClient, {
        ...BASE_PROPS,
        branches: [{ id: "branch-1", name: "Kothrud" }],
        member: {
          ...BASE_PROPS.member,
          status: "suspended",
        },
        permissions: {
          canManageMembers: false,
          canRecordPayments: false,
          canRecordAttendance: false,
        },
      })
    );

    expect(html).toContain("Access restricted");
    expect(html).not.toContain("Edit profile");
    expect(html).not.toContain("Record payment");
    expect(html).not.toContain("Check in today");
    // Identity header pill for Kothrud should not appear when single branch (branch still shown inside Additional info)
    expect(html).not.toContain('bg-muted text-muted-foreground border-border">Kothrud</span>');
  });

  it("QM-02: PaymentSummaryCard hides Record payment on unknown-only, keeps it on mixed dues, and never shows No dues with unknown balance", () => {
    const unknownOnly = renderToStaticMarkup(
      createElement(PaymentSummaryCard, {
        totalPaid: 0,
        outstandingDues: 0,
        isBalanceKnown: false,
        hasUnknownBalanceContract: true,
        canRecordPayments: true,
        onOpenPaymentsTab: () => {},
        onOpenRecordPayment: () => {},
      })
    );
    expect(unknownOnly).toContain("Not recorded");
    expect(unknownOnly).toContain("Opening balance not recorded");
    expect(unknownOnly).not.toContain("Record payment");
    expect(unknownOnly).not.toContain("No dues");

    const mixedDues = renderToStaticMarkup(
      createElement(PaymentSummaryCard, {
        totalPaid: 500,
        outstandingDues: 1000,
        isBalanceKnown: true,
        hasUnknownBalanceContract: true,
        canRecordPayments: true,
        onOpenPaymentsTab: () => {},
        onOpenRecordPayment: () => {},
      })
    );
    expect(mixedDues).toContain("₹1,000");
    expect(mixedDues).toContain("Unconfirmed balance also present");
    expect(mixedDues).toContain("Record payment");

    // After final confirmed payment drops dues to ₹0, unresolved unknown balance stays visible
    const afterFinalConfirmed = renderToStaticMarkup(
      createElement(PaymentSummaryCard, {
        totalPaid: 1500,
        outstandingDues: 0,
        isBalanceKnown: true,
        hasUnknownBalanceContract: true,
        canRecordPayments: true,
        onOpenPaymentsTab: () => {},
        onOpenRecordPayment: () => {},
      })
    );
    expect(afterFinalConfirmed).toContain("Not recorded");
    expect(afterFinalConfirmed).toContain("Opening balance not recorded");
    expect(afterFinalConfirmed).not.toContain("No dues");
    expect(afterFinalConfirmed).not.toContain("Record payment");
  });

  it("QM-02: removes legacy auto-expiry warning from previewBulkImportMembersAction and renders Imported badge in Membership History", () => {
    const membersAction = fs.readFileSync(
      path.resolve(process.cwd(), "lib/actions/members.ts"),
      "utf8"
    );
    expect(membersAction).not.toContain("Expiry date auto-calculated from plan duration");

    const profileClient = fs.readFileSync(
      path.resolve(process.cwd(), "components/members/member-profile-client.tsx"),
      "utf8"
    );
    expect(profileClient).toContain("AssignMembershipModal");
    expect(profileClient).toContain("handleOpenRenewOrAssign");
    expect(profileClient).toContain("m.isImported && (");
    expect(profileClient).toContain("Imported");
  });

  it("QM-02: displays Not recorded for imported contracts with null agreed_fee and preserves valid fees", () => {
    const profileClient = fs.readFileSync(
      path.resolve(process.cwd(), "components/members/member-profile-client.tsx"),
      "utf8"
    );
    const occurrences = profileClient.split("m.isImported && m.agreedFee === null").length - 1;
    // Both mobile card and desktop table row in Membership History must guard null agreedFee.
    expect(occurrences).toBe(2);
    expect(profileClient).toContain('"Not recorded"');

    const profilePage = fs.readFileSync(
      path.resolve(process.cwd(), "app/app/[gymId]/members/[memberId]/page.tsx"),
      "utf8"
    );
    expect(profilePage).toContain("agreedFee:");
    expect(profilePage).toContain("m.agreedFee !== null && m.agreedFee !== undefined");
  });
});
