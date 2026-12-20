import { removeClaimedObject } from "./orphans";
import { randomUUID } from "crypto";
import { createClient, getCachedUser } from "@/lib/supabase/server";
import { createStorageAdminClient } from "@/lib/supabase/service";
import { AuthorizationError, getAuthorizedActionContext } from "@/lib/auth/guard";
import {
  buildStorageObjectPath,
  isLegacyHttpUrl,
  isUuid,
  isValidStorageObjectPath,
  SIGNED_URL_TTL_SECONDS,
  STORAGE_CATEGORY_SPECS,
  type StorageBucketId,
  type StorageImageCategory,
} from "./constants";
import {
  ImageProcessingBusyError,
  ImageValidationError,
  processImageUpload,
} from "./image-processor";

export interface AuthorizedStorageTarget {
  userId: string;
  gymId: string | null;
  entityId: string;
  category: StorageImageCategory;
  bucket: StorageBucketId;
  currentPath: string | null;
}

export async function authorizeStorageOperation(params: {
  category: StorageImageCategory;
  gymId?: string | null;
  entityId: string;
  mode: "read" | "write";
}): Promise<AuthorizedStorageTarget> {
  const { category, gymId, entityId, mode } = params;
  const spec = STORAGE_CATEGORY_SPECS[category];
  if (!spec) {
    throw new AuthorizationError("Unsupported storage category.");
  }

  if (!isUuid(entityId)) {
    throw new AuthorizationError("Invalid target identifier.");
  }

  if (category === "profile_avatar") {
    const user = await getCachedUser();
    if (!user) {
      throw new AuthorizationError("Authentication required");
    }
    if (entityId !== user.id) {
      throw new AuthorizationError("You can only manage your own profile photograph.");
    }

    const supabase = await createClient();
    const [{ data: activeStaff }, { data: ownedAccount }, { data: profile }] =
      await Promise.all([
        supabase
          .from("gym_users")
          .select("id")
          .eq("user_id", user.id)
          .eq("status", "active")
          .limit(1)
          .maybeSingle(),
        supabase
          .from("accounts")
          .select("id")
          .eq("owner_id", user.id)
          .limit(1)
          .maybeSingle(),
        supabase
          .from("profiles")
          .select("id, avatar_url")
          .eq("id", user.id)
          .maybeSingle(),
      ]);

    if (!activeStaff && !ownedAccount) {
      throw new AuthorizationError("Active workspace membership required.");
    }

    return {
      userId: user.id,
      gymId: null,
      entityId: user.id,
      category,
      bucket: spec.bucket,
      currentPath: profile?.avatar_url ?? null,
    };
  }

  if (!isUuid(gymId)) {
    throw new AuthorizationError("Valid gym identifier is required.");
  }

  if (category === "gym_logo") {
    if (entityId !== gymId) {
      throw new AuthorizationError("Gym identifier mismatch.");
    }
    const context = await getAuthorizedActionContext({
      gymId,
      capability: mode === "write" ? "settings:manage" : undefined,
    });
    const supabase = await createClient();
    const { data: gymRow } = await supabase
      .from("gyms")
      .select("id, logo_url")
      .eq("id", context.gymId)
      .maybeSingle();

    if (!gymRow) {
      throw new AuthorizationError("Gym workspace not found.");
    }

    return {
      userId: context.userId,
      gymId: context.gymId,
      entityId: context.gymId,
      category,
      bucket: spec.bucket,
      currentPath: (gymRow as { logo_url?: string | null }).logo_url ?? null,
    };
  }

  if (category === "member_avatar") {
    const context = await getAuthorizedActionContext({
      gymId,
      capability: mode === "write" ? "members:manage" : "members:view",
    });
    const supabase = await createClient();

    let member: {
      id: string;
      branch_id: string;
      avatar_url: string | null;
    } | null = null;

    if (mode === "read" && context.role === "trainer") {
      // Trainers are excluded from direct members_select RLS; resolve via scoped projection RPC
      const { data: trainerMembers } = await supabase.rpc("get_trainer_members_v1", {
        p_gym_id: context.gymId,
        p_branch_id: null,
      });
      const match = Array.isArray(trainerMembers)
        ? (trainerMembers as Array<{ id: string; branch_id: string; avatar_url: string | null }>).find(
            (m) => m.id === entityId
          )
        : null;
      if (match) {
        member = match;
      }
    } else {
      const { data } = await supabase
        .from("members")
        .select("id, gym_id, branch_id, avatar_url")
        .eq("id", entityId)
        .eq("gym_id", context.gymId)
        .maybeSingle();
      if (data) {
        member = {
          id: data.id,
          branch_id: data.branch_id,
          avatar_url: data.avatar_url ?? null,
        };
      }
    }

    if (!member) {
      throw new AuthorizationError("Member record not found in this gym.");
    }

    if (
      context.role !== "owner" &&
      context.role !== "partner" &&
      !context.branchIds.includes(member.branch_id)
    ) {
      throw new AuthorizationError("You do not have access to this member's branch.");
    }

    return {
      userId: context.userId,
      gymId: context.gymId,
      entityId: member.id,
      category,
      bucket: spec.bucket,
      currentPath: member.avatar_url ?? null,
    };
  }

  // expense_receipt
  const context = await getAuthorizedActionContext({
    gymId,
    capability: "expenses:manage",
  });
  const supabase = await createClient();
  const { data: expense } = await supabase
    .from("expenses")
    .select("id, gym_id, branch_id, status, receipt_url")
    .eq("id", entityId)
    .eq("gym_id", context.gymId)
    .maybeSingle();

  if (!expense) {
    throw new AuthorizationError("Expense record not found in this gym.");
  }

  if (
    context.role !== "owner" &&
    context.role !== "partner" &&
    !context.branchIds.includes(expense.branch_id)
  ) {
    throw new AuthorizationError("You do not have access to this expense's branch.");
  }

  if (mode === "write") {
    if (expense.status !== "recorded") {
      throw new AuthorizationError("Cannot attach receipt to a voided expense.");
    }
    if (expense.receipt_url) {
      throw new AuthorizationError(
        "Expense receipt evidence is already attached and cannot be overwritten."
      );
    }
  }

  return {
    userId: context.userId,
    gymId: context.gymId,
    entityId: expense.id,
    category,
    bucket: spec.bucket,
    currentPath: expense.receipt_url ?? null,
  };
}

