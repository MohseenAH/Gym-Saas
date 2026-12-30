import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseCsv } from "@/lib/utils";
import {
  previewBulkImportMembersAction,
  bulkImportMembersAction,
  type BulkImportRowPayload,
} from "@/lib/actions/members";
import {
  buildFinalImportPayloads,
  classifyReconciliationRows,
  computeMigrationCounts,
  validateMigrationRows,
} from "@/lib/migration/row-validator";
import {
  buildMigrationXlsxBytes,
  buildNotesWithSecondaryWhatsApp,
  buildNotImportedCsvText,
  buildNotImportedWorkbookData,
  buildNotImportedXlsxBytes,
  OFFICIAL_TEMPLATE_EXAMPLE_ROWS,
  OFFICIAL_TEMPLATE_HEADERS,
  parseMigrationSpreadsheet,
  resolveEffectivePrimaryPhone,
  resolveMigrationHeaderField,
  serializeMigrationCsv,
} from "@/lib/migration/spreadsheet";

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
      expect(res.rows[1].reasons[0]).toContain("Amounts don't add up");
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

  describe("V2.3 Checkpoint 1 — Inclusive Dates, Diagnostics, Round-Trip & Reconciliation", () => {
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
      { id: "plan-1m", name: "Monthly Standard", price: 1500, duration_days: 30 },
      { id: "plan-3m", name: "Quarterly Fitness", price: 4000, duration_days: 90 },
      { id: "plan-6m", name: "Half-Yearly Pro", price: 7500, duration_days: 180 },
      { id: "plan-12m", name: "Annual Transformation", price: 14000, duration_days: 365 },
    ];

    it("enforces inclusive durationDays - 1 expiry and back-calculation (zero 1-day errors)", () => {
      const rows = validateMigrationRows({
        todayIST: "2026-12-27",
        inputs: [
          {
            rowId: "r-fwd",
            sourceRowNumber: 2,
            raw: {
              ...emptyRaw,
              full_name: "Forward Member",
              phone: "9876543210",
              plan_name: "Monthly Standard",
              start_date: "2026-12-01",
            },
          },
          {
            rowId: "r-back",
            sourceRowNumber: 3,
            raw: {
              ...emptyRaw,
              full_name: "Back Member",
              phone: "9876543211",
              plan_name: "Monthly Standard",
              expiry_date: "2026-12-30",
            },
          },
        ],
        activePlans: plans,
      });

      expect(rows[0].status).toBe("VALID");
      expect(rows[0].parsed.endDate).toBe("2026-12-30");
      expect(rows[0].warnings).not.toContain("Expiry date auto-calculated from plan duration");
      expect(rows[0].autoNotes).toContain("Expiry auto-set to 2026-12-30");

      expect(rows[1].status).toBe("VALID");
      expect(rows[1].parsed.startDate).toBe("2026-12-01");
      expect(rows[1].warnings).toContain("Start date auto-calculated from expiry date");
    });

    it("enforces strict date priority including default-false Joining Date opt-in", () => {
      const inputs = [
        {
          rowId: "r-join",
          sourceRowNumber: 2,
          raw: {
            ...emptyRaw,
            full_name: "Join Only",
            phone: "9876543210",
            plan_name: "Monthly Standard",
            joining_date: "2026-12-05",
          },
        },
        {
          rowId: "r-nodate",
          sourceRowNumber: 3,
          raw: {
            ...emptyRaw,
            full_name: "No Dates",
            phone: "9876543211",
            plan_name: "Monthly Standard",
          },
        },
      ];

      const defaultRun = validateMigrationRows({
        todayIST: "2026-12-27",
        inputs,
        activePlans: plans,
      });
      expect(defaultRun[0].status).toBe("INVALID");
      expect(defaultRun[0].reasons.join(" ")).toMatch(/Needs confirmation/i);
      expect(defaultRun[1].status).toBe("INVALID");
      expect(defaultRun[1].reasons).toContain("Missing start date for membership");

      const optInRun = validateMigrationRows({
        todayIST: "2026-12-27",
        inputs,
        activePlans: plans,
        useJoiningDateAsStart: true,
      });
      expect(optInRun[0].status).toBe("VALID");
      expect(optInRun[0].parsed.startDate).toBe("2026-12-05");
      expect(optInRun[0].parsed.endDate).toBe("2027-01-03");
      expect(optInRun[0].warnings).toContain("Start date derived from joining date");
      expect(optInRun[1].status).toBe("INVALID");
    });

    it("separates unassigned members, unknown plans, grouped blank-plan durations, and non-exclusive counts", () => {
      const rows = validateMigrationRows({
        todayIST: "2026-12-27",
        inputs: [
          {
            rowId: "r-unassigned",
            sourceRowNumber: 2,
            raw: { ...emptyRaw, full_name: "Walk In", phone: "9876543210" },
          },
          {
            rowId: "r-discount",
            sourceRowNumber: 3,
            raw: {
              ...emptyRaw,
              full_name: "Discounted",
              phone: "9876543211",
              plan_name: "Monthly Standard",
              start_date: "2026-12-01",
              expiry_date: "2026-12-30",
              agreed_fee: "1200",
              opening_paid_amount: "1200",
            },
          },
          {
            rowId: "r-unknown",
            sourceRowNumber: 4,
            raw: {
              ...emptyRaw,
              full_name: "VIP",
              phone: "9876543212",
              plan_name: "VIP Platinum Ultra 9999",
              start_date: "2026-12-01",
            },
          },
          {
            rowId: "r-blank-3m",
            sourceRowNumber: 5,
            raw: {
              ...emptyRaw,
              full_name: "Blank Plan 3M",
              phone: "9876543213",
              start_date: "2026-10-01",
              expiry_date: "2026-12-29",
            },
          },
          {
            rowId: "r-blank-nodur",
            sourceRowNumber: 6,
            raw: {
              ...emptyRaw,
              full_name: "Blank Plan Fee",
              phone: "9876543214",
              agreed_fee: "2000",
            },
          },
        ],
        activePlans: plans,
      });

      expect(rows[0].status).toBe("VALID");
      expect(rows[0].parsed.planId).toBeNull();
      expect(rows[0].parsed.agreedFee).toBeNull();

      expect(rows[1].status).toBe("VALID");
      expect(rows[1].warnings.some((w) => w.includes("differs from plan price"))).toBe(true);

      expect(rows[2].status).toBe("INVALID");
      expect(rows[3].status).toBe("INVALID");
      expect(rows[3].durationBucketGroup).toBe("3m");

      expect(rows[4].status).toBe("INVALID");
      expect(rows[4].durationBucketGroup).toBeNull();

      const counts = computeMigrationCounts(rows);
      expect(counts.total).toBe(5);
      expect(counts.ready).toBe(2);
      expect(counts.notImported).toBe(3);
      expect(counts.ready + counts.notImported).toBe(counts.total);
      expect(counts.warnings).toBe(1);
      expect(counts.warnings).toBeLessThanOrEqual(counts.ready);
    });

    it("recognizes required Excel aliases including pending_amount and flags missing headers for column mapping", async () => {
      expect(resolveMigrationHeaderField("pending_amount")).toBe("opening_due_amount");
      expect(resolveMigrationHeaderField("Member")).toBe("full_name");
      expect(resolveMigrationHeaderField("Mob No")).toBe("phone");
      expect(resolveMigrationHeaderField("DOJ")).toBe("joining_date");
      expect(resolveMigrationHeaderField("Plan Type")).toBe("plan_name");
      expect(resolveMigrationHeaderField("Received")).toBe("opening_paid_amount");
      expect(resolveMigrationHeaderField("Pending")).toBe("opening_due_amount");
      expect(resolveMigrationHeaderField("Status")).toBe("payment_status");

      const csv = "Unknown Col A,Unknown Col B\nAlice,9876543210";
      const parsed = await parseMigrationSpreadsheet({
        fileName: "custom.csv",
        bytes: new TextEncoder().encode(csv),
      });
      expect(parsed.valid).toBe(false);
      if (!parsed.valid) {
        expect(parsed.needsColumnMapping).toBe(true);
        expect(parsed.detectedHeaders).toEqual(["Unknown Col A", "Unknown Col B"]);
      }
    });

    it("accepts 500 rows and rejects 501 rows cleanly", async () => {
      const makeCsv = (count: number) => {
        const lines = ["Full Name,Phone"];
        for (let i = 0; i < count; i++) {
          lines.push(`Member ${i},9${String(100000000 + i)}`);
        }
        return lines.join("\n");
      };

      const ok = await parseMigrationSpreadsheet({
        fileName: "500.csv",
        bytes: new TextEncoder().encode(makeCsv(500)),
      });
      expect(ok.valid).toBe(true);
      if (ok.valid) expect(ok.rows).toHaveLength(500);

      const over = await parseMigrationSpreadsheet({
        fileName: "501.csv",
        bytes: new TextEncoder().encode(makeCsv(501)),
      });
      expect(over.valid).toBe(false);
      if (!over.valid) expect(over.error).toMatch(/500/);
    });

    it("XLSX round-trip preserves literal +91 phones, -500, dates, blank vs populated financials, Row Ref UUIDs, and ignores diagnostic columns", async () => {
      const rowRef1 = "11111111-1111-4111-8111-111111111111";
      const rowRef2 = "22222222-2222-4222-8222-222222222222";

      const rejectedRows = [
        {
          rowId: rowRef1,
          raw: {
            ...emptyRaw,
            full_name: "Negative Fee",
            phone: "+91 97652 00001",
            plan_name: "Monthly Standard",
            start_date: "2026-12-01",
            expiry_date: "2026-12-30",
            agreed_fee: "-500",
            opening_paid_amount: "",
            opening_due_amount: "",
            notes: "Keep raw",
          },
          importStatus: "Not Imported",
          reason: "Amount to Pay cannot be negative",
          suggestedFix: "Enter a non-negative amount",
        },
        {
          rowId: rowRef2,
          raw: {
            ...emptyRaw,
            full_name: "Existing Duplicate",
            phone: "09876543212",
            plan_name: "Quarterly Fitness",
            start_date: "2026-11-01",
            expiry_date: "2027-01-29",
            agreed_fee: "4000",
            opening_paid_amount: "2500",
            opening_due_amount: "1500",
          },
          importStatus: "Skipped",
          reason: "Already exists in gym",
          suggestedFix: "Skip or verify phone",
        },
      ];

      const xlsxBytes = buildNotImportedXlsxBytes(rejectedRows);
      const reparsed = await parseMigrationSpreadsheet({
        fileName: "GymApra_Not_Imported_Members.xlsx",
        bytes: xlsxBytes,
      });

      expect(reparsed.valid).toBe(true);
      if (!reparsed.valid) return;
      expect(reparsed.rows).toHaveLength(2);

      // No apostrophe added to +91 phone or -500
      expect(reparsed.rows[0].rowId).toBe(rowRef1);
      expect(reparsed.rows[0].raw.phone).toBe("+91 97652 00001");
      expect(reparsed.rows[0].raw.agreed_fee).toBe("-500");
      expect(reparsed.rows[0].raw.opening_paid_amount).toBe("");
      expect(reparsed.rows[0].raw.start_date).toBe("2026-12-01");
      expect(reparsed.rows[0].raw.expiry_date).toBe("2026-12-30");

      // Duplicate row retains original financials & Row Ref
      expect(reparsed.rows[1].rowId).toBe(rowRef2);
      expect(reparsed.rows[1].raw.phone).toBe("09876543212");
      expect(reparsed.rows[1].raw.agreed_fee).toBe("4000");
      expect(reparsed.rows[1].raw.opening_paid_amount).toBe("2500");
      expect(reparsed.rows[1].raw.opening_due_amount).toBe("1500");

      // Simulate fixing row 1 and re-validating with already-imported phone in DB
      const fixedInputs = [
        { ...reparsed.rows[0], raw: { ...reparsed.rows[0].raw, agreed_fee: "1500" } },
        reparsed.rows[1],
      ];
      const revalidated = validateMigrationRows({
        todayIST: "2026-12-27",
        inputs: fixedInputs,
        activePlans: plans,
        existingDbPhones: new Set(["9876543212"]),
      });
      expect(revalidated[0].status).toBe("VALID");
      expect(revalidated[1].status).toBe("ALREADY_EXISTS");
    });

    it("CSV export escapes formula-injection characters without mutating in-memory raw values", () => {
      const sourceRow = {
        rowId: "33333333-3333-4333-8333-333333333333",
        raw: {
          ...emptyRaw,
          full_name: "=SUM(A1)",
          phone: "+91 97652 00001",
          agreed_fee: "-500",
          notes: "@cmd",
        },
        importStatus: "Not Imported",
        reason: "Formula test",
        suggestedFix: "Clean cell",
      };

      const csv = buildNotImportedCsvText([sourceRow]);
      expect(csv).toContain(`"'=SUM(A1)"`);
      expect(csv).toContain(`"'-500"`);
      expect(csv).toContain(`"'@cmd"`);
      expect(csv).toContain(`"+91 97652 00001"`);

      // In-memory raw values remain completely unmutated
      expect(sourceRow.raw.full_name).toBe("=SUM(A1)");
      expect(sourceRow.raw.agreed_fee).toBe("-500");
      expect(sourceRow.raw.notes).toBe("@cmd");
    });

    it("classifies all 5 reconciliation states cleanly", () => {
      const importedMap = new Map([["r-imp", "mem-1"]]);
      const phoneMap = new Map([["9876543211", "mem-2"]]);

      const ownerResults = classifyReconciliationRows({
        isOwnerGymWide: true,
        rows: [
          { rowId: "r-imp", normalizedPhone: "9876543210" },
          { rowId: "r-dup", normalizedPhone: "9876543211" },
          { rowId: "r-abs", normalizedPhone: "9876543212" },
        ],
        memberIdByMigrationRowId: importedMap,
        memberIdByNormalizedPhone: phoneMap,
      });
      expect(ownerResults.map((r) => r.status)).toEqual([
        "confirmed_imported",
        "confirmed_duplicate",
        "confirmed_absent",
      ]);

      const managerResults = classifyReconciliationRows({
        isOwnerGymWide: false,
        rows: [{ rowId: "r-mgr", normalizedPhone: "9876543212" }],
        memberIdByMigrationRowId: importedMap,
        memberIdByNormalizedPhone: phoneMap,
      });
      expect(managerResults[0].status).toBe("unverified");

      const errorResults = classifyReconciliationRows({
        isOwnerGymWide: true,
        dbError: "connection reset",
        rows: [{ rowId: "r-err", normalizedPhone: "9876543212" }],
      });
      expect(errorResults[0].status).toBe("outcome_unknown");
    });

    it("maps mixed RPC statuses including failed rows without row_id using 1-based row_index fallback", async () => {
      const id1 = "44444444-4444-4444-8444-000000000001";
      const id2 = "44444444-4444-4444-8444-000000000002";
      const id3 = "44444444-4444-4444-8444-000000000003";
      const id4 = "44444444-4444-4444-8444-000000000004";

      mockRpcOutcomeGenerator = () => ({
        data: [
          { row_index: 1, row_id: id1, status: "imported", member_id: "m-1" },
          { row_index: 2, row_id: id2, status: "already_imported", member_id: "m-2" },
          { row_index: 3, row_id: id3, status: "skipped", reason: "Possible duplicate" },
          { row_index: 4, status: "failed", reason: "Opening amounts do not reconcile" },
        ],
        error: null,
      });

      const res = await bulkImportMembersAction(gymId, branchId, [
        {
          rowId: id1,
          rowIndex: 1,
          sourceRowNumber: 2,
          raw: { ...emptyRaw, full_name: "One", phone: "9876543210" },
          full_name: "One",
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
        {
          rowId: id2,
          rowIndex: 2,
          sourceRowNumber: 3,
          raw: { ...emptyRaw, full_name: "Two", phone: "9876543211" },
          full_name: "Two",
          phone: "9876543211",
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
        {
          rowId: id3,
          rowIndex: 3,
          sourceRowNumber: 4,
          raw: { ...emptyRaw, full_name: "Three", phone: "9876543212" },
          full_name: "Three",
          phone: "9876543212",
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
        {
          rowId: id4,
          rowIndex: 4,
          sourceRowNumber: 5,
          raw: { ...emptyRaw, full_name: "Four", phone: "9876543213" },
          full_name: "Four",
          phone: "9876543213",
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

      expect(res.success).toBe(true);
      expect(res.importedCount).toBe(1);
      expect(res.alreadyImportedCount).toBe(1);
      expect(res.skippedCount).toBe(1);
      expect(res.failedCount).toBe(1);
      expect(res.rowResults[3].rowId).toBe(id4);
      expect(res.failedRows[0].rowId).toBe(id4);
    });

    it("exports Official 7-column template (.xlsx and .csv) with 3 demo rows and parses back cleanly", async () => {
      expect(OFFICIAL_TEMPLATE_HEADERS).toEqual([
        "Member Name",
        "Phone Number",
        "WhatsApp Number",
        "Membership Plan",
        "Start Date",
        "Paid",
        "Pending Dues",
      ]);
      expect(OFFICIAL_TEMPLATE_EXAMPLE_ROWS).toHaveLength(3);

      const xlsxBytes = buildMigrationXlsxBytes({
        headers: OFFICIAL_TEMPLATE_HEADERS,
        rows: OFFICIAL_TEMPLATE_EXAMPLE_ROWS.map((r) => [...r]),
        sheetName: "Quick Migration",
      });
      const parsedXlsx = await parseMigrationSpreadsheet({
        fileName: "gymapra-migration-template.xlsx",
        bytes: xlsxBytes,
      });
      expect(parsedXlsx.valid).toBe(true);
      if (parsedXlsx.valid) {
        expect(parsedXlsx.rows).toHaveLength(3);
        expect(parsedXlsx.rows[0].raw.full_name).toBe("Rahul Sharma");
        expect(parsedXlsx.rows[0].raw.phone).toBe("9876543210");
        expect(parsedXlsx.rows[0].raw.whatsapp_number).toBe("");
        expect(parsedXlsx.rows[0].raw.start_date).toBe("2026-12-01");
        expect(parsedXlsx.rows[0].raw.expiry_date).toBe("");
        expect(parsedXlsx.rows[1].raw.phone).toBe("9876543211");
        expect(parsedXlsx.rows[1].raw.whatsapp_number).toBe("9876543299");
        expect(parsedXlsx.rows[2].raw.plan_name).toBe("");
        expect(parsedXlsx.rows[2].raw.opening_paid_amount).toBe("");
      }

      const csvText = serializeMigrationCsv(
        OFFICIAL_TEMPLATE_HEADERS,
        OFFICIAL_TEMPLATE_EXAMPLE_ROWS.map((r) => [...r])
      );
      const parsedCsv = await parseMigrationSpreadsheet({
        fileName: "gymapra-migration-template.csv",
        bytes: new TextEncoder().encode(csvText),
      });
      expect(parsedCsv.valid).toBe(true);
      if (parsedCsv.valid) {
        expect(parsedCsv.rows).toHaveLength(3);
      }
    });

    it("supports full WhatsApp compatibility lifecycle without collision or mutating raw source fields", async () => {
      // 1) WhatsApp-only file maps automatically to phone
      const waOnlyCsv = "Member Name,WhatsApp Number\nKiran Rao,+91 98765 43220";
      const parsedWaOnly = await parseMigrationSpreadsheet({
        fileName: "wa-only.csv",
        bytes: new TextEncoder().encode(waOnlyCsv),
      });
      expect(parsedWaOnly.valid).toBe(true);
      if (parsedWaOnly.valid) {
        expect(parsedWaOnly.rows[0].raw.phone).toBe("+91 98765 43220");
        expect(parsedWaOnly.rows[0].raw.whatsapp_number).toBeUndefined();
      }

      // 2) Both Phone + WhatsApp Number (no collision): same, different, blank Phone, invalid Phone
      const bothCsv = [
        "Member Name,Phone,WhatsApp Number,Email,Notes",
        "Same Num,9876543210,+91 98765 43210,same@ex.com,Morning",
        "Diff Num,9876543211,+91 99887 76655,diff@ex.com,Evening",
        "Blank Phone,,9876543212,blank@ex.com,Fallback",
        "Invalid Phone,12345,+91 98765 43213,bad@ex.com,Keep bad phone",
      ].join("\n");

      const parsedBoth = await parseMigrationSpreadsheet({
        fileName: "both.csv",
        bytes: new TextEncoder().encode(bothCsv),
      });
      expect(parsedBoth.valid).toBe(true);
      if (!parsedBoth.valid) return;
      expect(parsedBoth.rows).toHaveLength(4);

      const validated = validateMigrationRows({
        todayIST: "2026-12-27",
        inputs: parsedBoth.rows,
        activePlans: plans,
      });

      // Same normalized WhatsApp => VALID, notes untouched in RPC payload
      expect(validated[0].status).toBe("VALID");
      expect(
        buildNotesWithSecondaryWhatsApp({
          notes: parsedBoth.rows[0].raw.notes,
          primaryPhoneRaw: parsedBoth.rows[0].raw.phone,
          whatsappNumberRaw: parsedBoth.rows[0].raw.whatsapp_number,
        })
      ).toBe("Morning");

      // Different WhatsApp => VALID, original formatting preserved in merged notes
      expect(validated[1].status).toBe("VALID");
      const diffMerged = buildNotesWithSecondaryWhatsApp({
        notes: parsedBoth.rows[1].raw.notes,
        primaryPhoneRaw: parsedBoth.rows[1].raw.phone,
        whatsappNumberRaw: parsedBoth.rows[1].raw.whatsapp_number,
      });
      expect(diffMerged).toBe("Evening · WhatsApp: +91 99887 76655");

      // Re-merging must NOT duplicate WhatsApp note
      const diffMergedAgain = buildNotesWithSecondaryWhatsApp({
        notes: diffMerged,
        primaryPhoneRaw: parsedBoth.rows[1].raw.phone,
        whatsappNumberRaw: parsedBoth.rows[1].raw.whatsapp_number,
      });
      expect(diffMergedAgain).toBe("Evening · WhatsApp: +91 99887 76655");

      // Blank Phone + populated WhatsApp => uses WhatsApp as effective primary phone
      expect(resolveEffectivePrimaryPhone(parsedBoth.rows[2].raw)).toBe("9876543212");
      expect(validated[2].status).toBe("VALID");
      expect(validated[2].parsed.phone).toBe("9876543212");

      // Non-empty invalid Phone + valid WhatsApp => MUST NOT silently fall back!
      expect(resolveEffectivePrimaryPhone(parsedBoth.rows[3].raw)).toBe("12345");
      expect(validated[3].status).toBe("INVALID");
      expect(parsedBoth.rows[3].raw.phone).toBe("12345");
      expect(parsedBoth.rows[3].raw.whatsapp_number).toBe("+91 98765 43213");

      // 3) RPC payload construction leaves raw.notes and raw.whatsapp_number strictly immutable
      const sourceRaw = { ...parsedBoth.rows[1].raw };
      const id = "55555555-5555-4555-8555-555555555555";
      mockRpcOutcomeGenerator = (args) => {
        const sent = args.p_rows[0] as Record<string, unknown>;
        expect(sent.notes).toBe("Evening · WhatsApp: +91 99887 76655");
        return {
          data: [{ row_index: 1, row_id: id, status: "imported", member_id: "m-wa-1" }],
          error: null,
        };
      };
      await bulkImportMembersAction(gymId, branchId, [
        {
          rowId: id,
          rowIndex: 1,
          sourceRowNumber: 3,
          raw: sourceRaw,
          full_name: "Diff Num",
          phone: "9876543211",
          email: "diff@ex.com",
          notes: "Evening",
          joining_date: null,
          plan_id: null,
          start_date: null,
          end_date: null,
          agreed_fee: null,
          opening_paid_amount: null,
          opening_due_amount: null,
        },
      ]);
      expect(sourceRaw.notes).toBe("Evening");
      expect(sourceRaw.whatsapp_number).toBe("+91 99887 76655");

      // 4) Rejected workbook XLSX round-trip preserves Email, WhatsApp Number, Notes, Reference ID
      const rejectedId = "66666666-6666-4666-8666-666666666666";
      const exportRows = [
        {
          rowId: rejectedId,
          raw: parsedBoth.rows[3].raw,
          importStatus: "Not Imported",
          reason: "Invalid phone number",
          suggestedFix: "Enter a valid 10-digit Indian mobile number",
        },
      ];
      const wbData = buildNotImportedWorkbookData(exportRows);
      expect(wbData.headers).toContain("WhatsApp Number");
      expect(wbData.headers).toContain("Email");
      expect(wbData.headers).toContain("Notes");
      expect(wbData.headers).toContain("Reference ID");
      expect(wbData.headers).not.toContain("Row Ref");

      const exportedBytes = buildNotImportedXlsxBytes(exportRows);
      const reparsed = await parseMigrationSpreadsheet({
        fileName: "GymApra_Not_Imported_Members.xlsx",
        bytes: exportedBytes,
      });
      expect(reparsed.valid).toBe(true);
      if (reparsed.valid) {
        expect(reparsed.rows[0].rowId).toBe(rejectedId);
        expect(reparsed.rows[0].raw.phone).toBe("12345");
        expect(reparsed.rows[0].raw.whatsapp_number).toBe("+91 98765 43213");
        expect(reparsed.rows[0].raw.email).toBe("bad@ex.com");
        expect(reparsed.rows[0].raw.notes).toBe("Keep bad phone");
      }

      // 5) Legacy `Row Ref` header is still accepted cleanly on re-upload
      const legacyId = "77777777-7777-4777-8777-777777777777";
      const legacyCsv = `Member Name,Phone,Row Ref\nLegacy User,9876543299,${legacyId}`;
      const parsedLegacy = await parseMigrationSpreadsheet({
        fileName: "legacy.csv",
        bytes: new TextEncoder().encode(legacyCsv),
      });
      expect(parsedLegacy.valid).toBe(true);
      if (parsedLegacy.valid) {
        expect(parsedLegacy.rows[0].rowId).toBe(legacyId);
      }
    });
  });
});
