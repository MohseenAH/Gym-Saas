export const STORAGE_BUCKETS = {
  GYM_ASSETS: "gym-assets",
  MEMBER_AVATARS: "member-avatars",
  EXPENSE_RECEIPTS: "expense-receipts",
  PROFILE_AVATARS: "profile-avatars",
} as const;

export type StorageBucketId = (typeof STORAGE_BUCKETS)[keyof typeof STORAGE_BUCKETS];

export type StorageImageCategory =
  | "gym_logo"
  | "member_avatar"
  | "expense_receipt"
  | "profile_avatar";

export interface StorageCategorySpec {
  category: StorageImageCategory;
  bucket: StorageBucketId;
  maxInputBytes: number;
  maxStoredBytes: number;
  targetBytes: number;
  maxDimension: number;
  preserveAlpha: boolean;
  minQuality: number;
  allowRemoval: boolean;
}

export const ALLOWED_INPUT_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const SIGNED_URL_TTL_SECONDS = 300; // 5 minutes max

// Vercel Serverless Function payload limit is 4.5 MB; keep multipart requests strictly under it.
export const MAX_UPLOAD_REQUEST_BYTES = Math.floor(4.4 * 1024 * 1024);

export const MAX_INPUT_PIXELS = 25_000_000; // 25 megapixels decompression bomb guard
export const MAX_INPUT_DIMENSION = 10_000;

export const STORAGE_CATEGORY_SPECS: Record<StorageImageCategory, StorageCategorySpec> = {
  gym_logo: {
    category: "gym_logo",
    bucket: STORAGE_BUCKETS.GYM_ASSETS,
    maxInputBytes: 4 * 1024 * 1024,
    maxStoredBytes: 500 * 1024,
    targetBytes: 100 * 1024,
    maxDimension: 512,
    preserveAlpha: true,
    minQuality: 50,
    allowRemoval: true,
  },
  member_avatar: {
    category: "member_avatar",
    bucket: STORAGE_BUCKETS.MEMBER_AVATARS,
    maxInputBytes: 4 * 1024 * 1024,
    maxStoredBytes: 500 * 1024,
    targetBytes: 100 * 1024,
    maxDimension: 512,
    preserveAlpha: false,
    minQuality: 50,
    allowRemoval: true,
  },
  profile_avatar: {
    category: "profile_avatar",
    bucket: STORAGE_BUCKETS.PROFILE_AVATARS,
    maxInputBytes: 3 * 1024 * 1024,
    maxStoredBytes: 250 * 1024,
    targetBytes: 50 * 1024,
    maxDimension: 256,
    preserveAlpha: false,
    minQuality: 50,
    allowRemoval: true,
  },
  expense_receipt: {
    category: "expense_receipt",
    bucket: STORAGE_BUCKETS.EXPENSE_RECEIPTS,
    maxInputBytes: 4 * 1024 * 1024,
    maxStoredBytes: 1024 * 1024,
    targetBytes: 300 * 1024,
    maxDimension: 1600,
    preserveAlpha: false,
    minQuality: 60, // Preserve receipt readability
    allowRemoval: false,
  },
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_SEGMENT = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export function buildStorageObjectPath(params: {
  category: StorageImageCategory;
  gymId?: string | null;
  entityId: string;
  fileId: string;
}): string {
  const { category, gymId, entityId, fileId } = params;
  if (!isUuid(entityId) || !isUuid(fileId)) {
    throw new Error("Invalid entity or file identifier");
  }
  switch (category) {
    case "gym_logo":
      return `${entityId}/logos/${fileId}.webp`;
    case "member_avatar":
    case "expense_receipt":
      if (!isUuid(gymId)) {
        throw new Error("Invalid gym identifier");
      }
      return `${gymId}/${entityId}/${fileId}.webp`;
    case "profile_avatar":
      return `${entityId}/${fileId}.webp`;
  }
}

export function isValidStorageObjectPath(
  category: StorageImageCategory,
  path: string | null | undefined,
  ids?: { gymId?: string; entityId?: string }
): path is string {
  if (typeof path !== "string" || path.includes("..") || path.startsWith("/")) {
    return false;
  }
  const gymSeg = ids?.gymId ? ids.gymId.toLowerCase() : UUID_SEGMENT;
  const entitySeg = ids?.entityId ? ids.entityId.toLowerCase() : UUID_SEGMENT;

  switch (category) {
    case "gym_logo":
      return new RegExp(`^${entitySeg}/logos/${UUID_SEGMENT}\\.webp$`, "i").test(path);
    case "member_avatar":
    case "expense_receipt":
      return new RegExp(`^${gymSeg}/${entitySeg}/${UUID_SEGMENT}\\.webp$`, "i").test(path);
    case "profile_avatar":
      return new RegExp(`^${entitySeg}/${UUID_SEGMENT}\\.webp$`, "i").test(path);
  }
}

export function isLegacyHttpUrl(value: string | null | undefined): boolean {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim());
}
