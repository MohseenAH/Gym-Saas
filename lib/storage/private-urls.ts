import { createClient } from "@/lib/supabase/server";
import {
  isLegacyHttpUrl,
  isBucketObjectPath,
  SIGNED_URL_TTL_SECONDS,
  type StorageBucketId,
} from "./constants";

/**
 * Batch-resolves durable private storage paths into short-lived (<= 5 min) signed URLs
 * using the authenticated caller's Supabase client so Storage RLS policies are enforced.
 *
 * - Deduplicates paths to avoid redundant signing calls (zero N+1).
 * - Preserves legacy https:// URLs when present.
 * - Never persists signed URLs and never logs them.
 */
export async function resolvePrivateStorageUrls(
  bucket: StorageBucketId,
  rawPaths: Array<string | null | undefined>,
  expiresInSeconds = SIGNED_URL_TTL_SECONDS
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const ttl = Math.min(Math.max(30, expiresInSeconds), SIGNED_URL_TTL_SECONDS);

  const uniqueStoragePaths: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawPaths) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    if (isLegacyHttpUrl(trimmed)) {
      result.set(trimmed, trimmed);
      continue;
    }
    if (isBucketObjectPath(bucket, trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      uniqueStoragePaths.push(trimmed);
    }
  }

  if (uniqueStoragePaths.length === 0) {
    return result;
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrls(uniqueStoragePaths, ttl);

    if (error || !Array.isArray(data)) {
      return result;
    }

    for (const item of data) {
      if (item.path && item.signedUrl && !item.error) {
        result.set(item.path, item.signedUrl);
      }
    }
  } catch {
    // Graceful fallback: callers render initials/icons when URL is unavailable
  }

  return result;
}

export async function resolveSinglePrivateStorageUrl(
  bucket: StorageBucketId,
  rawPath: string | null | undefined,
  expiresInSeconds = SIGNED_URL_TTL_SECONDS
): Promise<string | null> {
  if (!rawPath?.trim()) return null;
  const map = await resolvePrivateStorageUrls(bucket, [rawPath], expiresInSeconds);
  return map.get(rawPath.trim()) ?? null;
}
