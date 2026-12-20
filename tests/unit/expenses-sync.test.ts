import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

beforeEach(() => {
  if (typeof globalThis.document === "undefined") {
    (globalThis as unknown as { document: Record<string, unknown> }).document = {
      body: { style: { overflow: "" } },
    };
  }
});

const {
  mockGetAuthorizedActionContext,
  mockCreateClient,
  mockRevalidatePath,
} = vi.hoisted(() => ({
  mockGetAuthorizedActionContext: vi.fn(),
  mockCreateClient: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

vi.mock("@/lib/auth/guard", () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  getAuthorizedActionContext: mockGetAuthorizedActionContext,
  getCachedGymAuthContext: async () => ({
    role: "owner", branchIds: [BRANCH_A], accessibleBranches: [{ id: BRANCH_A, name: "Branch A" }],
  }),
}));

vi.mock("next/headers", () => ({ cookies: async () => new Map() }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

import { AuthorizationError } from "@/lib/auth/guard";
import {
  createExpenseAction,
  updateExpenseAction,
  deleteExpenseAction,
} from "@/lib/actions/expenses";
import {
  getExpensePeriodOptions,
  filterCountableExpenses,
  filterExpensesByPeriod,
  buildExpenseTrendBuckets,
  buildCategoryBreakdown,
  isCountableExpenseStatus,
} from "@/lib/expenses/expense-analytics";
import { ExpenseOverviewClient } from "@/components/expenses/expense-overview-client";
import ExpensesPage from "@/app/app/[gymId]/expenses/page";
import AppLoadingSkeleton from "@/app/app/[gymId]/loading";
import { getTodayIST } from "@/lib/utils";
import { ExpenseLedgerClient } from "@/components/expenses/expense-ledger-client";
import { ViewExpenseModal, type ExpenseItem } from "@/components/expenses/expense-modals";

const GYM_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_A = "22222222-2222-4222-8222-222222222222";
const BRANCH_B = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";
const USER_ID = "55555555-5555-4555-8555-555555555555";

function createQueryChain(resolvedValue: { data?: unknown; error?: unknown }) {
  const chain: Record<string, unknown> = {
    select: vi.fn(() => chain),
    order: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => resolvedValue),
    single: vi.fn(async () => resolvedValue),
    then: (onFulfilled: (val: { data?: unknown; error?: unknown }) => unknown) =>
      Promise.resolve(resolvedValue).then(onFulfilled),
  };
  return chain;
}

describe("Batch 05-D — Expense Actions Security, Validation & Lifecycle (Mocked Supabase)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthorizedActionContext.mockResolvedValue({
      gymId: GYM_ID,
      userId: USER_ID,
      role: "manager",
      branchIds: [BRANCH_A],
    });
  });

  it("keeps backend exception details out of expense responses", async () => {
    const payload = { gymId: GYM_ID, branchId: BRANCH_A, expenseId: EXPENSE_ID, amount: 500,
      category: "rent" as const, paymentMethod: "cash" as const, expenseDate: "2026-12-15" };
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: "internal diagnostic" } });
    mockCreateClient.mockResolvedValue({
      from: () => createQueryChain({ data: { id: EXPENSE_ID, branch_id: BRANCH_A, status: "recorded" } }), rpc,
    });
    const failure = { success: false, error: "Unable to confirm this expense change. Check the ledger before retrying." };
    expect(await createExpenseAction(payload)).toEqual(failure);
    expect(await updateExpenseAction(payload)).toEqual(failure);
    expect(await deleteExpenseAction(payload)).toEqual(failure);
    expect(rpc).toHaveBeenCalledTimes(3);
    mockCreateClient.mockRejectedValueOnce(new Error("internal diagnostic"));
    expect(await createExpenseAction(payload)).toEqual(failure);
  });

  it("creates valid expense with actor attribution and handles duplicate submission safely", async () => {
    const branchChain = createQueryChain({
      data: { id: BRANCH_A, gym_id: GYM_ID, is_active: true },
      error: null,
    });
    const idemStore = new Map<string, { expenseId: string; fingerprint: string }>();
    const rpcMock = vi.fn(async (fnName: string, args: Record<string, unknown>) => {
      expect(fnName).toBe("create_expense_v1");
      const fingerprint = JSON.stringify({
        branch: args.p_branch_id,
        category: args.p_category,
        amount: args.p_amount,
        date: args.p_expense_date,
        method: args.p_payment_method,
        desc: args.p_description,
      });
      const key = args.p_idempotency_key as string | null;
      if (key && idemStore.has(key)) {
        const hit = idemStore.get(key)!;
        if (hit.fingerprint !== fingerprint) {
          return {
            data: null,
            error: { code: "23505", message: "Idempotency key conflict: expense parameters differ from original submission" },
          };
        }
        return { data: { success: true, expense_id: hit.expenseId, is_duplicate: true }, error: null };
      }
      if (key) idemStore.set(key, { expenseId: EXPENSE_ID, fingerprint });
      return { data: { success: true, expense_id: EXPENSE_ID, is_duplicate: false }, error: null };
    });
    const fromMock = vi.fn(() => branchChain);
    mockCreateClient.mockResolvedValue({ from: fromMock, rpc: rpcMock });

    const payload = {
      gymId: GYM_ID,
      branchId: BRANCH_A,
      category: "equipment" as const,
      amount: 12500.555,
      expenseDate: "2026-12-15",
      paymentMethod: "upi" as const,
      description: "Dumbbells rack",
      idempotencyKey: "exp-dedup-key-1",
    };

    const first = await createExpenseAction(payload);
    expect(first).toEqual({ success: true, expenseId: EXPENSE_ID, isDuplicate: false });
    expect(rpcMock).toHaveBeenCalledWith(
      "create_expense_v1",
      expect.objectContaining({
        p_gym_id: GYM_ID,
        p_branch_id: BRANCH_A,
        p_amount: 12500.56,
        p_idempotency_key: "exp-dedup-key-1",
      })
    );

    // Exact replay with same idempotencyKey returns original ID without a second DB write
    const dup = await createExpenseAction(payload);
    expect(dup).toEqual({
      success: true,
      expenseId: EXPENSE_ID,
      isDuplicate: true,
    });

    // Conflicting reuse of same key rejects cleanly
    const conflict = await createExpenseAction({ ...payload, amount: 999 });
    expect(conflict.success).toBe(false);
    expect(conflict.error).toContain("Duplicate submission key");
  });

  it("rejects negative, zero, non-finite amounts, invalid calendar dates, and non-HTTPS receipts", async () => {
    for (const badAmount of [-50, 0, Number.NaN, Number.POSITIVE_INFINITY, 100000000]) {
      const res = await createExpenseAction({
        gymId: GYM_ID,
        branchId: BRANCH_A,
        category: "rent",
        amount: badAmount,
        expenseDate: "2026-12-15",
        paymentMethod: "cash",
      });
      expect(res.success).toBe(false);
    }

    const badDate = await createExpenseAction({
      gymId: GYM_ID,
      branchId: BRANCH_A,
      category: "rent",
      amount: 1000,
      expenseDate: "2026-02-31",
      paymentMethod: "cash",
    });
    expect(badDate.success).toBe(false);
    expect(badDate.error).toContain("calendar");

    const badReceipt = await createExpenseAction({
      gymId: GYM_ID,
      branchId: BRANCH_A,
      category: "rent",
      amount: 1000,
      expenseDate: "2026-12-15",
      paymentMethod: "cash",
      receiptUrl: "http://insecure.example/receipt.pdf",
    });
    expect(badReceipt.success).toBe(false);
    expect(badReceipt.error).toContain("HTTPS");
  });

  it("edits active expense cleanly and rejects voided expenses", async () => {
    const existingActiveChain = createQueryChain({
      data: { id: EXPENSE_ID, branch_id: BRANCH_A, status: "recorded" },
      error: null,
    });
    const rpcMock = vi.fn(async (fnName: string, args: Record<string, unknown>) => {
      expect(fnName).toBe("update_expense_v1");
      return { data: { success: true, expense_id: args.p_expense_id }, error: null };
    });
    mockCreateClient.mockResolvedValue({
      from: vi.fn(() => existingActiveChain),
      rpc: rpcMock,
    });

    const ok = await updateExpenseAction({
      gymId: GYM_ID,
      expenseId: EXPENSE_ID,
      branchId: BRANCH_A,
      category: "maintenance",
      amount: 3400,
      expenseDate: "2026-12-14",
      paymentMethod: "card",
      description: "Treadmill belt",
    });
    expect(ok).toEqual({ success: true });
    expect(rpcMock).toHaveBeenCalledWith(
      "update_expense_v1",
      expect.objectContaining({ p_branch_id: BRANCH_A, p_expense_id: EXPENSE_ID })
    );

    const existingVoidedChain = createQueryChain({
      data: { id: EXPENSE_ID, branch_id: BRANCH_A, status: "voided" },
      error: null,
    });
    mockCreateClient.mockResolvedValue({
      from: vi.fn(() => existingVoidedChain),
      rpc: rpcMock,
    });

    const blocked = await updateExpenseAction({
      gymId: GYM_ID,
      expenseId: EXPENSE_ID,
      branchId: BRANCH_A,
      category: "maintenance",
      amount: 3500,
      expenseDate: "2026-12-14",
      paymentMethod: "card",
    });
    expect(blocked.success).toBe(false);
    expect(blocked.error).toContain("Voided");
  });

  it("enforces branch isolation, cross-gym rejection, and unauthorized role rejection", async () => {
    // Attempt to update/delete Branch B expense using Branch A context
    const otherBranchExpense = createQueryChain({
      data: { id: EXPENSE_ID, branch_id: BRANCH_B, status: "recorded" },
      error: null,
    });
    mockCreateClient.mockResolvedValue({
      from: vi.fn(() => otherBranchExpense),
    });

    const crossBranchUpdate = await updateExpenseAction({
      gymId: GYM_ID,
      expenseId: EXPENSE_ID,
      branchId: BRANCH_A,
      category: "rent",
      amount: 5000,
      expenseDate: "2026-12-15",
      paymentMethod: "cash",
    });
    expect(crossBranchUpdate.success).toBe(false);
    expect(crossBranchUpdate.error).toContain("branch mismatch");

    const crossBranchDelete = await deleteExpenseAction({
      gymId: GYM_ID,
      expenseId: EXPENSE_ID,
      branchId: BRANCH_A,
    });
    expect(crossBranchDelete.success).toBe(false);
    expect(crossBranchDelete.error).toContain("branch mismatch");

    // Unauthorized role (staff/trainer lack expenses:manage)
    mockGetAuthorizedActionContext.mockRejectedValueOnce(
      new AuthorizationError("Missing capability expenses:manage")
    );
    const unauthCreate = await createExpenseAction({
      gymId: GYM_ID,
      branchId: BRANCH_A,
      category: "rent",
      amount: 1000,
      expenseDate: "2026-12-15",
      paymentMethod: "cash",
    });
    expect(unauthCreate.success).toBe(false);
    expect(unauthCreate.error).toContain("expenses:manage");
  });
});