async function recordOrphan(params: {
  bucket: StorageBucketId;
  objectPath: string;
  gymId: string | null;
  category: StorageImageCategory;
  entityId: string;
  reason: string;
  lastError?: string | null;
  createdBy: string;
}): Promise<void> {
  try {
    const admin = createStorageAdminClient();
    // The pending-only unique index cannot be inferred by PostgREST upsert.
    const { error } = await admin.from("storage_orphans").insert(
      {
        bucket_id: params.bucket,
        object_path: params.objectPath,
        gym_id: params.gymId,
        entity_type: params.category,
        entity_id: params.entityId,
        reason: params.reason,
        last_error: params.lastError?.slice(0, 500) ?? null,
        created_by: params.createdBy,
        status: "pending",
      }
    );
    if (error && error.code !== "23505") console.error("Storage orphan tracking failed", error.code);
  } catch {
    console.error("Storage orphan tracking unavailable");
  }
}

async function safeDeleteObject(params: {
  bucket: StorageBucketId;
  objectPath: string;
  gymId: string | null;
  category: StorageImageCategory;
  entityId: string;
  reason: string;
  actorId: string;
}): Promise<boolean> {
  try {
    const admin = createStorageAdminClient();

    // 1. Acquire serialized per-object tombstone claim BEFORE physical deletion.
    //    If a concurrent RPC already reattached this object, claimed === false and we abort deletion.
    const { data: claimData, error: claimErr } = await admin.rpc(
      "claim_storage_object_for_deletion_v1",
      {
        p_bucket_id: params.bucket,
        p_object_path: params.objectPath,
        p_gym_id: params.gymId,
        p_entity_type: params.category,
        p_entity_id: params.entityId,
        p_reason: params.reason,
        p_actor_id: params.actorId,
      }
    );

    if (claimErr || !claimData) {
      await recordOrphan({ ...params, createdBy: params.actorId, lastError: claimErr?.message });
      return false;
    }
    if ((claimData as { claimed?: boolean }).claimed !== true) {
      return false;
    }

    // 2. Now that status = 'pending' tombstone blocks any concurrent reattachment, remove physical object.
    const removeError = await removeClaimedObject(admin, params.bucket, params.objectPath);

    if (removeError) {
      await admin
        .from("storage_orphans")
        .update({ last_error: removeError.message.slice(0, 500) })
        .eq("bucket_id", params.bucket)
        .eq("object_path", params.objectPath)
        .eq("status", "pending");
      return false;
    }

    await admin
      .from("storage_orphans")
      .update({ status: "cleaned", cleaned_at: new Date().toISOString(), last_error: null })
      .eq("bucket_id", params.bucket)
      .eq("object_path", params.objectPath)
      .eq("status", "pending");

    return true;
  } catch (err) {
    await recordOrphan({
      ...params,
      lastError: err instanceof Error ? err.message : "Storage delete error",
      createdBy: params.actorId,
    });
    return false;
  }
}

