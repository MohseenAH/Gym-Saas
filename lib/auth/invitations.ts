import crypto from "crypto";

export const PRODUCTION_APP_URL = "https://gymapra.com";
export const ALLOWED_PRODUCTION_ORIGINS = [
  "https://gymapra.com",
  "https://www.gymapra.com",
] as const;
export const DEFAULT_DEV_APP_URL = "http://localhost:3001";

function isLocalhostOrigin(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "[::1]"
    );
  } catch {
    return urlStr.includes("localhost") || urlStr.includes("127.0.0.1");
  }
}

function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  );
}

/**
 * Resolves the public base URL for invitations and external redirects.
 *
 * Rules:
 * 1. Uses valid `process.env.NEXT_PUBLIC_APP_URL` (`http:` / `https:`) if defined.
 * 2. In production (`NODE_ENV === 'production'` or `VERCEL_ENV === 'production'`),
 *    strictly guards against generating `localhost` or non-HTTPS URLs by falling back to `PRODUCTION_APP_URL`.
 * 3. In development / testing, defaults to `DEFAULT_DEV_APP_URL` (http://localhost:3001).
 * 4. Always strips trailing slashes to guarantee clean path concatenation.
 */
export function getAppBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const isProduction = isProductionRuntime();

  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      const isHttp = parsed.protocol === "https:" || parsed.protocol === "http:";
      if (isHttp) {
        if (isProduction && (isLocalhostOrigin(envUrl) || parsed.protocol !== "https:")) {
          return PRODUCTION_APP_URL;
        }
        return parsed.origin.replace(/\/+$/, "");
      }
    } catch {
      // Malformed env URL falls through to safe defaults
    }
  }

  if (isProduction) {
    return PRODUCTION_APP_URL;
  }

  return DEFAULT_DEV_APP_URL;
}

/**
 * Builds the validated Supabase password-recovery callback URL.
 * Rejects arbitrary/untrusted browser origins and forwarded headers:
 * - In production, only explicitly approved gymapra.com or configured `NEXT_PUBLIC_APP_URL` origins are accepted.
 * - In development, localhost / 127.0.0.1 origins on standard dev ports are preserved.
 */
export function getRecoveryRedirectUrl(currentOrigin?: string | null): string {
  const baseDefault = getAppBaseUrl();
  const isProduction = isProductionRuntime();

  if (currentOrigin) {
    try {
      const parsed = new URL(currentOrigin);
      const normalizedOrigin = parsed.origin.replace(/\/+$/, "");

      if (!isProduction && isLocalhostOrigin(normalizedOrigin) && (parsed.protocol === "http:" || parsed.protocol === "https:")) {
        return `${normalizedOrigin}/auth/callback?next=/reset-password`;
      }

      if (
        (ALLOWED_PRODUCTION_ORIGINS as readonly string[]).includes(normalizedOrigin) ||
        normalizedOrigin === baseDefault
      ) {
        return `${normalizedOrigin}/auth/callback?next=/reset-password`;
      }
    } catch {
      // Fall back to canonical validated base URL
    }
  }

  return `${baseDefault}/auth/callback?next=/reset-password`;
}

export function generateInvitationToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  return { rawToken, tokenHash };
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function buildInvitationLinks(params: {
  baseUrl?: string;
  type: "staff" | "member";
  rawToken: string;
  gymName: string;
  role?: string;
  recipientPhone?: string;
  recipientName?: string;
}) {
  const cleanBase = (params.baseUrl?.trim() || getAppBaseUrl()).replace(/\/+$/, "");

  const invitePath =
    params.type === "staff"
      ? `/invite/staff/${params.rawToken}`
      : `/invite/member/${params.rawToken}`;

  const fullUrl = `${cleanBase}${invitePath}`;

  const messageText =
    params.type === "staff"
      ? `Hello! You have been invited to join ${params.gymName} as ${params.role || "Staff"}. Claim your account here: ${fullUrl}`
      : `Hello ${params.recipientName || ""}! Welcome to ${params.gymName}. Access your member portal, check-in history, and receipts here: ${fullUrl}`;

  // WhatsApp 1-click sharing link
  const cleanPhone = params.recipientPhone?.replace(/\D/g, "") || "";
  const whatsappUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageText)}`
    : `https://wa.me/?text=${encodeURIComponent(messageText)}`;

  // Gmail compose link
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(
    `Invitation to ${params.gymName}`
  )}&body=${encodeURIComponent(messageText)}`;

  return {
    inviteUrl: fullUrl,
    whatsappUrl,
    gmailUrl,
    messageText,
  };
}
