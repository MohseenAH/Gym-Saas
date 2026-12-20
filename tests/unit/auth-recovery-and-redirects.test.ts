import { describe, it, expect, vi, beforeEach } from "vitest";
import { isSafeInternalRedirect } from "@/lib/auth/redirect";
import {
  MIN_PASSWORD_LENGTH,
  evaluatePasswordStrength,
  newPasswordSchema,
  resetPasswordSchema,
} from "@/lib/auth/password-policy";
import {
  RECOVERY_CONTEXT_COOKIE,
  RECOVERY_CONTEXT_MAX_AGE_SECONDS,
  evaluateRecoverySessionAccess,
  extractAmrMethods,
  isAmrCompatibleWithRecovery,
  isRecoveryRouteTarget,
  isSupportedEmailOtpType,
  serializeRecoveryContextMarker,
} from "@/lib/auth/recovery";

const mockCookieStore = {
  getAll: vi.fn(() => []),
  set: vi.fn(),
  get: vi.fn(),
  delete: vi.fn(),
};

const mockSupabaseAuth = {
  verifyOtp: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  getClaims: vi.fn(),
  getUser: vi.fn(),
};

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => mockCookieStore),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({
    auth: mockSupabaseAuth,
  })),
}));

vi.mock("@/lib/auth/redirect", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/redirect")>();
  return {
    ...actual,
    resolvePostLoginRedirect: vi.fn(async () => ({
      path: "/app/gym-01/dashboard",
      type: "staff",
    })),
  };
});

