import { createClient } from "@/lib/supabase/client";

export const MEMBER_AVATAR_BUCKET = "member-avatars";
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function getExtensionFromFile(file: File): string {
  switch (file.type) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return "jpg";
  }
}

export function extractStorageObjectPath(publicOrSignedUrl: string | null | undefined): string | null {
  if (!publicOrSignedUrl) return null;
  const marker = `/storage/v1/object/public/${MEMBER_AVATAR_BUCKET}/`;
  const idx = publicOrSignedUrl.indexOf(marker);
  if (idx === -1) return null;
  const raw = publicOrSignedUrl.slice(idx + marker.length).split("?")[0];
  return raw ? decodeURIComponent(raw) : null;
}

export async function removeMemberAvatarByUrl(avatarUrl: string | null | undefined): Promise<void> {
  const objectPath = extractStorageObjectPath(avatarUrl);
  if (!objectPath) return;
  try {
    const supabase = createClient();
    await supabase.storage.from(MEMBER_AVATAR_BUCKET).remove([objectPath]);
  } catch {
    // Best-effort cleanup only
  }
}

export async function uploadMemberAvatar(params: {
  gymId: string;
  memberId?: string;
  file: File;
  previousUrl?: string | null;
}): Promise<{
  success: boolean;
  avatarUrl?: string;
  storageNotConfigured?: boolean;
  error?: string;
}> {
  const { gymId, memberId, file, previousUrl } = params;

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      success: false,
      error: "Please upload a JPG, PNG, or WebP image.",
    };
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return {
      success: false,
      error: "Profile photo must be 2 MB or smaller.",
    };
  }

  const supabase = createClient();
  const ext = getExtensionFromFile(file);
  const uniqueSuffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : String(Date.now());
  const objectPath = `${gymId}/${memberId || "member"}-${uniqueSuffix}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(MEMBER_AVATAR_BUCKET)
    .upload(objectPath, file, {
      upsert: true,
      contentType: file.type,
    });

  if (uploadError) {
    const msg = uploadError.message || "Failed to upload photo";
    const lower = msg.toLowerCase();
    const isConfigMissing =
      lower.includes("bucket") ||
      lower.includes("not found") ||
      lower.includes("row-level security") ||
      lower.includes("policy");

    return {
      success: false,
      storageNotConfigured: isConfigMissing,
      error: isConfigMissing
        ? "Member photo storage bucket/policies are not configured in Supabase yet. You can still save other profile details."
        : msg,
    };
  }

  const { data } = supabase.storage
    .from(MEMBER_AVATAR_BUCKET)
    .getPublicUrl(objectPath);

  if (previousUrl && previousUrl !== data.publicUrl) {
    await removeMemberAvatarByUrl(previousUrl);
  }

  return {
    success: true,
    avatarUrl: data.publicUrl,
  };
}
