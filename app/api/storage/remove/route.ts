import { getCachedUser } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { removeNonFinancialImage } from "@/lib/storage/lifecycle";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, private",
};

const removeSchema = z.object({
  category: z.enum(["gym_logo", "member_avatar", "expense_receipt", "profile_avatar"]),
  gymId: z.string().uuid().optional().nullable(),
  entityId: z.string().uuid(),
  expectedPath: z.string().trim().optional().nullable(),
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
    const parsed = removeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: "Invalid image removal request." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const res = await removeNonFinancialImage({
      category: parsed.data.category,
      gymId: parsed.data.gymId ?? null,
      entityId: parsed.data.entityId,
      expectedPath: parsed.data.expectedPath ?? undefined,
    });

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || "Failed to remove image." },
        { status: res.statusCode || 400, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json({ success: true }, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { success: false, error: "Failed to process removal request." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
