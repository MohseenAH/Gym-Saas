import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolvePostLoginRedirect, isSafeInternalRedirect } from "@/lib/auth/redirect";
import {
  RECOVERY_CONTEXT_COOKIE,
  RECOVERY_CONTEXT_MAX_AGE_SECONDS,
  isAmrCompatibleWithRecovery,
  isRecoveryRouteTarget,
  isSupportedEmailOtpType,
  serializeRecoveryContextMarker,
} from "@/lib/auth/recovery";

function classifyCallbackFailure(
  error: { name?: string; code?: string; message?: string } | null | undefined,
  wantsRecovery: boolean
): string {
  const errName = (error?.name || "").toLowerCase();
  const errCode = (error?.code || "").toLowerCase();
  const errMsg = (error?.message || "").toLowerCase();

  const isPkceMismatch =
    errName.includes("pkce") ||
    errCode.includes("pkce") ||
    errMsg.includes("code verifier") ||
    errMsg.includes("pkce");

  if (isPkceMismatch) {
    return wantsRecovery
      ? "/reset-password?recovery=pkce_mismatch"
      : "/login?notice=pkce_mismatch";
  }

  if (wantsRecovery) {
    const isExpired =
      errCode.includes("expired") ||
      errMsg.includes("expired") ||
      errCode === "otp_expired";
    return isExpired
      ? "/reset-password?recovery=expired"
      : "/reset-password?recovery=invalid";
  }

  return "/login?notice=auth_failed";
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const flowId = requestUrl.searchParams.get("sb_flow_id")?.trim() || undefined;
  const tokenHash = requestUrl.searchParams.get("token_hash");
  const typeParam = requestUrl.searchParams.get("type");
  const rawNext =
    requestUrl.searchParams.get("next") ||
    requestUrl.searchParams.get("redirect");
  let safeNext = isSafeInternalRedirect(rawNext) ? rawNext.trim() : null;

  const errorParam = requestUrl.searchParams.get("error");
  const errorCodeParam = requestUrl.searchParams.get("error_code");
  const errorDescParam = requestUrl.searchParams.get("error_description");
  const wantsRecovery =
    typeParam === "recovery" || isRecoveryRouteTarget(safeNext);

  const isHttps =
    requestUrl.protocol === "https:" || Boolean(process.env.VERCEL);

  const buildRedirect = (
    targetPath: string,
    cookiesList: Array<{ name: string; value: string; options?: Record<string, unknown> }> = []
  ) => {
    const finalTarget = isSafeInternalRedirect(targetPath)
      ? targetPath
      : "/login";
    const response = NextResponse.redirect(
      new URL(finalTarget, requestUrl.origin)
    );
    cookiesList.forEach(({ name, value, options }) => {
      response.cookies.set(name, value, options);
    });
    return response;
  };

  if (errorParam || errorCodeParam) {
    const failurePath = classifyCallbackFailure(
      { code: errorCodeParam ?? undefined, message: errorDescParam ?? undefined },
      wantsRecovery
    );
    const res = buildRedirect(failurePath);
    res.cookies.delete(RECOVERY_CONTEXT_COOKIE);
    return res;
  }

  // Strictly require either a verifiable token_hash+type OR a PKCE auth code.
  // Never fall back to an existing logged-in session to grant recovery access.
  if (!tokenHash && !code) {
    const res = buildRedirect(
      wantsRecovery ? "/reset-password?recovery=invalid" : "/login"
    );
    res.cookies.delete(RECOVERY_CONTEXT_COOKIE);
    return res;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

  const cookieStore = await cookies();
  const cookiesToSetLater: Array<{
    name: string;
    value: string;
    options?: Record<string, unknown>;
  }> = [];

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          try {
            cookieStore.set(name, value, options);
          } catch {
            // Ignore if setting directly in cookieStore fails
          }
          cookiesToSetLater.push({ name, value, options });
        });
      },
    },
  });

  let sessionUser: {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
  } | null = null;
  let verifiedRecoveryVia: "verify_otp" | "pkce_recovery" | null = null;

  if (tokenHash) {
    if (!isSupportedEmailOtpType(typeParam)) {
      const res = buildRedirect(
        wantsRecovery ? "/reset-password?recovery=invalid" : "/login?notice=auth_failed"
      );
      res.cookies.delete(RECOVERY_CONTEXT_COOKIE);
      return res;
    }

    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: typeParam,
    });

    if (error || !data?.user) {
      const res = buildRedirect(
        classifyCallbackFailure(error, wantsRecovery),
        cookiesToSetLater
      );
      res.cookies.delete(RECOVERY_CONTEXT_COOKIE);
      return res;
    }

    sessionUser = {
      id: data.user.id,
      email: data.user.email,
      user_metadata: data.user.user_metadata,
    };

    if (typeParam === "recovery") {
      verifiedRecoveryVia = "verify_otp";
    } else if (isRecoveryRouteTarget(safeNext)) {
      // A non-recovery OTP verification cannot enter the recovery page
      safeNext = null;
    }
  } else if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(
      code,
      flowId ? { flowId } : undefined
    );

    if (error) {
      const res = buildRedirect(
        classifyCallbackFailure(error, wantsRecovery),
        cookiesToSetLater
      );
      res.cookies.delete(RECOVERY_CONTEXT_COOKIE);
      return res;
    }

    const exchangedUser = data?.session?.user || data?.user || null;
    if (!exchangedUser) {
      const res = buildRedirect(
        wantsRecovery ? "/reset-password?recovery=invalid" : "/login?notice=auth_failed",
        cookiesToSetLater
      );
      res.cookies.delete(RECOVERY_CONTEXT_COOKIE);
      return res;
    }

    sessionUser = {
      id: exchangedUser.id,
      email: exchangedUser.email,
      user_metadata: exchangedUser.user_metadata,
    };

    const redirectType =
      (data as { redirectType?: string | null } | null)?.redirectType ?? null;

    if (redirectType === "recovery" || wantsRecovery) {
      const { data: claimsRes } = await supabase.auth.getClaims();
      const claims = claimsRes?.claims ?? null;

      if (
        (redirectType && redirectType !== "recovery") ||
        (claims && !isAmrCompatibleWithRecovery(claims))
      ) {
        const res = buildRedirect(
          "/reset-password?recovery=invalid",
          cookiesToSetLater
        );
        res.cookies.delete(RECOVERY_CONTEXT_COOKIE);
        return res;
      }

      verifiedRecoveryVia = "pkce_recovery";
    }
  }

  if (!sessionUser) {
    const res = buildRedirect(
      wantsRecovery ? "/reset-password?recovery=invalid" : "/login",
      cookiesToSetLater
    );
    res.cookies.delete(RECOVERY_CONTEXT_COOKIE);
    return res;
  }

  if (verifiedRecoveryVia) {
    const { data: claimsRes } = await supabase.auth.getClaims();
    const claimSessionId =
      claimsRes?.claims &&
      typeof (claimsRes.claims as { session_id?: unknown }).session_id === "string"
        ? (claimsRes.claims as { session_id: string }).session_id
        : null;

    const recoveryTarget =
      safeNext && isRecoveryRouteTarget(safeNext) ? safeNext : "/reset-password";
    const response = buildRedirect(recoveryTarget, cookiesToSetLater);

    response.cookies.set(
      RECOVERY_CONTEXT_COOKIE,
      serializeRecoveryContextMarker({
        userId: sessionUser.id,
        sessionId: claimSessionId,
        via: verifiedRecoveryVia,
        issuedAt: Date.now(),
      }),
      {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: isHttps,
        maxAge: RECOVERY_CONTEXT_MAX_AGE_SECONDS,
      }
    );

    return response;
  }

  // Non-recovery verified authentication redirect resolution
  let targetPath: string | null =
    safeNext && !isRecoveryRouteTarget(safeNext) ? safeNext : null;

  if (!targetPath || targetPath === "/" || targetPath === "/select-workspace") {
    try {
      const destination = await resolvePostLoginRedirect(supabase, sessionUser);
      targetPath = destination.path;
    } catch {
      targetPath = "/select-workspace";
    }
  }

  const safeTarget =
    isSafeInternalRedirect(targetPath) && !isRecoveryRouteTarget(targetPath)
      ? targetPath
      : "/select-workspace";
  const response = buildRedirect(safeTarget, cookiesToSetLater);
  response.cookies.delete(RECOVERY_CONTEXT_COOKIE);
  return response;
}
