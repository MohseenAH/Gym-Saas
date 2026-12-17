import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  getAppBaseUrl,
  getRecoveryRedirectUrl,
  buildInvitationLinks,
  PRODUCTION_APP_URL,
  DEFAULT_DEV_APP_URL,
} from "@/lib/auth/invitations";

describe("Production Domain, Recovery & Invitation URL Resolution", () => {
  const originalEnv = process.env;

  function setNodeEnv(val: string | undefined) {
    if (val === undefined) {
      delete (process.env as Record<string, string | undefined>)["NODE_ENV"];
    } else {
      (process.env as Record<string, string | undefined>)["NODE_ENV"] = val;
    }
  }

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("getAppBaseUrl", () => {
    it("uses https://gymapra.com as canonical PRODUCTION_APP_URL", () => {
      expect(PRODUCTION_APP_URL).toBe("https://gymapra.com");
    });

    it("returns configured production URL when NEXT_PUBLIC_APP_URL is set", () => {
      setNodeEnv("production");
      process.env.NEXT_PUBLIC_APP_URL = "https://gymapra.com";
      expect(getAppBaseUrl()).toBe("https://gymapra.com");
    });

    it("sanitizes trailing slashes from NEXT_PUBLIC_APP_URL", () => {
      setNodeEnv("production");
      process.env.NEXT_PUBLIC_APP_URL = "https://gymapra.com///";
      expect(getAppBaseUrl()).toBe("https://gymapra.com");
    });

    it("strictly falls back to https://gymapra.com in production when env is unset", () => {
      setNodeEnv("production");
      delete process.env.NEXT_PUBLIC_APP_URL;
      delete process.env.VERCEL_ENV;
      expect(getAppBaseUrl()).toBe("https://gymapra.com");
    });

    it("strictly guards against generating localhost links in production if env is misconfigured with localhost", () => {
      setNodeEnv("production");
      process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3001";
      expect(getAppBaseUrl()).toBe("https://gymapra.com");
    });

    it("strictly guards against 127.0.0.1 or non-HTTPS URLs in production", () => {
      setNodeEnv("production");
      process.env.NEXT_PUBLIC_APP_URL = "http://127.0.0.1:3000";
      expect(getAppBaseUrl()).toBe("https://gymapra.com");

      process.env.NEXT_PUBLIC_APP_URL = "http://gymapra.com";
      expect(getAppBaseUrl()).toBe("https://gymapra.com");
    });

    it("respects VERCEL_ENV=production when NODE_ENV is unset", () => {
      setNodeEnv(undefined);
      process.env.VERCEL_ENV = "production";
      delete process.env.NEXT_PUBLIC_APP_URL;
      expect(getAppBaseUrl()).toBe("https://gymapra.com");
    });

    it("defaults to localhost:3001 in development mode when unset", () => {
      setNodeEnv("development");
      delete process.env.NEXT_PUBLIC_APP_URL;
      delete process.env.VERCEL_ENV;
      expect(getAppBaseUrl()).toBe(DEFAULT_DEV_APP_URL);
      expect(getAppBaseUrl()).toBe("http://localhost:3001");
    });

    it("preserves custom local dev URL in development mode", () => {
      setNodeEnv("development");
      process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
      expect(getAppBaseUrl()).toBe("http://localhost:3000");
    });
  });

  describe("getRecoveryRedirectUrl", () => {
    it("always uses https://gymapra.com or allowlisted www origin in production", () => {
      setNodeEnv("production");
      process.env.NEXT_PUBLIC_APP_URL = "https://gymapra.com";

      expect(getRecoveryRedirectUrl("https://gymapra.com")).toBe(
        "https://gymapra.com/auth/callback?next=/reset-password"
      );
      expect(getRecoveryRedirectUrl("https://www.gymapra.com/login")).toBe(
        "https://www.gymapra.com/auth/callback?next=/reset-password"
      );
    });

    it("rejects arbitrary or spoofed browser origins in production", () => {
      setNodeEnv("production");
      process.env.NEXT_PUBLIC_APP_URL = "https://gymapra.com";

      expect(getRecoveryRedirectUrl("https://attacker.com")).toBe(
        "https://gymapra.com/auth/callback?next=/reset-password"
      );
      expect(getRecoveryRedirectUrl("https://gymapra.com.attacker.com")).toBe(
        "https://gymapra.com/auth/callback?next=/reset-password"
      );
      expect(getRecoveryRedirectUrl("http://localhost:3000")).toBe(
        "https://gymapra.com/auth/callback?next=/reset-password"
      );
      expect(getRecoveryRedirectUrl("javascript:alert(1)")).toBe(
        "https://gymapra.com/auth/callback?next=/reset-password"
      );
    });

    it("preserves localhost origin in local development while rejecting untrusted external origins", () => {
      setNodeEnv("development");
      delete process.env.VERCEL_ENV;
      process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3001";

      expect(getRecoveryRedirectUrl("http://localhost:3000")).toBe(
        "http://localhost:3000/auth/callback?next=/reset-password"
      );
      expect(getRecoveryRedirectUrl("http://127.0.0.1:3001")).toBe(
        "http://127.0.0.1:3001/auth/callback?next=/reset-password"
      );
      expect(getRecoveryRedirectUrl("https://evil.example.com")).toBe(
        "http://localhost:3001/auth/callback?next=/reset-password"
      );
    });
  });

  describe("buildInvitationLinks - Staff", () => {
    it("generates correct production staff invitation link without double slashes", () => {
      const rawToken =
        "a1b2c3d4e5f67890123456789abcdef0123456789abcdef0123456789abcdef0";
      const links = buildInvitationLinks({
        baseUrl: "https://gymapra.com/",
        type: "staff",
        rawToken,
        gymName: "Iron Dome Fitness",
        role: "manager",
        recipientPhone: "+91 98765 43210",
      });

      expect(links.inviteUrl).toBe(
        `https://gymapra.com/invite/staff/${rawToken}`
      );
      expect(links.inviteUrl).not.toContain("//invite");
      expect(links.whatsappUrl).toContain("https://wa.me/919876543210");
      expect(links.whatsappUrl).toContain(encodeURIComponent(links.inviteUrl));
      expect(links.messageText).toContain("manager");
      expect(links.messageText).toContain("Iron Dome Fitness");
    });

    it("uses canonical production domain when baseUrl parameter is omitted", () => {
      setNodeEnv("production");
      delete process.env.NEXT_PUBLIC_APP_URL;

      const rawToken =
        "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
      const links = buildInvitationLinks({
        type: "staff",
        rawToken,
        gymName: "Apex Gym",
        role: "trainer",
      });

      expect(links.inviteUrl).toBe(
        `https://gymapra.com/invite/staff/${rawToken}`
      );
    });
  });

  describe("buildInvitationLinks - Member", () => {
    it("generates correct production member claim link", () => {
      const rawToken =
        "11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff";
      const links = buildInvitationLinks({
        baseUrl: "https://gymapra.com",
        type: "member",
        rawToken,
        gymName: "FitZone Bangalore",
        recipientName: "Rahul Sharma",
        recipientPhone: "9876543210",
      });

      expect(links.inviteUrl).toBe(
        `https://gymapra.com/invite/member/${rawToken}`
      );
      expect(links.whatsappUrl).toContain("https://wa.me/9876543210");
      expect(links.messageText).toContain("Rahul Sharma");
      expect(links.messageText).toContain("FitZone Bangalore");
      expect(links.messageText).toContain("member portal");
    });
  });
});
