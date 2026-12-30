import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetUser,
  mockRpc,
  mockFrom,
  mockGetAuthorizedActionContext,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockGetAuthorizedActionContext: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
    from: mockFrom,
  })),
}));

vi.mock("@/lib/auth/guard", () => ({
  getAuthorizedActionContext: mockGetAuthorizedActionContext,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import {
  memberSelfCheckInAction,
  undoCheckInAction,
} from "@/lib/actions/attendance";
import { verifyPaymentAction, recordPaymentAction } from "@/lib/actions/payments";
import { deleteExpenseAction } from "@/lib/actions/expenses";

const PROPOSALS_DIR = path.resolve(__dirname, "../../supabase/proposals");
const preflightSql = readFileSync(
  path.join(PROPOSALS_DIR, "20261216000003_sec03_preflight_checks.sql"),
  "utf8"
);
const sec03aSql = readFileSync(
  path.join(PROPOSALS_DIR, "20261216000004_sec03a_helpers_and_identity_rls.sql"),
  "utf8"
);
const sec03bSql = readFileSync(
  path.join(PROPOSALS_DIR, "20261216000005_sec03b_operational_rls_and_grants.sql"),
  "utf8"
);
const sec03cSql = readFileSync(
  path.join(PROPOSALS_DIR, "20261216000006_sec03c_rpc_privileges_and_verify.sql"),
  "utf8"
);
const sec04Sql = readFileSync(
  path.join(PROPOSALS_DIR, "20261216000007_sec04_financial_integrity_rpcs.sql"),
  "utf8"
);

describe("SEC-03.2 & SEC-04 static SQL security contracts", () => {
  it("wraps SEC-03A, SEC-03B, SEC-03C, and SEC-04 in atomic transactions", () => {
    for (const sql of [sec03aSql, sec03bSql, sec03cSql, sec04Sql]) {
      expect(sql).toMatch(/\bBEGIN;/);
      expect(sql).toMatch(/SET LOCAL lock_timeout = '5s';/);
      expect(sql).toMatch(/SET LOCAL statement_timeout = '60s';/);
      expect(sql).toMatch(/\bCOMMIT;/);
    }
    expect(preflightSql).toContain("pg_policies");
  });

  it("keeps _get_gym_owner_id private (not referenced in RLS policies) and uses can_manage_gym_user", () => {
    expect(sec03aSql).toContain("REVOKE ALL ON FUNCTION public._get_gym_owner_id(uuid) FROM PUBLIC, anon, authenticated;");
    const policySection = sec03aSql.slice(sec03aSql.indexOf("CREATE POLICY"));
    expect(policySection).not.toContain("_get_gym_owner_id");
    expect(sec03aSql).toContain("can_manage_gym_user(gym_id, user_id, role)");
    expect(sec03aSql).toContain("AND gu.role IN ('partner', 'manager', 'staff', 'trainer')");
  });

  it("blocks partner->partner invitations and protects accepted invitations via immutability trigger", () => {
    expect(sec03aSql).toContain("NOT public.is_gym_owner(gym_id, (SELECT auth.uid()))");
    expect(sec03aSql).toContain("Accepted invitations are immutable");
    expect(sec03aSql).toContain("CREATE TRIGGER trg_sec03_invitations_immutable");
  });

  it("protects members.user_id, membership historical financials, and trainer plan access", () => {
    expect(sec03bSql).toContain("members.user_id cannot be set directly on insert");
    expect(sec03bSql).toContain("members.user_id can only be modified by authorized identity-linking workflows");
    expect(sec03bSql).toContain("Membership tenant, member, plan, and historical financial fields are immutable");
    expect(sec03bSql).toContain("CREATE OR REPLACE FUNCTION public.get_trainer_membership_eligibility_v1(");
    expect(sec03bSql).toMatch(
      /CREATE POLICY "plans_select" ON public\.membership_plans[\s\S]*?ARRAY\['owner', 'partner', 'manager', 'staff'\]/
    );
  });

  it("hardens onboarding (verified email + advisory lock), member_self_checkin_v1, and 2-arg attendance undo", () => {
    expect(sec03cSql).toContain("pg_advisory_xact_lock");
    expect(sec03cSql).toContain("v_email_confirmed_at IS NULL");
    expect(sec03cSql).toContain("ON CONFLICT (member_id, check_in_date) DO NOTHING");
    expect(sec03cSql).toContain("FOR SHARE OF gu");
    expect(sec03cSql).toContain("FOR SHARE OF b");
    expect(sec03cSql).toContain("IF v_att.check_in_date <> v_today THEN");
  });

  it("defines atomic SEC-04 financial RPCs with overpayment guards, locking, idempotency, and voiding", () => {
    expect(sec04Sql).toContain("CREATE OR REPLACE FUNCTION public.record_payment_v1(");
    expect(sec04Sql).toContain("FOR UPDATE OF ms");
    expect(sec04Sql).toContain("Payment amount exceeds known outstanding dues");
    expect(sec04Sql).toContain("CREATE OR REPLACE FUNCTION public.verify_or_reject_payment_v1(");
    expect(sec04Sql).toContain("CREATE OR REPLACE FUNCTION public.manage_membership_v1(");
    expect(sec04Sql).toContain("CREATE OR REPLACE FUNCTION public.create_expense_v1(");
    expect(sec04Sql).toContain("CREATE OR REPLACE FUNCTION public.void_expense_v1(");
    expect(sec04Sql).toContain("CREATE OR REPLACE FUNCTION public.quick_import_members_v1_check_auth(");
  });
});

describe("SEC-03.2 & SEC-04 application compatibility callers", () => {
  const gymId = "11111111-1111-4111-8111-111111111111";
  const branchId = "22222222-2222-4222-8222-222222222222";
  const memberId = "33333333-3333-4333-8333-333333333333";
  const paymentId = "44444444-4444-4444-8444-444444444444";
  const expenseId = "55555555-5555-4555-8555-555555555555";

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthorizedActionContext.mockResolvedValue({
      user: { id: "user-manager" },
      userId: "user-manager",
      gymId,
      role: "manager",
      branchIds: [branchId],
    });
    mockGetUser.mockResolvedValue({
      data: { user: { id: "user-member" } },
      error: null,
    });
  });

  it("routes undoCheckInAction strictly through 2-arg undo_attendance_checkin_v1 RPC", async () => {
    mockRpc.mockResolvedValueOnce({
      data: { success: true, code: "undone", attendance_id: paymentId },
      error: null,
    });

    const result = await undoCheckInAction({ gymId, branchId, attendanceId: paymentId });
    expect(result).toEqual({ success: true });
    expect(mockRpc).toHaveBeenCalledWith("undo_attendance_checkin_v1", {
      p_gym_id: gymId,
      p_attendance_id: paymentId,
    });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("fails closed in memberSelfCheckInAction without direct table fallback", async () => {
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "PGRST202", message: "missing" },
    });

    const result = await memberSelfCheckInAction({ gymId });
    expect(result).toEqual({ success: false, error: "Unable to confirm self check-in." });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("enforces payments:verify capability and routes verifyPaymentAction through verify_or_reject_payment_v1", async () => {
    mockRpc.mockResolvedValueOnce({
      data: { success: true, approved: true, member_id: memberId },
      error: null,
    });

    const res = await verifyPaymentAction({
      gymId,
      paymentId,
      action: "approve",
    });

    expect(mockGetAuthorizedActionContext).toHaveBeenCalledWith({
      gymId,
      capability: "payments:manage",
    });
    expect(mockRpc).toHaveBeenCalledWith("verify_or_reject_payment_v1", {
      p_gym_id: gymId,
      p_payment_id: paymentId,
      p_action: "approve",
      p_rejection_reason: null,
    });
    expect(res).toEqual({
      success: true,
      alreadyPaid: false,
      approved: true,
      rejected: false,
    });
  });

  it("routes recordPaymentAction through atomic record_payment_v1 RPC and surfaces overpayment errors", async () => {
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: memberId, branch_id: branchId, full_name: "Test Member", phone: "9999999999", imported_at: null },
              error: null,
            }),
          }),
        }),
      }),
    });
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "22023", message: "Payment amount exceeds known outstanding dues (500 remaining)" },
    });

    const res = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId: "44444444-4444-4444-8444-444444444444",
      amount: 1000,
      paymentMethod: "cash",
      paymentStatus: "paid",
      paymentDate: "2026-12-16",
      idempotencyKey: "pay-idem-1",
    });

    expect(res).toEqual({
      success: false,
      error: "Payment amount exceeds known outstanding dues (500 remaining)",
    });
    expect(mockRpc).toHaveBeenCalledWith("record_payment_v1", expect.objectContaining({
      p_gym_id: gymId,
      p_branch_id: branchId,
      p_member_id: memberId,
      p_amount: 1000,
      p_idempotency_key: "pay-idem-1",
    }));
  });

  it("routes deleteExpenseAction through non-destructive void_expense_v1 RPC", async () => {
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: expenseId, branch_id: branchId },
              error: null,
            }),
          }),
        }),
      }),
    });
    mockRpc.mockResolvedValueOnce({
      data: { success: true, voided: true },
      error: null,
    });

    const res = await deleteExpenseAction({ gymId, expenseId, branchId });
    expect(res).toEqual({ success: true, voided: true });
    expect(mockRpc).toHaveBeenCalledWith("void_expense_v1", {
      p_gym_id: gymId,
      p_expense_id: expenseId,
      p_reason: "Voided by administrator",
    });
  });
});
