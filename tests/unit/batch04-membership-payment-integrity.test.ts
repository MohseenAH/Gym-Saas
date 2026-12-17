import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const gymId = "11111111-1111-4111-8111-111111111111";
const branchA = "22222222-2222-4222-8222-222222222222";
const branchB = "33333333-3333-4333-8333-333333333333";
const memberUuid = "55555555-5555-4555-8555-555555555555";
const planAId = "44444444-4444-4444-8444-444444444444";
const planBId = "66666666-6666-4666-8666-666666666666";
const membershipId = "77777777-7777-4777-8777-777777777777";

let mockRole: "owner" | "staff" | "trainer" = "owner";
let mockBranchIds: string[] = [branchA];
let mockMembershipsDb: Array<Record<string, unknown>> = [];
let mockPaymentsDb: Array<Record<string, unknown>> = [];
let mockMembershipPlansDb: Array<Record<string, unknown>> = [];
let mockForcePaymentInsertError: { code?: string; message: string } | null = null;
let mockMembershipUpdateCalls: Array<Record<string, unknown>> = [];
let mockMembershipDeleteCalls: string[] = [];

vi.mock("@/lib/auth/guard", () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  getAuthorizedActionContext: vi.fn().mockImplementation(async (params: { targetBranchId?: string }) => {
    if (
      mockRole !== "owner" &&
      params.targetBranchId &&
      !mockBranchIds.includes(params.targetBranchId)
    ) {
      throw new Error("Permission denied: No access to this branch");
    }
    return {
      userId: "user-actor-1",
      gymId,
      role: mockRole,
      branchIds: mockBranchIds,
    };
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockImplementation(async () => ({
    rpc: vi.fn().mockImplementation(async (fnName: string, args: Record<string, unknown>) => {
      if (fnName === "assign_membership_v1") {
        const key = args.p_idempotency_key as string | null;
        if (key) {
          const dupPay = mockPaymentsDb.find(
            (p) => p.gym_id === args.p_gym_id && p.idempotency_key === key
          );
          if (dupPay) {
            if (Number(dupPay.amount) !== Number(args.p_amount_paid)) {
              return {
                data: null,
                error: { message: "Idempotency key conflict: assignment parameters differ." },
              };
            }
            return {
              data: {
                success: true,
                is_duplicate: true,
                membership_id: dupPay.membership_id,
                payment_id: dupPay.id,
                start_date: args.p_start_date,
                end_date: "2027-01-13",
                plan_name: "Monthly Basic",
              },
              error: null,
            };
          }
        }
        const overlapping = mockMembershipsDb.find(
          (m) =>
            m.member_id === args.p_member_id &&
            m.status === "active" &&
            String(m.start_date) <= "2027-01-18" &&
            String(m.end_date) >= String(args.p_start_date)
        );
        if (overlapping) {
          return {
            data: null,
            error: { message: "Member already has an overlapping active membership contract" },
          };
        }
        if (mockForcePaymentInsertError) {
          return { data: null, error: mockForcePaymentInsertError };
        }
        const msId = `ms-new-${mockMembershipsDb.length + 1}`;
        mockMembershipsDb.push({
          id: msId,
          gym_id: args.p_gym_id,
          branch_id: args.p_branch_id,
          member_id: args.p_member_id,
          plan_id: args.p_plan_id,
          start_date: args.p_start_date,
          end_date: "2027-01-13",
          status: "active",
          agreed_fee: 1500,
        });
        let paymentId: string | null = null;
        if (Number(args.p_amount_paid || 0) > 0) {
          paymentId = `pay-${mockPaymentsDb.length + 1}`;
          mockPaymentsDb.push({
            id: paymentId,
            gym_id: args.p_gym_id,
            branch_id: args.p_branch_id,
            member_id: args.p_member_id,
            membership_id: msId,
            amount: args.p_amount_paid,
            payment_method: args.p_payment_method,
            payment_status: Number(args.p_amount_paid) >= 1500 ? "paid" : "partial",
            idempotency_key: key,
          });
        }
        return {
          data: {
            success: true,
            is_duplicate: false,
            membership_id: msId,
            payment_id: paymentId,
            start_date: args.p_start_date,
            end_date: "2027-01-13",
            plan_name: "Monthly Basic",
          },
          error: null,
        };
      }

      if (fnName === "renew_membership_v1") {
        if (mockForcePaymentInsertError) {
          // Atomic PostgreSQL rollback: no orphan membership or status drift
          return { data: null, error: mockForcePaymentInsertError };
        }
        const msId = `ms-renew-${mockMembershipsDb.length + 1}`;
        mockMembershipsDb.push({
          id: msId,
          gym_id: args.p_gym_id,
          branch_id: args.p_branch_id,
          member_id: args.p_member_id,
          plan_id: args.p_plan_id,
          start_date: args.p_start_date || "2099-02-01",
          end_date: "2099-03-02",
          status: "active",
          agreed_fee: 1500,
        });
        return {
          data: {
            success: true,
            is_duplicate: false,
            membership_id: msId,
            payment_id: Number(args.p_amount_paid || 0) > 0 ? "pay-renew-1" : null,
            start_date: args.p_start_date || "2099-02-01",
            end_date: "2099-03-02",
            agreed_fee: 1500,
            plan_name: "Monthly Basic",
          },
          error: null,
        };
      }

      if (fnName === "manage_membership_v1") {
        const ms = mockMembershipsDb.find((m) => m.id === args.p_membership_id);
        if (!ms) return { data: null, error: { message: "Membership not found" } };
        if (args.p_action === "cancel") {
          ms.status = "cancelled";
          return {
            data: { success: true, membership_id: ms.id, status: "cancelled" },
            error: null,
          };
        }
      }

      if (fnName === "update_membership_v1") {
        const ms = mockMembershipsDb.find((m) => m.id === args.p_membership_id);
        if (!ms) return { data: null, error: { message: "Membership not found" } };
        if (ms.status === "cancelled") {
          return { data: null, error: { message: "Cannot modify a cancelled membership contract" } };
        }
        if (args.p_start_date) ms.start_date = args.p_start_date;
        if (args.p_end_date) ms.end_date = args.p_end_date;
        if (args.p_notes) ms.notes = args.p_notes;
        return {
          data: {
            success: true,
            membership_id: ms.id,
            start_date: ms.start_date,
            end_date: ms.end_date,
            status: ms.status,
          },
          error: null,
        };
      }

      return { data: null, error: { code: "PGRST202", message: `Unknown RPC ${fnName}` } };
    }),
    from: (table: string) => {
      if (table === "members") {
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: () =>
            Promise.resolve({
              data: { id: memberUuid, branch_id: branchA, branches: { gym_id: gymId } },
              error: null,
            }),
          single: () =>
            Promise.resolve({
              data: { id: memberUuid, full_name: "Arjun Verma", phone: "9876543210", branch_id: branchA, branches: { gym_id: gymId } },
              error: null,
            }),
        };
        return q;
      }

      if (table === "membership_plans") {
        let rows = [...mockMembershipPlansDb];
        let countRequested = false;
        const q = {
          select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
            if (opts?.count) countRequested = true;
            return q;
          },
          eq(col: string, val: unknown) {
            rows = rows.filter((r) => r[col] === val);
            return q;
          },
          single: () => {
            if (countRequested) return Promise.resolve({ count: rows.length, error: null });
            return Promise.resolve({
              data: rows[0] || null,
              error: rows[0] ? null : { message: "Not found" },
            });
          },
          insert(payload: Record<string, unknown>) {
            const created = { id: "plan-v2-id", ...payload };
            mockMembershipPlansDb.push(created);
            return {
              select: () => ({
                single: () => Promise.resolve({ data: created, error: null }),
              }),
            };
          },
          update(payload: Record<string, unknown>) {
            return {
              eq: (col: string, val: unknown) => {
                mockMembershipPlansDb.forEach((p) => {
                  if (p[col] === val) Object.assign(p, payload);
                });
                return Promise.resolve({ error: null });
              },
            };
          },
        };
        return q;
      }

      if (table === "memberships") {
        let rows = [...mockMembershipsDb];
        let isCountOnly = false;
        let lteFilter: { col: string; val: string } | null = null;
        let gteFilter: { col: string; val: string } | null = null;
        const q = {
          select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
            if (opts?.count) isCountOnly = true;
            return q;
          },
          eq(col: string, val: unknown) {
            rows = rows.filter((r) => r[col] === val);
            return q;
          },
          neq(col: string, val: unknown) {
            rows = rows.filter((r) => r[col] !== val);
            return q;
          },
          in(col: string, vals: unknown[]) {
            rows = rows.filter((r) => vals.includes(r[col]));
            return q;
          },
          lte(col: string, val: string) {
            lteFilter = { col, val };
            rows = rows.filter((r) => String(r[col] || "") <= val);
            return q;
          },
          gte(col: string, val: string) {
            gteFilter = { col, val };
            rows = rows.filter((r) => String(r[col] || "") >= val);
            return q;
          },
          order() {
            return q;
          },
          limit(n: number) {
            rows = rows.slice(0, n);
            return q;
          },
          then(resolve: (res: { data?: unknown[]; count?: number; error: null }) => void) {
            void lteFilter;
            void gteFilter;
            if (isCountOnly) {
              resolve({ count: rows.length, error: null });
            } else {
              resolve({ data: rows, error: null });
            }
          },
          maybeSingle: () => Promise.resolve({ data: rows[0] || null, error: null }),
          single: () =>
            Promise.resolve({
              data: rows[0] || null,
              error: rows[0] ? null : { message: "Not found" },
            }),
          insert(payload: Record<string, unknown>) {
            const row = {
              id: `ms-new-${mockMembershipsDb.length + 1}`,
              ...payload,
            };
            mockMembershipsDb.push(row);
            return {
              select: () => ({
                single: () => Promise.resolve({ data: { id: row.id }, error: null }),
              }),
            };
          },
          update(payload: Record<string, unknown>) {
            mockMembershipUpdateCalls.push(payload);
            const uq = {
              eq: (col: string, val: unknown) => {
                mockMembershipsDb.forEach((m) => {
                  if (m[col] === val) Object.assign(m, payload);
                });
                return uq;
              },
              in: (col: string, vals: unknown[]) => {
                mockMembershipsDb.forEach((m) => {
                  if (vals.includes(m[col])) Object.assign(m, payload);
                });
                return uq;
              },
              then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
            };
            return uq;
          },
          delete() {
            return {
              eq: (col: string, val: unknown) => {
                mockMembershipDeleteCalls.push(String(val));
                mockMembershipsDb = mockMembershipsDb.filter((m) => m[col] !== val);
                return Promise.resolve({ error: null });
              },
            };
          },
        };
        return q;
      }

      if (table === "payments") {
        let rows = [...mockPaymentsDb];
        const q = {
          select: () => q,
          eq(col: string, val: unknown) {
            rows = rows.filter((r) => r[col] === val);
            return q;
          },
          maybeSingle: () => Promise.resolve({ data: rows[0] || null, error: null }),
          insert(payload: Record<string, unknown>) {
            return {
              select: () => ({
                single: async () => {
                  if (mockForcePaymentInsertError) {
                    return { data: null, error: mockForcePaymentInsertError };
                  }
                  const pay = { id: `pay-${mockPaymentsDb.length + 1}`, ...payload };
                  mockPaymentsDb.push(pay);
                  return { data: { id: pay.id }, error: null };
                },
              }),
            };
          },
        };
        return q;
      }

      return {};
    },
  })),
}));

