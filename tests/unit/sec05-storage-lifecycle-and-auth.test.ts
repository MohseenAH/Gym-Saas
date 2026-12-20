import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const GYM_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_GYM_ID = "99999999-9999-4999-8999-999999999999";
const BRANCH_A = "aaaa1111-1111-4111-8111-111111111111";
const BRANCH_B = "bbbb2222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";
const USER_ID = "55555555-5555-4555-8555-555555555555";
const OTHER_USER_ID = "66666666-6666-4666-8666-666666666666";

const mockState = {
  user: { id: USER_ID, email: "user@gymapra.com" } as { id: string; email: string } | null,
  role: "owner" as "owner" | "partner" | "manager" | "staff" | "trainer",
  branchIds: [BRANCH_A],
  memberRow: { id: MEMBER_ID, gym_id: GYM_ID, branch_id: BRANCH_A, avatar_url: null as string | null },
  expenseRow: {
    id: EXPENSE_ID,
    gym_id: GYM_ID,
    branch_id: BRANCH_A,
    status: "recorded",
    receipt_url: null as string | null,
  },
  gymRow: { id: GYM_ID, logo_url: null as string | null },
  profileRow: { id: USER_ID, avatar_url: null as string | null },
  activeStaff: true,
  storageUploadError: null as { message: string } | null,
  storageRemoveError: null as { message: string } | null,
  dbUpdateConflict: false,
  dbUpdateError: null as { message: string } | null,
  claimAbortStillReferenced: false,
  uploadedPaths: [] as string[],
  removedPaths: [] as string[],
  orphanInserts: [] as Array<Record<string, unknown>>,
  orphanUpdates: [] as Array<Record<string, unknown>>,
};

vi.mock("@/lib/auth/guard", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/guard")>("@/lib/auth/guard");
  const { hasCapability } = await import("@/lib/auth/capabilities");
  return {
    ...actual,
    getAuthorizedActionContext: vi.fn(async (opts: { gymId: string; capability?: string }) => {
      if (!mockState.user) throw new actual.AuthorizationError("Authentication required");
      if (!mockState.activeStaff) throw new actual.AuthorizationError("Staff access suspended");
      if (opts.gymId !== GYM_ID) throw new actual.AuthorizationError("Cross-gym access denied");
      if (opts.capability && !hasCapability(mockState.role, opts.capability as never)) {
        throw new actual.AuthorizationError("Insufficient role permissions");
      }
      return {
        userId: mockState.user.id,
        gymId: GYM_ID,
        role: mockState.role,
        branchIds: mockState.branchIds,
      };
    }),
  };
});

vi.mock("@/lib/supabase/server", () => ({
  getCachedUser: vi.fn(async () => mockState.user),
  createClient: vi.fn(async () => ({
    rpc: vi.fn(async (fn: string, args: Record<string, string | null>) => {
      if (fn === "get_trainer_members_v1") {
        // Simulates scoped trainer projection RPC returning only assigned-branch members
        const rows = mockState.branchIds.includes(mockState.memberRow.branch_id)
          ? [
              {
                id: mockState.memberRow.id,
                branch_id: mockState.memberRow.branch_id,
                avatar_url: mockState.memberRow.avatar_url,
              },
            ]
          : [];
        return { data: rows, error: null };
      }
      if (fn === "attach_expense_receipt_v1") {
        if (mockState.expenseRow.receipt_url) {
          return { data: null, error: { code: "23505", message: "Receipt already exists" } };
        }
        mockState.expenseRow.receipt_url = args.p_receipt_path;
        return { data: { success: true }, error: null };
      }
      if (mockState.dbUpdateError) {
        return { data: null, error: mockState.dbUpdateError };
      }
      if (mockState.dbUpdateConflict) {
        return { data: null, error: { code: "23505", message: "Concurrent update detected" } };
      }
      if (fn === "set_member_avatar_v1") {
        mockState.memberRow.avatar_url = args.p_new_path;
        return { data: { success: true }, error: null };
      }
      if (fn === "set_gym_logo_v1") {
        mockState.gymRow.logo_url = args.p_new_path;
        return { data: { success: true }, error: null };
      }
      if (fn === "set_profile_avatar_v1") {
        mockState.profileRow.avatar_url = args.p_new_path;
        return { data: { success: true }, error: null };
      }
      return { data: null, error: null };
    }),
    from: (table: string) => ({
      select: () => {
        const filters: Record<string, unknown> = {};
        const chain = {
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return chain;
          },
          limit: () => chain,
          maybeSingle: async () => {
            if (table === "gym_users") {
              return { data: mockState.activeStaff ? { id: "gu-1" } : null, error: null };
            }
            if (table === "accounts") {
              return { data: null, error: null };
            }
            if (table === "profiles") {
              return { data: mockState.profileRow, error: null };
            }
            if (table === "gyms") {
              return { data: filters.id === GYM_ID ? mockState.gymRow : null, error: null };
            }
            if (table === "members") {
              // Simulates members_select RLS excluding trainer
              if (mockState.role === "trainer") {
                return { data: null, error: null };
              }
              return {
                data: filters.id === MEMBER_ID && filters.gym_id === GYM_ID ? mockState.memberRow : null,
                error: null,
              };
            }
            if (table === "expenses") {
              return {
                data: filters.id === EXPENSE_ID && filters.gym_id === GYM_ID ? mockState.expenseRow : null,
                error: null,
              };
            }
            return { data: null, error: null };
          },
        };
        return chain;
      },
    }),
  })),
}));

