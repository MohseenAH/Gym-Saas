import { describe, it, expect, vi, beforeEach } from "vitest";
import { z } from "zod";
import {
  recordPaymentAction,
  submitMemberUpiPaymentAction,
  verifyPaymentAction,
} from "@/lib/actions/payments";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const gymId = "11111111-1111-4111-8111-111111111111";
const branchId = "22222222-2222-4222-8222-222222222222";
const memberId = "33333333-3333-4333-8333-333333333333";
const membershipId = "44444444-4444-4444-8444-444444444444";

let mockAuthUser: { id: string } | null = { id: "user-staff-1" };
let mockMembers: Array<{
  id: string;
  user_id?: string | null;
  full_name: string;
  phone: string;
  branch_id: string;
  imported_at?: string | null;
  branches?: { gym_id: string };
}> = [];
let mockMemberships: Array<{
  id: string;
  member_id: string;
  status: string;
  end_date: string;
  agreed_fee: number | null;
  opening_paid_amount: number | null;
  opening_due_amount: number | null;
  notes?: string | null;
  created_at?: string | null;
  membership_plans?: { price?: number | null } | null;
  members?: { imported_at?: string | null } | null;
}> = [];
let mockPayments: Array<Record<string, unknown>> = [];
let mockSimulateRaceConflictOnInsert = false;

let mockAuthRole: "owner" | "staff" | "trainer" = "owner";
let mockAuthorizedBranchIds: string[] = [branchId];

