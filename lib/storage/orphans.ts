import { createStorageAdminClient } from "@/lib/supabase/service";
import { isBucketObjectPath, type StorageBucketId } from "./constants";

// Call only after the serialized claim. Storage can acknowledge a delete with zero affected rows.
export async function removeClaimedObject(
  admin: ReturnType<typeof createStorageAdminClient>, bucket: StorageBucketId, path: string
) {
  if (!isBucketObjectPath(bucket, path)) return new Error("Invalid storage object path");
  const files = admin.storage.from(bucket);
  const { error, data } = await files.remove([path]);
  if (error) return error;
  if (data?.some(file => file.name === path)) return null;
  const slash = path.lastIndexOf("/");
  const name = path.slice(slash + 1);
  const listing = await files.list(path.slice(0, slash), { search: name });
  if (listing.error) return listing.error;
  if (!listing.data || listing.data.length) return new Error("Storage deletion unconfirmed");
  return null;
}

export interface OrphanCleanupResult {
  dryRun: boolean;
  scanned: number;
  cleaned: number;
  skippedReferenced: number;
  failed: number;
}

/**
 * Bounded orphan-cleanup utility with dry-run support and grace period.
 * Never deletes any object that is still referenced by gyms, members, profiles, or expenses.
 * Not auto-scheduled in production for SEC-05.
 */
export async function cleanupStorageOrphans(params?: {
  dryRun?: boolean;
  gracePeriodMinutes?: number;
  limit?: number;
}): Promise<OrphanCleanupResult> {
  const dryRun = params?.dryRun ?? true;
  const gracePeriodMinutes = Math.max(5, params?.gracePeriodMinutes ?? 60);
  const limit = Math.min(200, Math.max(1, params?.limit ?? 50));

  const admin = createStorageAdminClient();
  const cutoffIso = new Date(Date.now() - gracePeriodMinutes * 60_000).toISOString();

  const { data: rows, error } = await admin
    .from("storage_orphans")
    .select("id, bucket_id, object_path, entity_type, entity_id, retry_count")
    .eq("status", "pending")
    .lt("created_at", cutoffIso)
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error || !rows) {
    throw new Error(error?.message || "Failed to query storage_orphans");
  }

  let cleaned = 0;
  let skippedReferenced = 0;
  let failed = 0;

  for (const row of rows) {
    if (!isBucketObjectPath(row.bucket_id, row.object_path)) {
      failed += 1;
      continue;
    }
    const isReferenced = await checkObjectStillReferenced(admin, row.bucket_id, row.object_path);
    if (isReferenced) {
      skippedReferenced += 1;
      if (!dryRun) {
        await admin
          .from("storage_orphans")
          .update({ status: "skipped_referenced", cleaned_at: new Date().toISOString() })
          .eq("id", row.id).eq("status", "pending").throwOnError();
      }
      continue;
    }

    if (dryRun) {
      cleaned += 1;
      continue;
    }

    // Re-claim under per-object pg_advisory_xact_lock right before physical deletion
    const { data: claimData, error: claimErr } = await admin.rpc(
      "claim_storage_object_for_deletion_v1",
      {
        p_bucket_id: row.bucket_id,
        p_object_path: row.object_path,
        p_gym_id: null,
        p_entity_type: row.entity_type,
        p_entity_id: row.entity_id,
        p_reason: "deferred_orphan_cleanup",
        p_actor_id: null,
      }
    );

    if (claimErr || !claimData) {
      failed += 1;
      continue;
    }
    if ((claimData as { claimed?: boolean }).claimed !== true) {
      skippedReferenced += 1;
      continue;
    }

    const removeError = await removeClaimedObject(admin, row.bucket_id as StorageBucketId, row.object_path);

    if (removeError) {
      failed += 1;
      await admin
        .from("storage_orphans")
        .update({
          retry_count: (row.retry_count ?? 0) + 1,
          last_error: removeError.message.slice(0, 500),
        })
        .eq("id", row.id).eq("status", "pending").throwOnError();
    } else {
      cleaned += 1;
      await admin
        .from("storage_orphans")
        .update({ status: "cleaned", cleaned_at: new Date().toISOString(), last_error: null })
        .eq("id", row.id).eq("status", "pending").throwOnError();
    }
  }

  return {
    dryRun,
    scanned: rows.length,
    cleaned,
    skippedReferenced,
    failed,
  };
}

async function checkObjectStillReferenced(
  admin: ReturnType<typeof createStorageAdminClient>,
  bucketId: string,
  objectPath: string
): Promise<boolean> {
  switch (bucketId) {
    case "gym-assets": {
      const { data } = await admin
        .from("gyms")
        .select("id")
        .eq("logo_url", objectPath)
        .limit(1)
        .maybeSingle().throwOnError();
      return Boolean(data);
    }
    case "member-avatars": {
      const { data } = await admin
        .from("members")
        .select("id")
        .eq("avatar_url", objectPath)
        .limit(1)
        .maybeSingle().throwOnError();
      return Boolean(data);
    }
    case "profile-avatars": {
      const { data } = await admin
        .from("profiles")
        .select("id")
        .eq("avatar_url", objectPath)
        .limit(1)
        .maybeSingle().throwOnError();
      return Boolean(data);
    }
    case "expense-receipts": {
      const { data } = await admin
        .from("expenses")
        .select("id")
        .eq("receipt_url", objectPath)
        .limit(1)
        .maybeSingle().throwOnError();
      return Boolean(data);
    }
    default:
      return true;
  }
}
