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

import {
  UnifiedReportsClient,
  type UnifiedReportsProps,
} from "@/components/reports/unified-reports-client";
import {
  enumerateReportBuckets,
  getUnifiedPeriodRange,
  isoTimestampToISTDate,
  validateCustomDateRange,
} from "@/lib/reports/report-utils";

beforeEach(() => {
  if (typeof globalThis.document === "undefined") {
    (globalThis as unknown as { document: Record<string, unknown> }).document = {
      body: { style: { overflow: "" } },
    };
  }
});

function createReportProps(
  overrides: Partial<UnifiedReportsProps> = {}
): UnifiedReportsProps {
  return {
    gymId: "gym-1",
    gymName: "IronPulse Fitness",
    activeBranchName: "All Branches",
    branches: [
      { id: "b1", name: "Main Branch" },
      { id: "b2", name: "Westside Branch" },
    ],
    isMultiBranchScope: true,
    todayStr: "2026-12-07",
    initialTab: "overview",
    canViewFinancials: true,
    members: [
      {
        id: "m1",
        fullName: "Rohan Sharma",
        status: "active",
        branchId: "b1",
        createdDateIST: "2026-12-02",
      },
      {
        id: "m2",
        fullName: "Sneha Patel",
        status: "active",
        branchId: "b2",
        createdDateIST: "2026-12-05",
      },
      {
        id: "m3",
        fullName: "Karan Mehta",
        status: "inactive",
        branchId: "b1",
        createdDateIST: "2026-10-12",
      },
    ],
    memberships: [
      {
        id: "ms1",
        memberId: "m1",
        planId: "p1",
        planName: "Monthly Pro",
        startDate: "2026-12-01",
        endDate: "2026-12-31",
        status: "active",
        branchId: "b1",
      },
      {
        id: "ms2",
        memberId: "m2",
        planId: "p2",
        planName: "Annual Elite",
        startDate: "2026-12-01",
        endDate: "2026-12-10",
        status: "active",
        branchId: "b2",
      },
    ],
    attendance: [
      {
        id: "a1",
        memberId: "m1",
        branchId: "b1",
        checkInDate: "2026-12-06",
        checkInMethod: "kiosk_qr",
      },
      {
        id: "a2",
        memberId: "m1",
        branchId: "b1",
        checkInDate: "2026-12-07",
        checkInMethod: "staff_manual",
      },
      {
        id: "a3",
        memberId: "m2",
        branchId: "b2",
        checkInDate: "2026-12-07",
        checkInMethod: "member_portal",
      },
    ],
    attendanceTruncated: false,
    payments: [
      {
        id: "pay1",
        amount: 3000,
        paymentMethod: "upi",
        paymentStatus: "paid",
        paymentDate: "2026-12-02",
        membershipId: "ms1",
        branchId: "b1",
      },
      {
        id: "pay2",
        amount: 12000,
        paymentMethod: "card",
        paymentStatus: "paid",
        paymentDate: "2026-12-05",
        membershipId: "ms2",
        branchId: "b2",
      },
      {
        id: "pay3",
        amount: 1000,
        paymentMethod: "cash",
        paymentStatus: "refunded",
        paymentDate: "2026-12-06",
        membershipId: "ms1",
        branchId: "b1",
      },
    ],
    expenses: [
      {
        id: "exp1",
        amount: 4000,
        category: "rent",
        expenseDate: "2026-12-03",
        paymentMethod: "bank_transfer",
        branchId: "b1",
      },
    ],
    ...overrides,
  };
}

describe("Report Utils — Unified Periods, Validation & IST Dates", () => {
  it("computes deterministic IST period ranges and validates custom dates", () => {
    const mtd = getUnifiedPeriodRange("this_month", undefined, undefined, "2026-12-07");
    expect(mtd.startDate).toBe("2026-12-01");
    expect(mtd.endDate).toBe("2026-12-07");
    expect(mtd.dayCount).toBe(7);

    const quarter = getUnifiedPeriodRange("this_quarter", undefined, undefined, "2026-12-07");
    expect(quarter.startDate).toBe("2026-10-01");
    expect(quarter.endDate).toBe("2026-12-07");

    expect(
      validateCustomDateRange("2026-12-08", "2026-12-05", "2026-12-07").valid
    ).toBe(false);
    expect(
      validateCustomDateRange("2026-12-01", "2026-12-10", "2026-12-07").valid
    ).toBe(false);
    expect(
      validateCustomDateRange("2026-11-15", "2026-12-07", "2026-12-07").valid
    ).toBe(true);

    // Late-night IST UTC conversion: 2026-12-06T19:00:00Z = 2026-12-07 00:30 IST
    expect(isoTimestampToISTDate("2026-12-06T19:00:00Z")).toBe("2026-12-07");

    const dailyBuckets = enumerateReportBuckets("2026-12-01", "2026-12-07", true);
    expect(dailyBuckets).toHaveLength(7);
  });
});

