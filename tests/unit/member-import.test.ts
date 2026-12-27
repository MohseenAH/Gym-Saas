import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseCsv } from "@/lib/utils";
import {
  previewBulkImportMembersAction,
  bulkImportMembersAction,
  type BulkImportRowPayload,
} from "@/lib/actions/members";
import {
  autoBalanceRowFees,
  buildFinalImportPayloads,
  resolveInFileDuplicatesKeepLatest,
  validateMigrationRows,
} from "@/lib/migration/row-validator";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

let mockAuthContext: {
  userId: string;
  gymId: string;
  role: "owner" | "manager" | "staff" | "trainer" | "partner" | "member";
  branchIds: string[];
  branches: Array<{ id: string; name: string }>;
  accessibleBranches: Array<{ id: string; name: string }>;
  gymUser: {
    id: string;
    role: string;
    status: string;
    user_branch_access: Array<{ branch_id: string }>;
  } | null;
};

vi.mock("@/lib/auth/guard", () => {
  class MockAuthorizationError extends Error {
    statusCode = 403;
    constructor(message: string) {
      super(message);
      this.name = "AuthorizationError";
    }
  }
  return {
    AuthorizationError: MockAuthorizationError,
    getAuthorizedActionContext: vi.fn().mockImplementation(async () => mockAuthContext),
  };
});

let mockBranches: Array<{ id: string; name: string; gym_id: string; is_active: boolean }> = [];
let mockPlans: Array<{
  id: string;
  name: string;
  price: number;
  duration_days: number;
  branch_id: string;
  is_active: boolean;
}> = [];
let mockExistingMembers: Array<{
  id: string;
  full_name: string;
  phone: string;
  branch_id: string;
  branches: { id: string; name: string; gym_id: string };
}> = [];
let mockExistingDbError: { message: string } | null = null;
let mockRpcCalls: Array<{
  fnName: string;
  args: { p_gym_id: string; p_branch_id: string; p_rows: unknown[] };
}> = [];
let mockRpcOutcomeGenerator:
  | ((args: {
      p_gym_id: string;
      p_branch_id: string;
      p_rows: Array<Record<string, unknown>>;
    }) => { data: unknown; error: { message: string } | null })
  | null = null;

function createFilterChain(initialRows: Record<string, unknown>[], tableError: { message: string } | null = null) {
  let rows = [...initialRows];
  const chain: Record<string, unknown> = {
    eq(col: string, val: unknown) {
      if (col === "branches.gym_id") {
        rows = rows.filter((r) => {
          const br = r.branches as { gym_id?: string } | undefined;
          return br?.gym_id === val;
        });
      } else {
        rows = rows.filter((r) => r[col] === val);
      }
      return chain;
    },
    in(col: string, vals: unknown[]) {
      rows = rows.filter((r) => vals.includes(r[col]));
      return chain;
    },
    limit(n: number) {
      rows = rows.slice(0, n);
      return chain;
    },
    maybeSingle() {
      return Promise.resolve({
        data: tableError ? null : rows[0] ?? null,
        error: tableError,
      });
    },
    then(resolve: (res: { data: unknown; error: { message: string } | null }) => void) {
      resolve({ data: tableError ? null : rows, error: tableError });
    },
  };
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockImplementation(async () => ({
    from: (table: string) => {
      if (table === "branches") {
        return {
          select: () => createFilterChain(mockBranches as unknown as Record<string, unknown>[]),
        };
      }
      if (table === "membership_plans") {
        return {
          select: () => createFilterChain(mockPlans as unknown as Record<string, unknown>[]),
        };
      }
      if (table === "members") {
        return {
          select: () =>
            createFilterChain(
              mockExistingMembers as unknown as Record<string, unknown>[],
              mockExistingDbError
            ),
        };
      }
      return {
        select: () => createFilterChain([]),
      };
    },
    rpc: vi.fn().mockImplementation(async (fnName: string, args: { p_gym_id: string; p_branch_id: string; p_rows: Array<Record<string, unknown>> }) => {
      mockRpcCalls.push({ fnName, args });
      if (mockRpcOutcomeGenerator) {
        return mockRpcOutcomeGenerator(args);
      }
      const data = args.p_rows.map((r, idx) => ({
        row_index: idx + 1,
        row_id: r.row_id,
        status: "imported",
        member_id: `mem-${idx + 1}`,
      }));
      return { data, error: null };
    }),
  })),
}));