async function persistAttachmentWithCas(params: {
  target: AuthorizedStorageTarget;
  newPath: string | null;
  expectedPreviousPath: string | null;
}): Promise<{ ok: boolean; conflict?: boolean; unauthorized?: boolean; error?: string }> {
  const { target, newPath, expectedPreviousPath } = params;
  const supabase = await createClient();

  if (target.category === "expense_receipt") {
    if (!newPath || !target.gymId) {
      return { ok: false, error: "Invalid expense receipt parameters." };
    }
    const { data, error } = await supabase.rpc("attach_expense_receipt_v1", {
      p_gym_id: target.gymId,
      p_expense_id: target.entityId,
      p_receipt_path: newPath,
    });
    if (error) {
      return {
        ok: false,
        conflict: error.code === "23505",
        unauthorized: error.code === "42501",
        error: error.code === "23505" ? "Image reference changed. Refresh and try again." : "Image reference could not be saved.",
      };
    }
    const ok = Boolean(data && typeof data === "object" && (data as { success?: boolean }).success);
    return { ok, error: ok ? undefined : "Failed to attach expense receipt." };
  }

  if (target.category === "gym_logo") {
    const { data, error } = await supabase.rpc("set_gym_logo_v1", {
      p_gym_id: target.entityId,
      p_new_path: newPath,
      p_expected_previous_path: expectedPreviousPath,
    });
    if (error) {
      return {
        ok: false,
        conflict: error.code === "23505",
        unauthorized: error.code === "42501",
        error: error.code === "23505" ? "Image reference changed. Refresh and try again." : "Image reference could not be saved.",
      };
    }
    const ok = Boolean(data && typeof data === "object" && (data as { success?: boolean }).success);
    return { ok, error: ok ? undefined : "Failed to update gym logo." };
  }

  if (target.category === "member_avatar") {
    const { data, error } = await supabase.rpc("set_member_avatar_v1", {
      p_gym_id: target.gymId!,
      p_member_id: target.entityId,
      p_new_path: newPath,
      p_expected_previous_path: expectedPreviousPath,
    });
    if (error) {
      return {
        ok: false,
        conflict: error.code === "23505",
        unauthorized: error.code === "42501",
        error: error.code === "23505" ? "Image reference changed. Refresh and try again." : "Image reference could not be saved.",
      };
    }
    const ok = Boolean(data && typeof data === "object" && (data as { success?: boolean }).success);
    return { ok, error: ok ? undefined : "Failed to update member photo." };
  }

  // profile_avatar
  const { data, error } = await supabase.rpc("set_profile_avatar_v1", {
    p_new_path: newPath,
    p_expected_previous_path: expectedPreviousPath,
  });
  if (error) {
    return {
      ok: false,
      conflict: error.code === "23505",
      unauthorized: error.code === "42501",
      error: error.code === "23505" ? "Image reference changed. Refresh and try again." : "Image reference could not be saved.",
    };
  }
  const ok = Boolean(data && typeof data === "object" && (data as { success?: boolean }).success);
  return { ok, error: ok ? undefined : "Failed to update profile photo." };
}