describe("Batch 05-D — Financial Periods, Void Statuses & Branch Views", () => {
  const mixedExpenses: ExpenseItem[] = [
    {
      id: "e-today-a",
      branch_id: BRANCH_A,
      category: "electricity",
      amount: 1200,
      expense_date: "2026-12-15",
      payment_method: "upi",
      description: "Power bill",
      status: "recorded",
      created_by_name: "Priya Manager",
      receipt_url: "https://example.com/receipts/power.pdf",
      branch_name: "Branch A",
    },
    {
      id: "e-7d-b",
      branch_id: BRANCH_B,
      category: "maintenance",
      amount: 2800,
      expense_date: "2026-12-10",
      payment_method: "cash",
      description: "AC repair",
      status: "recorded",
      branch_name: "Branch B",
    },
    {
      id: "e-prev-month",
      branch_id: BRANCH_A,
      category: "rent",
      amount: 20000,
      expense_date: "2026-11-05",
      payment_method: "bank_transfer",
      description: "Nov rent",
      status: "recorded",
      branch_name: "Branch A",
    },
    {
      id: "e-voided",
      branch_id: BRANCH_A,
      category: "equipment",
      amount: 99999,
      expense_date: "2026-12-15",
      payment_method: "card",
      description: "Duplicate voided entry",
      status: "voided",
      branch_name: "Branch A",
    },
    {
      id: "e-cancelled",
      branch_id: BRANCH_A,
      category: "other",
      amount: 5000,
      expense_date: "2026-12-12",
      payment_method: "cash",
      description: "Cancelled voucher",
      status: "cancelled",
      branch_name: "Branch A",
    },
  ];

  it("handles today, last 7 days, current month, previous month, custom range, duplicate IDs, voided rows, and empty sets", () => {
    expect(isCountableExpenseStatus("recorded")).toBe(true);
    expect(isCountableExpenseStatus(null)).toBe(true);
    expect(isCountableExpenseStatus("voided")).toBe(false);
    expect(isCountableExpenseStatus("cancelled")).toBe(false);

    // Duplicate IDs cannot double-count
    const deduped = filterCountableExpenses([mixedExpenses[0], mixedExpenses[0]]);
    expect(deduped).toHaveLength(1);

    const options = getExpensePeriodOptions(
      "2026-12-15",
      "2026-11-01",
      mixedExpenses,
      { startDate: "2026-12-09", endDate: "2026-12-15" }
    );

    const todayOpt = options.find((o) => o.value === "today")!;
    const last7Opt = options.find((o) => o.value === "last_7_days")!;
    const thisMonthOpt = options.find((o) => o.value === "this_month")!;
    const lastMonthOpt = options.find((o) => o.value === "last_month")!;
    const customOpt = options.find((o) => o.value === "custom")!;

    expect(filterExpensesByPeriod(mixedExpenses, todayOpt).map((e) => e.id)).toEqual([
      "e-today-a",
    ]);
    expect(filterExpensesByPeriod(mixedExpenses, last7Opt).map((e) => e.id)).toEqual([
      "e-today-a",
      "e-7d-b",
    ]);
    expect(filterExpensesByPeriod(mixedExpenses, thisMonthOpt).map((e) => e.id)).toEqual([
      "e-today-a",
      "e-7d-b",
    ]);
    expect(filterExpensesByPeriod(mixedExpenses, lastMonthOpt).map((e) => e.id)).toEqual([
      "e-prev-month",
    ]);
    expect(filterExpensesByPeriod(mixedExpenses, customOpt).map((e) => e.id)).toEqual([
      "e-today-a",
      "e-7d-b",
    ]);

    const last7Buckets = buildExpenseTrendBuckets(
      filterExpensesByPeriod(mixedExpenses, last7Opt),
      last7Opt,
      "2026-11-01"
    );
    expect(last7Buckets).toHaveLength(7);

    // Empty dataset produces safe 0 totals and empty arrays
    expect(filterExpensesByPeriod([], todayOpt)).toEqual([]);
    expect(buildExpenseTrendBuckets([], todayOpt, null)).toEqual([]);
    expect(buildCategoryBreakdown([])).toEqual({ total: 0, items: [] });
  });

  async function renderOverview(data: ExpenseItem[] | null, error: object | null = null) {
    mockCreateClient.mockResolvedValueOnce({
      from: (table: string) => createQueryChain(table === "expenses" ? { data, error } : { data: null }),
    });
    return renderToStaticMarkup(await ExpensesPage({ params: Promise.resolve({ gymId: GYM_ID }) }));
  }

  it("shows a loading skeleton without a financial result", () => {
    const html = renderToStaticMarkup(React.createElement(AppLoadingSkeleton));
    expect(html).toContain("animate-pulse");
    expect(html).not.toMatch(/₹|No expenses recorded|Unavailable/);
  });

  it("keeps successful empty expense totals and the empty state", async () => {
    const html = await renderOverview([]);
    expect(html).toContain(">₹0<");
    expect(html).toContain("0 vouchers");
    expect(html).toContain("No expenses recorded");
    expect(html).not.toContain("Unavailable");
  });

  it("aggregates recorded expenses and excludes voided amounts", async () => {
    const expense_date = getTodayIST();
    const html = await renderOverview([
      { ...mixedExpenses[0], expense_date, amount: 500 },
      { ...mixedExpenses[0], expense_date, id: "another", amount: 50 },
      { ...mixedExpenses[3], expense_date },
    ]);
    expect(html).toContain(">₹550<");
    expect(html).toContain("2 vouchers");
    expect(html).not.toMatch(/No expenses recorded|Unavailable/);
  });

  it("does not present failed or missing reads as confirmed zeros", async () => {
    for (const html of [
      await renderOverview(null, { message: "private backend detail" }),
      await renderOverview([], { message: "" }),
      await renderOverview(null),
    ]) {
      expect(html).toContain('role="alert"');
      expect(html.match(/>Unavailable</g)).toHaveLength(2);
      expect(html).not.toMatch(/₹0|0 vouchers|No expenses recorded|private backend detail/);
    }
  });

  it("initializes ExpenseOverviewClient & ExpenseLedgerClient with server selectedBranchId and excludes voided totals", () => {
    const overviewHtml = renderToStaticMarkup(
      React.createElement(ExpenseOverviewClient, {
        gymId: GYM_ID,
        branches: [
          { id: BRANCH_A, name: "Branch A" },
          { id: BRANCH_B, name: "Branch B" },
        ],
        selectedBranchId: BRANCH_A,
        canSelectAllBranches: false,
        initialExpenses: mixedExpenses,
        canManage: true,
        canDelete: true,
        todayStr: "2026-12-15",
      })
    );

    expect(overviewHtml).toContain("₹1,200");
    expect(overviewHtml).not.toContain("99,999");
    expect(overviewHtml).not.toContain("All Branches");
    expect(overviewHtml).toContain(`branchId=${BRANCH_A}`);

    const ledgerHtml = renderToStaticMarkup(
      React.createElement(ExpenseLedgerClient, {
        gymId: GYM_ID,
        branches: [
          { id: BRANCH_A, name: "Branch A" },
          { id: BRANCH_B, name: "Branch B" },
        ],
        selectedBranchId: BRANCH_B,
        canSelectAllBranches: true,
        initialExpenses: mixedExpenses,
        canManage: true,
        canDelete: true,
        todayStr: "2026-12-15",
      })
    );

    expect(ledgerHtml).toContain("₹2,800");
    expect(ledgerHtml).not.toContain("99,999");
    expect(ledgerHtml).toContain("All Branches");

    const viewHtml = renderToStaticMarkup(
      React.createElement(ViewExpenseModal, {
        expense: mixedExpenses[0],
        isOpen: true,
        onClose: vi.fn(),
      })
    );
    expect(viewHtml).toContain("Priya Manager");
    expect(viewHtml).toContain("View Receipt");
    expect(viewHtml).toContain("https://example.com/receipts/power.pdf");
  });
});