describe("UnifiedReportsClient — Layout, Data Contracts & Authorization", () => {
  it("renders unified Reports header, all 4 tabs, B-Inline KPIs, and Overview panels for owner", () => {
    const html = renderToString(
      React.createElement(UnifiedReportsClient, createReportProps())
    ).replace(/<!-- -->/g, "");

    expect(html).toContain(">Reports<");
    expect(html).toContain("Reporting period");
    expect(html).toContain(">Overview<");
    expect(html).toContain(">Financial<");
    expect(html).toContain(">Members<");
    expect(html).toContain(">Attendance<");

    // B — Inline responsive KpiCard sizing & natural word-wrap fix
    expect(html).toContain("min-h-[57px]");
    expect(html).toContain("md:min-h-[71px]");
    expect(html).toContain("break-normal");
    expect(html).toContain("flex-wrap");

    // Run 4A Header Simplification: No Export CSV, Print, or Compare prior period UI
    expect(html).not.toContain("Export CSV");
    expect(html).not.toContain(">Print<");
    expect(html).not.toContain("Compare prior period");

    // Upcoming Detailed PDF Reports section at bottom
    expect(html).toContain("Detailed business reports");
    expect(html).toContain("Coming soon");
    expect(html).toContain("1 month");
    expect(html).toContain("3 months");
    expect(html).toContain("6 months");
    expect(html).toContain("1 year");
    expect(html).toContain("Download PDF report");
    expect(html).toContain('aria-disabled="true"');

    // Overview Financial KPIs: 3000 + 12000 - 1000 refunded = ₹14,000; Expenses ₹4,000; Net ₹10,000
    expect(html).toContain("Collections");
    expect(html).toContain("₹14,000");
    expect(html).toContain("₹4,000");
    expect(html).toContain("₹10,000");
    expect(html).toContain("Collections vs expenses");
    expect(html).toContain("Collection methods");
    expect(html).toContain("New member registrations");
    expect(html).toContain("Attendance trend");

    // Unsupported/redundant legacy controls omitted
    expect(html).not.toContain("Financial Reports");
  });

  it("renders Financial tab with cash basis ledger and omits unreliable pending dues", () => {
    const html = renderToString(
      React.createElement(
        UnifiedReportsClient,
        createReportProps({ initialTab: "financial" })
      )
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Financial trend");
    expect(html).toContain("Expense categories");
    expect(html).toContain("Collections by plan");
    expect(html).toContain("Monthly Pro");
    expect(html).toContain("Annual Elite");
    expect(html).toContain("Cash flow summary");
    expect(html).toContain("not accrual accounting profit");
    // Unreliable dues withheld per discount persistence requirement
    expect(html).not.toContain("Pending Dues by Plan");
    expect(html).not.toContain("Pending dues");
  });

  it("renders Members tab with mutually exclusive status and omits demographic/retention guesses", () => {
    const html = renderToString(
      React.createElement(
        UnifiedReportsClient,
        createReportProps({ initialTab: "members" })
      )
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Total member records");
    expect(html).toContain("Valid active plans");
    expect(html).toContain("Expiring soon (7d)");
    expect(html).toContain("Current membership status");
    expect(html).toContain("Popular active plans");

    expect(html).not.toContain("Gender distribution");
    expect(html).not.toContain("Age distribution");
    expect(html).not.toContain("Renewal rate");
    expect(html).not.toContain("Cohort retention");
  });

  it("renders Attendance tab distinguishing total check-ins from unique visitors and omitting hourly heatmap", () => {
    const html = renderToString(
      React.createElement(
        UnifiedReportsClient,
        createReportProps({ initialTab: "attendance" })
      )
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Total check-ins");
    expect(html).toContain("Average daily visits");
    expect(html).toContain("Unique visitors");
    expect(html).toContain("Avg visits / visitor");
    expect(html).toContain("3 total check-ins · 2 unique attending members");
    expect(html).toContain("Visits by weekday");
    expect(html).toContain("Check-in methods");
    expect(html).toContain("Branch attendance breakdown");

    expect(html).not.toContain("Peak gym hours");
    expect(html).not.toContain("Not visited (7+ days)");
  });

  it("strictly strips financial tab, financial KPIs, and financial charts when canViewFinancials is false", () => {
    const restrictedProps = createReportProps({
      canViewFinancials: false,
      initialTab: "financial",
      payments: null,
      expenses: null,
    });

    const html = renderToString(
      React.createElement(UnifiedReportsClient, restrictedProps)
    ).replace(/<!-- -->/g, "");

    expect(html).not.toContain('id="tab-financial"');
    expect(html).not.toContain("Net cash surplus");
    expect(html).not.toContain("Collections vs expenses");
    expect(html).not.toContain("Total expenses");
    expect(html).toContain("Unique visitors");
  });

  it("renders empty states, loadError alert, and attendance truncation banner cleanly", () => {
    const emptyHtml = renderToString(
      React.createElement(
        UnifiedReportsClient,
        createReportProps({
          members: [],
          memberships: [],
          attendance: [],
          payments: [],
          expenses: [],
          attendanceTruncated: true,
          loadError: "Could not refresh payment rows",
        })
      )
    ).replace(/<!-- -->/g, "");

    expect(emptyHtml).toContain('role="alert"');
    expect(emptyHtml).toContain("Could not refresh payment rows");
    expect(emptyHtml).toContain("Retry");
    expect(emptyHtml).toContain("most recent 5,000 check-in records");
    expect(emptyHtml).toContain("No collections or expenses recorded in this period.");
  });
});
