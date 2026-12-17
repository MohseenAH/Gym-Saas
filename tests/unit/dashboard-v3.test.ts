import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...rest }, children),
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

import {
  DashboardViewClient,
  type DashboardViewProps,
} from "@/components/dashboard/dashboard-view-client";
import { dismissSetupForSession } from "@/components/dashboard/setup-onboarding-modal";
import { COMPANY_CONTACT } from "@/lib/config/company";

beforeEach(() => {
  if (typeof globalThis.document === "undefined") {
    (globalThis as unknown as { document: Record<string, unknown> }).document = {
      body: { style: { overflow: "" } },
    };
  }
});

function createBaseProps(
  overrides: Partial<DashboardViewProps> = {}
): DashboardViewProps {
  return {
    gymId: "gym-1",
    gymName: "IronPulse Fitness",
    branchName: "Main Branch",
    selectedBranchId: "branch-1",
    branches: [
      { id: "branch-1", name: "Main Branch" },
      { id: "branch-2", name: "Westside Branch" },
    ],
    userFirstName: "Aarav",
    greeting: "Good morning",
    formattedDateIST: "7 Dec 2026",
    generatedAtIso: "2026-12-07T08:00:00.000Z",
    capabilities: {
      canManageMembers: true,
      canRecordPayments: true,
      canRecordAttendance: true,
      canManagePlans: true,
      canViewMembers: true,
      canViewReports: true,
      canViewFinancials: true,
    },
    kpis: {
      activeMembersCount: 48,
      presentTodayCount: 19,
      moneyCollectedThisMonth: 64500,
      todayCollection: 4500,
      pendingDuesTotal: 8200,
      unpaidBalancesCount: 4,
    },
    financialOverview: {
      collectedThisMonth: 64500,
      collectedToday: 4500,
      weekPoints: [
        { key: "2026-12-01", label: "Tue", collected: 8000 },
        { key: "2026-12-02", label: "Wed", collected: 12000 },
        { key: "2026-12-03", label: "Thu", collected: 0 },
        { key: "2026-12-04", label: "Fri", collected: 15000 },
        { key: "2026-12-05", label: "Sat", collected: 18000 },
        { key: "2026-12-06", label: "Sun", collected: 7000 },
        { key: "2026-12-07", label: "Mon", collected: 4500 },
      ],
      monthBuckets: [
        { key: "b1", label: "1–7", collected: 64500 },
        { key: "b2", label: "8–14", collected: 0 },
        { key: "b3", label: "15–21", collected: 0 },
        { key: "b4", label: "22+", collected: 0 },
      ],
    },
    attendanceTrend: {
      points7D: [
        { date: "2026-12-01", dayLabel: "Tue", count: 14 },
        { date: "2026-12-02", dayLabel: "Wed", count: 18 },
        { date: "2026-12-03", dayLabel: "Thu", count: 0 },
        { date: "2026-12-04", dayLabel: "Fri", count: 21 },
        { date: "2026-12-05", dayLabel: "Sat", count: 25 },
        { date: "2026-12-06", dayLabel: "Sun", count: 11 },
        { date: "2026-12-07", dayLabel: "Mon", count: 19 },
      ],
      points30D: Array.from({ length: 30 }, (_, idx) => ({
        date: `2026-11-${String((idx % 28) + 1).padStart(2, "0")}`,
        dayLabel: `${idx + 1}`,
        count: idx % 3 === 0 ? 0 : 12,
      })),
      uniqueMembers7D: 39,
    },
    membersOverview: {
      totalWithKnownStatus: 48,
      segments: [
        {
          key: "active",
          label: "Active",
          count: 42,
          tone: "success",
          href: "/app/gym-1/members",
        },
        {
          key: "expiring",
          label: "Expiring soon",
          count: 6,
          tone: "warning",
          href: "/app/gym-1/follow-ups",
        },
      ],
      hasOtherMembers: true,
    },
    needsAttention: {
      expiringCount: 6,
      expiringRenewalValue: 18000,
      unpaidBalancesCount: 4,
      pendingDuesTotal: 8200,
      pendingPaymentApprovalsCount: 2,
      unassignedCount: 3,
    },
    recentActivities: [
      {
        id: "chk-1",
        type: "check_in",
        title: "Rohan Sharma checked in",
        timestamp: "2026-12-07T07:50:00.000Z",
        href: "/app/gym-1/attendance",
      },
      {
        id: "pay-1",
        type: "payment",
        title: "Sneha Patel paid ₹2,500",
        timestamp: "2026-12-07T06:30:00.000Z",
        href: "/app/gym-1/payments",
      },
    ],
    modalPlans: [
      { id: "plan-1", name: "Monthly", price: 2500, durationDays: 30 },
    ],
    setupProgress: {
      plansCount: 3,
      membersCount: 48,
    },
    ...overrides,
  };
}

