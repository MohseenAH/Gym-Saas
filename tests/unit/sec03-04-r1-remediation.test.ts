import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";

const {
  mockGetCachedUser,
  mockGetAuthorizedActionContext,
  mockRpc,
  mockFrom,
  mockRevalidatePath,
} = vi.hoisted(() => ({
  mockGetCachedUser: vi.fn(),
  mockGetAuthorizedActionContext: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
type RenewalForm = { onSubmit: (event: { preventDefault: () => void }) => Promise<void> };
let submitRenewal: RenewalForm["onSubmit"];
vi.mock("@/components/members/member-form-primitives", () => ({
  ResponsiveMemberDialog: ({ children }: { children: ReactElement<RenewalForm> }) => {
    submitRenewal = children.props.onSubmit;
    return null;
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("@/lib/auth/guard", () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  getAuthorizedActionContext: mockGetAuthorizedActionContext,
}));

vi.mock("@/lib/supabase/server", () => ({
  getCachedUser: mockGetCachedUser,
  createClient: vi.fn(async () => ({
    auth: {
      getUser: async () => ({
        data: { user: await mockGetCachedUser() },
        error: null,
      }),
    },
    rpc: mockRpc,
    from: mockFrom,
  })),
}));

import { staffCheckInAction } from "@/lib/actions/attendance";
import {
  recordPaymentAction,
  verifyPaymentAction,
  submitMemberUpiPaymentAction,
} from "@/lib/actions/payments";
import {
  createExpenseAction,
  updateExpenseAction,
  deleteExpenseAction,
} from "@/lib/actions/expenses";
import {
  assignMembershipAction,
  bulkAssignMembershipsAction,
  manageMembershipAction,
} from "@/lib/actions/memberships";
import { RenewMembershipModal } from "@/components/members/renew-membership-modal";
import { renewMembershipAction } from "@/lib/actions/members";
import {
  acceptMemberClaimAction,
  acceptStaffInvitationAction,
  createMemberInvitationAction,
} from "@/lib/actions/invitations";
import { deletePlanAction } from "@/lib/actions/plans";
import { computeMembershipFinancials } from "@/lib/utils/membership-dues";

const GYM_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_1 = "33333333-3333-4333-8333-333333333333";
const MEMBER_2 = "44444444-4444-4444-8444-444444444444";
const MEMBER_3 = "55555555-5555-4555-8555-555555555555";
const PLAN_ID = "66666666-6666-4666-8666-666666666666";
const MS_ID = "77777777-7777-4777-8777-777777777777";
const PAY_ID = "88888888-8888-4888-8888-888888888888";
const EXP_ID = "99999999-9999-4999-8999-999999999999";

function buildDefaultChain() {
  const chain: Record<string, unknown> = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    lte: vi.fn(() => chain),
    gte: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    insert: vi.fn(() => {
      throw new Error("Direct table insert fallback must never be called");
    }),
    update: vi.fn(() => {
      throw new Error("Direct table update fallback must never be called");
    }),
    delete: vi.fn(() => {
      throw new Error("Direct table delete fallback must never be called");
    }),
    upsert: vi.fn(() => Promise.resolve({ error: null })),
    maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    single: vi.fn(async () => ({ data: null, error: null })),
    then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
      resolve({ data: [], error: null }),
  };
  return chain;
}

describe("SEC-03/04-R1 Operational Integration Remediation Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCachedUser.mockResolvedValue({
      id: "user-manager-1",
      email: "mgr@gymapra.com",
      user_metadata: { full_name: "Manager One" },
    });
    mockGetAuthorizedActionContext.mockResolvedValue({
      userId: "user-manager-1",
      gymId: GYM_ID,
      role: "manager",
      branchIds: [BRANCH_ID],
    });
  });

  it("fails closed on PGRST202 missing RPC and falsy { success: false } payloads across Attendance, Payments & Expenses", async () => {
    const memberChain = buildDefaultChain();
    memberChain.maybeSingle = vi.fn(async () => ({
      data: { id: MEMBER_1, branch_id: BRANCH_ID, full_name: "A", phone: "9876543210" },
      error: null,
    }));
    const branchChain = buildDefaultChain();
    branchChain.maybeSingle = vi.fn(async () => ({
      data: { id: BRANCH_ID, gym_id: GYM_ID, is_active: true },
      error: null,
    }));
    const expChain = buildDefaultChain();
    expChain.maybeSingle = vi.fn(async () => ({
      data: { id: EXP_ID, branch_id: BRANCH_ID, status: "recorded" },
      error: null,
    }));

    mockFrom.mockImplementation((table: string) => {
      if (table === "members") return memberChain;
      if (table === "branches") return branchChain;
      if (table === "expenses") return expChain;
      return buildDefaultChain();
    });

    // Missing RPC error -> zero fallback writes
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find function" },
    });

    const attMissing = await staffCheckInAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_1,
    });
    expect(attMissing.success).toBe(false);

    const payMissing = await recordPaymentAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_1,
      membershipId: "44444444-4444-4444-8444-444444444444",
      amount: 500,
      paymentMethod: "cash",
      paymentStatus: "paid",
      paymentDate: "2026-12-16",
    });
    expect(payMissing.success).toBe(false);

    const verifyMissing = await verifyPaymentAction({
      gymId: GYM_ID,
      paymentId: PAY_ID,
      action: "approve",
    });
    expect(verifyMissing.success).toBe(false);

    const expCreateMissing = await createExpenseAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      category: "rent",
      amount: 1000,
      expenseDate: "2026-12-16",
      paymentMethod: "cash",
    });
    expect(expCreateMissing.success).toBe(false);

    const expUpdMissing = await updateExpenseAction({
      gymId: GYM_ID,
      expenseId: EXP_ID,
      branchId: BRANCH_ID,
      category: "rent",
      amount: 1100,
      expenseDate: "2026-12-16",
      paymentMethod: "cash",
    });
    expect(expUpdMissing.success).toBe(false);

    const expVoidMissing = await deleteExpenseAction({
      gymId: GYM_ID,
      expenseId: EXP_ID,
      branchId: BRANCH_ID,
    });
    expect(expVoidMissing.success).toBe(false);

    // Explicit { success: false } payload without SQL error must never fall through or revalidate
    mockRpc.mockResolvedValue({
      data: { success: false, error: "Rejected by guard" },
      error: null,
    });

    const rejectedPay = await recordPaymentAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_1,
      membershipId: "44444444-4444-4444-8444-444444444444",
      amount: 500,
      paymentMethod: "cash",
      paymentStatus: "paid",
      paymentDate: "2026-12-16",
    });
    expect(rejectedPay).toEqual({ success: false, error: "Rejected by guard" });

    const rejectedVerify = await verifyPaymentAction({
      gymId: GYM_ID,
      paymentId: PAY_ID,
      action: "reject",
    });
    expect(rejectedVerify).toEqual({ success: false, error: "Rejected by guard" });

    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("executes renewMembershipAction strictly via atomic renew_membership_v1 (paid, zero-pay & idempotency)", async () => {
    const memberChain = buildDefaultChain();
    memberChain.maybeSingle = vi.fn(async () => ({
      data: { id: MEMBER_1, branch_id: BRANCH_ID, branches: { gym_id: GYM_ID } },
      error: null,
    }));
    const planChain = buildDefaultChain();
    planChain.single = vi.fn(async () => ({
      data: {
        id: PLAN_ID,
        name: "Quarterly Pro",
        duration_days: 90,
        price: 3000,
        is_active: true,
        branch_id: BRANCH_ID,
      },
      error: null,
    }));
    mockFrom.mockImplementation((table: string) =>
      table === "members" ? memberChain : planChain
    );

    mockRpc.mockResolvedValueOnce({
      data: {
        success: true,
        is_duplicate: false,
        membership_id: MS_ID,
        payment_id: null,
        start_date: "2026-12-16",
        end_date: "2027-03-15",
        agreed_fee: 2700,
        plan_name: "Quarterly Pro",
        stacked: false,
      },
      error: null,
    });

    const zeroPayRes = await renewMembershipAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_1,
      planId: PLAN_ID,
      discount: 300,
      amountPaid: 0,
      paymentMethod: "cash",
      paymentIdempotencyKey: "renew-zero-1",
    });

    expect(zeroPayRes).toMatchObject({
      success: true,
      isDuplicate: false,
      membershipId: MS_ID,
      paymentId: null,
      agreedFee: 2700,
      planName: "Quarterly Pro",
    });
    expect(mockRpc).toHaveBeenCalledWith(
      "renew_membership_v1",
      expect.objectContaining({
        p_gym_id: GYM_ID,
        p_branch_id: BRANCH_ID,
        p_member_id: MEMBER_1,
        p_plan_id: PLAN_ID,
        p_discount: 300,
        p_amount_paid: 0,
        p_idempotency_key: "renew-zero-1",
      })
    );

    // Malformed / missing membership_id RPC response fails closed
    mockRpc.mockResolvedValueOnce({ data: { success: true }, error: null });
    const badRpcRes = await renewMembershipAction({
      paymentIdempotencyKey: "malformed-result",
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_1,
      planId: PLAN_ID,
      amountPaid: 0,
    });
    expect(badRpcRes.success).toBe(false);
    expect(mockRpc).toHaveBeenCalledTimes(2);
    const blankKey = await renewMembershipAction({
      gymId: GYM_ID, branchId: BRANCH_ID, memberId: MEMBER_1, planId: PLAN_ID,
      paymentIdempotencyKey: "  ",
    });
    expect(blankKey.success).toBe(false);
    expect(mockRpc).toHaveBeenCalledTimes(2);
  });

  it("replays a paid form after a network failure, remount and IST midnight, then rotates on success", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-16T18:29:59Z"));
      const member = buildDefaultChain();
      member.maybeSingle = vi.fn(async () => ({
        data: { branch_id: BRANCH_ID, branches: { gym_id: GYM_ID } }, error: null,
      }));
      const plan = buildDefaultChain();
      plan.single = vi.fn(async () => ({
        data: { id: PLAN_ID, name: "Monthly", price: 1000, is_active: true, branch_id: BRANCH_ID }, error: null,
      }));
      mockFrom.mockImplementation((table: string) => table === "members" ? member : plan);
      const receipt = {
        success: true, membership_id: MS_ID, payment_id: PAY_ID, payment_date: "2026-12-16",
        start_date: "2027-01-01", end_date: "2027-01-30", agreed_fee: 1000, is_duplicate: true,
      };
      mockRpc.mockRejectedValueOnce(new TypeError("fetch failed"))
        .mockResolvedValueOnce({ data: null, error: { message: "network unavailable" } })
        .mockResolvedValue({ data: receipt, error: null });
      const onSuccess = vi.fn();
      const mount = (endDate: string) => renderToStaticMarkup(createElement(RenewMembershipModal, {
        gymId: GYM_ID, branchId: BRANCH_ID, memberId: MEMBER_1, memberName: "Test Member",
        plans: [{ id: PLAN_ID, name: "Monthly", price: 1000, durationDays: 30 }],
        currentMembership: { status: "active", startDate: "2026-12-01", endDate, planName: "Monthly" },
        isOpen: true, onClose: vi.fn(), onSuccess,
      }));
      const event = { preventDefault: vi.fn() };
      mount("2026-12-31");
      await submitRenewal(event);
      await submitRenewal(event);
      expect(onSuccess).not.toHaveBeenCalled();
      expect(storage.size).toBe(1);
      vi.setSystemTime(new Date("2026-12-16T18:30:01Z"));
      mount("2027-01-30");
      await submitRenewal(event);
      expect(mockRpc).toHaveBeenCalledTimes(3);
      const args = mockRpc.mock.calls[0][1];
      expect(args).toMatchObject({ p_start_date: null, p_payment_date: null, p_amount_paid: 1000 });
      expect(args.p_idempotency_key).toBeTruthy();
      expect(mockRpc.mock.calls[1][1]).toEqual(args);
      expect(mockRpc.mock.calls[2][1]).toEqual(args);
      expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ paymentId: PAY_ID, paymentDate: "2026-12-16" }));
      expect(storage.size).toBe(0);
      await submitRenewal(event);
      expect(mockRpc.mock.calls[3][1].p_idempotency_key).not.toBe(args.p_idempotency_key);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("uses contract provenance for fee-only history and same-day live contracts", () => {
    const data = {
      agreedFee: 1000, planPrice: 1200, verifiedPaymentsTotal: 600,
      memberImportedAt: "2026-12-16T10:00:00Z", membershipCreatedAt: "2026-12-16T10:00:00Z",
    };
    expect(computeMembershipFinancials({ ...data, isMigrated: true })).toMatchObject({
      currentDue: null, totalKnownPaid: null, isBalanceKnown: false,
    });
    expect(computeMembershipFinancials({ ...data, isMigrated: false })).toMatchObject({
      currentDue: 400, totalKnownPaid: 600, isBalanceKnown: true,
    });
    expect(computeMembershipFinancials({ ...data, isMigrated: true, openingDueAmount: 700 }).currentDue).toBe(100);
  });

  it("routes bulkAssignMembershipsAction via assign_membership_v1 with deterministic keys and partial failure accounting", async () => {
    const planChain = buildDefaultChain();
    planChain.single = vi.fn(async () => ({
      data: {
        id: PLAN_ID,
        name: "Monthly Gold",
        duration_days: 30,
        price: 1500,
        is_active: true,
        branch_id: BRANCH_ID,
        branches: { gym_id: GYM_ID },
      },
      error: null,
    }));
    const membersChain = buildDefaultChain();
    membersChain.eq = vi.fn(async () => ({
      data: [
        { id: MEMBER_1, full_name: "Alice", branch_id: BRANCH_ID },
        { id: MEMBER_2, full_name: "Bob", branch_id: BRANCH_ID },
        { id: MEMBER_3, full_name: "Charlie", branch_id: BRANCH_ID },
      ],
      error: null,
    }));
    const msChain = buildDefaultChain();
    msChain.gte = vi.fn(async () => ({ data: [], error: null }));

    mockFrom.mockImplementation((table: string) => {
      if (table === "membership_plans") return planChain;
      if (table === "members") return membersChain;
      return msChain;
    });

    mockRpc.mockImplementation(async (_fn: string, args: Record<string, unknown>) => {
      if (args.p_member_id === MEMBER_1) {
        return {
          data: { success: true, is_duplicate: false, membership_id: "ms-a" },
          error: null,
        };
      }
      if (args.p_member_id === MEMBER_2) {
        return {
          data: { success: true, is_duplicate: true, membership_id: "ms-b" },
          error: null,
        };
      }
      return {
        data: null,
        error: { message: "Overlapping active membership contract" },
      };
    });

    const bulkRes = await bulkAssignMembershipsAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberIds: [MEMBER_1, MEMBER_2, MEMBER_3],
      planId: PLAN_ID,
      startDate: "2026-12-16",
    });

    expect(bulkRes.success).toBe(true);
    expect(bulkRes.assignedCount).toBe(1);
    expect(bulkRes.duplicateCount).toBe(1);
    expect(bulkRes.failedCount).toBe(1);
    expect(bulkRes.skippedMembers).toHaveLength(2);
    expect(mockRpc).toHaveBeenCalledWith(
      "assign_membership_v1",
      expect.objectContaining({
        p_idempotency_key: `bulk:${GYM_ID}:${BRANCH_ID}:${PLAN_ID}:2026-12-16:${MEMBER_1}`,
        p_amount_paid: 0,
      })
    );

    // assignMembershipAction & manageMembershipAction cancel return strict fields
    mockFrom.mockImplementation((table: string) => {
      if (table === "members") {
        const m = buildDefaultChain();
        m.single = vi.fn(async () => ({
          data: { id: MEMBER_1, full_name: "Alice", phone: "9876543210", branch_id: BRANCH_ID, branches: { gym_id: GYM_ID } },
          error: null,
        }));
        return m;
      }
      if (table === "membership_plans") return planChain;
      const ms = buildDefaultChain();
      ms.single = vi.fn(async () => ({
        data: {
          id: MS_ID,
          member_id: MEMBER_1,
          plan_id: PLAN_ID,
          start_date: "2026-12-01",
          end_date: "2026-12-30",
          status: "active",
          notes: null,
          members: { id: MEMBER_1, full_name: "Alice", branch_id: BRANCH_ID, branches: { gym_id: GYM_ID } },
        },
        error: null,
      }));
      return ms;
    });

    mockRpc.mockResolvedValueOnce({ data: { success: false }, error: null });
    const assignFail = await assignMembershipAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_1,
      planId: PLAN_ID,
      startDate: "2026-12-16",
      amountPaid: 0,
      paymentMethod: "cash",
    });
    expect(assignFail.success).toBe(false);

    mockRpc.mockResolvedValueOnce({
      data: { success: true, membership_id: MS_ID, status: "cancelled" },
      error: null,
    });
    const cancelRes = await manageMembershipAction({
      gymId: GYM_ID,
      membershipId: MS_ID,
      memberId: MEMBER_1,
      operation: "cancel_membership",
    });
    expect(cancelRes).toEqual({
      success: true,
      operation: "cancel_membership",
      status: "cancelled",
    });
  });

  it("switches staff invitation acceptance to accept_staff_invitation_v2, disables member claims/UPI, and archives plans", async () => {
    const profileChain = buildDefaultChain();
    profileChain.maybeSingle = vi.fn(async () => ({
      data: { full_name: "Staff Name", phone: "9876543210" },
      error: null,
    }));
    const planUpdateMock = vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) }));
    const planDeleteSpy = vi.fn();

    mockFrom.mockImplementation((table: string) => {
      if (table === "profiles") return profileChain;
      if (table === "membership_plans") {
        const p = buildDefaultChain();
        p.single = vi.fn(async () => ({
          data: {
            id: PLAN_ID,
            name: "Starter Plan",
            is_active: true,
            branch_id: BRANCH_ID,
            branches: { gym_id: GYM_ID },
          },
          error: null,
        }));
        p.update = planUpdateMock;
        p.delete = planDeleteSpy;
        return p;
      }
      return buildDefaultChain();
    });

    mockRpc.mockResolvedValueOnce({
      data: { success: true, type: "staff", gym_id: GYM_ID, role: "staff" },
      error: null,
    });
    const staffAccept = await acceptStaffInvitationAction("raw-staff-token");
    expect(staffAccept.success).toBe(true);
    expect(mockRpc).toHaveBeenCalledWith("accept_staff_invitation_v2", {
      p_token_hash: expect.any(String),
    });

    const memberInviteRes = await createMemberInvitationAction({
      gymId: GYM_ID,
      memberId: MEMBER_1,
    });
    expect(memberInviteRes).toMatchObject({ success: false, disabled: true });

    const claimRes = await acceptMemberClaimAction("raw-member-token");
    expect(claimRes).toMatchObject({ success: false, disabled: true });

    const upiRes = await submitMemberUpiPaymentAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_1,
      amount: 500,
    });
    expect(upiRes).toMatchObject({ success: false, disabled: true });

    const archiveRes = await deletePlanAction({ gymId: GYM_ID, planId: PLAN_ID });
    expect(archiveRes).toMatchObject({ success: true, archived: true });
    expect(planUpdateMock).toHaveBeenCalledWith({ is_active: false });
    expect(planDeleteSpy).not.toHaveBeenCalled();
  });

  it("verifies R1 corrective SQL contract and confirms 20261216000008 baseline proposal remains present", () => {
    const proposalsDir = path.resolve(__dirname, "../../supabase/proposals");
    const r1Sql = fs.readFileSync(
      path.join(proposalsDir, "20261216000009_sec03_04_r1_renewal_and_rpc_hardening.sql"),
      "utf8"
    );
    const verifySql = fs.readFileSync(
      path.join(proposalsDir, "20261216000010_sec03_04_r1_verify_readonly.sql"),
      "utf8"
    );

    // 1. Early renewal preserves 4-status lifecycle model (no renewed/completed expansion)
    expect(r1Sql).not.toContain("memberships_status_check");
    expect(r1Sql).toContain("CREATE OR REPLACE FUNCTION public.renew_membership_v1(");
    expect(r1Sql).toContain("IF v_member.status = 'suspended'");
    expect(r1Sql).toContain("IF v_idem IS NULL OR length(v_idem) > 255");
    expect(r1Sql).toContain("pg_advisory_xact_lock(hashtextextended('gymapra:membership:' || p_member_id::text, 0))");
    expect(r1Sql).toContain("SECURITY DEFINER");
    expect(r1Sql).toContain("SET search_path = ''");
    expect(r1Sql).toContain("GRANT EXECUTE ON FUNCTION public.renew_membership_v1");

    // 2. Membership-level imported provenance & atomic staff profile provisioning
    expect(r1Sql).toContain("ADD COLUMN IF NOT EXISTS is_imported boolean NOT NULL DEFAULT false");
    expect(r1Sql).toContain("IF v_ms.is_imported IS TRUE THEN");
    expect(r1Sql).toContain("INSERT INTO public.profiles (id, full_name, phone)");
    expect(r1Sql).toContain("CREATE OR REPLACE FUNCTION public.accept_staff_invitation_v2");
    expect(r1Sql).toContain("REVOKE ALL ON FUNCTION public.accept_member_claim_v2(text) FROM PUBLIC, anon, authenticated;");

    expect(verifySql).toContain("is_imported");
    expect(verifySql).toContain("renew_membership_v1");
    expect(verifySql).toContain("accept_staff_invitation_v2");
    expect(
      fs.existsSync(path.join(proposalsDir, "20261216000008_sec03_04_unified_atomic_rollout.sql"))
    ).toBe(true);

    // 3. App financial calculation aligns with DB provenance:
    // Imported member purchases new ₹1,000 membership and pays ₹600 -> ₹400 due
    const liveContractForImportedMember = computeMembershipFinancials({
      agreedFee: 1000,
      openingPaidAmount: null,
      openingDueAmount: null,
      planPrice: 1000,
      verifiedPaymentsTotal: 600,
      memberImportedAt: "2026-11-01T09:00:00Z",
      membershipCreatedAt: "2026-12-16T10:00:00Z",
    });
    expect(liveContractForImportedMember.isMigrated).toBe(false);
    expect(liveContractForImportedMember.isBalanceKnown).toBe(true);
    expect(liveContractForImportedMember.currentDue).toBe(400);

    // Unknown historical imported contract keeps balance unknown (null)
    const unknownImportedContract = computeMembershipFinancials({
      agreedFee: null,
      openingPaidAmount: null,
      openingDueAmount: null,
      planPrice: 1000,
      verifiedPaymentsTotal: 0,
      memberImportedAt: "2026-11-01T09:00:00Z",
      membershipCreatedAt: "2026-11-01T09:00:15Z",
    });
    expect(unknownImportedContract.isMigrated).toBe(true);
    expect(unknownImportedContract.isBalanceKnown).toBe(false);
    expect(unknownImportedContract.currentDue).toBeNull();
  });
});
