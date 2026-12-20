import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const { mockGetCachedUser, mockSupabaseState } = vi.hoisted(() => ({
  mockGetCachedUser: vi.fn(),
  mockSupabaseState: {
    userId: "user-staff-1",
    gymData: null as Record<string, unknown> | null,
    gymUser: null as Record<string, unknown> | null,
    branches: [] as Array<Record<string, unknown>>,
    profile: { id: "user-staff-1", full_name: "Staff Member", phone: "9876543210" },
    fallbackOwnedAccount: null as Record<string, unknown> | null,
    memberRow: null as Record<string, unknown> | null,
    memberships: [] as Array<Record<string, unknown>>,
    attendanceInsertResult: { data: { id: "att-1", check_in_time: "2026-12-16T05:00:00Z" }, error: null as Record<string, unknown> | null },
    existingAttendance: null as Record<string, unknown> | null,
    targetGymUser: null as Record<string, unknown> | null,
    activeOwners: [] as Array<{ id: string }>,
    rpcResponse: null as { data: unknown; error: { code?: string; message?: string } | null } | null,
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  getCachedUser: mockGetCachedUser,
  createClient: vi.fn(async () => ({
    rpc: async (fnName: string, args: Record<string, unknown>) => {
      if (mockSupabaseState.rpcResponse) {
        return mockSupabaseState.rpcResponse;
      }
      if (fnName !== "quick_manual_checkin_v1") {
        return { data: null, error: { code: "PGRST202", message: `Unknown RPC ${fnName}` } };
      }
      const role = String((mockSupabaseState.gymUser as { role?: string } | null)?.role || "staff");
      const member = mockSupabaseState.memberRow as {
        branch_id?: string;
        status?: string;
        branches?: { gym_id?: string; is_active?: boolean };
      } | null;
      if (!member || member.status !== "active") {
        return {
          data: {
            success: false,
            error: "Member account is inactive or suspended. Check-in is not permitted.",
          },
          error: null,
        };
      }
      if (
        member.branch_id !== args.p_branch_id ||
        member.branches?.gym_id !== args.p_gym_id ||
        member.branches?.is_active === false
      ) {
        return {
          data: { success: false, error: "Member does not belong to the selected branch" },
          error: null,
        };
      }
      const memberships = mockSupabaseState.memberships as Array<{
        status: string;
        start_date: string;
        end_date: string;
      }>;
      const upcoming = memberships.find((m) => m.start_date > "2026-12-16");
      const valid = memberships.find(
        (m) => m.status === "active" && m.start_date <= "2026-12-16" && m.end_date >= "2026-12-16"
      );
      if (!valid) {
        if (upcoming) {
          return {
            data: {
              success: false,
              is_upcoming: true,
              is_expired: false,
              error: "Membership has not started yet. Early check-in is not permitted.",
            },
            error: null,
          };
        }
        const canOverride = ["owner", "partner", "manager"].includes(role);
        if (args.p_is_override && canOverride) {
          return {
            data: { success: true, check_in_id: "att-ovr", check_in_time: "09:00:00Z" },
            error: null,
          };
        }
        return {
          data: {
            success: false,
            is_expired: true,
            is_upcoming: false,
            needs_manager_override: !canOverride,
            error: "Grace overrides require Manager or Owner authorization.",
          },
          error: null,
        };
      }
      if (mockSupabaseState.attendanceInsertResult.error?.code === "23505") {
        return {
          data: {
            success: true,
            already_checked_in: true,
            check_in_id: (mockSupabaseState.existingAttendance as { id?: string } | null)?.id,
            check_in_time: (mockSupabaseState.existingAttendance as { check_in_time?: string } | null)?.check_in_time,
          },
          error: null,
        };
      }
      return {
        data: {
          success: true,
          already_checked_in: false,
          check_in_id: mockSupabaseState.attendanceInsertResult.data.id,
          check_in_time: mockSupabaseState.attendanceInsertResult.data.check_in_time,
        },
        error: null,
      };
    },
    auth: {
      getUser: async () => ({
        data: { user: mockSupabaseState.userId ? { id: mockSupabaseState.userId } : null },
        error: null,
      }),
    },
    from: (table: string) => {
      if (table === "gyms") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: mockSupabaseState.gymData, error: null }),
              single: async () => ({ data: { name: "Gym" }, error: null }),
            }),
          }),
        };
      }
      if (table === "accounts") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: mockSupabaseState.fallbackOwnedAccount, error: null }),
            }),
          }),
        };
      }
      if (table === "gym_users") {
        const filters: Record<string, unknown> = {};
        const chain = {
          select: () => chain,
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return chain;
          },
          maybeSingle: async () => {
            if (filters.id) {
              return { data: mockSupabaseState.targetGymUser, error: null };
            }
            return { data: mockSupabaseState.gymUser, error: null };
          },
          update: () => chain,
          delete: () => chain,
          then: (resolve: (val: unknown) => void) => {
            if (filters.role === "owner") {
              return resolve({ data: mockSupabaseState.activeOwners, error: null });
            }
            return resolve({ data: null, error: null });
          },
        };
        return chain;
      }
      if (table === "branches") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({ data: mockSupabaseState.branches, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: mockSupabaseState.profile, error: null }),
            }),
          }),
        };
      }
      if (table === "members") {
        const filters: Record<string, unknown> = {};
        const chain = {
          select: () => chain,
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return chain;
          },
          maybeSingle: async () => {
            const m = mockSupabaseState.memberRow;
            if (!m) return { data: null, error: null };
            if (filters.branch_id && m.branch_id !== filters.branch_id) {
              return { data: null, error: null };
            }
            if (
              filters["branches.gym_id"] &&
              (m.branches as { gym_id?: string } | undefined)?.gym_id !== filters["branches.gym_id"]
            ) {
              return { data: null, error: null };
            }
            return { data: m, error: null };
          },
        };
        return chain;
      }
      if (table === "memberships") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          gte: () => chain,
          order: () => chain,
          limit: async () => ({ data: mockSupabaseState.memberships, error: null }),
        };
        return chain;
      }
      if (table === "attendance") {
        const chain = {
          insert: () => ({
            select: () => ({
              single: async () => mockSupabaseState.attendanceInsertResult,
            }),
          }),
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          maybeSingle: async () => ({ data: mockSupabaseState.existingAttendance, error: null }),
          delete: () => chain,
        };
        return chain;
      }
      return {};
    },
  })),
}));

