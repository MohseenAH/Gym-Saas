import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";

const {
  mockGetUser,
  mockGetCachedUser,
  mockRpc,
  mockFrom,
  mockRedirect,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockGetCachedUser: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockRedirect: vi.fn((dest: string) => {
    throw new Error(`NEXT_REDIRECT:${dest}`);
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
    from: mockFrom,
  })),
  getCachedUser: mockGetCachedUser,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@/components/ui/gymapra-logo", () => ({
  GymApraLogo: () => React.createElement("span", { "data-testid": "logo" }),
}));

vi.mock("@/app/invite/staff/[token]/client", () => ({
  StaffAcceptanceClient: (props: Record<string, unknown>) =>
    React.createElement("div", {
      "data-testid": "staff-acceptance-client",
      "data-invited-email": String(props.invitedEmail ?? "NONE"),
      "data-invited-phone": String(props.invitedPhone ?? "NONE"),
      "data-signed-in": String(props.signedInEmail ?? "ANON"),
      "data-role": String(props.role ?? ""),
      "data-gym": String(props.gymName ?? ""),
    }),
}));

vi.mock("@/components/layout/theme-switcher", () => ({
  ThemeSwitcher: () => React.createElement("span"),
}));

vi.mock("@/lib/actions/auth", () => ({
  logoutAction: vi.fn(),
}));

import {
  acceptMemberClaimAction,
  verifyInvitationTokenAction,
} from "@/lib/actions/invitations";
import { memberSelfCheckInAction } from "@/lib/actions/attendance";
import StaffInvitePage from "@/app/invite/staff/[token]/page";
import MemberPortalLayout from "@/app/portal/[gymId]/layout";

const V2_ROOT = path.resolve(__dirname, "../..");
const readV2 = (rel: string) => fs.readFileSync(path.join(V2_ROOT, rel), "utf8");

function collectTsFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTsFiles(full, acc);
    else if (/\.(ts|tsx|mjs)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

describe("FINAL-SEC-B1 T0: Matrix & SQL Inventory Reconciliation", () => {
  it("reconciles all 48 RPC Advisor findings (46 unique functions, 32 A / 14 B / 0 C / 2 D) and 5 policy-free tables", () => {
    const rpcMatrix = readV2("supabase/proposals/final-sec/FINAL-SEC-RPC-MATRIX.md");
    const rlsMatrix = readV2("supabase/proposals/final-sec/FINAL-SEC-RLS-MATRIX.md");

    const rpcRows = [...rpcMatrix.matchAll(/^\| ((?:N|U)\d{2}) \| `public\.([^`(]+)\(([^)]*)\)` \| \*\*([ABCD])\*\* · ([^|]+) \|/gm)];
    expect(rpcRows).toHaveLength(48);

    const uniqueSignatures = new Set(rpcRows.map((m) => `${m[2]}(${m[3]})`));
    expect(uniqueSignatures.size).toBe(46);

    const counts = { A: 0, B: 0, C: 0, D: 0 };
    for (const m of rpcRows) {
      counts[m[4] as "A" | "B" | "C" | "D"] += 1;
    }
    expect(counts).toEqual({ A: 32, B: 14, C: 0, D: 2 });

    const anonRows = rpcRows.filter((m) => m[1].startsWith("N"));
    const authRows = rpcRows.filter((m) => m[1].startsWith("U"));
    expect(anonRows).toHaveLength(2);
    expect(authRows).toHaveLength(46);

    const rlsRows = [...rlsMatrix.matchAll(/^\| (R0\d) \| `public\.([^`]+)`/gm)];
    expect(rlsRows.map((m) => `${m[1]}:${m[2]}`)).toEqual([
      "R01:account_limits",
      "R02:pilot_grants",
      "R03:plan_limits",
      "R04:storage_orphans",
      "R05:subscription_events",
    ]);
  });

  it("confirms verify_invitation_token_v2 has zero application callers while canonical verify_invitation_token is used", () => {
    const appFiles = [
      ...collectTsFiles(path.join(V2_ROOT, "app")),
      ...collectTsFiles(path.join(V2_ROOT, "lib")),
      ...collectTsFiles(path.join(V2_ROOT, "components")),
    ];
    const v2Callers = appFiles.filter((f) =>
      fs.readFileSync(f, "utf8").includes("verify_invitation_token_v2")
    );
    expect(v2Callers).toEqual([]);

    const canonicalCallers = appFiles
      .filter((f) => /["']verify_invitation_token["']/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(V2_ROOT, f).replace(/\\/g, "/"));
    expect(canonicalCallers).toEqual(["lib/actions/invitations.ts"]);
  });
});

describe("FINAL-SEC-B1 T1: Invitation Preview Compatibility & Zero-PII Disclosure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("pre-login & signed-in verifyInvitationTokenAction calls canonical RPC only and rejects invalid/disabled claim paths", async () => {
    mockRpc.mockResolvedValueOnce({
      data: { valid: true, gym_name: "Titan Iron", type: "staff", role: "staff" },
      error: null,
    });
    const okPreview = await verifyInvitationTokenAction("raw-staff-token-123");
    expect(mockRpc).toHaveBeenCalledWith("verify_invitation_token", {
      p_token_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(okPreview).toEqual({
      valid: true,
      gym_name: "Titan Iron",
      type: "staff",
      role: "staff",
    });
    expect("email" in okPreview).toBe(false);
    expect("phone" in okPreview).toBe(false);

    mockRpc.mockResolvedValueOnce({
      data: { valid: false, error: "Invitation expired or not found" },
      error: null,
    });
    const badPreview = await verifyInvitationTokenAction("expired-or-bogus");
    expect(badPreview).toEqual({
      valid: false,
      error: "Invitation expired or not found",
    });

    const memberClaim = await acceptMemberClaimAction("any-token");
    expect(memberClaim.success).toBe(false);
    expect(memberClaim.disabled).toBe(true);
  });

  it("renders StaffInvitePage cleanly before and after login without PII leakage and rejects non-staff preview type", async () => {
    // 1. Anonymous pre-login visitor with valid staff invite
    mockGetCachedUser.mockResolvedValueOnce(null);
    mockRpc.mockResolvedValueOnce({
      data: { valid: true, gym_name: "Apex Gym", type: "staff", role: "manager" },
      error: null,
    });
    const anonHtml = renderToString(
      await StaffInvitePage({ params: Promise.resolve({ token: "valid-token" }) })
    ).replace(/<!-- -->/g, "");
    expect(anonHtml).toContain("Join Apex Gym");
    expect(anonHtml).toContain('data-invited-email="NONE"');
    expect(anonHtml).toContain('data-invited-phone="NONE"');
    expect(anonHtml).toContain('data-signed-in="ANON"');

    // 2. Signed-in user with valid staff invite
    mockGetCachedUser.mockResolvedValueOnce({
      id: "u-staff",
      email: "signedin@example.com",
      user_metadata: { full_name: "Signed In" },
    });
    mockRpc.mockResolvedValueOnce({
      data: { valid: true, gym_name: "Apex Gym", type: "staff", role: "staff" },
      error: null,
    });
    const signedInHtml = renderToString(
      await StaffInvitePage({ params: Promise.resolve({ token: "valid-token" }) })
    );
    expect(signedInHtml).toContain('data-signed-in="signedin@example.com"');
    expect(signedInHtml).toContain('data-invited-email="NONE"');

    // 3. Legacy member invitation type is rejected on the staff invite page
    mockGetCachedUser.mockResolvedValueOnce(null);
    mockRpc.mockResolvedValueOnce({
      data: { valid: true, gym_name: "Apex Gym", type: "member", role: "member" },
      error: null,
    });
    const memberTypeHtml = renderToString(
      await StaffInvitePage({ params: Promise.resolve({ token: "member-token" }) })
    );
    expect(memberTypeHtml).toContain("Invalid or Expired Invitation");

    // 4. Generic error on invalid/revoked/expired link
    mockGetCachedUser.mockResolvedValueOnce(null);
    mockRpc.mockResolvedValueOnce({
      data: { valid: false, error: "Invitation expired or not found" },
      error: null,
    });
    const invalidHtml = renderToString(
      await StaffInvitePage({ params: Promise.resolve({ token: "invalid-token" }) })
    );
    expect(invalidHtml).toContain("Invalid or Expired Invitation");
  });
});

describe("FINAL-SEC-B1 T6: Application Behavior for Transfers & Inactive/Suspended Linked Members", () => {
  const gymId = "11111111-1111-4111-8111-111111111111";
  const memberId = "22222222-2222-4222-8222-222222222222";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("MemberPortalLayout enforces active status and gym scope (redirects suspended/inactive members)", async () => {
    const queryChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    mockGetCachedUser.mockResolvedValueOnce({ id: "u-suspended" });
    mockFrom.mockReturnValueOnce(queryChain);
    mockRpc.mockResolvedValueOnce({ data: [], error: null });

    await expect(
      MemberPortalLayout({
        params: Promise.resolve({ gymId }),
        children: React.createElement("div", null, "portal"),
      })
    ).rejects.toThrow("NEXT_REDIRECT:/select-workspace");

    expect(queryChain.eq).toHaveBeenCalledWith("user_id", "u-suspended");
    expect(queryChain.eq).toHaveBeenCalledWith("branches.gym_id", gymId);
    expect(queryChain.eq).toHaveBeenCalledWith("status", "active");
  });

  it("records current portal page & member dossier query contracts cleanly", () => {
    const dossier = readV2("app/app/[gymId]/members/[memberId]/page.tsx");
    expect(dossier).toContain('isStaff');
    expect(dossier).toContain('.rpc("get_member_payments_for_staff_v1"');
    expect(dossier).toContain('.from("payments")');
    expect(dossier).toContain("isTrainer");

    const portalNotices = readV2("app/portal/[gymId]/notices/page.tsx");
    const portalPayments = readV2("app/portal/[gymId]/payments/page.tsx");
    const portalDashboard = readV2("app/portal/[gymId]/dashboard/page.tsx");
    const portalAttendance = readV2("app/portal/[gymId]/attendance/page.tsx");
    expect(portalNotices).toContain('.eq("status", "active")');
    expect(portalPayments).toContain('.eq("status", "active")');
    expect(portalDashboard).toContain('.eq("status", "active")');
    expect(portalAttendance).toContain('.eq("status", "active")');
  });

  it("memberSelfCheckInAction surfaces RPC denial errors without fabricating check-in success", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: "u-inactive" } }, error: null });
    mockRpc.mockResolvedValueOnce({
      data: {
        success: false,
        code: "inactive",
        error: "Active member and branch required to check in",
      },
      error: null,
    });
    const denied = await memberSelfCheckInAction({ gymId, memberId });
    expect(denied.success).toBe(false);
    expect(denied.error).toContain("Active member and branch required");
  });
});