vi.mock("@/lib/auth/guard", () => ({
  getAuthorizedActionContext: vi.fn().mockImplementation(async () => ({
    userId: "user-staff-1",
    gymId,
    role: mockAuthRole,
    branchIds: mockAuthorizedBranchIds,
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  getCachedUser: vi.fn().mockImplementation(async () => mockAuthUser),
  createClient: vi.fn().mockImplementation(async () => ({
    rpc: vi.fn().mockImplementation(async (fnName: string, args: Record<string, unknown>) => {
      if (fnName === "record_payment_v1") {
        const key = args.p_idempotency_key as string | null;
        if (key) {
          if (mockSimulateRaceConflictOnInsert) {
            const winner = mockPayments.find(
              (p) => p.gym_id === args.p_gym_id && p.idempotency_key === key
            );
            if (!winner) {
              mockPayments.push({
                id: "pay-race-winner-1",
                gym_id: args.p_gym_id,
                branch_id: args.p_branch_id,
                member_id: args.p_member_id,
                membership_id: args.p_membership_id || membershipId,
                amount: args.p_amount,
                payment_method: args.p_payment_method,
                payment_status: args.p_payment_status,
                payment_date: args.p_payment_date,
                idempotency_key: key,
              });
            }
            return {
              data: {
                success: true,
                payment_id: "pay-race-winner-1",
                is_duplicate: true,
              },
              error: null,
            };
          }

          const existing = mockPayments.find(
            (p) => p.gym_id === args.p_gym_id && p.idempotency_key === key
          );
          if (existing) {
            if (
              Number(existing.amount) !== Number(args.p_amount) ||
              existing.payment_method !== args.p_payment_method ||
              existing.payment_status !== args.p_payment_status ||
              existing.payment_date !== args.p_payment_date
            ) {
              return {
                data: null,
                error: {
                  message:
                    "Idempotency key conflict: request parameters differ from the original payment.",
                },
              };
            }
            return {
              data: {
                success: true,
                payment_id: existing.id,
                is_duplicate: true,
              },
              error: null,
            };
          }
        }

        const targetMs = mockMemberships.find(
          (m) =>
            (args.p_membership_id && m.id === args.p_membership_id) ||
            (!args.p_membership_id && m.member_id === args.p_member_id)
        );
        if (targetMs) {
          const confirmed = mockPayments
            .filter(
              (p) =>
                p.membership_id === targetMs.id &&
                (p.payment_status === "paid" || p.payment_status === "partial")
            )
            .reduce((s, p) => s + Number(p.amount || 0), 0);
          let currentDue: number | null = null;
          if (
            targetMs.opening_due_amount !== null &&
            targetMs.opening_due_amount !== undefined
          ) {
            currentDue = Math.max(0, Number(targetMs.opening_due_amount) - confirmed);
          } else if (
            targetMs.agreed_fee !== null &&
            targetMs.agreed_fee !== undefined &&
            targetMs.opening_paid_amount !== null &&
            targetMs.opening_paid_amount !== undefined
          ) {
            currentDue = Math.max(
              0,
              Number(targetMs.agreed_fee) - Number(targetMs.opening_paid_amount) - confirmed
            );
          } else if (
            targetMs.agreed_fee !== null &&
            targetMs.agreed_fee !== undefined &&
            !targetMs.members?.imported_at
          ) {
            currentDue = Math.max(0, Number(targetMs.agreed_fee) - confirmed);
          }
          if (currentDue !== null && currentDue > 0 && Number(args.p_amount) > currentDue) {
            return {
              data: null,
              error: {
                message: `Payment amount exceeds outstanding dues of ₹${currentDue}`,
              },
            };
          }
        }

        const paymentId = `pay-${mockPayments.length + 1}`;
        mockPayments.push({
          id: paymentId,
          gym_id: args.p_gym_id,
          branch_id: args.p_branch_id,
          member_id: args.p_member_id,
          membership_id: targetMs?.id || args.p_membership_id || null,
          amount: args.p_amount,
          payment_method: args.p_payment_method,
          payment_status: args.p_payment_status,
          payment_date: args.p_payment_date,
          idempotency_key: key,
        });
        return {
          data: { success: true, payment_id: paymentId, is_duplicate: false },
          error: null,
        };
      }

      if (fnName === "verify_or_reject_payment_v1") {
        const pay = mockPayments.find(
          (p) => p.id === args.p_payment_id && p.gym_id === args.p_gym_id
        );
        if (!pay) return { data: null, error: { message: "Payment record not found" } };
        if (
          mockAuthRole !== "owner" &&
          pay.branch_id &&
          !mockAuthorizedBranchIds.includes(String(pay.branch_id))
        ) {
          return {
            data: null,
            error: { message: "Permission denied: No branch access for this payment" },
          };
        }
        pay.payment_status = args.p_action === "approve" ? "paid" : "refunded";
        return {
          data: {
            success: true,
            approved: args.p_action === "approve",
            rejected: args.p_action === "reject",
            member_id: pay.member_id,
          },
          error: null,
        };
      }

      return { data: null, error: { code: "PGRST202", message: `Unknown RPC ${fnName}` } };
    }),
    from: (table: string) => {
      if (table === "members") {
        const state = { filters: {} as Record<string, unknown> };
        const q = {
          select: () => q,
          eq(col: string, val: unknown) {
            state.filters[col] = val;
            return q;
          },
          _match() {
            return mockMembers.find((m) => {
              if (state.filters.id && m.id !== state.filters.id) return false;
              if (state.filters.user_id && m.user_id !== state.filters.user_id) return false;
              if (state.filters["branches.gym_id"] && m.branches?.gym_id !== state.filters["branches.gym_id"]) return false;
              return true;
            }) || null;
          },
          maybeSingle: () => Promise.resolve({ data: q._match(), error: null }),
          single: () => {
            const found = q._match();
            return Promise.resolve({
              data: found,
              error: found ? null : { message: "Not found" },
            });
          },
        };
        return q;
      }

      if (table === "memberships") {
        let rows = [...mockMemberships];
        const q = {
          select: () => q,
          eq(col: string, val: unknown) {
            rows = rows.filter((r) => (r as Record<string, unknown>)[col] === val);
            return q;
          },
          in(col: string, vals: unknown[]) {
            rows = rows.filter((r) => vals.includes((r as Record<string, unknown>)[col]));
            return q;
          },
          order() {
            return q;
          },
          limit(n: number) {
            rows = rows.slice(0, n);
            return q;
          },
          maybeSingle: () => Promise.resolve({ data: rows[0] || null, error: null }),
          single: () =>
            Promise.resolve({
              data: rows[0] || null,
              error: rows[0] ? null : { message: "Not found" },
            }),
          then(resolve: (res: { data: unknown; error: null }) => void) {
            resolve({ data: rows, error: null });
          },
        };
        return q;
      }

      if (table === "payments") {
        let rows = [...mockPayments];
        const q = {
          select: () => q,
          eq(col: string, val: unknown) {
            rows = rows.filter((r) => r[col] === val);
            return q;
          },
          in(col: string, vals: unknown[]) {
            rows = rows.filter((r) => vals.includes(r[col]));
            return q;
          },
          maybeSingle: () => Promise.resolve({ data: rows[0] || null, error: null }),
          single: () =>
            Promise.resolve({
              data: rows[0] || null,
              error: rows[0] ? null : { message: "Not found" },
            }),
          then(resolve: (res: { data: unknown; error: null }) => void) {
            resolve({ data: rows, error: null });
          },
          insert(payload: Record<string, unknown>) {
            return {
              select: () => ({
                single: async () => {
                  const key = payload.idempotency_key as string | null;
                  if (key) {
                    if (mockSimulateRaceConflictOnInsert) {
                      const existing = mockPayments.find(
                        (p) => p.gym_id === payload.gym_id && p.idempotency_key === key
                      );
                      if (!existing) {
                        // First concurrent request commits into DB right before conflict check
                        mockPayments.push({
                          id: "pay-race-winner-1",
                          ...payload,
                        });
                      }
                      return {
                        data: null,
                        error: {
                          code: "23505",
                          message: 'duplicate key value violates unique constraint "payments_gym_idempotency_idx"',
                        },
                      };
                    }

                    const existing = mockPayments.find(
                      (p) => p.gym_id === payload.gym_id && p.idempotency_key === key
                    );
                    if (existing) {
                      return {
                        data: null,
                        error: {
                          code: "23505",
                          message: 'duplicate key value violates unique constraint "payments_gym_idempotency_idx"',
                        },
                      };
                    }
                  }

                  const inserted = {
                    id: `pay-${mockPayments.length + 1}`,
                    ...payload,
                  };
                  mockPayments.push(inserted);
                  return { data: { id: inserted.id }, error: null };
                },
              }),
            };
          },
        };
        return q;
      }

      return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) };
    },
  })),
}));

const recordPaymentSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  memberId: z.string().uuid("Invalid member ID"),
  membershipId: z.string().uuid().optional().nullable(),
  amount: z.number().positive("Amount must be greater than 0"),
  paymentMethod: z.enum(["cash", "upi", "card", "bank_transfer", "cheque", "other"]).default("cash"),
  paymentStatus: z.enum(["paid", "partial", "pending", "refunded", "rejected"]).default("paid"),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)"),
  notes: z.string().max(500).optional().nullable(),
  idempotencyKey: z.string().min(1).max(255).optional().nullable(),
});

