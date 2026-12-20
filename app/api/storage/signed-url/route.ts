import { getCachedUser } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthorizationError } from "@/lib/auth/guard";
import {
  isValidStorageObjectPath,
  SIGNED_URL_TTL_SECONDS,
} from "@/lib/storage/constants";
import { authorizeStorageOperation } from "@/lib/storage/lifecycle";
import { resolveSinglePrivateStorageUrl } from "@/lib/storage/private-urls";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
};

const signedUrlSchema = z.object({
  category: z.enum(["gym_logo", "member_avatar", "expense_receipt", "profile_avatar"]),
  gymId: z.string().uuid().optional().nullable(),
  entityId: z.string().uuid(),
  path: z.string().trim().min(1).max(300).optional().nullable(),
});

export async function POST(request: Request) {
  try {
    if (!(await getCachedUser())) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    const body = await request.json().catch(() => null);
    const parsed = signedUrlSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid signed URL request." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { category, gymId, entityId, path } = parsed.data;
    const target = await authorizeStorageOperation({
      category,
      gymId: gymId ?? null,
      entityId,
      mode: "read",
    });

    const resolvedPath = path || target.currentPath;
    if (!resolvedPath) {
      return NextResponse.json(
        { success: false, error: "No image attached to this record." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // Prevent arbitrary path signing even within the same tenant
    if (
      target.currentPath !== resolvedPath ||
      !isValidStorageObjectPath(category, resolvedPath, {
        gymId: target.gymId ?? undefined,
        entityId: target.entityId,
      })
    ) {
      return NextResponse.json(
        { success: false, error: "Requested object path is not authorized." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const signedUrl = await resolveSinglePrivateStorageUrl(
      target.bucket,
      resolvedPath,
      SIGNED_URL_TTL_SECONDS
    );

    if (!signedUrl) {
      return NextResponse.json(
        { success: false, error: "Image object could not be retrieved." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        success: true,
        signedUrl,
        expiresInSeconds: SIGNED_URL_TTL_SECONDS,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { success: false, error: "Failed to generate signed URL." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
