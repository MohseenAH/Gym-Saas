import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

import {
  resolveCoverageStartDate,
  getExpensePeriodOptions,
  filterExpensesByPeriod,
  buildExpenseTrendBuckets,
  buildCategoryBreakdown,
  formatINR,
} from "@/lib/expenses/expense-analytics";
import { ExpenseOverviewClient } from "@/components/expenses/expense-overview-client";
import { ExpenseLedgerClient } from "@/components/expenses/expense-ledger-client";
import {
  RecordExpenseModal,
  EditExpenseModal,
  DeleteExpenseModal,
  ViewExpenseModal,
  type ExpenseItem,
} from "@/components/expenses/expense-modals";

beforeEach(() => {
  if (typeof globalThis.document === "undefined") {
    (globalThis as unknown as { document: Record<string, unknown> }).document = {
      body: { style: { overflow: "" } },
    };
  }
});

const BRANCHES = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Main Branch" },
];

const SAMPLE_EXPENSES: ExpenseItem[] = [
  {
    id: "a677de11-1111-4111-8111-111111111111",
    branch_id: BRANCHES[0].id,
    category: "electricity",
    amount: 2000,
    expense_date: "2026-12-03",
    payment_method: "cash",
    description: "Electricity bill",
    branch_name: "Main Branch",
  },
  {
    id: "24410411-1111-4111-8111-111111111111",
    branch_id: BRANCHES[0].id,
    category: "salaries",
    amount: 60000,
    expense_date: "2026-12-02",
    payment_method: "bank_transfer",
    description: "Staff salaries",
    branch_name: "Main Branch",
  },
  {
    id: "434cab11-1111-4111-8111-111111111111",
    branch_id: BRANCHES[0].id,
    category: "rent",
    amount: 25000,
    expense_date: "2026-12-01",
    payment_method: "upi",
    description: "Gym rent",
    branch_name: "Main Branch",
  },
  {
    id: "b8d2b811-1111-4111-8111-111111111111",
    branch_id: BRANCHES[0].id,
    category: "marketing",
    amount: 5000,
    expense_date: "2026-12-01",
    payment_method: "card",
    description: "Ads",
    branch_name: "Main Branch",
  },
];

describe("Batch 05 — Expense Analytics & Coverage Boundaries", () => {
  it("preserves valid pre-signup December expenses and hides pre-coverage November", () => {
    const coverageStart = resolveCoverageStartDate(
      SAMPLE_EXPENSES,
      "2026-12-04",
      "2026-12-04"
    );
    expect(coverageStart).toBe("2026-12-01");

    const options = getExpensePeriodOptions("2026-12-04", coverageStart, SAMPLE_EXPENSES);
    const lastMonth = options.find((o) => o.value === "last_month");
    const thisMonth = options.find((o) => o.value === "this_month");

    expect(lastMonth?.hasCoverage).toBe(false);
    expect(thisMonth?.hasCoverage).toBe(true);
    expect(thisMonth?.hasPriorCoverage).toBe(false);

    const monthFiltered = filterExpensesByPeriod(SAMPLE_EXPENSES, thisMonth!);
    expect(monthFiltered).toHaveLength(4);
  });

  it("never fabricates hourly points for today/yesterday and aggregates same-day totals", () => {
    const todayOpt = getExpensePeriodOptions("2026-12-03", "2026-12-01", SAMPLE_EXPENSES).find(
      (o) => o.value === "today"
    )!;
    const todayBuckets = buildExpenseTrendBuckets(
      filterExpensesByPeriod(SAMPLE_EXPENSES, todayOpt),
      todayOpt,
      "2026-12-01"
    );
    expect(todayBuckets).toHaveLength(1);
    expect(todayBuckets[0].amount).toBe(2000);

    const monthOpt = getExpensePeriodOptions("2026-12-03", "2026-12-01", SAMPLE_EXPENSES).find(
      (o) => o.value === "this_month"
    )!;
    const monthBuckets = buildExpenseTrendBuckets(SAMPLE_EXPENSES, monthOpt, "2026-12-01");
    // Dec 1 has 25000 + 5000 = 30000; Dec 2 has 60000; Dec 3 has 2000
    expect(monthBuckets).toHaveLength(3);
    expect(monthBuckets[0].amount).toBe(30000);
    expect(monthBuckets[0].count).toBe(2);
    expect(monthBuckets[1].amount).toBe(60000);
    expect(monthBuckets[2].amount).toBe(2000);
  });

  it("reconciles category breakdown amounts and percentages without division by zero", () => {
    const empty = buildCategoryBreakdown([]);
    expect(empty.total).toBe(0);
    expect(empty.items).toEqual([]);

    const res = buildCategoryBreakdown(SAMPLE_EXPENSES);
    expect(res.total).toBe(92000);
    const sumItems = res.items.reduce((s, i) => s + i.amount, 0);
    expect(sumItems).toBe(92000);
    expect(res.items[0].category).toBe("salaries");
    expect(res.items[0].pct).toBeCloseTo(65.2, 1);
  });
});

