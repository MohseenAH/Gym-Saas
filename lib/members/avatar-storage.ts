import {
  removeStorageImage,
  uploadStorageImage,
} from "@/lib/storage/client-upload";

export const MEMBER_AVATAR_BUCKET = "member-avatars";
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export async function removeMemberAvatarByPath(params: {
  gymId: string;
  memberId: string;
  expectedPath?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  return removeStorageImage({
    category: "member_avatar",
    gymId: params.gymId,
    entityId: params.memberId,
    expectedPath: params.expectedPath ?? undefined,
  });
}

export async function uploadMemberAvatar(params: {
  gymId: string;
  memberId?: string;
  file: File;
  previousPath?: string | null;
}): Promise<{
  success: boolean;
  avatarUrl?: string;
  storagePath?: string;
  error?: string;
}> {
  if (!params.memberId) {
    return {
      success: false,
      error: "Member record must be created before uploading a photo.",
    };
  }

  const res = await uploadStorageImage({
    file: params.file,
    category: "member_avatar",
    gymId: params.gymId,
    entityId: params.memberId,
    expectedPreviousPath: params.previousPath,
  });

  if (!res.success || !res.path) {
    return {
      success: false,
      error: res.error || "Failed to upload member photo.",
    };
  }

  return {
    success: true,
    avatarUrl: res.signedUrl,
    storagePath: res.path,
  };
}
