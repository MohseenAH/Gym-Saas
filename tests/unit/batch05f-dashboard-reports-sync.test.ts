import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";

const { mockGetAuthorizedActionContext, mockGetCachedGymAuthContext, mockCookies, mockState } =
  vi.hoisted(() => ({
    mockGetAuthorizedActionContext: vi.fn(),
    mockGetCachedGymAuthContext: vi.fn(),
    mockCookies: vi.fn(),
    mockState: {
      role: "owner" as "owner" | "partner" | "manager" | "staff" | "trainer",
      branchIds: [] as string[],
      members: [] as Array<Record<string, unknown>>,
      memberships: [] as Array<Record<string, unknown>>,
      payments: [] as Array<Record<string, unknown>>,
      expenses: [] as Array<Record<string, unknown>>,
      attendance: [] as Array<Record<string, unknown>>,
      plans: [] as Array<Record<string, unknown>>,
      failedTable: "",
      pageFault: "",
      queriedTables: [] as string[],
      omittedBranchFilterTables: [] as string[],
    },
  }));

vi.mock("next/headers", () => ({
  cookies: mockCookies,
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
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

vi.mock("@/lib/auth/guard", () => ({
  getAuthorizedActionContext: mockGetAuthorizedActionContext,
  getCachedGymAuthContext: mockGetCachedGymAuthContext,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      mockState.queriedTables.push(table);
      let branchFiltered = false;
      let singleBranch: string | null = null;
      let branchIn: string[] | null = null;
      let headCount = false;
      let rangeStart = 0;
      let rangeEnd = 999;

      const rowsForTable = () => {
        if (table === "members") return mockState.members;
        if (table === "memberships") return mockState.memberships;
        if (table === "payments") return mockState.payments;
        if (table === "expenses") return mockState.expenses;
        if (table === "attendance") return mockState.attendance;
        if (table === "membership_plans") return mockState.plans;
        return [];
      };

      const applyFilters = () => {
        if (!branchFiltered) {
          mockState.omittedBranchFilterTables.push(table);
        }
        return rowsForTable().filter((r) => {
          const bId =
            (r.branch_id as string | undefined) ||
            ((r.members as { branch_id?: string } | undefined)?.branch_id);
          if (singleBranch) return bId === singleBranch;
          if (branchIn) return bId ? branchIn.includes(bId) : false;
          return true;
        });
      };

      const chain = {
        select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
          headCount = Boolean(opts?.head);
          return chain;
        },
        eq: (col: string, val: string) => {
          if (col === "branch_id") {
            branchFiltered = true;
            singleBranch = val;
          }
          return chain;
        },
        in: (col: string, vals: string[]) => {
          if (col === "branch_id") {
            branchFiltered = true;
            branchIn = vals;
          }
          return chain;
        },
        gte: () => chain,
        lte: () => chain,
        order: () => chain,
        limit: () => chain,
        range: (from: number, to: number) => {
          if (mockState.failedTable === table || (table === "payments" && mockState.pageFault === "second page" && from > 0))
            return Promise.resolve({ data: null, error: { message: "interrupted" } });
          if (table === "payments" && mockState.pageFault)
            return Promise.resolve({ data: Array(to - from + 1).fill(mockState.payments[0]), error: null });
          rangeStart = from;
          rangeEnd = to;
          const matched = applyFilters();
          return Promise.resolve({
            data: matched.slice(rangeStart, rangeEnd + 1),
            error: null,
          });
        },
        then: (resolve: (val: unknown) => void) => {
          const matched = applyFilters();
          if (mockState.failedTable === table) return resolve({ data: null, error: { message: "interrupted" } });
          if (headCount) {
            return resolve({ count: matched.length, error: null });
          }
          return resolve({ data: matched.slice(rangeStart, rangeEnd + 1), error: null });
        },
      };

      return chain;
    },
  })),
}));

