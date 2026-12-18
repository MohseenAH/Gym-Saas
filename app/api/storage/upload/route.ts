import { NextResponse } from "next/server";
import { z } from "zod";
import { getCachedUser } from "@/lib/supabase/server";
import {
  MAX_UPLOAD_REQUEST_BYTES,
  STORAGE_CATEGORY_SPECS,
  type StorageImageCategory,
} from "@/lib/storage/constants";
import { uploadAndAttachImage } from "@/lib/storage/lifecycle";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
};

const categorySchema = z.enum([
  "gym_logo",
  "member_avatar",
  "expense_receipt",
  "profile_avatar",
]);

async function readBoundedBody(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string }> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader);
    if (!Number.isFinite(declared) || declared < 0) {
      return { ok: false, status: 400, error: "Invalid Content-Length header." };
    }
    if (declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: "Upload request exceeds the 4.4 MB maximum request size.",
      };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: "Empty request body." };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            status: 413,
            error: "Upload request exceeds the 4.4 MB maximum request size.",
          };
        }
        chunks.push(value);
      }
    }
  } catch {
    return { ok: false, status: 400, error: "Malformed upload stream." };
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, bytes: combined };
}

export async function POST(request: Request) {
  try {
    // 1. Authenticate BEFORE reading/parsing multipart body
    const user = await getCachedUser();
    if (!user) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    // 2. Enforce declared and actual streamed request-body byte limits before formData()
    const bounded = await readBoundedBody(request, MAX_UPLOAD_REQUEST_BYTES);
    if (!bounded.ok) {
      return NextResponse.json(
        { success: false, error: bounded.error },
        { status: bounded.status, headers: NO_STORE_HEADERS }
      );
    }

    let formData: FormData;
    try {
      const bodyBuffer = Buffer.from(bounded.bytes);
      const boundedReq = new Request(request.url, {
        method: "POST",
        headers: request.headers,
        body: bodyBuffer,
      });
      formData = await boundedReq.formData();
    } catch {
      return NextResponse.json(
        { success: false, error: "Malformed multipart form data." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const rawCategory = formData.get("category");
    const rawGymId = formData.get("gymId");
    const rawEntityId = formData.get("entityId");
    const rawExpectedPrev = formData.get("expectedPreviousPath");
    const file = formData.get("file");

    const parsedCategory = categorySchema.safeParse(rawCategory);
    if (!parsedCategory.success) {
      return NextResponse.json(
        { success: false, error: "Invalid image upload category." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const category: StorageImageCategory = parsedCategory.data;
    const entityId = typeof rawEntityId === "string" ? rawEntityId.trim() : "";
    const gymId = typeof rawGymId === "string" && rawGymId.trim() ? rawGymId.trim() : null;

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "Image file is required." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const spec = STORAGE_CATEGORY_SPECS[category];
    if (file.size > spec.maxInputBytes) {
      const maxMb = (spec.maxInputBytes / (1024 * 1024)).toFixed(0);
      return NextResponse.json(
        { success: false, error: `Image exceeds the ${maxMb} MB input size limit.` },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const expectedPreviousPath =
      typeof rawExpectedPrev === "string"
        ? rawExpectedPrev.trim() || null
        : undefined;

    const result = await uploadAndAttachImage({
      category,
      gymId,
      entityId,
      buffer,
      declaredMimeType: file.type || null,
      expectedPreviousPath,
    });

    if (!result.success) {
      const headers: Record<string, string> = { ...NO_STORE_HEADERS };
      if (result.statusCode === 429) {
        headers["Retry-After"] = "2";
      }
      return NextResponse.json(
        { success: false, error: result.error || "Upload failed." },
        { status: result.statusCode || 400, headers }
      );
    }

    return NextResponse.json(
      {
        success: true,
        path: result.path,
        signedUrl: result.signedUrl,
        byteSize: result.byteSize,
        width: result.width,
        height: result.height,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: "Failed to process image upload request." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
