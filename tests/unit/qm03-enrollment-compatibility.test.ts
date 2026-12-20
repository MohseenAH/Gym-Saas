import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const gymId = "11111111-1111-4111-8111-111111111111";
const branchId = "22222222-2222-4222-8222-222222222222";
const memberUuid = "55555555-5555-4555-8555-555555555555";
const planId = "33333333-3333-4333-8333-333333333333";

let mockRole: "owner" | "staff" | "trainer" = "owner";
let mockInsertedMemberships: Array<Record<string, unknown>> = [];
let mockInsertedPayments: Array<Record<string, unknown>> = [];
let mockExistingIdemPayments: Array<Record<string, unknown>> = [];
let mockEnrollRpcCalls: Array<Record<string, unknown>> = [];
let mockInvitationsInserted = 0;

vi.mock("@/lib/auth/guard", () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  getAuthorizedActionContext: vi.fn().mockImplementation(async () => ({
    userId: "user-actor-1",
    gymId,
    role: mockRole,
    branchIds: [branchId],
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockImplementation(async () => ({
    rpc: vi.fn().mockImplementation(async (fnName: string, args: Record<string, unknown>) => {
      if (fnName === "assign_membership_v1" || fnName === "renew_membership_v1") {
        const key = args.p_idempotency_key as string | null;
        if (key) {
          const hit = mockExistingIdemPayments.find((p) => p.idempotency_key === key);
          if (hit) {
            if (Number(hit.amount) !== Number(args.p_amount_paid)) {
              return {
                data: null,
                error: {
                  message:
                    "Idempotency key conflict: parameters differ from the original request.",
                },
              };
            }
            return {
              data: {
                success: true,
                is_duplicate: true,
                membership_id: hit.membership_id,
                payment_id: hit.id,
                start_date: args.p_start_date || "2099-02-01",
                end_date: "2099-03-02",
                plan_name: "Monthly Standard",
              },
              error: null,
            };
          }
        }
        mockInsertedMemberships.push({
          start_date: args.p_start_date,
          plan_id: args.p_plan_id,
          amount_paid: args.p_amount_paid,
        });
        if (Number(args.p_amount_paid || 0) > 0) {
          mockInsertedPayments.push({
            payment_date: fnName === "renew_membership_v1" && args.p_payment_date === null
              ? getTodayIST()
              : args.p_payment_date,
            amount: args.p_amount_paid,
            payment_method: args.p_payment_method,
          });
        }
        return {
          data: {
            success: true,
            is_duplicate: false,
            membership_id: `ms-${mockInsertedMemberships.length}`,
            payment_id:
              Number(args.p_amount_paid || 0) > 0
                ? `pay-${mockInsertedPayments.length}`
                : null,
            start_date: args.p_start_date || "2099-02-01",
            end_date: "2099-03-02",
            plan_name: "Monthly Standard",
          },
          error: null,
        };
      }

      if (fnName !== "quick_enroll_member_v1") {
        return { data: null, error: { message: "Unexpected RPC" } };
      }
      mockEnrollRpcCalls.push(args);

      // Simulate QM-03 RPC behavior: exclude p_token_hash from request fingerprint
      const businessFingerprint = JSON.stringify({
        p_gym_id: args.p_gym_id,
        p_branch_id: args.p_branch_id,
        p_full_name: args.p_full_name,
        p_phone: args.p_phone,
        p_plan_id: args.p_plan_id,
        p_start_date: args.p_start_date,
        p_discount: args.p_discount,
        p_amount_paid: args.p_amount_paid,
        p_payment_method: args.p_payment_method,
        p_allow_duplicate_phone: args.p_allow_duplicate_phone,
      });

      const key = args.p_payment_idempotency_key as string | null;
      if (key) {
        const hit = mockExistingIdemPayments.find((p) => p.idempotency_key === key);
        if (hit) {
          if (hit.request_fingerprint !== businessFingerprint) {
            return {
              data: {
                success: false,
                code: "IDEMPOTENCY_CONFLICT",
                error: "Idempotency key conflict: enrollment parameters do not match the original request.",
              },
              error: null,
            };
          }
          // Return early without touching invitations
          return {
            data: {
              success: true,
              is_duplicate: true,
              member_id: hit.member_id,
              membership_id: hit.membership_id,
              payment_id: hit.id,
              plan_name: "Monthly Standard",
              plan_price: 1500,
              duration_days: 30,
              start_date: args.p_start_date || "2099-02-01",
              end_date: "2099-03-02",
              pending_dues: 0,
            },
            error: null,
          };
        }
        if (Number(args.p_amount_paid || 0) > 0) {
          mockExistingIdemPayments.push({
            id: `pay-${mockExistingIdemPayments.length + 1}`,
            idempotency_key: key,
            request_fingerprint: businessFingerprint,
            member_id: memberUuid,
            membership_id: "ms-1",
            branch_id: args.p_branch_id,
            amount: args.p_amount_paid,
            payment_method: args.p_payment_method,
            payment_status: "paid",
          });
        }
      }

      if (args.p_token_hash) {
        mockInvitationsInserted += 1;
      }
      return {
        data: {
          success: true,
          is_duplicate: false,
          member_id: memberUuid,
          membership_id: args.p_plan_id ? "ms-1" : null,
          payment_id: Number(args.p_amount_paid || 0) > 0 ? "pay-1" : null,
          plan_name: args.p_plan_id ? "Monthly Standard" : null,
          plan_price: args.p_plan_id ? 1500 : null,
          duration_days: 30,
          start_date: args.p_start_date || "2099-02-01",
          end_date: "2099-03-02",
          pending_dues: 0,
        },
        error: null,
      };
    }),
    from: (table: string) => {
      if (table === "gyms") {
        return {
          select: () => ({
            eq: () => ({
              single: () => Promise.resolve({ data: { name: "Alpha Gym" }, error: null }),
            }),
          }),
        };
      }
      if (table === "members") {
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: () =>
            Promise.resolve({
              data: { id: memberUuid, branch_id: branchId, branches: { gym_id: gymId } },
              error: null,
            }),
          single: () =>
            Promise.resolve({
              data: { id: memberUuid, full_name: "Future Member", phone: "9876543210", branch_id: branchId, branches: { gym_id: gymId } },
              error: null,
            }),
        };
        return q;
      }
      if (table === "membership_plans") {
        return {
          select: () => ({
            eq: () => ({
              single: () =>
                Promise.resolve({
                  data: {
                    id: planId,
                    name: "Monthly Standard",
                    price: 1500,
                    duration_days: 30,
                    is_active: true,
                    branch_id: branchId,
                  },
                  error: null,
                }),
            }),
          }),
        };
      }
      if (table === "memberships") {
        const uq = {
          eq: () => uq,
          in: () => uq,
          then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
        };
        const q = {
          select: () => q,
          eq: () => q,
          neq: () => q,
          in: () => q,
          order: () => q,
          limit: () => q,
          then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
            resolve({ data: [], error: null }),
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          update: () => uq,
          delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
          insert(payload: Record<string, unknown>) {
            mockInsertedMemberships.push(payload);
            return {
              select: () => ({
                single: () => Promise.resolve({ data: { id: "ms-created-1" }, error: null }),
              }),
            };
          },
        };
        return q;
      }
      if (table === "payments") {
        let rows = [...mockExistingIdemPayments];
        const q = {
          select: () => q,
          eq(col: string, val: unknown) {
            rows = rows.filter((r) => r[col] === val);
            return q;
          },
          maybeSingle: () => Promise.resolve({ data: rows[0] || null, error: null }),
          insert(payload: Record<string, unknown>) {
            mockInsertedPayments.push(payload);
            return {
              select: () => ({
                single: () => Promise.resolve({ data: { id: "pay-created-1" }, error: null }),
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

import { quickEnrollMemberAction, renewMembershipAction } from "@/lib/actions/members";
import { assignMembershipAction } from "@/lib/actions/memberships";
import { getTodayIST } from "@/lib/utils";

describe("QM-03 Enrollment Compatibility Suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRole = "owner";
    mockInsertedMemberships = [];
    mockInsertedPayments = [];
    mockExistingIdemPayments = [];
    mockEnrollRpcCalls = [];
    mockInvitationsInserted = 0;
  });

  it("retries genuine enrollment cleanly despite fresh server token hashes without recreating invitations", async () => {
    const payload = {
      gymId,
      branchId,
      fullName: "Ananya Rao",
      phone: "9876543210",
      planId,
      startDate: "2099-02-01",
      amountPaid: 1500,
      paymentMethod: "upi" as const,
      paymentIdempotencyKey: "idem-retry-1",
    };

    const first = await quickEnrollMemberAction(payload);
    const retry = await quickEnrollMemberAction(payload);

    expect(first.success).toBe(true);
    expect(first.isDuplicate).toBe(false);
    expect(first.inviteUrl).toBeNull();

    expect(retry.success).toBe(true);
    expect(retry.isDuplicate).toBe(true);
    expect(retry.inviteUrl).toBeNull();

    // Member invitations are deferred under R1: p_token_hash is null and 0 invitations are inserted
    expect(mockEnrollRpcCalls[0].p_token_hash).toBeNull();
    expect(mockEnrollRpcCalls[1].p_token_hash).toBeNull();
    expect(mockInvitationsInserted).toBe(0);
  });

  it("rejects enrollment and renewal retries when payment parameters change under the same idempotency key", async () => {
    await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Ananya Rao",
      phone: "9876543210",
      planId,
      amountPaid: 1500,
      paymentMethod: "upi",
      paymentIdempotencyKey: "idem-changed-1",
    });

    const changedAmount = await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Ananya Rao",
      phone: "9876543210",
      planId,
      amountPaid: 1200,
      paymentMethod: "upi",
      paymentIdempotencyKey: "idem-changed-1",
    });
    expect(changedAmount.success).toBe(false);
    expect(changedAmount.code).toBe("IDEMPOTENCY_CONFLICT");

    mockExistingIdemPayments.push({
      id: "pay-renew-1",
      gym_id: gymId,
      branch_id: branchId,
      member_id: memberUuid,
      membership_id: "ms-renew-1",
      idempotency_key: "idem-renew-1",
      amount: 1500,
      payment_method: "upi",
      payment_status: "paid",
    });
    const changedRenew = await renewMembershipAction({
      gymId,
      branchId,
      memberId: memberUuid,
      planId,
      amountPaid: 500,
      paymentMethod: "cash",
      paymentIdempotencyKey: "idem-renew-1",
    });
    expect(changedRenew.success).toBe(false);
    expect(changedRenew.error).toContain("Idempotency key conflict");
  });

  it("denies unauthorized paid enrollment in server actions and corrective SQL migration", async () => {
    mockRole = "trainer";
    const deniedEnroll = await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Blocked User",
      phone: "9876501122",
      planId,
      amountPaid: 500,
    });
    expect(deniedEnroll.success).toBe(false);
    expect(deniedEnroll.error).toContain("payments:record");

    const deniedAssign = await assignMembershipAction({
      gymId,
      branchId,
      memberId: memberUuid,
      planId,
      startDate: "2026-12-15",
      amountPaid: 500,
      paymentMethod: "cash",
    });
    expect(deniedAssign.success).toBe(false);
    expect(deniedAssign.error).toContain("payments:record");

    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261215000006_qm03_enrollment_compatibility.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    expect(sql).toContain("payments:record capability required for paid enrollment");
    expect(sql).toContain("enrollment_request_fingerprint");
    expect(sql).not.toMatch(/ADD COLUMN IF NOT EXISTS request_fingerprint/);
    expect(sql).toContain("IDEMPOTENCY_CONFLICT");
    expect(sql).toContain("Payment request key is required for paid enrollment");
    expect(sql).toContain("A member with this phone number already exists in this gym.");
    expect(sql).toContain("v_today");
    // Ensures SQL payment_date uses collection date v_today rather than membership start date v_start
    expect(sql).toMatch(/payment_date,\s*notes,\s*created_by,\s*idempotency_key,\s*enrollment_request_fingerprint[\s\S]*v_payment_status,\s*v_today,/);
  });

  it("sets payment_date to actual collection date todayIST independent of future membership start dates", async () => {
    const todayIST = getTodayIST();
    const futureStart = "2099-02-01";

    const assignFuture = await assignMembershipAction({
      gymId,
      branchId,
      memberId: memberUuid,
      planId,
      startDate: futureStart,
      amountPaid: 1500,
      paymentMethod: "upi",
    });
    expect(assignFuture.success).toBe(true);
    expect(mockInsertedMemberships[0].start_date).toBe(futureStart);
    expect(mockInsertedPayments[0].payment_date).toBe(todayIST);

    const renewFuture = await renewMembershipAction({
      paymentIdempotencyKey: "qm03-future-renewal",
      gymId,
      branchId,
      memberId: memberUuid,
      planId,
      startDate: futureStart,
      amountPaid: 1500,
      paymentMethod: "cash",
    });
    expect(renewFuture.success).toBe(true);
    expect(mockInsertedMemberships[1].start_date).toBe(futureStart);
    expect(mockInsertedPayments[1].payment_date).toBe(todayIST);

    // Explicit historical paymentDate override remains supported when provided
    const historicalAssign = await assignMembershipAction({
      gymId,
      branchId,
      memberId: memberUuid,
      planId,
      startDate: "2026-10-01",
      paymentDate: "2026-10-02",
      amountPaid: 1500,
      paymentMethod: "cash",
    });
    expect(historicalAssign.success).toBe(true);
    expect(mockInsertedPayments[2].payment_date).toBe("2026-10-02");
  });
});