describe("Batch 05 — Expenses UI Components", () => {
  it("05-A Main Expenses renders 2 compact KPIs, 2 graphs, Line/Bar toggle, shortcuts, and Recent Expenses", () => {
    const html = renderToString(
      React.createElement(ExpenseOverviewClient, {
        gymId: "gym-1",
        branches: BRANCHES,
        initialExpenses: SAMPLE_EXPENSES,
        canManage: true,
        canDelete: true,
        todayStr: "2026-12-04",
        gymCreatedDate: "2026-12-04",
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Total Expenses");
    expect(html).toContain("Number of Expenses");
    expect(html).toContain(formatINR(92000));
    expect(html).toContain("Expense Trend");
    expect(html).toContain("Expenses by Category");
    expect(html).toContain("Line");
    expect(html).toContain("Bar");
    expect(html).toContain("Expense Reports");
    expect(html).toContain("Manage Categories");
    expect(html).toContain("Recent Expenses");
    expect(html).toContain("View All Expenses");
    expect(html).toContain("/app/gym-1/expenses/all?period=this_month");
    expect(html).not.toContain("Monthly Category Comparison");
  });

  it("05-A surfaces query errors cleanly without showing misleading empty states", () => {
    const html = renderToString(
      React.createElement(ExpenseOverviewClient, {
        gymId: "gym-1",
        branches: BRANCHES,
        initialExpenses: [],
        canManage: true,
        canDelete: false,
        todayStr: "2026-12-04",
        queryError: "Database timeout",
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Unable to load expenses: Database timeout");
  });

  it("05-B All Expenses renders 3 summary cards (Number of Expenses, Largest Category) and hides pagination for <= 1 page", () => {
    const html = renderToString(
      React.createElement(ExpenseLedgerClient, {
        gymId: "gym-1",
        branches: BRANCHES,
        initialExpenses: SAMPLE_EXPENSES,
        canManage: true,
        canDelete: true,
        todayStr: "2026-12-04",
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("All Expenses");
    expect(html).toContain("Total Expenses");
    expect(html).toContain("Number of Expenses");
    expect(html).not.toContain("Expense Vouchers");
    expect(html).toContain("Largest Category");
    expect(html).toContain("Salaries &amp; Payroll");
    expect(html).not.toContain("Previous page");

    // With 12 expenses (> 10 pageSize), pagination appears
    const twelve = Array.from({ length: 12 }, (_, idx) => ({
      ...SAMPLE_EXPENSES[0],
      id: `0000000${idx}-1111-4111-8111-111111111111`,
    }));
    const pagedHtml = renderToString(
      React.createElement(ExpenseLedgerClient, {
        gymId: "gym-1",
        branches: BRANCHES,
        initialExpenses: twelve,
        canManage: true,
        canDelete: true,
        todayStr: "2026-12-04",
      })
    ).replace(/<!-- -->/g, "");

    expect(pagedHtml).toContain("Previous page");
    expect(pagedHtml).toContain(
      'Showing <strong class="text-foreground">1</strong>–<strong class="text-foreground">10</strong> of <strong class="text-foreground">12</strong>'
    );
  });

  it("05-C/D/E Add, Edit, Delete, and View modals render required headings, voucher ref, INR formatting, and action labels", () => {
    const addHtml = renderToString(
      React.createElement(RecordExpenseModal, {
        gymId: "gym-1",
        branches: BRANCHES,
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(addHtml).toContain("Record Expense");
    expect(addHtml).toContain("Save Expense");
    expect(addHtml).toContain("Description / Payee Note");

    const editHtml = renderToString(
      React.createElement(EditExpenseModal, {
        gymId: "gym-1",
        branches: BRANCHES,
        expense: SAMPLE_EXPENSES[0],
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(editHtml).toContain("Edit Expense");
    expect(editHtml).toContain("Voucher Reference");
    expect(editHtml).toContain("#EXP-A677DE");
    expect(editHtml).toContain("Update Expense");
    expect(editHtml).toContain("2000");

    const deleteHtml = renderToString(
      React.createElement(DeleteExpenseModal, {
        gymId: "gym-1",
        expense: SAMPLE_EXPENSES[0],
        canDelete: true,
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(deleteHtml).toContain("Delete Expense");
    expect(deleteHtml).toContain("#EXP-A677DE");
    expect(deleteHtml).toContain("Confirm Delete");
    expect(deleteHtml).toContain("₹2,000.00");
    expect(deleteHtml).not.toContain("৳");

    const viewHtml = renderToString(
      React.createElement(ViewExpenseModal, {
        expense: SAMPLE_EXPENSES[0],
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(viewHtml).toContain("Expense Voucher");
    expect(viewHtml).toContain("#EXP-A677DE");
  });
});