import {
  countNewMembersInPeriod,
  sumNetConfirmedCollections,
  sumVerifiedPaymentsForDues,
  summarizeOperationalSnapshot,
  summarizePeriodFinancials,
} from "@/lib/analytics/shared-metrics";
import { fetchAllPaginatedRows, isCompleteRead } from "@/lib/supabase/paginate";
import { computeMembershipFinancials } from "@/lib/utils/membership-dues";
import { getTodayIST } from "@/lib/utils";
import { isoTimestampToISTDate } from "@/lib/reports/report-utils";
import DashboardPage from "@/app/app/[gymId]/dashboard/page";
import ReportsPage from "@/app/app/[gymId]/reports/page";
import { UnifiedReportsClient } from "@/components/reports/unified-reports-client";

const GYM_ID = "11111111-1111-4111-a111-111111111111";
const BRANCH_A = "22222222-2222-4222-a222-222222222222";
const BRANCH_B = "33333333-3333-4333-a333-333333333333";

describe("Batch 05-F — Dashboard, Reports & Performance Synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof globalThis.document === "undefined") {
      (globalThis as unknown as { document: Record<string, unknown> }).document = {
        body: { style: { overflow: "" } },
      };
    }

    mockState.failedTable = "";
    mockState.pageFault = "";
    mockState.role = "owner";
    mockState.branchIds = [BRANCH_A, BRANCH_B];
    mockState.queriedTables = [];
    mockState.omittedBranchFilterTables = [];
    mockState.members = [];
    mockState.memberships = [];
    mockState.payments = [];
    mockState.expenses = [];
    mockState.attendance = [];
    mockState.plans = [];

    mockCookies.mockResolvedValue({
      get: () => undefined,
    });

    const buildAuth = () => ({
      userId: "user-1",
      gymId: GYM_ID,
      role: mockState.role,
      branchIds: mockState.branchIds,
      branches: [
        { id: BRANCH_A, name: "Main Branch", is_active: true },
        { id: BRANCH_B, name: "Westside Branch", is_active: true },
      ],
      accessibleBranches:
        mockState.branchIds.length > 0
          ? [
              { id: BRANCH_A, name: "Main Branch", is_active: true },
              { id: BRANCH_B, name: "Westside Branch", is_active: true },
            ].filter((b) => mockState.branchIds.includes(b.id))
          : [],
      gym: { id: GYM_ID, name: "IronPulse Gym" },
      profile: { id: "user-1", full_name: "Aarav Deshmukh" },
      user: { email: "aarav@gymapra.com", user_metadata: {} },
      trialStatus: { isPilot: true, isActive: true, daysRemaining: 30, badgeText: "Pilot Pro" },
    });

    mockGetAuthorizedActionContext.mockImplementation(async () => buildAuth());
    mockGetCachedGymAuthContext.mockImplementation(async () => buildAuth());
  });

  describe("FIN-READ-01 financial read integrity", () => {
    const params = Promise.resolve({ gymId: GYM_ID });
    const renderDashboard = async () => renderToString(await DashboardPage({ params })).replace(/<!-- -->/g, "");
    const renderReport = async (tab: string) => renderToString(await ReportsPage({
      params, searchParams: Promise.resolve({ tab }),
    })).replace(/<!-- -->/g, "");

    beforeEach(() => {
      const today = getTodayIST();
      const member = { id: "member", full_name: "Smoke Member", status: "active", branch_id: BRANCH_A,
        created_at: today + "T06:00:00Z", joining_date: today };
      mockState.members = [member];
      mockState.memberships = [{
        id: "contract", member_id: member.id, members: member, branch_id: BRANCH_A,
        start_date: today, end_date: "2099-12-31", status: "active", agreed_fee: 1000, is_imported: false,
        membership_plans: { name: "Monthly", price: 1000, duration_days: 30 },
      }];
      mockState.payments = [{ id: "paid", membership_id: "contract", amount: 600, payment_status: "partial",
        payment_method: "cash", payment_date: today, branch_id: BRANCH_A, created_at: today + "T06:00:00Z" }];
      mockState.attendance = [{ id: "visit", member_id: member.id, branch_id: BRANCH_A, check_in_date: today }];
    });

    it("keeps confirmed empty reads distinct from unavailable data", async () => {
      mockState.payments = [];
      mockState.memberships = [];
      const html = await renderDashboard();
      expect(html).toMatch(/Revenue collected[^₹]*₹0</);
      expect(html).toMatch(/Pending dues[^₹]*₹0</);
      expect(html).toContain("All balances settled");
      expect(html).toContain("Financial overview");
      expect(html).toContain("No payments recorded in this period");
      expect(html).not.toContain("Financial data is unavailable");
    });

    it("withholds all payment outputs on outage and restores the original figures on retry", async () => {
      mockState.failedTable = "payments";
      const html = await renderDashboard();
      expect(html).toContain("Some dashboard metrics could not be loaded");
      expect(html).toContain("Financial data is unavailable");
      expect(html).toContain("Retry");
      expect(html).not.toMatch(/Revenue collected|Pending dues|All balances settled|Financial overview|No payments recorded|Pending payments|All caught up|₹/);
      expect(html).toMatch(/Active members<[^₹]*?>1<\/span>/);
      expect(html).toMatch(/Today&#x27;s attendance<[^₹]*?>1<\/span>/);
      mockState.failedTable = "";
      const restored = await renderDashboard();
      expect(restored).toMatch(/Revenue collected[^₹]*₹600</);
      expect(restored).toMatch(/Pending dues[^₹]*₹400</);
      expect(restored).toContain("Financial overview");
      expect(restored).toContain("Pending payments");
      expect(restored).not.toContain("Financial data is unavailable");
    });

    it("membership failure withholds dues without discarding verified revenue", async () => {
      mockState.failedTable = "memberships";
      const html = await renderDashboard();
      expect(html).toContain("Pending dues are unavailable");
      expect(html).toMatch(/Revenue collected[^₹]*₹600</);
      expect(html).not.toMatch(/Pending dues[^₹<]*<[^₹]*?₹0<|All balances settled|Pending payments/);
      expect(html).toContain("Unavailable");
    });

    it.each(["second page", "cap"])("rejects partial financial data at %s", async mode => {
      mockState.pageFault = mode;
      const html = await renderDashboard();
      expect(html).toContain("Financial data is unavailable");
      expect(html).not.toMatch(/Revenue collected|Financial overview|All balances settled|₹/);
      const report = await renderReport("financial");
      expect(report).toContain("Financial report data is unavailable");
      expect(report).not.toMatch(/Financial key metrics|Financial trend|No financial transactions/);
    });

    it("keeps unknown opening balances distinct from settled and includes known live dues", async () => {
      const live = mockState.memberships[0];
      mockState.memberships = [{ ...live, id: "import", is_imported: true, opening_paid_amount: null, opening_due_amount: null }];
      mockState.payments = [];
      const html = await renderDashboard();
      expect(html).toContain("Some opening balances were not recorded");
      expect(html).toContain("Not recorded");
      expect(html).not.toContain("All balances settled");
      mockState.memberships.push(live);
      const mixed = await renderDashboard();
      expect(mixed).toContain("₹1,000");
      expect(mixed).toContain("only known balances");
    });

    it.each(["payments", "expenses"])("reports do not convert failed %s into empty charts or totals", async table => {
      mockState.failedTable = table;
      for (const tab of ["overview", "financial"]) {
        const html = await renderReport(tab);
        expect(html).toContain("Financial report data is unavailable");
        expect(html).not.toMatch(/Financial key metrics|Collections vs expenses|No collections or expenses|Net cash surplus|No financial transactions/);
      }
    });

    it("does not declare a settled balance when a joined member is unavailable", async () => {
      mockState.memberships[0].members = null;
      const html = await renderDashboard();
      expect(html).toContain("Pending dues are unavailable");
      expect(html).not.toContain("All balances settled");
    });

    it("does not treat attendance errors as payment errors", async () => {
      mockState.failedTable = "attendance";
      expect(await renderDashboard()).toMatch(/Pending dues[^₹]*₹400</);
    });

    it("rejects missing, rejected and short reads", async () => {
      expect(isCompleteRead({ data: [], error: null, count: 1 })).toBe(false);
      expect(isCompleteRead({ data: [], error: null, count: 0 })).toBe(true);
      const missing = await fetchAllPaginatedRows(() => ({ range: async () => ({ data: null, error: null }) }));
      const rejected = await fetchAllPaginatedRows(() => ({ range: async () => { throw Error("offline"); } }));
      for (const result of [missing, rejected]) expect(isCompleteRead(result)).toBe(false);
    });
  });

  it("deduplicates overlapping memberships per unique member and distinguishes lifecycle + trial + unassigned", () => {
    const snap = summarizeOperationalSnapshot({
      todayIST: "2026-12-15",
      members: [
        { id: "m1", status: "active" }, // 2 overlapping active contracts (one expiring) -> counted ONCE as expiringSoon
        { id: "m2", status: "active" }, // healthy active trial
        { id: "m3", status: "active" }, // upcoming only
        { id: "m4", status: "inactive" }, // expired only
        { id: "m5", status: "active" }, // cancelled only
        { id: "m6", status: "active" }, // unassigned (0 contracts)
      ],
      memberships: [
        {
          id: "ms1a",
          memberId: "m1",
          planName: "Monthly Pro",
          planPrice: 1500,
          startDate: "2026-11-18",
          endDate: "2026-12-18",
          status: "active",
        },
        {
          id: "ms1b",
          memberId: "m1",
          planName: "Monthly Pro",
          planPrice: 1500,
          startDate: "2026-11-20",
          endDate: "2026-12-20",
          status: "active",
        },
        {
          id: "ms2",
          memberId: "m2",
          planName: "7-Day Free Trial",
          planPrice: 0,
          startDate: "2026-12-10",
          endDate: "2026-12-30",
          status: "active",
        },
        {
          id: "ms3",
          memberId: "m3",
          planName: "Annual Plan",
          planPrice: 12000,
          startDate: "2026-12-25",
          endDate: "2027-12-24",
          status: "active",
        },
        {
          id: "ms4",
          memberId: "m4",
          planName: "Monthly Pro",
          planPrice: 1500,
          startDate: "2026-09-01",
          endDate: "2026-09-30",
          status: "expired",
        },
        {
          id: "ms5",
          memberId: "m5",
          planName: "Quarterly Plan",
          planPrice: 4000,
          startDate: "2026-11-01",
          endDate: "2027-01-31",
          status: "cancelled",
        },
      ],
    });

    expect(snap.totalMembers).toBe(6);
    expect(snap.activeMembersCount).toBe(5);
    expect(snap.expiringSoonMembers).toBe(1);
    expect(snap.healthyActiveMembers).toBe(1);
    expect(snap.validActivePlanMembers).toBe(2);
    expect(snap.withoutValidPlanMembers).toBe(4);
    expect(snap.upcomingOnlyMembers).toBe(1);
    expect(snap.expiredOnlyMembers).toBe(1);
    expect(snap.cancelledOrFrozenOnlyMembers).toBe(1);
    expect(snap.unassignedMembers).toBe(1);
    expect(snap.trialMembers).toBe(1);
  });

  it("never invents joining_date for imported members and computes unknown balances & opening dues accurately", () => {
    const newCount = countNewMembersInPeriod(
      [
        { id: "m-mig-null", isMigrated: true, createdDateIST: "2026-12-15", joiningDateIST: "" },
        { id: "m-mig-dated", isMigrated: true, createdDateIST: "2026-12-15", joiningDateIST: "2025-05-01" },
        { id: "m-live", isMigrated: false, createdDateIST: "2026-12-14" },
      ],
      "2026-12-01",
      "2026-12-15"
    );
    expect(newCount).toBe(1);

    // Imported member with NULL opening_due_amount & opening_paid_amount stays null (unknown)
    const unknownState = computeMembershipFinancials({
      agreedFee: null,
      openingPaidAmount: null,
      openingDueAmount: null,
      planPrice: 1500,
      verifiedPaymentsTotal: 0,
      memberImportedAt: "2026-12-01T10:00:00Z",
      membershipCreatedAt: "2026-12-01T10:00:05Z",
    });
    expect(unknownState.isBalanceKnown).toBe(false);
    expect(unknownState.currentDue).toBeNull();

    // Imported member with explicit opening_due_amount + subsequent partial verified payment
    const partialState = computeMembershipFinancials({
      agreedFee: 5000,
      openingPaidAmount: 2000,
      openingDueAmount: 3000,
      planPrice: 5000,
      verifiedPaymentsTotal: 1500,
      memberImportedAt: "2026-12-01T10:00:00Z",
      membershipCreatedAt: "2026-12-01T10:00:05Z",
    });
    expect(partialState.isBalanceKnown).toBe(true);
    expect(partialState.currentDue).toBe(1500);
    expect(partialState.totalKnownPaid).toBe(3500);

    // Historical opening_paid_amount does not inflate newly collected payments in period
    const summary = summarizePeriodFinancials(
      [{ id: "p-sub", amount: 1500, paymentStatus: "paid", paymentDate: "2026-12-12" }],
      [],
      "2026-12-01",
      "2026-12-15"
    );
    expect(summary.totalCollections).toBe(1500);
  });

  it("deduplicates duplicate payments/expenses, excludes pending/rejected/voided rows, and reconciles UnifiedReportsClient", () => {
    const fin = summarizePeriodFinancials(
      [
        { id: "p1", amount: 2500, paymentStatus: "paid", paymentDate: "2026-12-05" },
        { id: "p1", amount: 2500, paymentStatus: "paid", paymentDate: "2026-12-05" }, // duplicate ID
        { id: "p2", amount: 1000, paymentStatus: "partial", paymentDate: "2026-12-06" },
        { id: "p3", amount: 3000, paymentStatus: "pending", paymentDate: "2026-12-07" }, // excluded
        { id: "p4", amount: 1500, paymentStatus: "rejected", paymentDate: "2026-12-08" }, // excluded
        { id: "p5", amount: 500, paymentStatus: "refunded", paymentDate: "2026-12-09" }, // deducted
      ],
      [
        { id: "e1", amount: 1200, expenseDate: "2026-12-04", status: "recorded" },
        { id: "e1", amount: 1200, expenseDate: "2026-12-04", status: "recorded" }, // duplicate ID
        { id: "e2", amount: 9000, expenseDate: "2026-12-05", status: "voided" }, // voided -> excluded!
        { id: "e3", amount: 500, expenseDate: "2026-12-06", status: "archived" }, // excluded!
      ],
      "2026-12-01",
      "2026-12-15"
    );

    expect(fin.totalCollections).toBe(3000); // 2500 + 1000 - 500
    expect(fin.totalExpenses).toBe(1200); // voided/archived & duplicate excluded
    expect(fin.netCashFlow).toBe(1800);
    expect(fin.pendingCount).toBe(1);
    expect(fin.refundedAmount).toBe(500);

    // Late-night UTC maps to next IST calendar date cleanly
    expect(isoTimestampToISTDate("2026-12-14T19:30:00Z")).toBe("2026-12-15");

    // Verify UnifiedReportsClient also excludes voided expenses from UI totals
    const reportsHtml = renderToString(
      React.createElement(UnifiedReportsClient, {
        gymId: GYM_ID,
        gymName: "IronPulse Gym",
        activeBranchName: "All Branches",
        branches: [{ id: BRANCH_A, name: "Main Branch" }],
        isMultiBranchScope: false,
        todayStr: "2026-12-15",
        initialTab: "financial",
        canViewFinancials: true,
        members: [],
        memberships: [],
        attendance: [],
        payments: [
          {
            id: "p1",
            amount: 2500,
            paymentMethod: "upi",
            paymentStatus: "paid",
            paymentDate: "2026-12-05",
            branchId: BRANCH_A,
          },
          {
            id: "p2",
            amount: 1000,
            paymentMethod: "cash",
            paymentStatus: "partial",
            paymentDate: "2026-12-06",
            branchId: BRANCH_A,
          },
          {
            id: "p5",
            amount: 500,
            paymentMethod: "cash",
            paymentStatus: "refunded",
            paymentDate: "2026-12-09",
            branchId: BRANCH_A,
          },
        ],
        expenses: [
          {
            id: "e1",
            amount: 1200,
            category: "rent",
            expenseDate: "2026-12-04",
            paymentMethod: "cash",
            branchId: BRANCH_A,
            status: "recorded",
          },
          {
            id: "e2",
            amount: 9000,
            category: "equipment",
            expenseDate: "2026-12-05",
            paymentMethod: "upi",
            branchId: BRANCH_A,
            status: "voided",
          },
        ],
      })
    ).replace(/<!-- -->/g, "");

    expect(reportsHtml).toContain("₹3,000");
    expect(reportsHtml).toContain("₹1,200");
    expect(reportsHtml).toContain("₹1,800");
    expect(reportsHtml).not.toContain("₹9,000");
    expect(sumNetConfirmedCollections([{ id: "a", amount: 500, paymentStatus: "refunded" }])).toBe(0);
    expect(sumVerifiedPaymentsForDues([{ id: "x", amount: 500, paymentStatus: "paid", membershipId: "m" }]).totalPaid).toBe(500);
  });

  it("paginates datasets exceeding 1,000 rows without silent truncation and reports cap if maxPages exceeded", async () => {
    const dataset = Array.from({ length: 1250 }, (_, idx) => ({ id: `row-${idx + 1}`, val: 1 }));
    let calls = 0;

    const complete = await fetchAllPaginatedRows<{ id: string; val: number }>(
      () => ({
        range: async (from: number, to: number) => {
          calls += 1;
          return { data: dataset.slice(from, to + 1), error: null };
        },
      }),
      { pageSize: 500, maxPages: 10 }
    );
    expect(complete.data).toHaveLength(1250);
    expect(complete.truncated).toBe(false);
    expect(calls).toBe(3);

    const capped = await fetchAllPaginatedRows<{ id: string; val: number }>(
      () => ({
        range: async (from: number, to: number) => ({
          data: dataset.slice(from, to + 1),
          error: null,
        }),
      }),
      { pageSize: 500, maxPages: 2 }
    );
    expect(capped.data).toHaveLength(1000);
    expect(capped.truncated).toBe(true);
  });

  it("withholds financial queries/props from staff (lacking financial:view) and fails closed on empty branches", async () => {
    mockState.role = "staff";
    mockState.branchIds = [BRANCH_A];
    mockState.payments = [
      {
        id: "pay-secret",
        amount: 99999,
        payment_method: "upi",
        payment_status: "paid",
        payment_date: "2026-12-15",
        branch_id: BRANCH_A,
        created_at: "2026-12-15T10:00:00Z",
      },
    ];

    const staffDashEl = await DashboardPage({
      params: Promise.resolve({ gymId: GYM_ID }),
    });
    const staffHtml = renderToString(staffDashEl);
    expect(mockState.queriedTables).not.toContain("payments");
    expect(staffHtml).not.toContain("99,999");
    expect(staffHtml).toContain("Record payment");

    // Empty branch assignment fails closed: neither Dashboard nor Reports omits branch filter
    mockState.role = "manager";
    mockState.branchIds = [];
    mockState.queriedTables = [];
    mockState.omittedBranchFilterTables = [];
    mockState.members = [
      { id: "m-hidden", full_name: "Secret Member", branch_id: BRANCH_B, status: "active", created_at: "2026-12-01T00:00:00Z" },
    ];

    const emptyManagerDash = renderToString(
      await DashboardPage({ params: Promise.resolve({ gymId: GYM_ID }) })
    );
    const emptyManagerReports = renderToString(
      await ReportsPage({ params: Promise.resolve({ gymId: GYM_ID }) })
    );

    expect(mockState.omittedBranchFilterTables).toEqual([]);
    expect(emptyManagerDash).not.toContain("Secret Member");
    expect(emptyManagerReports).not.toContain("Secret Member");
  });

  it("reconciles Dashboard and Reports totals identically for equivalent branch and month filters", async () => {
    const todayIST = getTodayIST();
    const monthStartIST = `${todayIST.slice(0, 7)}-01`;

    mockState.role = "owner";
    mockState.branchIds = [BRANCH_A, BRANCH_B];
    mockState.members = [
      {
        id: "rec-m1",
        full_name: "Kiran Joshi",
        branch_id: BRANCH_A,
        status: "active",
        created_at: `${monthStartIST}T06:00:00Z`,
        joining_date: monthStartIST,
      },
      {
        id: "rec-m2",
        full_name: "Meera Nair",
        branch_id: BRANCH_B,
        status: "active",
        created_at: `${monthStartIST}T06:00:00Z`,
        joining_date: monthStartIST,
      },
    ];
    mockState.memberships = [
      {
        id: "rec-ms1",
        member_id: "rec-m1",
        branch_id: BRANCH_A,
        start_date: monthStartIST,
        end_date: todayIST, // expiring today (<=7d)
        status: "active",
        membership_plans: { name: "Monthly Pro", price: 1500, duration_days: 30 },
        members: { id: "rec-m1", full_name: "Kiran Joshi", phone: "9000000001", branch_id: BRANCH_A, branches: { name: "Main Branch" } },
      },
      {
        id: "rec-ms2",
        member_id: "rec-m2",
        branch_id: BRANCH_B,
        start_date: monthStartIST,
        end_date: "2099-12-31",
        status: "active",
        membership_plans: { name: "Annual Elite", price: 12000, duration_days: 365 },
        members: { id: "rec-m2", full_name: "Meera Nair", phone: "9000000002", branch_id: BRANCH_B, branches: { name: "Westside Branch" } },
      },
    ];
    mockState.payments = [
      {
        id: "rec-p1",
        membership_id: "rec-ms1",
        amount: 4500,
        payment_method: "upi",
        payment_status: "paid",
        payment_date: todayIST,
        branch_id: BRANCH_A,
        created_at: `${todayIST}T08:00:00Z`,
      },
      {
        id: "rec-p2",
        membership_id: "rec-ms2",
        amount: 500,
        payment_method: "cash",
        payment_status: "refunded",
        payment_date: todayIST,
        branch_id: BRANCH_B,
        created_at: `${todayIST}T09:00:00Z`,
      },
      {
        id: "rec-p3",
        membership_id: "rec-ms1",
        amount: 2000,
        payment_method: "upi",
        payment_status: "pending",
        payment_date: todayIST,
        branch_id: BRANCH_A,
        created_at: `${todayIST}T09:30:00Z`,
      },
    ];
    mockState.expenses = [
      {
        id: "rec-e1",
        amount: 1000,
        category: "rent",
        expense_date: todayIST,
        payment_method: "cash",
        branch_id: BRANCH_A,
        status: "recorded",
      },
      {
        id: "rec-e2",
        amount: 5000,
        category: "equipment",
        expense_date: todayIST,
        payment_method: "upi",
        branch_id: BRANCH_B,
        status: "voided",
      },
    ];

    const dashHtml = renderToString(
      await DashboardPage({ params: Promise.resolve({ gymId: GYM_ID }) })
    ).replace(/<!-- -->/g, "");
    const repHtml = renderToString(
      await ReportsPage({ params: Promise.resolve({ gymId: GYM_ID }) })
    ).replace(/<!-- -->/g, "");

    // Both agree on collected net revenue in month (4500 - 500 refunded = 4,000; 2000 pending excluded)
    expect(dashHtml).toContain("₹4,000");
    expect(repHtml).toContain("₹4,000");
    // Reports subtracts recorded ₹1,000 expense cleanly (voided ₹5,000 excluded) -> ₹3,000 net cash surplus
    expect(repHtml).toContain("₹1,000");
    expect(repHtml).toContain("₹3,000");
    expect(repHtml).not.toContain("₹5,000");
  });
});
