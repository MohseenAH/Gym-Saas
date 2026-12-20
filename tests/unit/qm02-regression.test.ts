import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const gymId = "11111111-1111-4111-8111-111111111111";
const branchId = "22222222-2222-4222-8222-222222222222";
const planId = "33333333-3333-4333-8333-333333333333";

let mockAuthContext: {
  userId: string;
  gymId: string;
  role: "owner" | "partner" | "manager" | "staff" | "trainer";
  branchIds: string[];
} = {
  userId: "user-owner",
  gymId,
  role: "owner",
  branchIds: [branchId],
};

const mockAuthUser: { id: string } | null = { id: "user-member-1" };
let mockDeleteCalls: string[] = [];
let mockRpcCalls: Array<{ fnName: string; args: Record<string, unknown> }> = [];
let mockInsertedMemberships: Array<Record<string, unknown>> = [];
let mockInsertedPayments: Array<Record<string, unknown>> = [];
let mockUpdatedMemberships: Array<Record<string, unknown>> = [];
let mockAttendanceInserts: Array<Record<string, unknown>> = [];

let mockEnrollRpcHandler:
  | ((args: Record<string, unknown>) => { data: unknown; error: { message: string } | null })
  | null = null;
let mockAttendanceMember: Record<string, unknown> | null = null;
let mockAttendanceActiveMembership: Record<string, unknown> | null = null;
let mockAttendanceUpcomingMembership: Record<string, unknown> | null = null;

vi.mock("@/lib/auth/guard", () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  getAuthorizedActionContext: vi.fn().mockImplementation(async () => mockAuthContext),
}));