import { assignMembershipAction, manageMembershipAction } from "@/lib/actions/memberships";
import { renewMembershipAction } from "@/lib/actions/members";
import { updatePlanAction } from "@/lib/actions/plans";
import { computeMembershipStatus } from "@/lib/utils/membership-status";
import { classifyMembershipLifecycle } from "@/lib/utils/membership-dues";
import { ReportsViewClient } from "@/components/reports/reports-view-client";

describe("Batch 04 — Membership Lifecycle & Payment Integrity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRole = "owner";
    mockBranchIds = [branchA];
    mockForcePaymentInsertError = null;
    mockMembershipUpdateCalls = [];
    mockMembershipDeleteCalls = [];
    mockPaymentsDb = [];
    mockMembershipPlansDb = [
      {
        id: planAId,
        name: "Monthly Basic",
        duration_days: 30,
        price: 1500,
        is_active: true,
        branch_id: branchA,
        branches: { gym_id: gymId },
      },
      {
        id: planBId,
        name: "Branch B VIP",
        duration_days: 90,
        price: 4000,
        is_active: true,
        branch_id: branchB,
        branches: { gym_id: gymId },
      },
    ];
    mockMembershipsDb = [
      {
        id: membershipId,
        member_id: memberUuid,
        plan_id: planAId,
        start_date: "2026-12-01",
        end_date: "2099-01-31",
        status: "active",
        agreed_fee: 1500,
        notes: "Initial",
        members: { id: memberUuid, full_name: "Arjun Verma", branch_id: branchA, branches: { gym_id: gymId } },
        membership_plans: { id: planAId, name: "Monthly Basic", duration_days: 30, price: 1500 },
      },
    ];
  });

  it("blocks overlapping membership assignment and uses compensating rollback if payment insertion fails", async () => {
    // 1. Overlapping assignment onto ongoing active contract is rejected
    const overlap = await assignMembershipAction({
      gymId,
      branchId: branchA,
      memberId: memberUuid,
      planId: planAId,
      startDate: "2026-12-20",
      amountPaid: 1500,
      paymentMethod: "upi",
    });
    expect(overlap.success).toBe(false);
    expect(overlap.error).toContain("overlapping");
    expect(mockMembershipsDb).toHaveLength(1);

    // 2. Payment failure inside atomic renew_membership_v1 rolls back cleanly inside PostgreSQL
    mockForcePaymentInsertError = { message: "simulated payment constraint failure" };
    const failedRenew = await renewMembershipAction({
      gymId,
      branchId: branchA,
      memberId: memberUuid,
      planId: planAId,
      amountPaid: 1500,
      paymentMethod: "upi",
      paymentIdempotencyKey: "renew-fail-1",
    });
    expect(failedRenew.success).toBe(false);
    expect(failedRenew.error).toContain("simulated payment constraint failure");
    expect(mockMembershipsDb).toHaveLength(1);
    expect(mockMembershipsDb[0].status).toBe("active"); // Prior active contract preserved untouched!
    expect(mockPaymentsDb).toHaveLength(0);
  });

  it("deduplicates assignment retries cleanly and rejects parameter mismatch under same idempotency key", async () => {
    mockMembershipsDb = []; // Clean unassigned member

    const first = await assignMembershipAction({
      gymId,
      branchId: branchA,
      memberId: memberUuid,
      planId: planAId,
      startDate: "2026-12-15",
      amountPaid: 1000,
      paymentMethod: "cash",
      paymentIdempotencyKey: "assign-idem-1",
    });
    expect(first.success).toBe(true);
    expect(mockMembershipsDb).toHaveLength(1);
    expect(mockPaymentsDb).toHaveLength(1);

    // Exact retry creates 0 duplicate contracts or payments
    const retry = await assignMembershipAction({
      gymId,
      branchId: branchA,
      memberId: memberUuid,
      planId: planAId,
      startDate: "2026-12-15",
      amountPaid: 1000,
      paymentMethod: "cash",
      paymentIdempotencyKey: "assign-idem-1",
    });
    expect(retry.success).toBe(true);
    expect(retry.isDuplicate).toBe(true);
    expect(mockMembershipsDb).toHaveLength(1);
    expect(mockPaymentsDb).toHaveLength(1);

    // Different amount with same idempotency key is rejected
    const altered = await assignMembershipAction({
      gymId,
      branchId: branchA,
      memberId: memberUuid,
      planId: planAId,
      startDate: "2026-12-15",
      amountPaid: 1500,
      paymentMethod: "cash",
      paymentIdempotencyKey: "assign-idem-1",
    });
    expect(altered.success).toBe(false);
    expect(altered.error).toContain("Idempotency key conflict");
  });

  it("enforces cross-branch isolation, cancelled contract immutability, plan-branch matching, and IST date math in manageMembershipAction", async () => {
    // Branch-restricted staff for branchB cannot manage branchA membership
    mockRole = "staff";
    mockBranchIds = [branchB];
    const crossBranchManage = await manageMembershipAction({
      gymId,
      membershipId,
      memberId: memberUuid,
      operation: "cancel_membership",
    });
    expect(crossBranchManage.success).toBe(false);
    expect(crossBranchManage.error).toContain("No access to this member's branch");

    // Staff cannot perform privileged change_plan, adjust_dates, or cancel_membership
    mockBranchIds = [branchA];
    const staffPlanDenied = await manageMembershipAction({
      gymId,
      membershipId,
      memberId: memberUuid,
      operation: "change_plan",
      newPlanId: planBId,
    });
    expect(staffPlanDenied.success).toBe(false);
    expect(staffPlanDenied.error).toContain("authorization required");

    const staffAdjustDenied = await manageMembershipAction({
      gymId,
      membershipId,
      memberId: memberUuid,
      operation: "adjust_dates",
      freezeDays: 5,
    });
    expect(staffAdjustDenied.success).toBe(false);

    const staffCancelDenied = await manageMembershipAction({
      gymId,
      membershipId,
      memberId: memberUuid,
      operation: "cancel_membership",
      reason: "Member relocated",
    });
    expect(staffCancelDenied.success).toBe(false);

    mockRole = "owner";
    // Owner cannot switch plan to Branch B's plan
    const crossPlanSwitch = await manageMembershipAction({
      gymId,
      membershipId,
      memberId: memberUuid,
      operation: "change_plan",
      newPlanId: planBId,
    });
    expect(crossPlanSwitch.success).toBe(false);
    expect(crossPlanSwitch.error).toContain("does not belong to the member's branch");

    // Owner/manager freeze extension adds exact IST calendar days without UTC drift
    const freezeRes = await manageMembershipAction({
      gymId,
      membershipId,
      memberId: memberUuid,
      operation: "adjust_dates",
      freezeDays: 5,
    });
    expect(freezeRes.success).toBe(true);
    expect(freezeRes.endDate).toBe("2099-02-05");
    // Cancelled contracts cannot be altered afterwards
    const cancelRes = await manageMembershipAction({
      gymId,
      membershipId,
      memberId: memberUuid,
      operation: "cancel_membership",
      reason: "Member relocated",
    });
    expect(cancelRes.success).toBe(true);
    expect(cancelRes.status).toBe("cancelled");

    const editAfterCancel = await manageMembershipAction({
      gymId,
      membershipId,
      memberId: memberUuid,
      operation: "adjust_dates",
      freezeDays: 3,
    });
    expect(editAfterCancel.success).toBe(false);
    expect(editAfterCancel.error).toContain("cancelled");
  });

  it("preserves historical contract agreed_fee when plan price changes via updatePlanAction versioning", async () => {
    const res = await updatePlanAction({
      gymId,
      branchId: branchA,
      planId: planAId,
      name: "Monthly Basic",
      durationDays: 30,
      price: 2000,
    });
    expect(res.success).toBe(true);
    expect(res.versioned).toBe(true);
    // Original contract retains agreed_fee = 1500
    expect(mockMembershipsDb[0].agreed_fee).toBe(1500);
  });

  it("keeps computeMembershipStatus and classifyMembershipLifecycle timezone-consistent in IST", async () => {
    const refDate = new Date("2026-12-15T20:00:00Z"); // 2026-12-16T01:30+05:30 in IST!
    const status = await computeMembershipStatus("2026-12-16", "2026-12-20", "active", refDate);
    expect(status.status).toBe("active");
    expect(status.isUpcoming).toBe(false);
    expect(status.daysRemaining).toBe(4);

    const renewed = await computeMembershipStatus("2026-12-01", "2026-12-30", "renewed", refDate);
    expect(renewed.status).toBe("expired");

    const upcoming = classifyMembershipLifecycle({
      status: "active",
      startDate: "2026-12-20",
      endDate: "2027-01-18",
      todayIST: "2026-12-15",
    });
    expect(upcoming.status).toBe("upcoming");
    expect(upcoming.isUpcoming).toBe(true);
    expect(upcoming.isActiveNow).toBe(false);
  });

  it("excludes pending, rejected, and refunded payments from collected revenue in ReportsViewClient", () => {
    const html = renderToString(
      React.createElement(ReportsViewClient, {
        gymId,
        gymName: "Alpha Gym",
        branches: [{ id: branchA, name: "Main Branch" }],
        payments: [
          {
            id: "p-paid",
            amount: 1500,
            paymentMethod: "upi",
            paymentStatus: "paid",
            paymentDate: "2026-12-15",
            memberName: "A",
            memberPhone: "9876543210",
            branchId: branchA,
            branchName: "Main Branch",
          },
          {
            id: "p-pending",
            amount: 5000,
            paymentMethod: "upi",
            paymentStatus: "pending",
            paymentDate: "2026-12-15",
            memberName: "B",
            memberPhone: "9876543211",
            branchId: branchA,
            branchName: "Main Branch",
          },
          {
            id: "p-rejected",
            amount: 7000,
            paymentMethod: "cash",
            paymentStatus: "rejected",
            paymentDate: "2026-12-15",
            memberName: "C",
            memberPhone: "9876543212",
            branchId: branchA,
            branchName: "Main Branch",
          },
          {
            id: "p-refunded",
            amount: 9000,
            paymentMethod: "card",
            paymentStatus: "refunded",
            paymentDate: "2026-12-15",
            memberName: "D",
            memberPhone: "9876543213",
            branchId: branchA,
            branchName: "Main Branch",
          },
        ],
        expenses: [],
        attendance: [],
        memberships: [],
      })
    );

    // Only ₹1,500 paid should be included, never ₹5,000 / ₹7,000 / ₹9,000 / ₹22,500
    expect(html).toContain("1,500");
    expect(html).not.toContain("22,500");
    expect(html).not.toContain("15,000");

    // Verify modal duplicate submission guards
    const assignSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/memberships/assign-membership-modal.tsx"),
      "utf8"
    );
    const manageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/memberships/manage-membership-modal.tsx"),
      "utf8"
    );
    expect(assignSrc).toContain("assignIdemKeyRef");
    expect(assignSrc).toContain("submittingRef");
    expect(manageSrc).toContain("submittingRef");
    expect(manageSrc).toContain("shiftISTDateString");
  });
});