const gymId = "11111111-1111-4111-8111-111111111111";
const branchId = "22222222-2222-4222-8222-222222222222";
const siblingBranchId = "33333333-3333-4333-8333-333333333333";
const planMonthlyId = "44444444-4444-4444-8444-444444444444";

describe("QM-01 Quick Member Migration Server Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthContext = {
      userId: "user-owner",
      gymId,
      role: "owner",
      branchIds: [],
      branches: [
        { id: branchId, name: "Downtown Branch" },
        { id: siblingBranchId, name: "East Branch" },
      ],
      accessibleBranches: [
        { id: branchId, name: "Downtown Branch" },
        { id: siblingBranchId, name: "East Branch" },
      ],
      gymUser: {
        id: "gu-1",
        role: "owner",
        status: "active",
        user_branch_access: [],
      },
    };
    mockBranches = [
      { id: branchId, name: "Downtown Branch", gym_id: gymId, is_active: true },
      { id: siblingBranchId, name: "East Branch", gym_id: gymId, is_active: true },
    ];
    mockPlans = [
      {
        id: planMonthlyId,
        name: "Monthly Standard",
        price: 1500,
        duration_days: 30,
        branch_id: branchId,
        is_active: true,
      },
    ];
    mockExistingMembers = [];
    mockExistingDbError = null;
    mockRpcCalls = [];
    mockRpcOutcomeGenerator = null;
  });

  describe("CSV Parsing (parseCsv)", () => {
    it("parses standard CSV with header and data rows", () => {
      const csv = `Full Name,Phone,Email,Notes\nRahul Sharma,9876543210,rahul@example.com,Morning Batch\nPriya Patel,9876543211,priya@example.com,Evening`;
      const rows = parseCsv(csv);
      expect(rows).toHaveLength(2);
      expect(rows[0]["Full Name"]).toBe("Rahul Sharma");
      expect(rows[1]["Full Name"]).toBe("Priya Patel");
    });

    it("handles quoted commas, escaped quotes, CRLF, and empty rows", () => {
      const csv = `Full Name,Phone,Notes\r\n"Sharma, ""Beast""",9876543210,"Locker 4, morning"\r\n`;
      const rows = parseCsv(csv);
      expect(rows).toHaveLength(1);
      expect(rows[0]["Full Name"]).toBe('Sharma, "Beast"');
      expect(rows[0].Notes).toBe("Locker 4, morning");
    });
  });

  describe("Preview Validation, Plan Prerequisites, Lifecycle & Financials", () => {
    it("blocks preview with requiresPlanCreation=true when destination branch has 0 active plans", async () => {
      mockPlans = [
        {
          id: planMonthlyId,
          name: "Inactive Old Plan",
          price: 1500,
          duration_days: 30,
          branch_id: branchId,
          is_active: false,
        },
      ];

      const res = await previewBulkImportMembersAction(gymId, branchId, [
        { "Full Name": "Rahul Sharma", Phone: "9876543210" },
      ]);

      expect(res.success).toBe(true);
      expect(res.requiresPlanCreation).toBe(true);
      expect(res.canProceed).toBe(false);
      expect(res.suggestedStandardPlans?.length).toBeGreaterThan(0);
    });

    it("matches active plan case-insensitively, classifies expired/upcoming/active dates, and reconciles opening balances", async () => {
      const res = await previewBulkImportMembersAction(gymId, branchId, [
        {
          "Full Name": "Rahul Sharma",
          Phone: "+91 98765 43210",
          "Joining Date": "2025-01-10",
          "Membership Plan": "  monthly standard ",
          "Start Date": "2026-01-01",
          "Expiry Date": "2026-01-30", // expired historical membership
          "Amount to Pay": "1500",
          "Previously Paid": "1000",
          "Pending Dues": "500",
        },
        {
          "Full Name": "Priya Future",
          Phone: "9876543211",
          "Membership Plan": "Monthly Standard",
          "Start Date": "2099-01-01",
          "Expiry Date": "2099-01-30",
        },
      ]);

      expect(res.success).toBe(true);
      expect(res.summary.validCount).toBe(2);
      expect(res.summary.expiredCount).toBe(1);
      expect(res.summary.upcomingCount).toBe(1);
      expect(res.summary.unknownFinancialCount).toBe(1);

      expect(res.rows[0].parsed.planId).toBe(planMonthlyId);
      expect(res.rows[0].parsed.effectiveStatus).toBe("expired");
      expect(res.rows[0].parsed.agreedFee).toBe(1500);
      expect(res.rows[0].parsed.openingPaidAmount).toBe(1000);
      expect(res.rows[0].parsed.openingDueAmount).toBe(500);
      expect(res.rows[0].parsed.isFinancialUnknown).toBe(false);

      // Unknown financial balances stay null, never 0
      expect(res.rows[1].parsed.effectiveStatus).toBe("upcoming");
      expect(res.rows[1].parsed.agreedFee).toBeNull();
      expect(res.rows[1].parsed.openingPaidAmount).toBeNull();
      expect(res.rows[1].parsed.openingDueAmount).toBeNull();
      expect(res.rows[1].parsed.isFinancialUnknown).toBe(true);
    });

    it("flags unmatched plan, future joining date, ambiguous numeric dates, and mismatched opening dues", async () => {
      const res = await previewBulkImportMembersAction(gymId, branchId, [
        {
          "Full Name": "Unmatched User",
          Phone: "9876543210",
          "Membership Plan": "VIP Annual",
          "Start Date": "2026-11-01",
          "Expiry Date": "2027-10-31",
        },
        {
          "Full Name": "Bad Finances",
          Phone: "9876543211",
          "Membership Plan": "Monthly Standard",
          "Start Date": "2026-11-01",
          "Expiry Date": "2026-11-30",
          "Amount to Pay": "1500",
          "Previously Paid": "500",
          "Pending Dues": "400", // does not equal 1000
        },
        {
          "Full Name": "Ambiguous Date",
          Phone: "9876543212",
          "Joining Date": "03/04/2026",
        },
      ]);

      expect(res.success).toBe(true);
      expect(res.summary.validCount).toBe(1);
      expect(res.summary.invalidCount).toBe(2);
      expect(res.summary.unmatchedPlanCount).toBe(1);
      expect(res.rows[0].reasons[0]).toContain("No matching active plan");
      expect(res.rows[1].reasons[0]).toContain("Opening amounts do not reconcile");
      expect(res.rows[2].status).toBe("VALID");
      expect(res.rows[2].parsed.joiningDate).toBe("2026-04-03");
    });

    it("detects existing members across gym without exposing sibling member name or branch name", async () => {
      mockExistingMembers = [
        {
          id: "mem-sibling",
          full_name: "Secret Sibling Name",
          phone: "+91 98765 43210",
          branch_id: siblingBranchId,
          branches: { id: siblingBranchId, name: "Secret East Branch", gym_id: gymId },
        },
      ];

      const res = await previewBulkImportMembersAction(gymId, branchId, [
        { "Full Name": "New Entry", Phone: "9876543210" },
        { "Full Name": "Brand New Member", Phone: "9876543219" },
      ]);

      expect(res.success).toBe(true);
      expect(res.rows[0].status).toBe("ALREADY_EXISTS");
      const reasonJoined = res.rows[0].reasons.join(" ");
      expect(reasonJoined).toContain("Possible duplicate in gym");
      expect(reasonJoined).not.toContain("Secret Sibling Name");
      expect(reasonJoined).not.toContain("Secret East Branch");
      expect(res.rows[1].status).toBe("VALID");
    });

    it("fails closed when database existing-member verification query errors", async () => {
      mockExistingDbError = { message: "connection timeout" };

      const res = await previewBulkImportMembersAction(gymId, branchId, [
        { "Full Name": "Valid User", Phone: "9876543210" },
      ]);

      expect(res.success).toBe(false);
      expect(res.error).toContain("connection timeout");
    });
  });

  describe("RPC Execution, Retry Idempotency, Access Denial & 500-row Boundary", () => {
    it("calls quick_import_members_v1 RPC with canonical fields, preserves null financials, and handles partial failures/retries", async () => {
      const stableRow1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
      const stableRow2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";

      mockRpcOutcomeGenerator = () => ({
        data: [
          { row_index: 1, row_id: stableRow1, status: "imported", member_id: "mem-1" },
          {
            row_index: 2,
            row_id: stableRow2,
            status: "failed",
            reason: "Membership plan mismatch",
            code: "INVALID_PLAN",
          },
        ],
        error: null,
      });

      const payload: BulkImportRowPayload[] = [
        {
          rowId: stableRow1,
          rowIndex: 1,
          sourceRowNumber: 2,
          raw: {
            full_name: "Rohit Sharma",
            phone: "9876543210",
            email: "rohit@example.com",
            joining_date: "2026-01-15",
            plan_name: "Monthly Standard",
            start_date: "2026-11-01",
            expiry_date: "2026-11-30",
            agreed_fee: "1500",
            opening_paid_amount: "1000",
            opening_due_amount: "500",
            payment_status: "",
            notes: "Opening dues ok",
          },
          full_name: "Rohit Sharma",
          phone: "9876543210",
          email: "rohit@example.com",
          notes: "Opening dues ok",
          joining_date: "2026-01-15",
          plan_id: planMonthlyId,
          start_date: "2026-11-01",
          end_date: "2026-11-30",
          agreed_fee: 1500,
          opening_paid_amount: 1000,
          opening_due_amount: 500,
        },
        {
          rowId: stableRow2,
          rowIndex: 2,
          sourceRowNumber: 3,
          raw: {
            full_name: "Virat K",
            phone: "9876543211",
            email: "",
            joining_date: "",
            plan_name: "Monthly Standard",
            start_date: "2026-11-01",
            expiry_date: "2026-11-30",
            agreed_fee: "",
            opening_paid_amount: "",
            opening_due_amount: "",
            payment_status: "",
            notes: "",
          },
          full_name: "Virat K",
          phone: "9876543211",
          email: null,
          notes: null,
          joining_date: null,
          plan_id: planMonthlyId,
          start_date: "2026-11-01",
          end_date: "2026-11-30",
          agreed_fee: null,
          opening_paid_amount: null,
          opening_due_amount: null,
        },
      ];

      const res = await bulkImportMembersAction(gymId, branchId, payload);

      expect(res.success).toBe(true);
      expect(res.importedCount).toBe(1);
      expect(res.failedCount).toBe(1);
      expect(res.failedRows).toHaveLength(1);
      expect(res.failedRows[0].rowId).toBe(stableRow2);
      expect(res.failedRows[0].raw.full_name).toBe("Virat K");

      expect(mockRpcCalls).toHaveLength(1);
      expect(mockRpcCalls[0].fnName).toBe("quick_import_members_v1");
      expect(mockRpcCalls[0].args.p_gym_id).toBe(gymId);
      expect(mockRpcCalls[0].args.p_branch_id).toBe(branchId);
      expect(mockRpcCalls[0].args.p_rows[0]).toEqual({
        row_id: stableRow1,
        full_name: "Rohit Sharma",
        phone: "9876543210",
        email: "rohit@example.com",
        notes: "Opening dues ok",
        joining_date: "2026-01-15",
        plan_id: planMonthlyId,
        start_date: "2026-11-01",
        end_date: "2026-11-30",
        agreed_fee: "1500",
        opening_paid_amount: "1000",
        opening_due_amount: "500",
      });
      // Blank balances are passed as null, NOT "0"
      expect((mockRpcCalls[0].args.p_rows[1] as Record<string, unknown>).agreed_fee).toBeNull();
      expect((mockRpcCalls[0].args.p_rows[1] as Record<string, unknown>).opening_paid_amount).toBeNull();
      expect((mockRpcCalls[0].args.p_rows[1] as Record<string, unknown>).opening_due_amount).toBeNull();

      // Safe retry reusing same rowId counts already_imported
      mockRpcOutcomeGenerator = () => ({
        data: [
          { row_index: 1, row_id: stableRow1, status: "already_imported", member_id: "mem-1" },
          { row_index: 2, row_id: stableRow2, status: "imported", member_id: "mem-2" },
        ],
        error: null,
      });

      const retryRes = await bulkImportMembersAction(gymId, branchId, payload);
      expect(retryRes.success).toBe(true);
      expect(retryRes.alreadyImportedCount).toBe(1);
      expect(retryRes.importedCount).toBe(1);
      expect(retryRes.failedCount).toBe(0);
    });

    it("denies staff, trainer, partner, and unmapped manager access cleanly", async () => {
      for (const deniedRole of ["staff", "trainer", "partner", "member"] as const) {
        mockAuthContext.role = deniedRole;
        mockAuthContext.gymUser = {
          id: "gu-x",
          role: deniedRole,
          status: "active",
          user_branch_access: [{ branch_id: branchId }],
        };

        const previewDenied = await previewBulkImportMembersAction(gymId, branchId, [
          { "Full Name": "Test", Phone: "9876543210" },
        ]);
        expect(previewDenied.success).toBe(false);
        expect(previewDenied.error).toContain("authorized");
        expect(mockRpcCalls).toHaveLength(0);
      }

      // Manager without branch mapping must fail closed
      mockAuthContext.role = "manager";
      mockAuthContext.gymUser = {
        id: "gu-mgr",
        role: "manager",
        status: "active",
        user_branch_access: [],
      };
      const unmappedPreview = await previewBulkImportMembersAction(gymId, branchId, [
        { "Full Name": "Test", Phone: "9876543210" },
      ]);
      expect(unmappedPreview.success).toBe(false);
      expect(unmappedPreview.error).toContain("branch authorization");

      // Manager mapped only to siblingBranchId denied access to branchId
      mockAuthContext.gymUser.user_branch_access = [{ branch_id: siblingBranchId }];
      const crossBranchImport = await bulkImportMembersAction(gymId, branchId, [
        {
          rowId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
          rowIndex: 1,
          sourceRowNumber: 2,
          raw: {
            full_name: "Test",
            phone: "9876543210",
            email: "",
            joining_date: "",
            plan_name: "",
            start_date: "",
            expiry_date: "",
            agreed_fee: "",
            opening_paid_amount: "",
            opening_due_amount: "",
            payment_status: "",
            notes: "",
          },
          full_name: "Test",
          phone: "9876543210",
          email: null,
          notes: null,
          joining_date: null,
          plan_id: null,
          start_date: null,
          end_date: null,
          agreed_fee: null,
          opening_paid_amount: null,
          opening_due_amount: null,
        },
      ]);
      expect(crossBranchImport.success).toBe(false);
      expect(mockRpcCalls).toHaveLength(0);
    });

    it("processes 500-row preview + RPC payload within payload limits and rejects 501 rows", async () => {
      const fiveHundredRows = Array.from({ length: 500 }, (_, i) => ({
        "Full Name": `Pilot Member ${i + 1}`,
        Phone: `98765${String(i).padStart(5, "0")}`,
        "Joining Date": "2026-01-15",
        "Membership Plan": "Monthly Standard",
        "Start Date": "2026-11-01",
        "Expiry Date": "2026-11-30",
        "Amount to Pay": "1500",
        "Previously Paid": "1000",
        "Pending Dues": "500",
      }));

      const t0 = performance.now();
      const preview = await previewBulkImportMembersAction(gymId, branchId, fiveHundredRows);
      const previewMs = performance.now() - t0;

      expect(preview.success).toBe(true);
      expect(preview.summary.validCount).toBe(500);
      expect(previewMs).toBeLessThan(2000);

      const payloads: BulkImportRowPayload[] = preview.rows.map((r) => ({
        rowId: r.rowId,
        rowIndex: r.rowIndex,
        sourceRowNumber: r.sourceRowNumber,
        raw: r.raw,
        full_name: r.parsed.fullName,
        phone: r.parsed.phone,
        email: r.parsed.email,
        notes: r.parsed.notes,
        joining_date: r.parsed.joiningDate,
        plan_id: r.parsed.planId,
        start_date: r.parsed.startDate,
        end_date: r.parsed.endDate,
        agreed_fee: r.parsed.agreedFee,
        opening_paid_amount: r.parsed.openingPaidAmount,
        opening_due_amount: r.parsed.openingDueAmount,
      }));

      const execRes = await bulkImportMembersAction(gymId, branchId, payloads);
      expect(execRes.success).toBe(true);
      expect(execRes.importedCount).toBe(500);
      expect(execRes.payloadBytes).toBeGreaterThan(0);
      expect(execRes.payloadBytes!).toBeLessThan(950_000);

      // 501st row rejected cleanly
      const overLimit = await bulkImportMembersAction(gymId, branchId, [
        ...payloads,
        { ...payloads[0], phone: "9999999999", rowId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
      ]);
      expect(overLimit.success).toBe(false);
      expect(overLimit.error).toContain("Cannot import more than 500 rows at once");
    });

    it("rejects empty parameters cleanly", async () => {
      const missingIds = await bulkImportMembersAction("", branchId, []);
      expect(missingIds.success).toBe(false);
      expect(missingIds.error).toContain("Gym ID and destination Branch ID are required");

      const emptyRows = await bulkImportMembersAction(gymId, branchId, []);
      expect(emptyRows.success).toBe(false);
      expect(emptyRows.error).toContain("No valid rows provided");
    });
  });

  describe("V2.1 Inline Defect & Duplicate Row Validator", () => {
    const emptyRaw = {
      full_name: "",
      phone: "",
      email: "",
      joining_date: "",
      plan_name: "",
      start_date: "",
      expiry_date: "",
      agreed_fee: "",
      opening_paid_amount: "",
      opening_due_amount: "",
      payment_status: "",
      notes: "",
    };
    const plans = [
      { id: "p-1m", name: "1 Month Plan", price: 1000, duration_days: 30 },
    ];

    it("fixing a 9-digit phone turns an invalid row valid", () => {
      const bad = validateMigrationRows({
        inputs: [
          {
            rowId: "r-1",
            sourceRowNumber: 2,
            raw: { ...emptyRaw, full_name: "Aarav Rao", phone: "987654321" },
          },
        ],
        activePlans: plans,
      });
      expect(bad[0].status).toBe("INVALID");

      const fixed = validateMigrationRows({
        inputs: [
          {
            rowId: "r-1",
            sourceRowNumber: 2,
            raw: { ...emptyRaw, full_name: "Aarav Rao", phone: "9876543210" },
          },
        ],
        activePlans: plans,
      });
      expect(fixed[0].status).toBe("VALID");
      expect(fixed[0].parsed.phone).toBe("9876543210");
    });

    it("editing a duplicate phone clears the in-file duplicate flag on both rows", () => {
      const dupRun = validateMigrationRows({
        inputs: [
          { rowId: "r-1", sourceRowNumber: 2, raw: { ...emptyRaw, full_name: "One", phone: "9876543210" } },
          { rowId: "r-2", sourceRowNumber: 3, raw: { ...emptyRaw, full_name: "Two", phone: "9876543210" } },
        ],
        activePlans: plans,
      });
      expect(dupRun[1].isInFileDuplicate).toBe(true);
      expect(dupRun[1].status).toBe("INVALID");

      const resolved = validateMigrationRows({
        inputs: [
          { rowId: "r-1", sourceRowNumber: 2, raw: { ...emptyRaw, full_name: "One", phone: "9876543210" } },
          { rowId: "r-2", sourceRowNumber: 3, raw: { ...emptyRaw, full_name: "Two", phone: "9876543211" } },
        ],
        activePlans: plans,
      });
      expect(resolved[0].status).toBe("VALID");
      expect(resolved[1].status).toBe("VALID");
      expect(resolved[1].isInFileDuplicate).toBe(false);
    });

    it("resolveInFileDuplicatesKeepLatest keeps the row with the later expiry date and excludes the older duplicate", () => {
      const res = resolveInFileDuplicatesKeepLatest([
        {
          rowId: "old-row",
          raw: { ...emptyRaw, full_name: "Same", phone: "9876543210", expiry_date: "2026-11-30" },
        },
        {
          rowId: "new-row",
          raw: { ...emptyRaw, full_name: "Same", phone: "9876543210", expiry_date: "2027-02-28" },
        },
      ]);
      expect(res.keptRowIds).toEqual(["new-row"]);
      expect(res.newlyExcludedIds).toEqual(["old-row"]);
    });

    it("autoBalanceRowFees resolves paid + due !== agreed cleanly", () => {
      const balanced = autoBalanceRowFees({
        ...emptyRaw,
        agreed_fee: "3000",
        opening_paid_amount: "1800",
        opening_due_amount: "900",
      });
      expect(balanced.agreed_fee).toBe("3000");
      expect(balanced.opening_paid_amount).toBe("1800");
      expect(balanced.opening_due_amount).toBe("1200");
    });

    it("omits excluded rows from the final import payload while preserving original rowId", () => {
      const kept = buildFinalImportPayloads(
        [
          { rowId: "uuid-keep-1", full_name: "Keep" },
          { rowId: "uuid-skip-2", full_name: "Skip" },
          { rowId: "uuid-keep-3", full_name: "Keep 3" },
        ],
        new Set(["uuid-skip-2"])
      );
      expect(kept.map((r) => r.rowId)).toEqual(["uuid-keep-1", "uuid-keep-3"]);
    });
  });
});