describe("Dashboard V3 — Layout, Role Gating & Truthful Data", () => {
  it("renders clean Dashboard heading, formatted IST date, B-Inline KPIs, and no duplicate branch selector", () => {
    const rawHtml = renderToString(
      React.createElement(DashboardViewClient, createBaseProps())
    );
    const html = rawHtml.replace(/<!-- -->/g, "");

    expect(html).toContain(">Dashboard<");
    expect(html).toContain("7 Dec 2026");
    // B — Inline mobile KPI dimensions from KpiCard density="responsive"
    expect(html).toContain("min-h-[57px]");
    expect(html).toContain("md:min-h-[71px]");

    // All 4 primary KPI labels present for owner
    expect(html).toContain("Revenue collected");
    expect(html).toContain("Active members");
    expect(html).toContain("Pending dues");
    expect(html).toContain("Today&#x27;s attendance");

    // No duplicate branch selector inside Dashboard view
    expect(html).not.toContain("Switch branch");
    expect(html).not.toContain("All Branches");
    expect(html).not.toContain("Westside Branch");

    // Help & Support bar preserved
    expect(html).toContain(COMPANY_CONTACT.whatsappUrl);
  });

  it("renders all 4 quick actions in a single compact row and all supported dashboard panels for owner", () => {
    const html = renderToString(
      React.createElement(DashboardViewClient, createBaseProps())
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("grid-cols-4");
    expect(html).toContain("Add member");
    expect(html).toContain("Record payment");
    expect(html).toContain("Check-in");
    expect(html).toContain("Create plan");

    // Financial overview (collections + pending dues only, never fabricated Expenses or Net cash)
    expect(html).toContain("Financial overview");
    expect(html).toContain("Collected (Month)");
    expect(html).toContain("Collected today");
    expect(html).toContain("/app/gym-1/reports");
    expect(html).not.toContain("Net cash");
    expect(html).not.toContain("Expenses");

    // Requires attention real items only (never unsupported Expired / Not visited 7+ days)
    expect(html).toContain("Requires attention");
    expect(html).toContain("Memberships expiring soon");
    expect(html).toContain("Pending payments");
    expect(html).toContain("Pending payment approvals");
    expect(html).toContain("Members awaiting a plan");
    expect(html).not.toContain("Not visited");

    // Members overview mutually exclusive segments & note
    expect(html).toContain("Members overview");
    expect(html).toContain("48 active total");
    expect(html).toContain("Reflects active memberships only");

    // Attendance trend distinguishes total check-ins from unique members
    expect(html).toContain("Attendance trend");
    expect(html).toContain("108 total check-ins · 39 unique members");

    // Onboarding hidden once plans & members exist
    expect(html).not.toContain("Get your gym ready");
  });

  it("hides financial KPIs, financial overview, unpaid dues, and restricted quick actions for trainer role", () => {
    const trainerProps = createBaseProps({
      capabilities: {
        canManageMembers: false,
        canRecordPayments: false,
        canRecordAttendance: true,
        canManagePlans: false,
        canViewMembers: true,
        canViewReports: false,
        canViewFinancials: false,
      },
      kpis: {
        activeMembersCount: 48,
        presentTodayCount: 19,
        moneyCollectedThisMonth: null,
        todayCollection: null,
        pendingDuesTotal: null,
        unpaidBalancesCount: null,
      },
      financialOverview: null,
      needsAttention: {
        expiringCount: 6,
        expiringRenewalValue: null,
        unpaidBalancesCount: null,
        pendingDuesTotal: null,
        pendingPaymentApprovalsCount: null,
        unassignedCount: 3,
      },
    });

    const html = renderToString(
      React.createElement(DashboardViewClient, trainerProps)
    );

    expect(html).not.toContain("Revenue collected");
    expect(html).not.toContain("Pending dues");
    expect(html).not.toContain("Financial overview");
    expect(html).not.toContain("Pending payments");
    expect(html).not.toContain("Pending payment approvals");
    expect(html).not.toContain("Add member");
    expect(html).not.toContain("Record payment");
    expect(html).not.toContain("Create plan");

    // Trainer keeps Check-in action filling single row cleanly + non-financial KPIs
    expect(html).toContain("Check-in");
    expect(html).toContain("grid-cols-1");
    expect(html).toContain("Active members");
    expect(html).toContain("Today&#x27;s attendance");
  });

  it("renders inline Assisted Onboarding banner with truthful CSV scope and company contact for empty gym", () => {
    const emptyProps = createBaseProps({
      kpis: {
        activeMembersCount: 0,
        presentTodayCount: 0,
        moneyCollectedThisMonth: 0,
        todayCollection: 0,
        pendingDuesTotal: 0,
        unpaidBalancesCount: 0,
      },
      financialOverview: {
        collectedThisMonth: 0,
        collectedToday: 0,
        weekPoints: [
          { key: "2026-12-01", label: "Tue", collected: 0 },
          { key: "2026-12-07", label: "Mon", collected: 0 },
        ],
        monthBuckets: [{ key: "b1", label: "1–7", collected: 0 }],
      },
      attendanceTrend: {
        points7D: [
          { date: "2026-12-06", dayLabel: "Sun", count: 0 },
          { date: "2026-12-07", dayLabel: "Mon", count: 0 },
        ],
        points30D: [],
        uniqueMembers7D: 0,
      },
      membersOverview: {
        totalWithKnownStatus: 0,
        segments: [],
        hasOtherMembers: false,
      },
      needsAttention: {
        expiringCount: 0,
        expiringRenewalValue: 0,
        unpaidBalancesCount: 0,
        pendingDuesTotal: 0,
        pendingPaymentApprovalsCount: 0,
        unassignedCount: 0,
      },
      recentActivities: [],
      setupProgress: {
        plansCount: 0,
        membersCount: 0,
      },
    });

    const html = renderToString(
      React.createElement(DashboardViewClient, emptyProps)
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Get your gym ready");
    expect(html).toContain("0 of 2 done");
    expect(html).toContain(COMPANY_CONTACT.callUrl);
    expect(html).toContain("/app/gym-1/memberships");
    expect(html).toContain("Create membership plans");
    expect(html).toContain("Create plans");
    expect(html).toContain("Quick data migration");
    expect(html).toContain("Bulk import members");
    expect(html).toContain("Add member manually");
    expect(html).toContain("CSV or Excel (.xlsx)");
    expect(html).toContain("Create at least one active membership plan in Step 1");
    expect(html).toContain("Let us help you migrate");
    expect(html).toContain(COMPANY_CONTACT.whatsappUrl);
    expect(html).toContain(COMPANY_CONTACT.phone);

    // Empty states for zero-data gym
    expect(html).toContain("All caught up");
    expect(html).toContain("No active memberships in this branch yet");
    expect(html).toContain("No recent activity yet");
    expect(html).toContain("No payments recorded in this period");
    expect(html).toContain("No check-ins recorded in this window");

    // SSR helper safety check
    expect(() => dismissSetupForSession("gymapra_setup_dismissed_gym-1:all")).not.toThrow();
  });

  it("renders non-blocking alert banner with Retry control when loadError is present", () => {
    const errorHtml = renderToString(
      React.createElement(
        DashboardViewClient,
        createBaseProps({ loadError: "Could not refresh attendance count" })
      )
    );

    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain("Could not refresh attendance count");
    expect(errorHtml).toContain("Retry");
  });
});
