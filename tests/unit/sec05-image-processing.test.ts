import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  buildStorageObjectPath,
  isValidStorageObjectPath,
  STORAGE_CATEGORY_SPECS,
} from "@/lib/storage/constants";
import {
  detectImageSignature,
  ImageValidationError,
  processImageUpload,
} from "@/lib/storage/image-processor";

async function makeTestPng(width: number, height: number, withAlpha = false) {
  return sharp({
    create: {
      width,
      height,
      channels: withAlpha ? 4 : 3,
      background: withAlpha
        ? { r: 249, g: 115, b: 22, alpha: 0.5 }
        : { r: 24, g: 24, b: 27 },
    },
  })
    .png()
    .toBuffer();
}

async function makeTestJpegWithExif(width: number, height: number) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 59, g: 130, b: 246 },
    },
  })
    .withMetadata({
      orientation: 6,
      exif: {
        IFD0: {
          Make: "TestCamera",
          Software: "GPS-Test",
        },
      },
    })
    .jpeg({ quality: 90 })
    .toBuffer();
}

async function makeTestWebp(width: number, height: number) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 16, g: 185, b: 129 },
    },
  })
    .webp({ quality: 85 })
    .toBuffer();
}

describe("SEC-05 Image Validation & Sharp Processing", () => {
  it("processes valid JPEG with EXIF orientation and strips metadata to WebP", async () => {
    const input = await makeTestJpegWithExif(1200, 800);
    const res = await processImageUpload({
      category: "member_avatar",
      buffer: input,
      declaredMimeType: "image/jpeg",
    });

    expect(res.mimeType).toBe("image/webp");
    expect(res.sourceFormat).toBe("jpeg");
    expect(res.width).toBeLessThanOrEqual(512);
    expect(res.height).toBeLessThanOrEqual(512);
    expect(res.byteSize).toBeLessThanOrEqual(STORAGE_CATEGORY_SPECS.member_avatar.maxStoredBytes);

    const outMeta = await sharp(res.buffer).metadata();
    expect(outMeta.format).toBe("webp");
    expect(outMeta.exif).toBeUndefined();
  });

  it("processes valid PNG logo preserving transparency within 512x512 WebP", async () => {
    const input = await makeTestPng(900, 600, true);
    const res = await processImageUpload({
      category: "gym_logo",
      buffer: input,
      declaredMimeType: "image/png",
    });

    expect(res.mimeType).toBe("image/webp");
    expect(res.width).toBe(512);
    expect(res.height).toBe(341);
    expect(res.byteSize).toBeLessThanOrEqual(STORAGE_CATEGORY_SPECS.gym_logo.maxStoredBytes);

    const outMeta = await sharp(res.buffer).metadata();
    expect(outMeta.hasAlpha).toBe(true);
  });

  it("processes valid WebP profile avatar within 256x256 and 250 KB", async () => {
    const input = await makeTestWebp(800, 800);
    const res = await processImageUpload({
      category: "profile_avatar",
      buffer: input,
      declaredMimeType: "image/webp",
    });

    expect(res.width).toBe(256);
    expect(res.height).toBe(256);
    expect(res.byteSize).toBeLessThanOrEqual(STORAGE_CATEGORY_SPECS.profile_avatar.maxStoredBytes);
  });

  it("processes valid expense receipt capping longest edge at 1600px", async () => {
    const input = await makeTestPng(2400, 1200);
    const res = await processImageUpload({
      category: "expense_receipt",
      buffer: input,
      declaredMimeType: "image/png",
    });

    expect(res.width).toBe(1600);
    expect(res.height).toBe(800);
    expect(res.byteSize).toBeLessThanOrEqual(STORAGE_CATEGORY_SPECS.expense_receipt.maxStoredBytes);
  });

  it("rejects SVG, PDF, and renamed executable magic bytes", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const pdf = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj");
    const exe = Buffer.from("MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00");

    expect(detectImageSignature(svg)).toBeNull();
    expect(detectImageSignature(pdf)).toBeNull();
    expect(detectImageSignature(exe)).toBeNull();

    for (const bad of [svg, pdf, exe]) {
      await expect(
        processImageUpload({
          category: "member_avatar",
          buffer: bad,
          declaredMimeType: "image/png",
        })
      ).rejects.toThrow(ImageValidationError);
    }
  });

  it("rejects unsupported MIME types and corrupted image payloads", async () => {
    const validPng = await makeTestPng(100, 100);
    await expect(
      processImageUpload({
        category: "gym_logo",
        buffer: validPng,
        declaredMimeType: "image/svg+xml",
      })
    ).rejects.toThrow(ImageValidationError);

    const corrupted = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from("corrupted-png-body-data"),
    ]);
    await expect(
      processImageUpload({
        category: "member_avatar",
        buffer: corrupted,
        declaredMimeType: "image/png",
      })
    ).rejects.toThrow(ImageValidationError);
  });

  it("rejects oversized input buffers", async () => {
    const oversized = Buffer.alloc(
      STORAGE_CATEGORY_SPECS.profile_avatar.maxInputBytes + 1024,
      0xff
    );
    await expect(
      processImageUpload({
        category: "profile_avatar",
        buffer: oversized,
        declaredMimeType: "image/jpeg",
      })
    ).rejects.toThrow(/size limit/i);
  });

  it("builds and validates strict tenant-scoped storage object paths", () => {
    const gymId = "11111111-1111-4111-8111-111111111111";
    const entityId = "22222222-2222-4222-8222-222222222222";
    const fileId = "33333333-3333-4333-8333-333333333333";

    const logoPath = buildStorageObjectPath({ category: "gym_logo", entityId: gymId, fileId });
    expect(logoPath).toBe(`${gymId}/logos/${fileId}.webp`);
    expect(isValidStorageObjectPath("gym_logo", logoPath, { entityId: gymId })).toBe(true);
    expect(isValidStorageObjectPath("gym_logo", `${gymId}/../${fileId}.webp`, { entityId: gymId })).toBe(false);

    const memberPath = buildStorageObjectPath({ category: "member_avatar", gymId, entityId, fileId });
    expect(memberPath).toBe(`${gymId}/${entityId}/${fileId}.webp`);
    expect(isValidStorageObjectPath("member_avatar", memberPath, { gymId, entityId })).toBe(true);
    expect(isValidStorageObjectPath("member_avatar", memberPath, { gymId: entityId, entityId })).toBe(false);
    for (const invalid of ["", ".*", "[", gymId + "/.."]) {
      expect(isValidStorageObjectPath("member_avatar", memberPath, { gymId: invalid, entityId })).toBe(false);
    }
    expect(isValidStorageObjectPath("gym_logo", logoPath, { gymId: entityId })).toBe(false);
    expect(isValidStorageObjectPath("expense_receipt", memberPath, { gymId, entityId })).toBe(true);
    for (const suffix of ["\n", "?query", "/extra", "%2F"]) {
      expect(isValidStorageObjectPath("member_avatar", memberPath + suffix)).toBe(false);
    }

    const profilePath = buildStorageObjectPath({ category: "profile_avatar", entityId, fileId });
    expect(profilePath).toBe(`${entityId}/${fileId}.webp`);
    expect(isValidStorageObjectPath("profile_avatar", profilePath, { entityId })).toBe(true);
  });
});
