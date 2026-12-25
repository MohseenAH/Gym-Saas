import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  RECOVERY_CONTEXT_COOKIE,
  LAST_GYM_COOKIE,
  serializeRecoveryContextMarker,
} from "@/lib/auth/recovery";

const mockCookieStore = {
  get: vi.fn(),
  set: vi.fn(),
  delete: vi.fn(),
  getAll: vi.fn(() => []),
};

const mockSupabaseAuth = {
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resend: vi.fn(),
  signOut: vi.fn(),
  getUser: vi.fn(),
  getClaims: vi.fn(),
  updateUser: vi.fn(),
};

const mockInactiveStaffRows = vi.fn(async () => ({ data: [] as unknown[], error: null }));

const mockSupabaseClient = {
  auth: mockSupabaseAuth,
  rpc: vi.fn(),
  from: vi.fn(() => ({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        neq: vi.fn(() => ({
          limit: mockInactiveStaffRows,
        })),
      })),
    })),
  })),
};

const mockResolvePostLoginRedirect = vi.fn();

class RedirectThrown extends Error {
  url: string;
  digest: string;
  constructor(url: string) {
    super(`NEXT_REDIRECT:${url}`);
    this.url = url;
    this.digest = `NEXT_REDIRECT;replace;${url};307;`;
  }
}

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => mockCookieStore),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new RedirectThrown(url);
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => mockSupabaseClient),
}));

vi.mock("@/lib/auth/redirect", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/redirect")>();
  return {
    ...actual,
    resolvePostLoginRedirect: (...args: unknown[]) =>
      mockResolvePostLoginRedirect(...args),
  };
});