vi.mock("@/lib/supabase/server", () => ({
  getCachedUser: vi.fn().mockImplementation(async () => mockAuthUser),
  createClient: vi.fn().mockImplementation(async () => ({
    auth: {
      getUser: vi.fn().mockImplementation(async () => ({
        data: { user: mockAuthUser },
        error: null,
      })),
    },
    rpc: vi.fn().mockImplementation(async (fnName: string, args: Record<string, unknown>) => {
      mockRpcCalls.push({ fnName, args });
      if (fnName === "quick_manual_checkin_v1") {
        if (mockAttendanceActiveMembership) {
          mockAttendanceInserts.push({
            gym_id: args.p_gym_id,
            branch_id: args.p_branch_id,
            member_id: args.p_member_id,
          });
          return {
            data: {
              success: true,
              already_checked_in: false,
              check_in_id: "att-1",
              check_in_time: "09:00:00",
            },
            error: null,
          };
        }
        if (mockAttendanceUpcomingMembership) {
          return {
            data: {
              success: false,
              is_expired: false,
              is_upcoming: true,
              plan_start_date: String(mockAttendanceUpcomingMembership.start_date || ""),
              error: "Membership has not started yet. Early check-in is not permitted.",
            },
            error: null,
          };
        }
        return {
          data: { success: false, is_expired: true, error: "Membership expired" },
          error: null,
        };
      }
      if (fnName === "assign_membership_v1" || fnName === "renew_membership_v1") {
        const discount = fnName === "renew_membership_v1" ? Number(args.p_discount || 0) : 0;
        const agreedFee = Math.max(0, 1500 - discount);
        const amountPaid = Number(args.p_amount_paid || 0);
        const msId = `ms-created-${mockInsertedMemberships.length + 1}`;
        mockInsertedMemberships.push({
          id: msId,
          plan_id: args.p_plan_id,
          start_date: args.p_start_date || "2026-12-14",
          agreed_fee: agreedFee,
        });
        let paymentId: string | null = null;
        if (amountPaid > 0) {
          paymentId = `pay-created-${mockInsertedPayments.length + 1}`;
          mockInsertedPayments.push({
            id: paymentId,
            membership_id: msId,
            amount: amountPaid,
            payment_status: amountPaid >= agreedFee ? "paid" : "partial",
            payment_method: args.p_payment_method,
          });
        }
        return {
          data: {
            success: true,
            is_duplicate: false,
            membership_id: msId,
            payment_id: paymentId,
            start_date: args.p_start_date || "2026-12-14",
            end_date: "2027-01-12",
            agreed_fee: agreedFee,
            plan_name: "Monthly Standard",
          },
          error: null,
        };
      }
      if (fnName === "update_membership_v1") {
        return {
          data: { success: true, membership_id: args.p_membership_id },
          error: null,
        };
      }
      if (fnName === "member_self_checkin_v1") {
        if (mockAttendanceUpcomingMembership && !mockAttendanceActiveMembership) {
          return {
            data: {
              success: false,
              is_expired: false,
              is_upcoming: true,
              error: "Membership starts on 2099-02-01. Early check-in is not permitted.",
            },
            error: null,
          };
        }
        return {
          data: {
            success: true,
            already_checked_in: false,
            check_in_id: "att-self-1",
            check_in_time: "09:00:00",
          },
          error: null,
        };
      }
      if (mockEnrollRpcHandler) return mockEnrollRpcHandler(args);
      return {
        data: {
          success: true,
          member_id: "mem-new-1",
          membership_id: "ms-new-1",
          payment_id: Number(args.p_amount_paid || 0) > 0 ? "pay-new-1" : null,
          plan_name: args.p_plan_id ? "Monthly Standard" : null,
          plan_price: args.p_plan_id ? 1500 : null,
          duration_days: 30,
          start_date: args.p_start_date || "2026-12-14",
          end_date: "2027-01-12",
          pending_dues: Math.max(0, 1500 - Number(args.p_discount || 0) - Number(args.p_amount_paid || 0)),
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
                    branches: { gym_id: gymId },
                  },
                  error: null,
                }),
            }),
          }),
        };
      }

      if (table === "members") {
        const filters: Record<string, unknown> = {};
        const q = {
          select: () => q,
          eq(col: string, val: unknown) {
            filters[col] = val;
            return q;
          },
          maybeSingle: () =>
            Promise.resolve({
              data: mockAttendanceMember,
              error: null,
            }),
          single: () =>
            Promise.resolve({
              data: mockAttendanceMember || {
                id: "mem-1",
                branch_id: branchId,
                full_name: "Test Member",
                branches: { gym_id: gymId },
              },
              error: null,
            }),
          delete() {
            mockDeleteCalls.push("members.delete");
            return { eq: () => Promise.resolve({ error: null }) };
          },
        };
        return q;
      }

      if (table === "memberships") {
        let gtStartCalled = false;
        let lteStartCalled = false;
        const getRows = () => {
          const rows: Array<Record<string, unknown>> = [];
          if (mockAttendanceActiveMembership) rows.push(mockAttendanceActiveMembership);
          if (mockAttendanceUpcomingMembership) rows.push(mockAttendanceUpcomingMembership);
          return rows;
        };
        const q = {
          select: () => q,
          eq: () => q,
          neq: () => q,
          in: () => q,
          lte: () => {
            lteStartCalled = true;
            return q;
          },
          gt: () => {
            gtStartCalled = true;
            return q;
          },
          gte: () => q,
          order: () => q,
          limit: () =>
            Object.assign(
              Promise.resolve({ data: getRows(), error: null }),
              {
                maybeSingle: () => {
                  if (lteStartCalled) {
                    return Promise.resolve({ data: mockAttendanceActiveMembership, error: null });
                  }
                  if (gtStartCalled) {
                    return Promise.resolve({ data: mockAttendanceUpcomingMembership, error: null });
                  }
                  return Promise.resolve({ data: null, error: null });
                },
              }
            ),
          then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
            resolve({ data: getRows(), error: null }),
          maybeSingle: () => {
            if (lteStartCalled) {
              return Promise.resolve({ data: mockAttendanceActiveMembership, error: null });
            }
            if (gtStartCalled) {
              return Promise.resolve({ data: mockAttendanceUpcomingMembership, error: null });
            }
            return Promise.resolve({ data: null, error: null });
          },
          delete() {
            return { eq: () => Promise.resolve({ error: null }) };
          },
          insert(payload: Record<string, unknown>) {
            mockInsertedMemberships.push(payload);
            return {
              select: () => ({
                single: () => Promise.resolve({ data: { id: "ms-created-1" }, error: null }),
              }),
            };
          },
          update(payload: Record<string, unknown>) {
            mockUpdatedMemberships.push(payload);
            const uq = {
              eq: () => uq,
              then: (resolve: (val: { error: null }) => void) => resolve({ error: null }),
            };
            return uq;
          },
        };
        return q;
      }

      if (table === "payments") {
        return {
          insert(payload: Record<string, unknown>) {
            mockInsertedPayments.push(payload);
            return {
              select: () => ({
                single: () => Promise.resolve({ data: { id: "pay-created-1" }, error: null }),
              }),
            };
          },
        };
      }

      if (table === "attendance") {
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          insert(payload: Record<string, unknown>) {
            mockAttendanceInserts.push(payload);
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: {
                      id: "att-1",
                      check_in_time: "2026-12-14T10:00:00Z",
                    },
                    error: null,
                  }),
              }),
            };
          },
        };
        return q;
      }

      if (table === "accounts") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: { id: "acc-1", gyms: [{ id: gymId }] },
                  error: null,
                }),
            }),
          }),
        };
      }

      if (table === "gym_users") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: {
                      id: "gu-1",
                      role: "owner",
                      status: "active",
                      user_branch_access: [],
                    },
                    error: null,
                  }),
              }),
            }),
          }),
        };
      }

      return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) };
    },
  })),
}));