import {
  AuthorizationError,
  getAuthorizedActionContext,
  getCachedGymAuthContext,
} from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import { canRunQuickMigration } from "@/lib/auth/migration-access";
import { canModifyStaffTarget } from "@/lib/auth/roles";
import { staffCheckInAction, undoCheckInAction } from "@/lib/actions/attendance";
import {
  deleteStaffMemberAction,
  toggleStaffStatusAction,
  updateStaffRoleAction,
} from "@/lib/actions/invitations";

const GYM_A = "11111111-1111-4111-a111-111111111111";
const GYM_B = "22222222-2222-4222-a222-222222222222";
const BRANCH_A1 = "33333333-3333-4333-a333-333333333333";
const BRANCH_A2 = "44444444-4444-4444-a444-444444444444";
const BRANCH_B1 = "55555555-5555-4555-a555-555555555555";
const MEMBER_1 = "66666666-6666-4666-a666-666666666666";
const ATT_1 = "77777777-7777-4777-a777-777777777777";

describe("SEC-02 — Authorization Foundation & Attendance Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabaseState.userId = "user-1";
    mockSupabaseState.rpcResponse = null;
    mockSupabaseState.gymData = {
      id: GYM_B,
      name: "Gym Beta",
      phone: "9999999999",
      account_id: "acct-beta",
      accounts: {
        id: "acct-beta",
        owner_id: "real-owner-beta",
        subscription_tier: "pro",
        trial_ends_at: "2027-01-01T00:00:00Z",
      },
    };
    mockSupabaseState.fallbackOwnedAccount = {
      id: "acct-alpha",
      owner_id: "user-1",
      subscription_tier: "pro",
      trial_ends_at: "2027-01-01T00:00:00Z",
      gyms: [{ id: GYM_A, name: "Gym Alpha", phone: "8888888888", account_id: "acct-alpha" }],
    };
    mockSupabaseState.gymUser = {
      id: "gu-1",
      role: "staff",
      status: "active",
      user_branch_access: [{ branch_id: BRANCH_B1 }],
    };
    mockSupabaseState.branches = [
      { id: BRANCH_B1, name: "Beta Main", is_active: true },
    ];
    mockSupabaseState.memberRow = {
      id: MEMBER_1,
      branch_id: BRANCH_B1,
      status: "active",
      branches: { gym_id: GYM_B, is_active: true },
    };
    mockSupabaseState.memberships = [
      { id: "ms-1", status: "active", start_date: "2026-01-01", end_date: "2099-12-31" },
    ];
    mockSupabaseState.attendanceInsertResult = {
      data: { id: ATT_1, check_in_time: "2026-12-16T05:00:00Z" },
      error: null,
    };
    mockSupabaseState.existingAttendance = null;
    mockSupabaseState.targetGymUser = null;
    mockSupabaseState.activeOwners = [{ id: "gu-owner" }];

    mockGetCachedUser.mockImplementation(async () =>
      mockSupabaseState.userId ? { id: mockSupabaseState.userId, email: "u@gymapra.com" } : null
    );
  });

  it("prevents cross-gym ownership escalation when user owns Gym A but is staff in Gym B", async () => {
    const ctx = await getCachedGymAuthContext(GYM_B);
    expect(ctx.role).toBe("staff");
    expect(hasCapability(ctx.role, "settings:manage")).toBe(false);
    expect(hasCapability(ctx.role, "financial:view")).toBe(false);
  });

  it("enforces fail-closed branch access for unassigned staff and blocks suspended staff", async () => {
    mockSupabaseState.gymUser = {
      id: "gu-unassigned",
      role: "staff",
      status: "active",
      user_branch_access: [],
    };
    mockSupabaseState.branches = [
      { id: BRANCH_A1, name: "Branch 1", is_active: true },
      { id: BRANCH_A2, name: "Branch 2", is_active: true },
    ];

    const ctx = await getCachedGymAuthContext(GYM_B);
    expect(ctx.branchIds).toEqual([]);
    expect(ctx.accessibleBranches).toEqual([]);

    const brCtx = resolveBranchContext({
      role: ctx.role,
      authorizedBranchIds: ctx.branchIds,
      cookieBranchId: BRANCH_A2,
    });
    expect(brCtx.selectedBranchId).toBeNull();
    expect(brCtx.effectiveBranchIds).toEqual([]);
    expect(brCtx.canSelectAll).toBe(false);

    await expect(
      getAuthorizedActionContext({ gymId: GYM_B, targetBranchId: BRANCH_A1 })
    ).rejects.toThrow(AuthorizationError);

    // Suspended staff rejected
    mockSupabaseState.gymUser = {
      id: "gu-susp",
      role: "manager",
      status: "suspended",
      user_branch_access: [{ branch_id: BRANCH_A1 }],
    };
    await expect(getCachedGymAuthContext(GYM_B)).rejects.toThrow("Account is suspended");
  });

  it("restricts partner from owner billing/settings and quick migration while allowing branch management", () => {
    expect(hasCapability("partner", "branches:manage")).toBe(true);
    expect(hasCapability("partner", "settings:manage")).toBe(false);
    expect(hasCapability("partner", "billing:manage")).toBe(false);
    expect(
      canRunQuickMigration({
        role: "partner",
        gymUser: { id: "gu-p", role: "partner", status: "active" },
      })
    ).toBe(false);
  });

  it("allows trainer routine attendance in assigned branch but blocks trainer override & undo", async () => {
    mockSupabaseState.gymUser = {
      id: "gu-tr",
      role: "trainer",
      status: "active",
      user_branch_access: [{ branch_id: BRANCH_B1 }],
    };

    const routineRes = await staffCheckInAction({
      gymId: GYM_B,
      branchId: BRANCH_B1,
      memberId: MEMBER_1,
    });
    expect(routineRes.success).toBe(true);

    // Trainer cannot override expired membership
    mockSupabaseState.memberships = [
      { id: "ms-1", status: "expired", start_date: "2026-01-01", end_date: "2026-02-01" },
    ];
    const overrideDenied = await staffCheckInAction({
      gymId: GYM_B,
      branchId: BRANCH_B1,
      memberId: MEMBER_1,
      isOverride: true,
      overrideReason: "Trainer cannot grant grace",
    });
    expect(overrideDenied.success).toBe(false);
    expect(overrideDenied.needsManagerOverride).toBe(true);

    // Trainer cannot undo attendance
    const undoDenied = await undoCheckInAction({
      gymId: GYM_B,
      attendanceId: ATT_1,
      branchId: BRANCH_B1,
    });
    expect(undoDenied.success).toBe(false);
    expect(undoDenied.error).toContain("attendance:override");
  });

  it("rejects inactive/suspended members, upcoming plans, cross-branch/archived members, and handles duplicate check-ins", async () => {
    mockSupabaseState.gymUser = {
      id: "gu-mgr",
      role: "manager",
      status: "active",
      user_branch_access: [{ branch_id: BRANCH_B1 }],
    };

    // Inactive member
    mockSupabaseState.memberRow = {
      id: MEMBER_1,
      branch_id: BRANCH_B1,
      status: "suspended",
      branches: { gym_id: GYM_B, is_active: true },
    };
    const inactiveRes = await staffCheckInAction({
      gymId: GYM_B,
      branchId: BRANCH_B1,
      memberId: MEMBER_1,
    });
    expect(inactiveRes.success).toBe(false);
    expect(inactiveRes.error).toContain("inactive or suspended");

    // Cross-branch / archived branch mismatch
    mockSupabaseState.memberRow = {
      id: MEMBER_1,
      branch_id: BRANCH_A2,
      status: "active",
      branches: { gym_id: GYM_B, is_active: true },
    };
    const crossBranchRes = await staffCheckInAction({
      gymId: GYM_B,
      branchId: BRANCH_B1,
      memberId: MEMBER_1,
    });
    expect(crossBranchRes.success).toBe(false);

    // Upcoming membership
    mockSupabaseState.memberRow = {
      id: MEMBER_1,
      branch_id: BRANCH_B1,
      status: "active",
      branches: { gym_id: GYM_B, is_active: true },
    };
    mockSupabaseState.memberships = [
      { id: "ms-up", status: "active", start_date: "2099-01-01", end_date: "2099-12-31" },
    ];
    const upcomingRes = await staffCheckInAction({
      gymId: GYM_B,
      branchId: BRANCH_B1,
      memberId: MEMBER_1,
    });
    expect(upcomingRes.success).toBe(false);
    expect(upcomingRes.isUpcoming).toBe(true);

    // Duplicate same-day conflict (23505)
    mockSupabaseState.memberships = [
      { id: "ms-ok", status: "active", start_date: "2026-01-01", end_date: "2099-12-31" },
    ];
    mockSupabaseState.attendanceInsertResult = {
      data: null as unknown as { id: string; check_in_time: string },
      error: { code: "23505", message: "duplicate key" },
    };
    mockSupabaseState.existingAttendance = { id: ATT_1, check_in_time: "2026-12-16T05:00:00Z" };
    const dupRes = await staffCheckInAction({
      gymId: GYM_B,
      branchId: BRANCH_B1,
      memberId: MEMBER_1,
    });
    expect(dupRes.success).toBe(true);
    expect(dupRes.alreadyCheckedIn).toBe(true);
  });

  it("protects actual account owner from suspension, demotion, and removal even when multiple owner rows exist", async () => {
    expect(
      canModifyStaffTarget({
        operatorRole: "owner",
        targetRole: "owner",
        isTargetAccountOwner: true,
        activeOwnerCount: 2,
        action: "suspend",
      }).allowed
    ).toBe(false);

    mockSupabaseState.userId = "co-owner";
    mockSupabaseState.gymUser = {
      id: "gu-co",
      role: "owner",
      status: "active",
      user_branch_access: [],
    };
    mockSupabaseState.activeOwners = [{ id: "gu-co" }, { id: "gu-real" }];
    mockSupabaseState.targetGymUser = {
      id: "gu-real",
      role: "owner",
      status: "active",
      user_id: "real-owner-beta",
    };

    const suspRes = await toggleStaffStatusAction({
      gymId: GYM_B,
      gymUserId: "gu-real",
      status: "suspended",
    });
    expect(suspRes.success).toBe(false);
    expect(suspRes.error).toContain("account owner");

    const demoteRes = await updateStaffRoleAction({
      gymId: GYM_B,
      gymUserId: "gu-real",
      newRole: "partner",
    });
    expect(demoteRes.success).toBe(false);

    const removeRes = await deleteStaffMemberAction({
      gymId: GYM_B,
      gymUserId: "gu-real",
    });
    expect(removeRes.success).toBe(false);
  });

  it("verifies static SQL contracts for SEC-02 attendance RPC and SEC-03 helper proposals", () => {
    const proposalsDir = path.resolve(process.cwd(), "supabase", "proposals");
    const attSql = fs.readFileSync(
      path.join(proposalsDir, "20261216000001_sec02_quick_manual_checkin_v1.sql"),
      "utf8"
    );
    const helpersSql = fs.readFileSync(
      path.join(proposalsDir, "20261216000002_sec02_db_auth_helpers_strategy.sql"),
      "utf8"
    );

    expect(attSql).toContain("quick_manual_checkin_v1");
    expect(attSql).toContain("SET search_path = ''");
    expect(attSql).toContain("public.user_branch_access");
    expect(attSql).toContain("FROM public.members m");
    expect(attSql).toContain("'trainer'");
    expect(attSql).toContain("v_role IN ('owner', 'partner', 'manager')");
    expect(attSql).toContain("REVOKE ALL ON FUNCTION public.quick_manual_checkin_v1");

    expect(helpersSql).toContain("p_user_id IS DISTINCT FROM v_caller");
    expect(helpersSql).toContain("CREATE OR REPLACE FUNCTION public.is_gym_owner_or_partner");
    expect(helpersSql).toContain("REVOKE ALL ON FUNCTION public.get_member_branch_id(uuid) FROM PUBLIC, anon, authenticated");
  });
});
