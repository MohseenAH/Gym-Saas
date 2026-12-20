import type { JwtPayload } from "@supabase/auth-js";

export const RECOVERY_CONTEXT_COOKIE = "gymapra_recovery_ctx";
export const LAST_GYM_COOKIE = "gymapra_last_gym_id";
export const RECOVERY_CONTEXT_MAX_AGE_SECONDS = 15 * 60; // 15 minutes

export const ALLOWED_EMAIL_OTP_TYPES = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
] as const;

export type SupportedEmailOtpType = (typeof ALLOWED_EMAIL_OTP_TYPES)[number];

export interface RecoveryContextMarker {
  userId: string;
  sessionId: string | null;
  via: "verify_otp" | "pkce_recovery";
  issuedAt: number;
}

export type RecoverySessionCheckResult =
  | {
      status: "valid";
      userId: string;
      sessionId: string | null;
      via: RecoveryContextMarker["via"];
    }
  | {
      status: "invalid";
      reason:
        | "expired"
        | "pkce_mismatch"
        | "ordinary_session"
        | "missing"
        | "malformed";
    };

export function isSupportedEmailOtpType(
  value: string | null | undefined
): value is SupportedEmailOtpType {
  return (
    typeof value === "string" &&
    (ALLOWED_EMAIL_OTP_TYPES as readonly string[]).includes(value)
  );
}

export function isRecoveryRouteTarget(path: string | null | undefined): boolean {
  if (!path || typeof path !== "string") return false;
  const trimmed = path.trim();
  return trimmed === "/reset-password" || trimmed.startsWith("/reset-password?") || trimmed.startsWith("/reset-password#");
}

/**
 * Normalizes Supabase JWT `amr` entries from either string[] or AMREntry[] payloads.
 */
export function extractAmrMethods(claims: Partial<JwtPayload> | Record<string, unknown> | null | undefined): string[] {
  if (!claims || typeof claims !== "object") return [];
  const amr = (claims as { amr?: unknown }).amr;
  if (!Array.isArray(amr)) return [];

  const methods: string[] = [];
  for (const entry of amr) {
    if (typeof entry === "string" && entry.trim()) {
      methods.push(entry.trim().toLowerCase());
    } else if (
      entry &&
      typeof entry === "object" &&
      "method" in entry &&
      typeof (entry as { method?: unknown }).method === "string"
    ) {
      methods.push((entry as { method: string }).method.trim().toLowerCase());
    }
  }
  return methods;
}

/**
 * Checks whether JWT AMR claims indicate an ordinary password/OAuth sign-in
 * rather than an OTP/recovery session.
 */
export function isAmrCompatibleWithRecovery(claims: Partial<JwtPayload> | Record<string, unknown> | null | undefined): boolean {
  const methods = extractAmrMethods(claims);
  if (methods.length === 0) {
    return true;
  }
  const hasRecoveryOrOtp = methods.includes("recovery") || methods.includes("otp");
  const hasOrdinaryLoginMethod =
    methods.includes("password") || methods.includes("oauth") || methods.includes("sso/saml");

  if (methods.includes("recovery")) {
    return true;
  }
  if (hasOrdinaryLoginMethod && !hasRecoveryOrOtp) {
    return false;
  }
  return hasRecoveryOrOtp;
}

export function serializeRecoveryContextMarker(marker: RecoveryContextMarker): string {
  return JSON.stringify(marker);
}

export function parseRecoveryContextMarker(raw: string | null | undefined): RecoveryContextMarker | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw) as Partial<RecoveryContextMarker>;
    if (
      typeof parsed.userId === "string" &&
      parsed.userId.length > 0 &&
      (parsed.sessionId === null || typeof parsed.sessionId === "string") &&
      (parsed.via === "verify_otp" || parsed.via === "pkce_recovery") &&
      typeof parsed.issuedAt === "number" &&
      Number.isFinite(parsed.issuedAt)
    ) {
      return {
        userId: parsed.userId,
        sessionId: parsed.sessionId,
        via: parsed.via,
        issuedAt: parsed.issuedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Authoritative recovery gate combining:
 * 1. Explicit callback error query signals (`recovery=expired|invalid|pkce_mismatch`)
 * 2. Verified Supabase user & JWT claims (`getUser` + `getClaims`)
 * 3. Session AMR check rejecting ordinary password/OAuth sessions
 * 4. Server-issued HttpOnly callback marker matching `claims.sub` and `claims.session_id`
 */
export function evaluateRecoverySessionAccess(params: {
  recoveryParam?: string | null;
  errorParam?: string | null;
  markerCookieRaw?: string | null;
  claims?: Partial<JwtPayload> | Record<string, unknown> | null;
  userId?: string | null;
  nowMs?: number;
}): RecoverySessionCheckResult {
  const { recoveryParam, errorParam, markerCookieRaw, claims, userId, nowMs = Date.now() } = params;

  if (recoveryParam === "pkce_mismatch") {
    return { status: "invalid", reason: "pkce_mismatch" };
  }
  if (recoveryParam === "expired") {
    return { status: "invalid", reason: "expired" };
  }
  if (recoveryParam === "invalid" || Boolean(errorParam)) {
    return { status: "invalid", reason: "expired" };
  }

  const claimSub = typeof claims?.sub === "string" ? claims.sub : null;
  const claimSessionId = typeof claims?.session_id === "string" ? claims.session_id : null;
  const effectiveUserId = userId && claimSub && userId === claimSub ? userId : null;

  if (!effectiveUserId || !claims) {
    return { status: "invalid", reason: "missing" };
  }

  // Strictly block ordinary login sessions even if user visits /reset-password directly
  if (!isAmrCompatibleWithRecovery(claims)) {
    return { status: "invalid", reason: "ordinary_session" };
  }

  const marker = parseRecoveryContextMarker(markerCookieRaw);
  if (!marker) {
    const methods = extractAmrMethods(claims);
    if (methods.includes("password") || methods.length === 0 || !methods.includes("recovery")) {
      return { status: "invalid", reason: "ordinary_session" };
    }
    return { status: "invalid", reason: "missing" };
  }

  const isExpiredMarker =
    nowMs - marker.issuedAt > RECOVERY_CONTEXT_MAX_AGE_SECONDS * 1000 ||
    marker.issuedAt > nowMs + 60_000;
  if (isExpiredMarker) {
    return { status: "invalid", reason: "expired" };
  }

  if (marker.userId !== effectiveUserId) {
    return { status: "invalid", reason: "ordinary_session" };
  }

  if (marker.sessionId && claimSessionId && marker.sessionId !== claimSessionId) {
    return { status: "invalid", reason: "ordinary_session" };
  }

  return {
    status: "valid",
    userId: effectiveUserId,
    sessionId: claimSessionId,
    via: marker.via,
  };
}