vi.mock("@/lib/supabase/service", () => ({
  createStorageAdminClient: vi.fn(() => ({
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      if (fn === "claim_storage_object_for_deletion_v1") {
        if (mockState.claimAbortStillReferenced) {
          return { data: { claimed: false, reason: "still_referenced" }, error: null };
        }
        mockState.orphanInserts.push({
          bucket_id: args.p_bucket_id,
          object_path: args.p_object_path,
          reason: args.p_reason,
          status: "pending",
        });
        return { data: { claimed: true }, error: null };
      }
      return { data: null, error: null };
    }),
    from: (table: string) => ({
      insert: async (row: Record<string, unknown>) => {
        if (table === "storage_orphans") {
          mockState.orphanInserts.push(row);
        }
        return { error: null };
      },
      update: (payload: Record<string, unknown>) => {
        const chain = {
          eq: () => chain,
          then: (resolve: (val: { error: null }) => void) => {
            if (table === "storage_orphans") {
              mockState.orphanUpdates.push(payload);
            }
            resolve({ error: null });
          },
        };
        return chain;
      },
    }),
    storage: {
      from: () => ({
        upload: async (path: string) => {
          if (mockState.storageUploadError) {
            return { error: mockState.storageUploadError };
          }
          mockState.uploadedPaths.push(path);
          return { error: null };
        },
        remove: async (paths: string[]) => {
          if (mockState.storageRemoveError) {
            return { error: mockState.storageRemoveError };
          }
          mockState.removedPaths.push(...paths);
          return { error: null, data: paths.map(name => ({name})) };
        },
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://storage.local/signed/${path}?token=abc` },
          error: null,
        }),
      }),
    },
  })),
}));

import { removeClaimedObject } from "@/lib/storage/orphans";
import { AuthorizationError } from "@/lib/auth/guard";
import {
  authorizeStorageOperation,
  removeNonFinancialImage,
  uploadAndAttachImage,
} from "@/lib/storage/lifecycle";

async function tinyPng() {
  return sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 10, g: 20, b: 30 } },
  })
    .png()
    .toBuffer();
}

