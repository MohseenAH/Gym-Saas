import sharp, { type Metadata } from "sharp";
import {
  ALLOWED_INPUT_IMAGE_MIME_TYPES,
  MAX_INPUT_DIMENSION,
  MAX_INPUT_PIXELS,
  STORAGE_CATEGORY_SPECS,
  type StorageImageCategory,
} from "./constants";

export type DetectedImageFormat = "jpeg" | "png" | "webp";

export interface ProcessedImageResult {
  buffer: Buffer;
  mimeType: "image/webp";
  width: number;
  height: number;
  byteSize: number;
  quality: number;
  sourceFormat: DetectedImageFormat;
}

export class ImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageValidationError";
  }
}

export class ImageProcessingBusyError extends Error {
  constructor(message = "Image processing queue is busy. Please retry shortly.") {
    super(message);
    this.name = "ImageProcessingBusyError";
  }
}

// Bound concurrent in-memory Sharp image processing jobs and waiting queue per Node instance.
const MAX_CONCURRENT_JOBS = 4;
const MAX_QUEUE_SIZE = 16;
let activeJobs = 0;
const waitQueue: Array<() => void> = [];

async function acquireProcessingSlot(): Promise<void> {
  if (activeJobs < MAX_CONCURRENT_JOBS) {
    activeJobs += 1;
    return;
  }
  if (waitQueue.length >= MAX_QUEUE_SIZE) {
    throw new ImageProcessingBusyError();
  }
  await new Promise<void>((resolve) => {
    waitQueue.push(resolve);
  });
  activeJobs += 1;
}

function releaseProcessingSlot(): void {
  activeJobs = Math.max(0, activeJobs - 1);
  const next = waitQueue.shift();
  if (next) next();
}

/**
 * Verifies raw file magic bytes before passing untrusted input to Sharp.
 * Rejects SVG, PDF, executables, ZIP/Office documents, and mismatched files.
 */
export function detectImageSignature(buffer: Buffer): DetectedImageFormat | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }

  return null;
}

export async function processImageUpload(params: {
  category: StorageImageCategory;
  buffer: Buffer;
  declaredMimeType?: string | null;
}): Promise<ProcessedImageResult> {
  const { category, buffer, declaredMimeType } = params;
  const spec = STORAGE_CATEGORY_SPECS[category];

  if (!spec) {
    throw new ImageValidationError("Unsupported upload category.");
  }

  if (declaredMimeType && !ALLOWED_INPUT_IMAGE_MIME_TYPES.has(declaredMimeType.toLowerCase())) {
    throw new ImageValidationError("Only JPEG, PNG, and WebP images are supported.");
  }

  if (!buffer || buffer.length === 0) {
    throw new ImageValidationError("Uploaded file is empty.");
  }

  if (buffer.length > spec.maxInputBytes) {
    const maxMb = (spec.maxInputBytes / (1024 * 1024)).toFixed(0);
    throw new ImageValidationError(`Image exceeds the ${maxMb} MB input size limit.`);
  }

  const signature = detectImageSignature(buffer);
  if (!signature) {
    throw new ImageValidationError(
      "File content is not a valid JPEG, PNG, or WebP image."
    );
  }

  await acquireProcessingSlot();
  try {
    const base = sharp(buffer, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: "error",
    });

    let metadata: Metadata;
    try {
      metadata = await base.metadata();
    } catch {
      throw new ImageValidationError("Image file is corrupted or unreadable.");
    }

    if (
      !metadata.format ||
      !["jpeg", "png", "webp"].includes(metadata.format) ||
      !metadata.width ||
      !metadata.height
    ) {
      throw new ImageValidationError("Image dimensions or format could not be verified.");
    }

    if (metadata.width > MAX_INPUT_DIMENSION || metadata.height > MAX_INPUT_DIMENSION) {
      throw new ImageValidationError(
        `Image dimensions exceed ${MAX_INPUT_DIMENSION}×${MAX_INPUT_DIMENSION} pixels.`
      );
    }

    // Rotate per EXIF orientation, resize preserving aspect ratio, strip all metadata
    // (by omitting .withMetadata()), and encode to WebP with optional alpha preservation.
    const qualitySteps =
      category === "expense_receipt" ? [82, 72, 62] : [82, 72, 60, 50];

    let bestBuffer: Buffer | null = null;
    let bestWidth = metadata.width;
    let bestHeight = metadata.height;
    let bestQuality = qualitySteps[0];

    for (const quality of qualitySteps) {
      if (quality < spec.minQuality) continue;

      let pipeline = sharp(buffer, {
        limitInputPixels: MAX_INPUT_PIXELS,
        failOn: "error",
      })
        .rotate()
        .resize({
          width: spec.maxDimension,
          height: spec.maxDimension,
          fit: "inside",
          withoutEnlargement: true,
        });

      if (!spec.preserveAlpha) {
        pipeline = pipeline.flatten({ background: "#ffffff" });
      }

      const { data, info } = await pipeline
        .webp({
          quality,
          alphaQuality: spec.preserveAlpha ? 90 : undefined,
          effort: 4,
        })
        .toBuffer({ resolveWithObject: true });

      bestBuffer = data;
      bestWidth = info.width;
      bestHeight = info.height;
      bestQuality = quality;

      if (data.length <= spec.targetBytes) {
        break;
      }
    }

    if (!bestBuffer) {
      throw new ImageValidationError("Image processing failed.");
    }

    if (bestBuffer.length > spec.maxStoredBytes) {
      if (category === "expense_receipt") {
        throw new ImageValidationError(
          "Receipt image could not be compressed under 1 MB while preserving readability. Please crop or upload a clearer photo."
        );
      }
      const limitKb = Math.round(spec.maxStoredBytes / 1024);
      throw new ImageValidationError(
        `Processed image exceeds the ${limitKb} KB storage limit.`
      );
    }

    return {
      buffer: bestBuffer,
      mimeType: "image/webp",
      width: bestWidth,
      height: bestHeight,
      byteSize: bestBuffer.length,
      quality: bestQuality,
      sourceFormat: signature,
    };
  } catch (err) {
    if (err instanceof ImageValidationError) throw err;
    throw new ImageValidationError("Failed to decode or process the uploaded image.");
  } finally {
    releaseProcessingSlot();
  }
}