describe("Auth Server Actions (Batch 01)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInactiveStaffRows.mockResolvedValue({ data: [], error: null });
    mockResolvePostLoginRedirect.mockResolvedValue({
      path: "/app/gym-01/dashboard",
      type: "staff",
    });
    mockSupabaseAuth.signOut.mockResolvedValue({ error: null });
  });

  it("enforces the creation policy without probing an existing password or provisioning before confirmation", async () => {
    const { signupOwnerAction } = await import("@/lib/actions/auth");
    const fd = new FormData();
    for (const [key, value] of Object.entries({
      fullName: "Test Owner", gymName: "Test Gym", email: "test@example.org", phone: "1234567890", password: "1234567",
    })) fd.set(key, value);
    expect((await signupOwnerAction(fd)).success).toBe(false);
    expect(mockSupabaseAuth.signUp).not.toHaveBeenCalled();
    fd.set("password", "12345678");
    mockSupabaseAuth.signUp.mockResolvedValueOnce({ data: { session: null, user: { id: "u-pending" } }, error: null });
    const pendingRes = await signupOwnerAction(fd);
    expect(pendingRes).toEqual({
      success: true,
      requiresEmailVerification: true,
      email: "test@example.org",
    });
    expect(mockSupabaseAuth.signUp).toHaveBeenCalledWith({
      email: "test@example.org",
      password: "12345678",
      options: {
        emailRedirectTo: expect.stringMatching(/\/auth\/callback$/),
        data: {
          full_name: "Test Owner",
          gym_name: "Test Gym",
          phone: "1234567890",
        },
      },
    });
    expect(mockSupabaseAuth.signInWithPassword).not.toHaveBeenCalled();
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
  });

  it("does not disclose an existing address or provision it on signup", async () => {
    const { signupOwnerAction } = await import("@/lib/actions/auth");
    const fd = new FormData();
    for (const [k,v] of Object.entries({ fullName:"Test Owner", gymName:"Test Gym", email:"test@example.org", phone:"1234567890", password:"12345678" })) fd.set(k,v);
    mockSupabaseAuth.signUp.mockResolvedValueOnce({ data: {}, error: { code: "user_already_exists", status: 422 } });
    expect(await signupOwnerAction(fd)).toEqual({ success:true, requiresEmailVerification:true, email:"test@example.org" });
    mockSupabaseAuth.signUp.mockResolvedValueOnce({ data: {}, error: { code:"signup_disabled", status: 422 } });
    expect(await signupOwnerAction(fd)).toMatchObject({ success:false, errorCode:"service" });
    expect(mockSupabaseClient.rpc).not.toHaveBeenCalled();
  });

  it("classifies status >= 500 separately from genuine network errors in loginAction", async () => {
    const { loginAction } = await import("@/lib/actions/auth");
    const fd = new FormData();
    fd.set("email", "owner@gym.com");
    fd.set("password", "GymApra@26");

    mockSupabaseAuth.signInWithPassword.mockResolvedValueOnce({
      data: { user: null },
      error: { status: 500, message: "Internal Server Error" },
    });
    await expect(loginAction(fd)).resolves.toEqual({
      success: false,
      errorCode: "service",
      error: "Authentication service is temporarily unavailable. Please try again in a moment.",
    });

    mockSupabaseAuth.signInWithPassword.mockRejectedValueOnce(
      Object.assign(new TypeError("fetch failed"), { code: "ECONNREFUSED" })
    );
    await expect(loginAction(fd)).resolves.toEqual({
      success: false,
      errorCode: "network",
      error: "Unable to connect right now. Check your internet connection and try again.",
    });
  });

  it("does not imply delivery or reveal account state after verification resend", async () => {
    const { resendVerificationEmailAction } = await import("@/lib/actions/auth");
    for (const error of [null, { status: 400, code: "email_exists" }, { status: 404, code: "user_not_found" }]) {
      mockSupabaseAuth.resend.mockResolvedValueOnce({ error });
      await expect(resendVerificationEmailAction("owner@example.invalid")).resolves.toEqual({
        success: true,
        message: "If your email needs verification, check your inbox and spam folder. Already verified? Sign in.",
      });
    }
  });

  it("handles resendVerificationEmailAction safely for valid, invalid, rate-limited, 5xx, and network errors", async () => {
    const { resendVerificationEmailAction } = await import("@/lib/actions/auth");

    await expect(resendVerificationEmailAction("not-an-email")).resolves.toMatchObject({
      success: false,
      errorCode: "validation",
    });
    expect(mockSupabaseAuth.resend).not.toHaveBeenCalled();

    mockSupabaseAuth.resend.mockResolvedValueOnce({ error: null });
    await expect(resendVerificationEmailAction("owner@gym.com")).resolves.toMatchObject({
      success: true,
    });
    expect(mockSupabaseAuth.resend).toHaveBeenCalledWith({
      type: "signup",
      email: "owner@gym.com",
      options: { emailRedirectTo: expect.stringMatching(/\/auth\/callback$/) },
    });

    mockSupabaseAuth.resend.mockResolvedValueOnce({
      error: { status: 429, code: "over_email_send_rate_limit", message: "Too many requests" },
    });
    await expect(resendVerificationEmailAction("owner@gym.com")).resolves.toMatchObject({
      success: false,
      errorCode: "rate_limited",
    });

    mockSupabaseAuth.resend.mockResolvedValueOnce({
      error: { status: 503, message: "Service unavailable" },
    });
    await expect(resendVerificationEmailAction("owner@gym.com")).resolves.toMatchObject({
      success: false,
      errorCode: "service",
    });

    mockSupabaseAuth.resend.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(resendVerificationEmailAction("owner@gym.com")).resolves.toMatchObject({
      success: false,
      errorCode: "network",
    });
  });

  it("rejects an incomplete staff lookup before honoring a redirect", async () => {
    const { loginAction } = await import("@/lib/actions/auth");
    mockSupabaseAuth.signInWithPassword.mockResolvedValueOnce({
      data: { user: { id: "u", email: "access@example.org" } }, error: null,
    });
    mockResolvePostLoginRedirect.mockResolvedValueOnce({ path: "/onboarding", type: "onboarding" });
    mockInactiveStaffRows.mockRejectedValueOnce(new Error("private database details"));
    const fd = new FormData();
    fd.set("email", "access@example.org");
    fd.set("password", "legacy");
    fd.set("redirect", "/onboarding");
    const response = await loginAction(fd);
    expect(response.errorCode).toBe("network");
    expect(response.error).not.toContain("private database details");
    expect(mockSupabaseAuth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  describe("loginAction", () => {
    it("allows existing users with legacy 6-char passwords to sign in cleanly", async () => {
      const { loginAction } = await import("@/lib/actions/auth");
      mockSupabaseAuth.signInWithPassword.mockResolvedValue({
        data: { user: { id: "u-1", email: "old@gym.com", user_metadata: {} } },
        error: null,
      });

      const fd = new FormData();
      fd.set("email", "old@gym.com");
      fd.set("password", "123456");

      await expect(loginAction(fd)).rejects.toMatchObject({
        url: "/app/gym-01/dashboard",
      });
      expect(mockCookieStore.delete).toHaveBeenCalledWith(RECOVERY_CONTEXT_COOKIE);
    });

    it("maps invalid credentials, unverified email, and suspended accounts to friendly errors", async () => {
      const { loginAction } = await import("@/lib/actions/auth");

      mockSupabaseAuth.signInWithPassword.mockResolvedValueOnce({
        data: { user: null },
        error: { code: "invalid_credentials", message: "Invalid login credentials" },
      });
      const fdInvalid = new FormData();
      fdInvalid.set("email", "owner@gym.com");
      fdInvalid.set("password", "wrongpass");
      await expect(loginAction(fdInvalid)).resolves.toEqual({
        success: false,
        errorCode: "invalid",
        error: "Invalid email or password.",
      });

      mockSupabaseAuth.signInWithPassword.mockResolvedValueOnce({
        data: { user: null },
        error: { code: "email_not_confirmed", message: "Email not confirmed" },
      });
      const fdUnverified = new FormData();
      fdUnverified.set("email", "owner@gym.com");
      fdUnverified.set("password", "GymApra@26");
      await expect(loginAction(fdUnverified)).resolves.toEqual({
        success: false,
        errorCode: "unverified",
        error: "Verify your email before logging in.",
      });

      mockSupabaseAuth.signInWithPassword.mockResolvedValueOnce({
        data: { user: null },
        error: { code: "user_banned", message: "User is banned" },
      });
      const fdBanned = new FormData();
      fdBanned.set("email", "staff@gym.com");
      fdBanned.set("password", "GymApra@26");
      await expect(loginAction(fdBanned)).resolves.toEqual({
        success: false,
        errorCode: "suspended",
        error:
          "Account access is suspended or unavailable. Contact your gym owner or support.",
      });
    });

    it("detects deactivated staff with 0 active gyms and signs out with suspended error", async () => {
      const { loginAction } = await import("@/lib/actions/auth");
      mockSupabaseAuth.signInWithPassword.mockResolvedValue({
        data: { user: { id: "u-inactive", email: "staff@gym.com", user_metadata: {} } },
        error: null,
      });
      mockResolvePostLoginRedirect.mockResolvedValue({
        path: "/onboarding",
        type: "onboarding",
      });
      mockInactiveStaffRows.mockResolvedValue({
        data: [{ id: "gu-1", status: "inactive" }],
        error: null,
      });

      const fd = new FormData();
      fd.set("email", "staff@gym.com");
      fd.set("password", "GymApra@26");

      await expect(loginAction(fd)).resolves.toEqual({
        success: false,
        errorCode: "suspended",
        error:
          "Account access is suspended or unavailable. Contact your gym owner or support.",
      });
      expect(mockSupabaseAuth.signOut).toHaveBeenCalledWith({ scope: "local" });
    });

    it("rejects redirect=/reset-password and external URLs while preserving deep invite links", async () => {
      const { loginAction } = await import("@/lib/actions/auth");
      mockSupabaseAuth.signInWithPassword.mockResolvedValue({
        data: { user: { id: "u-1", email: "owner@gym.com", user_metadata: {} } },
        error: null,
      });

      const fdReset = new FormData();
      fdReset.set("email", "owner@gym.com");
      fdReset.set("password", "GymApra@26");
      fdReset.set("redirect", "/reset-password");
      await expect(loginAction(fdReset)).rejects.toMatchObject({
        url: "/app/gym-01/dashboard",
      });

      const fdExternal = new FormData();
      fdExternal.set("email", "owner@gym.com");
      fdExternal.set("password", "GymApra@26");
      fdExternal.set("redirect", "https://evil.example.com");
      await expect(loginAction(fdExternal)).rejects.toMatchObject({
        url: "/app/gym-01/dashboard",
      });

      fdExternal.set("redirect", "/app/foreign/dashboard");
      await expect(loginAction(fdExternal)).rejects.toMatchObject({ url: "/app/gym-01/dashboard" });
      const fdInvite = new FormData();
      fdInvite.set("email", "owner@gym.com");
      fdInvite.set("password", "GymApra@26");
      fdInvite.set("redirect", "/invite/staff/tok_abc");
      await expect(loginAction(fdInvite)).rejects.toMatchObject({
        url: "/invite/staff/tok_abc",
      });
    });
  });

  describe("updateRecoveredPasswordAction & retryRecoverySignOutAction", () => {
    it("blocks ordinary login sessions from updating password via recovery action", async () => {
      const { updateRecoveredPasswordAction } = await import("@/lib/actions/auth");
      const now = Date.now();
      mockCookieStore.get.mockReturnValue({
        value: serializeRecoveryContextMarker({
          userId: "u-1",
          sessionId: "sess-1",
          via: "verify_otp",
          issuedAt: now,
        }),
      });
      mockSupabaseAuth.getUser.mockResolvedValue({
        data: { user: { id: "u-1" } },
        error: null,
      });
      mockSupabaseAuth.getClaims.mockResolvedValue({
        data: {
          claims: {
            sub: "u-1",
            session_id: "sess-1",
            amr: [{ method: "password", timestamp: 1 }],
          },
        },
      });

      const res = await updateRecoveredPasswordAction({
        password: "newpassword123",
        confirmPassword: "newpassword123",
      });

      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.stage).toBe("session");
        expect(res.reason).toBe("ordinary_session");
      }
      expect(mockSupabaseAuth.updateUser).not.toHaveBeenCalled();
    });

    it("updates password (preserving spaces without trimming), clears cookies, and signs out globally", async () => {
      const { updateRecoveredPasswordAction } = await import("@/lib/actions/auth");
      const now = Date.now();
      mockCookieStore.get.mockReturnValue({
        value: serializeRecoveryContextMarker({
          userId: "u-1",
          sessionId: "sess-rec",
          via: "verify_otp",
          issuedAt: now,
        }),
      });
      mockSupabaseAuth.getUser.mockResolvedValue({
        data: { user: { id: "u-1" } },
        error: null,
      });
      mockSupabaseAuth.getClaims.mockResolvedValue({
        data: {
          claims: {
            sub: "u-1",
            session_id: "sess-rec",
            amr: [{ method: "recovery", timestamp: 1 }],
          },
        },
      });
      mockSupabaseAuth.updateUser.mockResolvedValue({ data: { user: { id: "u-1" } }, error: null });

      const spaceyPassword = "  pass12";
      expect(spaceyPassword.length).toBe(8);

      const res = await updateRecoveredPasswordAction({
        password: spaceyPassword,
        confirmPassword: spaceyPassword,
      });

      expect(res).toEqual({ success: true, passwordUpdated: true });
      expect(mockSupabaseAuth.updateUser).toHaveBeenCalledWith({
        password: spaceyPassword,
      });
      expect(mockCookieStore.delete).toHaveBeenCalledWith(RECOVERY_CONTEXT_COOKIE);
      expect(mockCookieStore.delete).toHaveBeenCalledWith(LAST_GYM_COOKIE);
      expect(mockSupabaseAuth.signOut).toHaveBeenCalledWith({ scope: "global" });
    });

    it("returns cleanup failure without repeating updateUser and allows retry sign-out", async () => {
      const { updateRecoveredPasswordAction, retryRecoverySignOutAction } =
        await import("@/lib/actions/auth");
      const now = Date.now();
      mockCookieStore.get.mockReturnValue({
        value: serializeRecoveryContextMarker({
          userId: "u-1",
          sessionId: "sess-rec",
          via: "pkce_recovery",
          issuedAt: now,
        }),
      });
      mockSupabaseAuth.getUser.mockResolvedValue({
        data: { user: { id: "u-1" } },
        error: null,
      });
      mockSupabaseAuth.getClaims.mockResolvedValue({
        data: {
          claims: {
            sub: "u-1",
            session_id: "sess-rec",
            amr: [{ method: "otp", timestamp: 1 }],
          },
        },
      });
      mockSupabaseAuth.updateUser.mockResolvedValue({ data: { user: { id: "u-1" } }, error: null });
      mockSupabaseAuth.signOut.mockResolvedValueOnce({
        error: { message: "network" },
      });

      const res = await updateRecoveredPasswordAction({
        password: "newpassword",
        confirmPassword: "newpassword",
      });

      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.stage).toBe("cleanup");
        expect(res.passwordUpdated).toBe(true);
      }

      mockSupabaseAuth.signOut.mockResolvedValueOnce({ error: null });
      const retry = await retryRecoverySignOutAction();
      expect(retry).toEqual({ success: true });
      expect(mockSupabaseAuth.updateUser).toHaveBeenCalledTimes(1);
    });
  });

  describe("logoutAction", () => {
    it("clears auth/workspace cookies, calls local signOut, and redirects to /login", async () => {
      const { logoutAction } = await import("@/lib/actions/auth");
      await expect(logoutAction()).rejects.toMatchObject({ url: "/login" });
      expect(mockCookieStore.delete).toHaveBeenCalledWith(RECOVERY_CONTEXT_COOKIE);
      expect(mockCookieStore.delete).toHaveBeenCalledWith(LAST_GYM_COOKIE);
      expect(mockSupabaseAuth.signOut).toHaveBeenCalledWith({ scope: "local" });
    });
  });
});
