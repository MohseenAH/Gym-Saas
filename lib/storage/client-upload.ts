import {
  ALLOWED_INPUT_IMAGE_MIME_TYPES,
  STORAGE_CATEGORY_SPECS,
  type StorageImageCategory,
} from "./constants";

export interface StorageUploadClientResult {
  success: boolean;
  path?: string;
  signedUrl?: string;
  byteSize?: number;
  width?: number;
  height?: number;
  error?: string;
}

/**
 * Best-effort client-side image downscaling via Canvas before uploading to the server.
 * Authoritative validation, EXIF orientation, metadata stripping, and WebP conversion
 * always run on the server via Sharp.
 */
export async function prepareImageForUpload(
  file: File,
  category: StorageImageCategory
): Promise<File> {
  const spec = STORAGE_CATEGORY_SPECS[category];
  if (!ALLOWED_INPUT_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
    return file;
  }
  if (typeof window === "undefined" || typeof document === "undefined") {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = spec.maxDimension;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));

    // Skip client re-encode if already within target dimensions and under 350 KB
    if (scale === 1 && file.size <= 350 * 1024 && file.type === "image/webp") {
      bitmap.close();
      return file;
    }

    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }

    if (!spec.preserveAlpha) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", category === "expense_receipt" ? 0.85 : 0.82)
    );
    if (!blob || blob.size === 0 || blob.size > spec.maxInputBytes) {
      return file;
    }

    return new File([blob], file.name.replace(/\.[^.]+$/, ".webp"), {
      type: "image/webp",
    });
  } catch {
    return file;
  }
}

export function validateClientImageFile(
  file: File,
  category: StorageImageCategory
): string | null {
  const spec = STORAGE_CATEGORY_SPECS[category];
  if (!ALLOWED_INPUT_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
    return "Please select a JPEG, PNG, or WebP image.";
  }
  if (file.size === 0) {
    return "Selected file is empty.";
  }
  // Allow larger raw camera photos if client-side resize will shrink them, up to 20 MB raw
  if (file.size > Math.max(spec.maxInputBytes, 20 * 1024 * 1024)) {
    return "Selected image is too large. Please choose a smaller file.";
  }
  return null;
}

export async function uploadStorageImage(params: {
  file: File;
  category: StorageImageCategory;
  gymId?: string | null;
  entityId: string;
  expectedPreviousPath?: string | null;
}): Promise<StorageUploadClientResult> {
  const validationError = validateClientImageFile(params.file, params.category);
  if (validationError) {
    return { success: false, error: validationError };
  }

  const prepared = await prepareImageForUpload(params.file, params.category);
  const spec = STORAGE_CATEGORY_SPECS[params.category];
  if (prepared.size > spec.maxInputBytes) {
    const maxMb = (spec.maxInputBytes / (1024 * 1024)).toFixed(0);
    return {
      success: false,
      error: `Image exceeds the ${maxMb} MB upload limit even after resizing.`,
    };
  }

  const formData = new FormData();
  formData.append("category", params.category);
  formData.append("entityId", params.entityId);
  if (params.gymId) formData.append("gymId", params.gymId);
  if (params.expectedPreviousPath !== undefined) {
    formData.append("expectedPreviousPath", params.expectedPreviousPath ?? "");
  }
  formData.append("file", prepared);

  const response = await fetch("/api/storage/upload", {
    method: "POST",
    body: formData,
    credentials: "same-origin",
  });

  const data = (await response.json().catch(() => null)) as StorageUploadClientResult | null;
  if (!response.ok || !data?.success) {
    return {
      success: false,
      error: data?.error || "Image upload failed.",
    };
  }

  return data;
}

export async function removeStorageImage(params: {
  category: StorageImageCategory;
  gymId?: string | null;
  entityId: string;
  expectedPath?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const response = await fetch("/api/storage/remove", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    credentials: "same-origin",
  });

  const data = (await response.json().catch(() => null)) as {
    success?: boolean;
    error?: string;
  } | null;

  if (!response.ok || !data?.success) {
    return { success: false, error: data?.error || "Failed to remove image." };
  }
  return { success: true };
}

export async function fetchPrivateSignedUrl(params: {
  category: StorageImageCategory;
  gymId?: string | null;
  entityId: string;
  path?: string | null;
}): Promise<string | null> {
  const response = await fetch("/api/storage/signed-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    credentials: "same-origin",
  });
  if (!response.ok) return null;
  const data = (await response.json().catch(() => null)) as {
    success?: boolean;
    signedUrl?: string;
  } | null;
  return data?.success && data.signedUrl ? data.signedUrl : null;
}