import { quickEnrollMemberAction, renewMembershipAction } from "@/lib/actions/members";
import { assignMembershipAction } from "@/lib/actions/memberships";
import { staffCheckInAction, memberSelfCheckInAction } from "@/lib/actions/attendance";
import { computeMembershipFinancials } from "@/lib/utils/membership-dues";
import { PayDuesModal } from "@/components/portal/pay-dues-modal";

describe("QM-02 Regression Suite: Manual Enroll, Renewals, Legacy Parity & Imported Attendance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthContext = {
      userId: "user-owner",
      gymId,
      role: "owner",
      branchIds: [branchId],
    };
    mockDeleteCalls = [];
    mockRpcCalls = [];
    mockInsertedMemberships = [];
    mockInsertedPayments = [];
    mockUpdatedMemberships = [];
    mockAttendanceInserts = [];
    mockEnrollRpcHandler = null;
    mockAttendanceMember = {
      id: "55555555-5555-4555-8555-555555555555",
      branch_id: branchId,
      status: "active",
      branches: { gym_id: gymId },
    };
    mockAttendanceActiveMembership = null;
    mockAttendanceUpcomingMembership = null;
  });

  it("enrolls manual members transactionally via quick_enroll_member_v1 RPC without destructive DELETE fallback", async () => {
    // Full payment with discount
    const full = await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Ravi Kumar",
      phone: "+91 98765 43210",
      planId,
      discount: 200,
      amountPaid: 1300,
      paymentMethod: "upi",
      paymentIdempotencyKey: "enroll-idem-1",
    });

    expect(full.success).toBe(true);
    expect(full.pendingDues).toBe(0);
    expect(mockDeleteCalls).toHaveLength(0);
    expect(mockRpcCalls).toHaveLength(1);
    expect(mockRpcCalls[0].fnName).toBe("quick_enroll_member_v1");
    expect(mockRpcCalls[0].args.p_allow_duplicate_phone).toBe(false);
    expect(mockRpcCalls[0].args.p_payment_idempotency_key).toBe("enroll-idem-1");

    // Zero-payment enrollment + shared family phone opt-in passes cleanly
    const familyZero = await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Neha Kumar",
      phone: "9876543210",
      allowSharedPhone: true,
      planId,
      amountPaid: 0,
    });
    expect(familyZero.success).toBe(true);
    expect(familyZero.pendingDues).toBe(1500);
    expect(mockRpcCalls[1].args.p_allow_duplicate_phone).toBe(true);
    expect(mockDeleteCalls).toHaveLength(0);

    // Duplicate phone denial returns RPC duplicate error with zero deletes
    mockEnrollRpcHandler = () => ({
      data: {
        success: false,
        code: "DUPLICATE_PHONE",
        error: "A member with phone number 9876543210 already exists (Ravi Kumar).",
      },
      error: null,
    });
    const dup = await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Duplicate Test",
      phone: "9876543210",
    });
    expect(dup.success).toBe(false);
    expect(dup.error).toContain("already exists");
    expect(mockDeleteCalls).toHaveLength(0);

    // No membership enrollment (planId = null) + partial payment + duplicate retry omits stale inviteUrl
    mockEnrollRpcHandler = (args) => ({
      data: {
        success: true,
        is_duplicate: args.p_payment_idempotency_key === "enroll-retry-dup",
        member_id: "mem-new-2",
        membership_id: args.p_plan_id ? "ms-new-2" : null,
        payment_id: Number(args.p_amount_paid || 0) > 0 ? "pay-new-2" : null,
        plan_name: args.p_plan_id ? "Monthly Standard" : null,
        plan_price: args.p_plan_id ? 1500 : null,
        duration_days: args.p_plan_id ? 30 : null,
        start_date: args.p_plan_id ? "2026-12-15" : null,
        end_date: args.p_plan_id ? "2027-01-13" : null,
        pending_dues: args.p_plan_id
          ? Math.max(0, 1500 - Number(args.p_discount || 0) - Number(args.p_amount_paid || 0))
          : 0,
      },
      error: null,
    });

    const noPlan = await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Unassigned Member",
      phone: "9876500001",
      planId: null,
      amountPaid: 0,
    });
    expect(noPlan.success).toBe(true);
    expect(noPlan.membershipId).toBeNull();
    expect(noPlan.paymentId).toBeNull();
    expect(noPlan.pendingDues).toBe(0);

    const partialEnroll = await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Partial Member",
      phone: "9876500002",
      planId,
      amountPaid: 500,
      paymentMethod: "cash",
      paymentIdempotencyKey: "enroll-partial-1",
    });
    expect(partialEnroll.success).toBe(true);
    expect(partialEnroll.paymentId).toBe("pay-new-2");
    expect(partialEnroll.pendingDues).toBe(1000);

    const retryDup = await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Retry Member",
      phone: "9876500003",
      planId,
      amountPaid: 1500,
      paymentIdempotencyKey: "enroll-retry-dup",
    });
    expect(retryDup.success).toBe(true);
    expect(retryDup.isDuplicate).toBe(true);
    expect(retryDup.inviteUrl).toBeNull();

    // Trainer cannot record payments during enrollment
    mockAuthContext.role = "trainer";
    const trainerBlocked = await quickEnrollMemberAction({
      gymId,
      branchId,
      fullName: "Trainer Blocked",
      phone: "9876500004",
      planId,
      amountPaid: 500,
    });
    expect(trainerBlocked.success).toBe(false);
    expect(trainerBlocked.error).toContain("payments:record");
  });

  it("ensures QuickEnrollModal and RenewMembershipModal wire stable idempotency keys and shared-phone recovery", () => {
    const quickEnrollSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/members/quick-enroll-modal.tsx"),
      "utf8"
    );
    const renewModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/members/renew-membership-modal.tsx"),
      "utf8"
    );

    expect(quickEnrollSrc).toContain("enrollIdemKeyRef");
    expect(quickEnrollSrc).toContain("enrollIdemDraftRef");
    expect(quickEnrollSrc).toContain("paymentIdempotencyKey: enrollIdemKeyRef.current");
    expect(quickEnrollSrc).toContain("allowSharedPhone");
    expect(quickEnrollSrc).toContain("Allow shared family phone number for this member");

    expect(renewModalSrc).toContain("renewIdemKeyRef");
    expect(renewModalSrc).toContain("renewIdemDraftRef");
    expect(renewModalSrc).toContain("paymentIdempotencyKey: renewIdemKeyRef.current");
  });

  it("preserves actual agreed_fee on plan assignment and membership renewal (including partial and zero payments)", async () => {
    const memberUuid = "55555555-5555-4555-8555-555555555555";
    const assign = await assignMembershipAction({
      gymId,
      branchId,
      memberId: memberUuid,
      planId,
      startDate: "2026-12-14",
      amountPaid: 500,
      paymentMethod: "cash",
    });
    expect(assign.success).toBe(true);
    expect(mockInsertedMemberships[0].agreed_fee).toBe(1500);
    expect(mockInsertedPayments[0].payment_status).toBe("partial");
    expect(mockInsertedPayments[0].amount).toBe(500);

    const renewZero = await renewMembershipAction({
      paymentIdempotencyKey: "qm02-zero-renewal",
      gymId,
      branchId,
      memberId: memberUuid,
      planId,
      discount: 100,
      amountPaid: 0,
      paymentMethod: "cash",
    });
    expect(renewZero.success).toBe(true);
    expect(mockInsertedMemberships[1].agreed_fee).toBe(1400);
    expect(mockInsertedPayments).toHaveLength(1); // Zero-payment renewal creates no fake payment row
  });

  it("keeps legacy non-imported records (null migration columns) 100% compatible with current financials", () => {
    const legacy = computeMembershipFinancials({
      agreedFee: null,
      openingPaidAmount: null,
      openingDueAmount: null,
      planPrice: 1500,
      verifiedPaymentsTotal: 1000,
      memberImportedAt: null,
      membershipCreatedAt: "2026-08-01T10:00:00Z",
    });

    expect(legacy.isMigrated).toBe(false);
    expect(legacy.effectiveAgreedFee).toBe(1500);
    expect(legacy.currentDue).toBe(500);
    expect(legacy.isBalanceKnown).toBe(true);
  });

  it("permits immediate attendance for imported valid contracts and blocks future imported contracts", async () => {
    const memberUuid = "55555555-5555-4555-8555-555555555555";
    // 1. Valid imported contract starts <= todayIST
    mockAttendanceActiveMembership = {
      id: "ms-valid",
      status: "active",
      start_date: "2026-12-01",
      end_date: "2099-01-01",
      membership_plans: { name: "Monthly Standard" },
    };

    const staffCheck = await staffCheckInAction({
      gymId,
      branchId,
      memberId: memberUuid,
    });
    expect(staffCheck.success).toBe(true);
    expect(mockAttendanceInserts).toHaveLength(1);

    const portalCheck = await memberSelfCheckInAction({ gymId });
    expect(portalCheck.success).toBe(true);
    expect(mockRpcCalls.some((c) => c.fnName === "member_self_checkin_v1")).toBe(true);

    // 2. Upcoming imported contract (start_date > todayIST) must be denied early check-in
    mockAttendanceActiveMembership = null;
    mockAttendanceUpcomingMembership = {
      id: "ms-future",
      status: "active",
      start_date: "2099-02-01",
      end_date: "2099-03-01",
      membership_plans: { name: "Monthly Standard" },
    };

    const earlyStaffCheck = await staffCheckInAction({
      gymId,
      branchId,
      memberId: memberUuid,
    });
    expect(earlyStaffCheck.success).toBe(false);

    const earlyPortalCheck = await memberSelfCheckInAction({ gymId });
    expect(earlyPortalCheck.success).toBe(false);
    expect(earlyPortalCheck.isExpired).toBe(false);
    expect(earlyPortalCheck.error).toContain("starts on 2099-02-01");
  });

  it("never invents payment amounts from planPrice when Portal PayDuesModal receives unknown or settled balance", () => {
    const unknownHtml = renderToString(
      React.createElement(PayDuesModal, {
        gymId,
        branchId,
        memberId: "mem-1",
        membershipId: "ms-1",
        gymName: "Alpha Gym",
        planName: "Annual Pro",
        amount: null,
        isBalanceKnown: false,
      })
    );
    expect(unknownHtml).not.toContain("1500");

    const settledHtml = renderToString(
      React.createElement(PayDuesModal, {
        gymId,
        branchId,
        memberId: "mem-1",
        membershipId: "ms-1",
        gymName: "Alpha Gym",
        planName: "Annual Pro",
        amount: null,
        isBalanceKnown: true,
      })
    );
    expect(settledHtml).not.toContain("1500");
  });
});