describe("Authentication Reliability & Password Recovery Suite (Batch 01)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  });

  // ==========================================================================
  // 1. Safe Internal Redirect Validation
  // ==========================================================================
  describe("isSafeInternalRedirect", () => {
    it("permits standard internal application routes", () => {
      expect(isSafeInternalRedirect("/reset-password")).toBe(true);
      expect(isSafeInternalRedirect("/select-workspace")).toBe(true);
      expect(isSafeInternalRedirect("/onboarding")).toBe(true);
      expect(isSafeInternalRedirect("/app/gym-01/dashboard")).toBe(true);
      expect(isSafeInternalRedirect("/portal/gym-01/dashboard")).toBe(true);
    });

    it("permits deep-linked invitation paths and query strings", () => {
      expect(isSafeInternalRedirect("/invite/staff/sec_token_12345")).toBe(true);
      expect(isSafeInternalRedirect("/invite/member/claim_token_67890")).toBe(true);
      expect(isSafeInternalRedirect("/login?notice=password_updated")).toBe(true);
    });

    it("strictly rejects external, protocol-relative, backslash, and control URLs", () => {
      expect(isSafeInternalRedirect("https://attacker.com")).toBe(false);
      expect(isSafeInternalRedirect("https://gymapra.com.attacker.com")).toBe(false);
      expect(isSafeInternalRedirect("//attacker.com")).toBe(false);
      expect(isSafeInternalRedirect("///attacker.com")).toBe(false);
      expect(isSafeInternalRedirect("/@attacker.com")).toBe(false);
      expect(isSafeInternalRedirect("/\\attacker.com")).toBe(false);
      expect(isSafeInternalRedirect("\\attacker.com")).toBe(false);
      expect(isSafeInternalRedirect("javascript:alert(1)")).toBe(false);
      expect(isSafeInternalRedirect("/login\r\nSet-Cookie: a=b")).toBe(false);
      expect(isSafeInternalRedirect(null)).toBe(false);
      expect(isSafeInternalRedirect("")).toBe(false);
    });
  });

  // ==========================================================================
  // 2. Shared Password Policy (Batch 01: min 8 chars, no forced composition, no trim)
  // ==========================================================================
  describe("Shared Password Policy & Strength Indicator", () => {
    it("requires a minimum length of 8 characters", () => {
      expect(MIN_PASSWORD_LENGTH).toBe(8);
      expect(newPasswordSchema.safeParse("1234567").success).toBe(false);
      expect(newPasswordSchema.safeParse("12345678").success).toBe(true);
    });

    it("allows lowercase passphrases without forcing uppercase, numbers, or symbols", () => {
      const parsed = resetPasswordSchema.safeParse({
        password: "simplepass",
        confirmPassword: "simplepass",
      });
      expect(parsed.success).toBe(true);
    });

    it("preserves leading/trailing spaces without trimming user passwords", () => {
      const eightWithSpaces = " secret ";
      expect(eightWithSpaces.length).toBe(8);
      const parsed = resetPasswordSchema.safeParse({
        password: eightWithSpaces,
        confirmPassword: eightWithSpaces,
      });
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.password).toBe(" secret ");
      }

      // 7 chars even with spaces still rejected cleanly
      const sevenWithSpaces = " secrt ";
      expect(newPasswordSchema.safeParse(sevenWithSpaces).success).toBe(false);
    });

    it("rejects mismatched confirmation passwords", () => {
      const mismatched = resetPasswordSchema.safeParse({
        password: "validpassword",
        confirmPassword: "otherpassword",
      });
      expect(mismatched.success).toBe(false);
    });

    it("scores optional strength indicators without mutating acceptance policy", () => {
      expect(evaluatePasswordStrength("").score).toBe(0);
      expect(evaluatePasswordStrength("abcdefgh")).toEqual({
        score: 1,
        hasMinLength: true,
        hasUppercase: false,
        hasNumber: false,
        hasSymbol: false,
      });
      expect(evaluatePasswordStrength("GymApra@26")).toEqual({
        score: 4,
        hasMinLength: true,
        hasUppercase: true,
        hasNumber: true,
        hasSymbol: true,
      });
    });
  });

  // ==========================================================================
  // 3. Recovery Session Gate & Ordinary Login Isolation
  // ==========================================================================
  describe("evaluateRecoverySessionAccess & AMR Helpers", () => {
    it("extracts AMR entries from both object and string formats", () => {
      expect(extractAmrMethods({ amr: [{ method: "password", timestamp: 1 }] })).toEqual([
        "password",
      ]);
      expect(extractAmrMethods({ amr: ["otp", "recovery"] })).toEqual([
        "otp",
        "recovery",
      ]);
      expect(extractAmrMethods(null)).toEqual([]);
    });

    it("blocks ordinary password and oauth sessions from entering recovery UI", () => {
      expect(isAmrCompatibleWithRecovery({ amr: [{ method: "password", timestamp: 1 }] })).toBe(
        false
      );
      expect(isAmrCompatibleWithRecovery({ amr: [{ method: "oauth", timestamp: 1 }] })).toBe(
        false
      );
      expect(isAmrCompatibleWithRecovery({ amr: [{ method: "recovery", timestamp: 1 }] })).toBe(
        true
      );
      expect(isAmrCompatibleWithRecovery({ amr: [{ method: "otp", timestamp: 1 }] })).toBe(
        true
      );

      // Even if a forged recovery cookie existed alongside an ordinary password session, block it
      const now = 1_700_000_000_000;
      const forgedCookie = serializeRecoveryContextMarker({
        userId: "user-1",
        sessionId: "sess-1",
        via: "verify_otp",
        issuedAt: now,
      });

      const res = evaluateRecoverySessionAccess({
        markerCookieRaw: forgedCookie,
        claims: {
          sub: "user-1",
          session_id: "sess-1",
          amr: [{ method: "password", timestamp: 1 }],
        },
        userId: "user-1",
        nowMs: now + 1000,
      });

      expect(res).toEqual({ status: "invalid", reason: "ordinary_session" });
    });

    it("permits verified recovery session bound to matching userId, sessionId, and cookie marker", () => {
      const now = 1_700_000_000_000;
      const validCookie = serializeRecoveryContextMarker({
        userId: "user-1",
        sessionId: "sess-rec-1",
        via: "verify_otp",
        issuedAt: now,
      });

      const res = evaluateRecoverySessionAccess({
        markerCookieRaw: validCookie,
        claims: {
          sub: "user-1",
          session_id: "sess-rec-1",
          amr: [{ method: "recovery", timestamp: 1 }],
        },
        userId: "user-1",
        nowMs: now + 60_000,
      });

      expect(res).toEqual({
        status: "valid",
        userId: "user-1",
        sessionId: "sess-rec-1",
        via: "verify_otp",
      });
    });

    it("rejects expired marker cookies, unverified query failures, and mismatched users/sessions", () => {
      const now = 1_700_000_000_000;
      const validCookie = serializeRecoveryContextMarker({
        userId: "user-1",
        sessionId: "sess-rec-1",
        via: "pkce_recovery",
        issuedAt: now,
      });

      expect(
        evaluateRecoverySessionAccess({
          markerCookieRaw: validCookie,
          claims: {
            sub: "user-1",
            session_id: "sess-rec-1",
            amr: [{ method: "otp", timestamp: 1 }],
          },
          userId: "user-1",
          nowMs: now + (RECOVERY_CONTEXT_MAX_AGE_SECONDS + 10) * 1000,
        })
      ).toEqual({ status: "invalid", reason: "expired" });

      expect(
        evaluateRecoverySessionAccess({
          recoveryParam: "pkce_mismatch",
          markerCookieRaw: validCookie,
          claims: {
            sub: "user-1",
            session_id: "sess-rec-1",
            amr: [{ method: "recovery", timestamp: 1 }],
          },
          userId: "user-1",
          nowMs: now + 1000,
        })
      ).toEqual({ status: "invalid", reason: "pkce_mismatch" });

      expect(
        evaluateRecoverySessionAccess({
          markerCookieRaw: validCookie,
          claims: {
            sub: "user-1",
            session_id: "different-session",
            amr: [{ method: "recovery", timestamp: 1 }],
          },
          userId: "user-1",
          nowMs: now + 1000,
        })
      ).toEqual({ status: "invalid", reason: "ordinary_session" });
    });

    it("validates OTP types and recovery target matching cleanly", () => {
      expect(isSupportedEmailOtpType("recovery")).toBe(true);
      expect(isSupportedEmailOtpType("signup")).toBe(true);
      expect(isSupportedEmailOtpType("unknown_type")).toBe(false);

      expect(isRecoveryRouteTarget("/reset-password")).toBe(true);
      expect(isRecoveryRouteTarget("/reset-password?recovery=expired")).toBe(true);
      expect(isRecoveryRouteTarget("/app/gym-1/dashboard")).toBe(false);
    });
  });

  // ==========================================================================
  // 4. Actual /auth/callback Route Handler Security Tests
  // ==========================================================================
  describe("GET /auth/callback Route Handler", () => {
    it("verifies token_hash + type=recovery OTP, sets recovery context cookie, and redirects to /reset-password", async () => {
      const { GET } = await import("@/app/auth/callback/route");

      mockSupabaseAuth.verifyOtp.mockResolvedValue({
        data: { session: { user: { id: "user-99" } }, user: { id: "user-99", email: "owner@gym.com", user_metadata: {} } },
        error: null,
      });
      mockSupabaseAuth.getClaims.mockResolvedValue({
        data: {
          claims: {
            sub: "user-99",
            session_id: "sess-otp-1",
            amr: [{ method: "recovery", timestamp: 1 }],
          },
        },
      });

      const res = await GET(
        new Request(
          "https://gymapra.com/auth/callback?token_hash=tok_123&type=recovery&next=/reset-password"
        )
      );

      expect(mockSupabaseAuth.verifyOtp).toHaveBeenCalledWith({
        token_hash: "tok_123",
        type: "recovery",
      });
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://gymapra.com/reset-password");
      const markerCookie = res.cookies.get(RECOVERY_CONTEXT_COOKIE);
      expect(markerCookie?.value).toContain('"via":"verify_otp"');
      expect(markerCookie?.httpOnly).toBe(true);
      expect(markerCookie?.secure).toBe(true);
      expect(markerCookie?.sameSite).toBe("lax");
    });

    it("handles missing PKCE code verifier gracefully by redirecting to /reset-password?recovery=pkce_mismatch", async () => {
      const { GET } = await import("@/app/auth/callback/route");

      mockSupabaseAuth.exchangeCodeForSession.mockResolvedValue({
        data: { user: null, session: null },
        error: {
          name: "AuthPKCECodeVerifierMissingError",
          code: "pkce_code_verifier_not_found",
          message: "PKCE code verifier not found in storage.",
        },
      });

      const res = await GET(
        new Request(
          "https://gymapra.com/auth/callback?code=pkce_code_1&next=/reset-password"
        )
      );

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        "https://gymapra.com/reset-password?recovery=pkce_mismatch"
      );
    });

    it("sanitizes upstream error descriptions and refuses getUser fallback when code and token_hash are absent", async () => {
      const { GET } = await import("@/app/auth/callback/route");

      const upstreamErrRes = await GET(
        new Request(
          "https://gymapra.com/auth/callback?error=access_denied&error_code=otp_expired&error_description=Raw+internal+token+msg&next=/reset-password"
        )
      );
      expect(upstreamErrRes.headers.get("location")).toBe(
        "https://gymapra.com/reset-password?recovery=expired"
      );
      expect(upstreamErrRes.headers.get("location")).not.toContain("Raw");

      const missingCredsRes = await GET(
        new Request("https://gymapra.com/auth/callback?next=/reset-password")
      );
      expect(mockSupabaseAuth.getUser).not.toHaveBeenCalled();
      expect(missingCredsRes.headers.get("location")).toBe(
        "https://gymapra.com/reset-password?recovery=invalid"
      );
    });

    it("blocks OAuth/non-recovery PKCE codes from accessing /reset-password", async () => {
      const { GET } = await import("@/app/auth/callback/route");

      mockSupabaseAuth.exchangeCodeForSession.mockResolvedValue({
        data: {
          user: { id: "user-2", email: "user2@gym.com", user_metadata: {} },
          session: { user: { id: "user-2", email: "user2@gym.com", user_metadata: {} } },
        },
        error: null,
      });
      mockSupabaseAuth.getClaims.mockResolvedValue({
        data: {
          claims: {
            sub: "user-2",
            session_id: "sess-oauth",
            amr: [{ method: "oauth", timestamp: 1 }],
          },
        },
      });

      const res = await GET(
        new Request(
          "https://gymapra.com/auth/callback?code=oauth_code&next=/reset-password"
        )
      );

      expect(res.headers.get("location")).toBe(
        "https://gymapra.com/reset-password?recovery=invalid"
      );
    });

    it.each(["http://localhost:3001", "https://www.gymapra.com"])("resolves an existing owner instead of trusting next at %s", async origin => {
      const { GET } = await import("@/app/auth/callback/route");
      const user = { id: "owner" };
      mockSupabaseAuth.verifyOtp.mockResolvedValueOnce({ data: { user, session: { user } }, error: null });
      const response = await GET(new Request(origin + "/auth/callback?token_hash=synthetic&type=email&next=/onboarding"));
      expect(response.headers.get("location")).toBe(origin + "/app/gym-01/dashboard");
    });

    it.each([
      ["otp_expired", "link_expired"], ["invalid", "auth_failed"], [null, "auth_failed"]
    ])("handles rejected or sessionless verification %s", async (code, notice) => {
      const { GET } = await import("@/app/auth/callback/route");
      mockSupabaseAuth.verifyOtp.mockResolvedValueOnce({
        data: { user: { id: "u" }, session: null }, error: code ? { code } : null,
      });
      const response = await GET(new Request("https://gymapra.com/auth/callback?token_hash=synthetic&type=email&next=/onboarding"));
      expect(response.headers.get("location")).toBe("https://gymapra.com/login?notice=" + notice);
    });

    it("strips unsafe external next redirects and resolves authorized workspace destination", async () => {
      const { GET } = await import("@/app/auth/callback/route");

      mockSupabaseAuth.verifyOtp.mockResolvedValue({
        data: { session: { user: { id: "user-3" } }, user: { id: "user-3", email: "owner@gym.com", user_metadata: {} } },
        error: null,
      });

      const res = await GET(
        new Request(
          "https://gymapra.com/auth/callback?token_hash=tok_signup&type=signup&next=https://evil.example.com"
        )
      );

      expect(res.headers.get("location")).toBe(
        "https://gymapra.com/app/gym-01/dashboard"
      );
    });
  });
});