describe("SEC-05 Authorization & Storage Lifecycle", () => {
  beforeEach(() => {
    mockState.user = { id: USER_ID, email: "user@gymapra.com" };
    mockState.role = "owner";
    mockState.branchIds = [BRANCH_A];
    mockState.activeStaff = true;
    mockState.memberRow = { id: MEMBER_ID, gym_id: GYM_ID, branch_id: BRANCH_A, avatar_url: null };
    mockState.expenseRow = {
      id: EXPENSE_ID,
      gym_id: GYM_ID,
      branch_id: BRANCH_A,
      status: "recorded",
      receipt_url: null,
    };
    mockState.gymRow = { id: GYM_ID, logo_url: null };
    mockState.profileRow = { id: USER_ID, avatar_url: null };
    mockState.storageUploadError = null;
    mockState.storageRemoveError = null;
    mockState.dbUpdateConflict = false;
    mockState.dbUpdateError = null;
    mockState.claimAbortStillReferenced = false;
    mockState.uploadedPaths = [];
    mockState.removedPaths = [];
    mockState.orphanInserts = [];
    mockState.orphanUpdates = [];
  });

  it("enforces Role x Bucket x Branch authorization matrix", async () => {
    // 1. Owner authorized upload for gym logo
    const ownerLogo = await authorizeStorageOperation({
      category: "gym_logo",
      gymId: GYM_ID,
      entityId: GYM_ID,
      mode: "write",
    });
    expect(ownerLogo.bucket).toBe("gym-assets");

    // 2. Partner cannot modify gym branding
    mockState.role = "partner";
    await expect(
      authorizeStorageOperation({ category: "gym_logo", gymId: GYM_ID, entityId: GYM_ID, mode: "write" })
    ).rejects.toThrow(AuthorizationError);

    // 3. Manager can manage authorized branch member photo
    mockState.role = "manager";
    await expect(
      authorizeStorageOperation({ category: "member_avatar", gymId: GYM_ID, entityId: MEMBER_ID, mode: "write" })
    ).resolves.toMatchObject({ bucket: "member-avatars" });

    // 4. Manager cannot access unassigned branch
    mockState.branchIds = [BRANCH_B];
    await expect(
      authorizeStorageOperation({ category: "member_avatar", gymId: GYM_ID, entityId: MEMBER_ID, mode: "read" })
    ).rejects.toThrow(AuthorizationError);

    // 5. Staff cannot access expense receipts
    mockState.role = "staff";
    mockState.branchIds = [BRANCH_A];
    await expect(
      authorizeStorageOperation({ category: "expense_receipt", gymId: GYM_ID, entityId: EXPENSE_ID, mode: "read" })
    ).rejects.toThrow(AuthorizationError);

    // 6. Trainer cannot modify member photographs (read-only allowed on assigned branch, denied on unassigned)
    mockState.role = "trainer";
    await expect(
      authorizeStorageOperation({ category: "member_avatar", gymId: GYM_ID, entityId: MEMBER_ID, mode: "write" })
    ).rejects.toThrow(AuthorizationError);
    await expect(
      authorizeStorageOperation({ category: "member_avatar", gymId: GYM_ID, entityId: MEMBER_ID, mode: "read" })
    ).resolves.toMatchObject({ bucket: "member-avatars" });
    mockState.branchIds = [BRANCH_B];
    await expect(
      authorizeStorageOperation({ category: "member_avatar", gymId: GYM_ID, entityId: MEMBER_ID, mode: "read" })
    ).rejects.toThrow(AuthorizationError);
    mockState.branchIds = [BRANCH_A];

    // 7. Suspended staff denied
    mockState.activeStaff = false;
    await expect(
      authorizeStorageOperation({ category: "profile_avatar", entityId: USER_ID, mode: "read" })
    ).rejects.toThrow(AuthorizationError);

    // 8. Cross-gym denied
    mockState.activeStaff = true;
    mockState.role = "owner";
    await expect(
      authorizeStorageOperation({ category: "gym_logo", gymId: OTHER_GYM_ID, entityId: OTHER_GYM_ID, mode: "read" })
    ).rejects.toThrow(AuthorizationError);

    // 9. Anonymous denied
    mockState.user = null;
    await expect(
      authorizeStorageOperation({ category: "profile_avatar", entityId: USER_ID, mode: "read" })
    ).rejects.toThrow(AuthorizationError);

    // 10. Users cannot modify another user's avatar
    mockState.user = { id: USER_ID, email: "user@gymapra.com" };
    await expect(
      authorizeStorageOperation({ category: "profile_avatar", entityId: OTHER_USER_ID, mode: "write" })
    ).rejects.toThrow(AuthorizationError);
  });

  it("handles upload failure, DB failure compensation, orphan tracking, and concurrent CAS safely", async () => {
    const png = await tinyPng();
    const prevPath = `${GYM_ID}/${MEMBER_ID}/00000000-0000-4000-8000-000000000001.webp`;
    mockState.memberRow.avatar_url = prevPath;

    // Storage upload failure preserves previous reference
    mockState.storageUploadError = { message: "Quota exceeded" };
    const failUpload = await uploadAndAttachImage({
      category: "member_avatar",
      gymId: GYM_ID,
      entityId: MEMBER_ID,
      buffer: png,
      declaredMimeType: "image/png",
    });
    expect(failUpload.success).toBe(false);
    expect(failUpload.error).toBe("Storage upload failed.");
    expect(mockState.memberRow.avatar_url).toBe(prevPath);

    // Concurrent CAS conflict cleans up new unreferenced upload and preserves existing active object
    mockState.storageUploadError = null;
    mockState.dbUpdateConflict = true;
    const conflictRes = await uploadAndAttachImage({
      category: "member_avatar",
      gymId: GYM_ID,
      entityId: MEMBER_ID,
      buffer: png,
      declaredMimeType: "image/png",
    });
    expect(conflictRes.success).toBe(false);
    expect(conflictRes.statusCode).toBe(409);
    expect(mockState.memberRow.avatar_url).toBe(prevPath);
    expect(mockState.removedPaths).toEqual(mockState.uploadedPaths);

    // Failed cleanup during DB failure records durable orphan
    mockState.storageRemoveError = { message: "Temporary storage timeout" };
    const orphanRes = await uploadAndAttachImage({
      category: "member_avatar",
      gymId: GYM_ID,
      entityId: MEMBER_ID,
      buffer: png,
      declaredMimeType: "image/png",
    });
    expect(orphanRes.success).toBe(false);
    expect(mockState.orphanInserts.length).toBe(2);
    expect(mockState.orphanInserts[1].reason).toBe("cas_conflict_cleanup");
    expect(mockState.orphanUpdates[0]).toMatchObject({ status: "cleaned" });
    expect(mockState.orphanUpdates[1]).toMatchObject({ last_error: "Temporary storage timeout" });
  });

  it("preserves financial expense receipt evidence against overwrite or removal", async () => {
    const png = await tinyPng();
    const first = await uploadAndAttachImage({
      category: "expense_receipt",
      gymId: GYM_ID,
      entityId: EXPENSE_ID,
      buffer: png,
      declaredMimeType: "image/png",
    });
    expect(first.success).toBe(true);
    expect(mockState.expenseRow.receipt_url).toBe(first.path);

    // Second upload attempt must be denied
    const second = await uploadAndAttachImage({
      category: "expense_receipt",
      gymId: GYM_ID,
      entityId: EXPENSE_ID,
      buffer: png,
      declaredMimeType: "image/png",
    });
    expect(second.success).toBe(false);
    expect(second.statusCode).toBe(403);

    // Removal attempt must be denied
    const removal = await removeNonFinancialImage({
      category: "expense_receipt",
      gymId: GYM_ID,
      entityId: EXPENSE_ID,
      expectedPath: first.path,
    });
    expect(removal.success).toBe(false);
    expect(removal.statusCode).toBe(403);
    expect(mockState.expenseRow.receipt_url).toBe(first.path);
  });

  it("aborts physical deletion deterministically if concurrent RPC reattaches object before tombstone claim", async () => {
    const png = await tinyPng();
    const prevPath = `${GYM_ID}/${MEMBER_ID}/00000000-0000-4000-8000-000000000099.webp`;
    mockState.memberRow.avatar_url = prevPath;
    mockState.claimAbortStillReferenced = true;

    const res = await uploadAndAttachImage({
      category: "member_avatar",
      gymId: GYM_ID,
      entityId: MEMBER_ID,
      buffer: png,
      declaredMimeType: "image/png",
      expectedPreviousPath: prevPath,
    });

    expect(res.success).toBe(true);
    // Physical storage.remove MUST NOT be called when claim_storage_object_for_deletion_v1 reports still_referenced
    expect(mockState.removedPaths).toEqual([]);
  });
});

it("keeps an orphan pending if a zero-row Storage removal leaves the file present", async () => {
  const attempt = async (names: string[]) => {
    const client = { storage: { from: () => ({
      remove: async () => ({ data: [], error: null }),
      list: async () => ({ data: names.map(name => ({name})), error: null }),
    }) } };
    return removeClaimedObject(client as unknown as Parameters<typeof removeClaimedObject>[0],
      "member-avatars", `${GYM_ID}/${MEMBER_ID}/${USER_ID}.webp`);
  };
  expect(await attempt([`${USER_ID}.webp`])).toBeInstanceOf(Error);
  expect(await attempt([])).toBeNull();
});

it("refuses invalid paths before opening a privileged Storage bucket", async () => {
  const from = vi.fn();
  const client = { storage: { from } } as unknown as Parameters<typeof removeClaimedObject>[0];
  expect(await removeClaimedObject(client, "gym-assets", `${GYM_ID}/${MEMBER_ID}/${USER_ID}.webp`)).toBeInstanceOf(Error);
  expect(from).not.toHaveBeenCalled();
});