export async function uploadAndAttachImage(params: {
  category: StorageImageCategory;
  gymId?: string | null;
  entityId: string;
  buffer: Buffer;
  declaredMimeType?: string | null;
  expectedPreviousPath?: string | null;
}): Promise<{
  success: boolean;
  path?: string;
  signedUrl?: string;
  byteSize?: number;
  width?: number;
  height?: number;
  error?: string;
  statusCode?: number;
}> {
  try {
    const target = await authorizeStorageOperation({
      category: params.category,
      gymId: params.gymId,
      entityId: params.entityId,
      mode: "write",
    });

    const processed = await processImageUpload({
      category: params.category,
      buffer: params.buffer,
      declaredMimeType: params.declaredMimeType,
    });

    const fileId = randomUUID();
    const objectPath = buildStorageObjectPath({
      category: params.category,
      gymId: target.gymId,
      entityId: target.entityId,
      fileId,
    });

    const admin = createStorageAdminClient();
    const { error: uploadError } = await admin.storage
      .from(target.bucket)
      .upload(objectPath, processed.buffer, {
        contentType: "image/webp",
        upsert: false,
        cacheControl: "3600",
      });

    if (uploadError) {
      return {
        success: false,
        error: "Storage upload failed.",
        statusCode: 502,
      };
    }

    const expectedPrev =
      params.expectedPreviousPath !== undefined
        ? params.expectedPreviousPath
        : target.currentPath;

    // Re-verify caller authorization right before persistence (in case access was revoked during processing)
    try {
      await authorizeStorageOperation({
        category: params.category,
        gymId: params.gymId,
        entityId: params.entityId,
        mode: "write",
      });
    } catch {
      await safeDeleteObject({
        bucket: target.bucket,
        objectPath,
        gymId: target.gymId,
        category: target.category,
        entityId: target.entityId,
        reason: "reauth_revoked_cleanup",
        actorId: target.userId,
      });
      return {
        success: false,
        error: "Authorization revoked.",
        statusCode: 403,
      };
    }

    const persistRes = await persistAttachmentWithCas({
      target,
      newPath: objectPath,
      expectedPreviousPath: expectedPrev,
    });

    if (!persistRes.ok) {
      // Compensating cleanup of newly uploaded unreferenced object
      await safeDeleteObject({
        bucket: target.bucket,
        objectPath,
        gymId: target.gymId,
        category: target.category,
        entityId: target.entityId,
        reason: persistRes.conflict ? "cas_conflict_cleanup" : "db_persist_failed",
        actorId: target.userId,
      });

      return {
        success: false,
        error: persistRes.error || "Failed to save image reference.",
        statusCode: persistRes.unauthorized ? 403 : persistRes.conflict ? 409 : 500,
      };
    }

    // Safely delete superseded non-financial object only after DB persistence succeeded
    const spec = STORAGE_CATEGORY_SPECS[target.category];
    if (
      spec.allowRemoval &&
      expectedPrev &&
      expectedPrev !== objectPath &&
      !isLegacyHttpUrl(expectedPrev) &&
      isValidStorageObjectPath(target.category, expectedPrev, {
        gymId: target.gymId ?? undefined,
        entityId: target.entityId,
      })
    ) {
      await safeDeleteObject({
        bucket: target.bucket,
        objectPath: expectedPrev,
        gymId: target.gymId,
        category: target.category,
        entityId: target.entityId,
        reason: "superseded_cleanup_failed",
        actorId: target.userId,
      });
    }

    const { data: signedData } = await admin.storage
      .from(target.bucket)
      .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);

    return {
      success: true,
      path: objectPath,
      signedUrl: signedData?.signedUrl,
      byteSize: processed.byteSize,
      width: processed.width,
      height: processed.height,
    };
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return { success: false, error: err.message, statusCode: 403 };
    }
    if (err instanceof ImageProcessingBusyError) {
      return { success: false, error: err.message, statusCode: 429 };
    }
    if (err instanceof ImageValidationError) {
      return { success: false, error: err.message, statusCode: 400 };
    }
    return {
      success: false,
      error: "Unexpected storage upload error.",
      statusCode: 500,
    };
  }
}

export async function removeNonFinancialImage(params: {
  category: StorageImageCategory;
  gymId?: string | null;
  entityId: string;
  expectedPath?: string | null;
}): Promise<{ success: boolean; error?: string; statusCode?: number }> {
  try {
    const spec = STORAGE_CATEGORY_SPECS[params.category];
    if (!spec || !spec.allowRemoval) {
      return {
        success: false,
        error: "Financial receipt evidence cannot be removed.",
        statusCode: 403,
      };
    }

    const target = await authorizeStorageOperation({
      category: params.category,
      gymId: params.gymId,
      entityId: params.entityId,
      mode: "write",
    });

    const expected = params.expectedPath ?? target.currentPath;
    if (!expected) {
      return { success: true };
    }

    const persistRes = await persistAttachmentWithCas({
      target,
      newPath: null,
      expectedPreviousPath: expected,
    });

    if (!persistRes.ok) {
      return {
        success: false,
        error: persistRes.error || "Failed to clear image reference.",
        statusCode: persistRes.conflict ? 409 : 500,
      };
    }

    if (
      !isLegacyHttpUrl(expected) &&
      isValidStorageObjectPath(target.category, expected, {
        gymId: target.gymId ?? undefined,
        entityId: target.entityId,
      })
    ) {
      await safeDeleteObject({
        bucket: target.bucket,
        objectPath: expected,
        gymId: target.gymId,
        category: target.category,
        entityId: target.entityId,
        reason: "removed_cleanup_failed",
        actorId: target.userId,
      });
    }

    return { success: true };
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return { success: false, error: err.message, statusCode: 403 };
    }
    return {
      success: false,
      error: "Failed to remove image.",
      statusCode: 500,
    };
  }
}
