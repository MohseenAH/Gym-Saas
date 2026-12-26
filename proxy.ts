import { NextResponse, type NextRequest } from "next/server";
import { comingSoonPage } from "@/lib/coming-soon";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  if (process.env.COMING_SOON_MODE === "true") {
    const { pathname } = request.nextUrl;
    const headers = { "Cache-Control": "private, no-store" };

    // Block API calls and mutations (including Server Actions) before session handling.
    if (/^\/api(?:\/|$)/i.test(pathname) || !["GET", "HEAD"].includes(request.method)) {
      return NextResponse.json(
        { error: "GymApra is temporarily unavailable." },
        { status: 503, headers: { ...headers, "Retry-After": "3600" } }
      );
    }

    if (pathname !== "/") {
      return NextResponse.redirect(new URL("/", request.url), { status: 307, headers });
    }

    return new NextResponse(comingSoonPage(), {
      headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
    });
  }

  return await updateSession(request);
}

export const config = {
  // Exclude only static paths. A dynamic app or API segment can also end in .png.
  matcher: [
    "/((?!_next/static/|_next/image$|favicon\\.ico$|sitemap\\.xml$|robots\\.txt$|sw\\.js$|manifest\\.webmanifest$|coming-soon\\.css$|(?:brand|icons|images)/[^/]+\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
