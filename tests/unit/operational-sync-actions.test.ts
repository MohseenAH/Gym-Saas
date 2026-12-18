import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  mockRevalidatePath,
  mockGetAuthorizedActionContext,
  mockCreateClient,
} = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockGetAuthorizedActionContext: vi.fn(),
  mockCreateClient: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("@/lib/auth/guard", () => ({
  getAuthorizedActionContext: mockGetAuthorizedActionContext,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

import { createBranchAction, updateBranchAction } from "@/lib/actions/branches";
import {
  createStaffInvitationAction,
  revokeInvitationAction,
  resendStaffInvitationAction,
  updateStaffRoleAction,
  acceptStaffInvitationAction,
} from "@/lib/actions/invitations";

const GYM_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_MAIN = "22222222-2222-4222-8222-222222222222";
const BRANCH_EAST = "33333333-3333-4333-8333-333333333333";
const USER_ID = "44444444-4444-4444-8444-444444444444";
const GYM_USER_ID = "55555555-5555-4555-8555-555555555555";
const INVITE_ID = "66666666-6666-4666-8666-666666666666";

describe("Batch 05-A — Branches, Staff & Invitations Synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthorizedActionContext.mockResolvedValue({
      userId: USER_ID,
      gymId: GYM_ID,
      role: "owner",
      gymUserId: GYM_USER_ID,
      branchIds: [BRANCH_MAIN],
      gym: { accounts: { owner_id: "owner-1" } },
    });
  });

  it("createBranchAction inserts only verified branches columns without phone and revalidates", async () => {
    const insertCalls: Array<Record<string, unknown>> = [];
    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        expect(table).toBe("branches");
        return {
          insert: (payload: Record<string, unknown>) => {
            insertCalls.push(payload);
            return {
              select: () => ({
                single: async () => ({
                  data: { id: BRANCH_EAST, name: "East Branch" },
                  error: null,
                }),
              }),
            };
          },
        };
      },
    });

    const result = await createBranchAction({
      gymId: GYM_ID,
      name: "  East Branch ",
      address: "Kharadi",
      city: "Pune",
    });

    expect(result).toEqual({ success: true, branchId: BRANCH_EAST });
    expect(insertCalls).toHaveLength(1);
    expect(insertCalls[0]).toEqual({
      gym_id: GYM_ID,
      name: "East Branch",
      code: null,
      address: "Kharadi",
      city: "Pune",
      is_active: true,
    });
    expect("phone" in insertCalls[0]).toBe(false);
    expect("is_main" in insertCalls[0]).toBe(false);
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/app/${GYM_ID}/branches`);
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/app/${GYM_ID}`, "layout");
  });

  it("updateBranchAction can restore an archived branch without phone and blocks archiving the last active branch", async () => {
    const updatePayloads: Array<Record<string, unknown>> = [];
    let activeBranchMode: "restore_archived" | "archive_last" = "restore_archived";

    mockCreateClient.mockResolvedValue({
      from: () => ({
        select: (cols: string) => ({
          eq: () => ({
            eq: () => {
              if (cols.includes("is_active") && !cols.includes("gym_id")) {
                return Promise.resolve({
                  data: [{ id: BRANCH_MAIN }],
                  error: null,
                });
              }
              return {
                maybeSingle: async () => ({
                  data: {
                    id: BRANCH_EAST,
                    gym_id: GYM_ID,
                    is_active: activeBranchMode === "archive_last",
                  },
                  error: null,
                }),
              };
            },
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          updatePayloads.push(payload);
          return {
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => ({
                    data: { id: BRANCH_EAST },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        },
      }),
    });

    const restoreRes = await updateBranchAction({
      gymId: GYM_ID,
      branchId: BRANCH_EAST,
      name: "East Branch",
      address: "Viman Nagar",
      city: "Pune",
      isActive: true,
    });

    expect(restoreRes).toEqual({ success: true });
    expect(updatePayloads[0]).not.toHaveProperty("phone");
    expect(updatePayloads[0]).not.toHaveProperty("is_main");
    expect(updatePayloads[0]?.is_active).toBe(true);

    activeBranchMode = "archive_last";
    const archiveLastRes = await updateBranchAction({
      gymId: GYM_ID,
      branchId: BRANCH_MAIN,
      name: "Main Branch",
      isActive: false,
    });

    expect(archiveLastRes.success).toBe(false);
    expect(archiveLastRes.error).toContain("At least one active branch");
  });

  it("createStaffInvitationAction persists phone and type='staff', and rejects owner role", async () => {
    const invitePayloads: Array<Record<string, unknown>> = [];

    mockCreateClient.mockResolvedValue({
      from: (table: string) => {
        if (table === "branches") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async () => ({
                    data: [{ id: BRANCH_MAIN }],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "gyms") {
          return {
            select: () => ({
              eq: () => ({
                single: async () => ({
                  data: { name: "Iron Gym" },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "invitations") {
          return {
            insert: (payload: Record<string, unknown>) => {
              invitePayloads.push(payload);
              return {
                select: () => ({
                  single: async () => ({
                    data: { id: INVITE_ID },
                    error: null,
                  }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    });

    const ownerInvite = await createStaffInvitationAction({
      gymId: GYM_ID,
      phone: "9876543210",
      email: "recipient@example.com",
      // @ts-expect-error verifying runtime schema rejects owner invitations
      role: "owner",
      branchIds: [BRANCH_MAIN],
    });
    expect(ownerInvite.success).toBe(false);

    const res = await createStaffInvitationAction({
      gymId: GYM_ID,
      phone: "+91 98765 43210",
      email: "Recipient@example.com",
      role: "manager",
      branchIds: [BRANCH_MAIN],
    });

    expect(res.success).toBe(true);
    expect(invitePayloads[0]).toMatchObject({
      gym_id: GYM_ID,
      type: "staff",
      role: "manager",
      phone: "919876543210",
      email: "recipient@example.com",
      branch_ids: [BRANCH_MAIN],
      status: "pending",
    });
  });

  it("exposes the replacement link only after the RPC confirms distinct invitation IDs", async () => {
    const args = { gymId: GYM_ID, invitationId: INVITE_ID };
    const rpc = vi.fn();
    mockCreateClient.mockResolvedValue({ rpc });
    for (const result of [
      { role: "staff" },
      { role: "staff", replaced_id: INVITE_ID, invitation_id: INVITE_ID },
      { role: "staff", replaced_id: USER_ID, invitation_id: GYM_USER_ID },
    ]) {
      rpc.mockResolvedValueOnce({ data: result });
      expect((await resendStaffInvitationAction(args)).inviteUrl).toBeUndefined();
    }
    rpc.mockResolvedValueOnce({ data: { role: "staff", replaced_id: INVITE_ID, invitation_id: GYM_USER_ID } });
    const response = await resendStaffInvitationAction(args);
    expect(response.invitationId).toBe(GYM_USER_ID);
    expect(response.inviteUrl).toMatch(/\/invite\/staff\/[a-f0-9]{64}$/);
    expect(rpc).toHaveBeenLastCalledWith("rotate_staff_invitation_v1", {
      p_gym_id: GYM_ID, p_invitation_id: INVITE_ID, p_token_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });

  it("revokeInvitationAction only revokes pending invitations", async () => {
    let statusFilterApplied = false;
    mockCreateClient.mockResolvedValue({
      from: () => ({
        update: () => ({
          eq: () => ({
            eq: () => ({
              eq: (col: string, val: string) => {
                if (col === "status" && val === "pending") {
                  statusFilterApplied = true;
                }
                return {
                  select: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                };
              },
            }),
          }),
        }),
      }),
    });

    const res = await revokeInvitationAction({
      gymId: GYM_ID,
      invitationId: INVITE_ID,
    });

    expect(statusFilterApplied).toBe(true);
    expect(res.success).toBe(false);
    expect(res.error).toContain("no longer pending");
  });

  it("updateStaffRoleAction replaces user_branch_access rows cleanly after validating active branches", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    mockCreateClient.mockResolvedValue({
      rpc,
      from: (table: string) => {
        if (table === "gym_users") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: GYM_USER_ID,
                      role: "staff",
                      status: "active",
                      user_id: "77777777-7777-4777-8777-777777777777",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
            update: () => ({
              eq: () => ({
                eq: async () => ({ error: null }),
              }),
            }),
          };
        }
        if (table === "branches") {
          return {
            select: () => ({
              eq: () => ({
                eq: async () => ({
                  data: [{ id: BRANCH_MAIN }, { id: BRANCH_EAST }],
                  error: null,
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    });

    const res = await updateStaffRoleAction({
      gymId: GYM_ID,
      gymUserId: GYM_USER_ID,
      newRole: "manager",
      branchIds: [BRANCH_EAST],
    });

    expect(res).toEqual({ success: true });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("update_staff_access_v1", {
      p_gym_id: GYM_ID, p_gym_user_id: GYM_USER_ID, p_role: "manager", p_branch_ids: [BRANCH_EAST],
    });
    expect((await updateStaffRoleAction({
      gymId: GYM_ID, gymUserId: GYM_USER_ID, newRole: "manager", branchIds: ["foreign"],
    })).success).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("acceptStaffInvitationAction preserves existing profiles.phone instead of overwriting with null", async () => {
    const from = vi.fn();

    mockCreateClient.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: {
            user: {
              id: USER_ID,
              email: "staff@gym.test",
              user_metadata: { full_name: "Test Staff" },
            },
          },
        }),
      },
      from,
      rpc: async () => ({
        data: { success: true, type: "staff", gym_id: GYM_ID, role: "staff" },
        error: null,
      }),
    });

    const res = await acceptStaffInvitationAction("sample-token");
    expect(res.success).toBe(true);
    expect(from).not.toHaveBeenCalled();
  });
});