describe("Payment Idempotency & Concurrency Protection Suite (QM-02)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthUser = { id: "user-staff-1" };
    mockSimulateRaceConflictOnInsert = false;
    mockAuthRole = "owner";
    mockAuthorizedBranchIds = [branchId];
    mockMembers = [
      {
        id: memberId,
        user_id: "user-staff-1",
        full_name: "Rahul Sharma",
        phone: "9876543210",
        branch_id: branchId,
        imported_at: "2026-11-01T09:00:00Z",
        branches: { gym_id: gymId },
      },
    ];
    mockMemberships = [
      {
        id: membershipId,
        member_id: memberId,
        status: "expired",
        end_date: "2026-10-31",
        agreed_fee: 3000,
        opening_paid_amount: 2000,
        opening_due_amount: 1000,
        notes: "Migrated expired membership with ₹1000 opening due",
        created_at: "2026-11-01T09:00:00Z",
        membership_plans: { price: 3500 },
        members: { imported_at: "2026-11-01T09:00:00Z" },
      },
    ];
    mockPayments = [];
  });

  it("TEST-PAY-001: persists idempotency_key on payments and deduplicates repeat submissions", async () => {
    const first = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 400,
      paymentMethod: "upi",
      paymentDate: "2026-12-14",
      idempotencyKey: "idem-key-001",
    });

    expect(first.success).toBe(true);
    expect(first.paymentId).toBe("pay-1");
    expect(mockPayments).toHaveLength(1);
    expect(mockPayments[0].idempotency_key).toBe("idem-key-001");

    const retry = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 400,
      paymentMethod: "upi",
      paymentDate: "2026-12-14",
      idempotencyKey: "idem-key-001",
    });

    expect(retry.success).toBe(true);
    expect(retry.isDuplicate).toBe(true);
    expect(retry.paymentId).toBe("pay-1");
    expect(mockPayments).toHaveLength(1);
  });

  it("TEST-PAY-002: recovers cleanly from Postgres 23505 unique conflict when concurrent inserts race", async () => {
    mockSimulateRaceConflictOnInsert = true;

    const raceResult = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 500,
      paymentMethod: "cash",
      paymentDate: "2026-12-14",
      idempotencyKey: "idem-race-key",
    });

    expect(raceResult.success).toBe(true);
    expect(raceResult.isDuplicate).toBe(true);
    expect(raceResult.paymentId).toBe("pay-race-winner-1");
    expect(mockPayments).toHaveLength(1);
  });

  it("TEST-PAY-003: preserves distinct payments of the same amount on the same day when idempotency keys differ", async () => {
    const p1 = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 300,
      paymentMethod: "cash",
      paymentDate: "2026-12-14",
      idempotencyKey: "idem-split-1",
    });
    const p2 = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 300,
      paymentMethod: "upi",
      paymentDate: "2026-12-14",
      idempotencyKey: "idem-split-2",
    });

    expect(p1.success).toBe(true);
    expect(p2.success).toBe(true);
    expect(p1.paymentId).not.toBe(p2.paymentId);
    expect(mockPayments).toHaveLength(2);
  });

  it("TEST-PAY-004: enforces overpayment against expired migrated opening_due_amount and permits unknown null balance", async () => {
    // Attempt ₹1200 against ₹1000 opening due -> rejected
    const over = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 1200,
      paymentMethod: "cash",
      paymentDate: "2026-12-14",
      idempotencyKey: "idem-over",
    });
    expect(over.success).toBe(false);
    expect(over.error).toContain("exceeds outstanding dues");

    // Unknown opening balance -> must NOT infer ₹0 or catalog ₹3500; payment proceeds with remainingDues = null
    mockMemberships[0].agreed_fee = null;
    mockMemberships[0].opening_paid_amount = null;
    mockMemberships[0].opening_due_amount = null;

    const unknownRes = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 4000,
      paymentMethod: "cash",
      paymentDate: "2026-12-14",
      idempotencyKey: "idem-unknown",
    });
    expect(unknownRes.success).toBe(true);
    expect(mockPayments[0].membership_id).toBe(membershipId);
  });

  it("TEST-PAY-005: temporarily disables portal member UPI payment claims fail-closed with zero writes", async () => {
    const firstUpi = await submitMemberUpiPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 1000,
      utrRef: "UTR1234567890",
      idempotencyKey: "upi-idem-1",
    });

    expect(firstUpi.success).toBe(false);
    expect(firstUpi.disabled).toBe(true);
    expect(firstUpi.error).toContain("temporarily unavailable");
    expect(mockPayments).toHaveLength(0);
  });

  it("TEST-PAY-006: schema rejects invalid amounts and dates before DB access", () => {
    expect(
      recordPaymentSchema.safeParse({
        gymId,
        branchId,
        memberId,
        amount: 0,
        paymentDate: "2026-12-14",
      }).success
    ).toBe(false);

    expect(
      recordPaymentSchema.safeParse({
        gymId,
        branchId,
        memberId,
        amount: 500,
        paymentDate: "14/12/2026",
      }).success
    ).toBe(false);
  });

  it("TEST-PAY-007: rejects idempotencyKey reuse when payment request parameters change (fingerprint mismatch)", async () => {
    const first = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 1000,
      paymentMethod: "cash",
      paymentDate: "2026-12-15",
      idempotencyKey: "idem-fp-1",
    });
    expect(first.success).toBe(true);

    // Identical retry passes cleanly
    const sameRetry = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 1000,
      paymentMethod: "cash",
      paymentDate: "2026-12-15",
      idempotencyKey: "idem-fp-1",
    });
    expect(sameRetry.success).toBe(true);
    expect(sameRetry.isDuplicate).toBe(true);

    // Different amount with same idempotencyKey must be rejected
    const alteredAmount = await recordPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 1200,
      paymentMethod: "cash",
      paymentDate: "2026-12-15",
      idempotencyKey: "idem-fp-1",
    });
    expect(alteredAmount.success).toBe(false);
    expect(alteredAmount.error).toContain("Idempotency key conflict");

    // Portal UPI claims remain disabled regardless of idempotency key
    const upiDisabled = await submitMemberUpiPaymentAction({
      gymId,
      branchId,
      memberId,
      membershipId,
      amount: 800,
      idempotencyKey: "upi-fp-1",
    });
    expect(upiDisabled.success).toBe(false);
    expect(upiDisabled.disabled).toBe(true);
  });

  it("TEST-PAY-008: enforces branch isolation on recordPayment & verifyPaymentAction and blocks member UPI submission", async () => {
    const otherBranch = "99999999-9999-4999-8999-999999999999";

    // Member belongs to branchId, caller targets otherBranch
    const crossBranchPay = await recordPaymentAction({
      gymId,
      branchId: otherBranch,
      memberId,
      membershipId,
      amount: 500,
      paymentMethod: "cash",
      paymentDate: "2026-12-15",
    });
    expect(crossBranchPay.success).toBe(false);
    expect(crossBranchPay.error).toContain("does not belong to this branch");

    const disabledUpi = await submitMemberUpiPaymentAction({
      gymId,
      branchId: otherBranch,
      memberId,
      amount: 500,
    });
    expect(disabledUpi.success).toBe(false);
    expect(disabledUpi.disabled).toBe(true);

    // Staff restricted to branchId cannot verify/reject payment from otherBranch
    mockAuthRole = "staff";
    mockAuthorizedBranchIds = [branchId];
    mockPayments.push({
      id: "88888888-8888-4888-8888-888888888888",
      gym_id: gymId,
      branch_id: otherBranch,
      member_id: memberId,
      amount: 500,
      payment_status: "pending",
    });

    const verifyCross = await verifyPaymentAction({
      gymId,
      paymentId: "88888888-8888-4888-8888-888888888888",
      action: "approve",
    });
    expect(verifyCross.success).toBe(false);
    expect(verifyCross.error).toContain("No branch access");
  });
});
