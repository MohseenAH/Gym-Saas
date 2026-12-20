import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";

const {
  mockGetCachedUser,
  mockRpc,
  mockFrom,
  mockRedirect,
} = vi.hoisted(() => ({
  mockGetCachedUser: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockRedirect: vi.fn((dest: string) => {
    throw new Error(`NEXT_REDIRECT:${dest}`);
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: vi.fn() },
    rpc: mockRpc,
    from: mockFrom,
  })),
  getCachedUser: mockGetCachedUser,
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/components/ui/gymapra-logo", () => ({
  GymApraLogo: () => React.createElement("span"),
}));

vi.mock("@/components/layout/theme-switcher", () => ({
  ThemeSwitcher: () => React.createElement("span"),
}));

vi.mock("@/lib/actions/auth", () => ({
  logoutAction: vi.fn(),
}));

vi.mock("@/components/portal/pay-dues-modal", () => ({
  PayDuesModal: () => React.createElement("div", { "data-testid": "pay-dues-modal" }),
}));

vi.mock("@/components/portal/portal-payments-client", () => ({
  PortalPaymentsClient: (props: Record<string, unknown>) =>
    React.createElement("div", {
      "data-testid": "portal-payments-client",
      "data-gym": String(props.gymName ?? ""),
      "data-readonly": String(Boolean(props.readOnlyReceiptsOnly)),
      "data-payments-json": JSON.stringify(props.payments ?? []),
      "data-has-member-phone": String(Boolean(props.memberPhone)),
      "data-has-member-email": String(Boolean(props.memberEmail)),
    }),
}));

import MemberPortalLayout from "@/app/portal/[gymId]/layout";
import MemberPaymentsPage from "@/app/portal/[gymId]/payments/page";
import MemberDashboardPage from "@/app/portal/[gymId]/dashboard/page";
import MemberAttendancePage from "@/app/portal/[gymId]/attendance/page";
import MemberNoticesPage from "@/app/portal/[gymId]/notices/page";
import { resolvePostLoginRedirect } from "@/lib/auth/redirect";

const V2_ROOT = path.resolve(__dirname, "../..");
const readV2 = (rel: string) => fs.readFileSync(path.join(V2_ROOT, rel), "utf8");

function makeChain(result: unknown) {
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  return chain;
}

describe("FINAL-SEC-P1 SQL & App Contract Guarantees", () => {
  const gymId = "11111111-1111-4111-8111-111111111111";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enforces SQL contracts in 20261218000005_final_sec_p1.sql without weakening F4a or commercial caps", () => {
    const sql = readV2("supabase/proposals/final-sec/20261218000005_final_sec_p1.sql");
    expect(sql).toContain("CREATE FUNCTION gymapra_p1_private._can_staff_view_membership(p_membership_id uuid)");
    expect(sql).not.toContain("public._can_staff_view_membership");
    expect(sql).toContain("gymapra_p1_private._can_staff_view_membership(id)");
    expect(sql).toContain("GRANT USAGE ON SCHEMA gymapra_p1_private TO authenticated");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_member_servicing_summary_v1");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_historical_financial_member_refs_v1");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_member_receipt_workspaces_v1");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_member_receipts_v1");
    expect(sql).toContain("AND m.status = 'active'");
    expect(sql).toContain("SET search_path = ''");
    expect(sql).not.toMatch(/verify_invitation_token|account_limits|plan_limits/);
  });

  it("keeps authorized historical names but derives the display code solely from member ID", () => {
    const sql = readV2("supabase/proposals/final-sec/20261218000005_final_sec_p1.sql");
    const body = sql.split("FUNCTION public.get_historical_financial_member_refs_v1(")[1];
    expect(body).toContain("m.full_name::text AS member_label");
    expect(body).toContain("('#' || upper(left(m.id::text, 8)))::text AS reference_code");
    expect(body).not.toMatch(/\b(phone|email|notes)\b/i);
  });

  it("keeps summary reads separate from transaction locking", () => {
    const sql = readV2("supabase/proposals/final-sec/20261218000005_final_sec_p1.sql");
    const body = sql.split("FUNCTION public.get_member_servicing_summary_v1(")[1];
    expect(body).toMatch(/LANGUAGE plpgsql\s+STABLE/i);
    expect(body).not.toMatch(/FOR\s+(?:NO KEY\s+)?UPDATE|_compute_membership_due_locked/i);
  });

  it("integrates servicing summary and historical transferred member refs into staff financial pages", () => {
    const dossier = readV2("app/app/[gymId]/members/[memberId]/page.tsx");
    expect(dossier).toContain("get_member_servicing_summary_v1");
    expect(dossier).toContain("is_transferred_contract");

    const paymentsPage = readV2("app/app/[gymId]/payments/page.tsx");
    expect(paymentsPage).toContain("get_historical_financial_member_refs_v1");

    const membershipsPage = readV2("app/app/[gymId]/memberships/page.tsx");
    expect(membershipsPage).toContain("get_historical_financial_member_refs_v1");
    expect(membershipsPage).toContain("recordBranchId");
  });

  it("allows inactive member read-only Historical Receipts shell & page with allowlisted fields only", async () => {
    mockGetCachedUser.mockResolvedValue({ id: "u-inactive" });
    mockFrom.mockReturnValue(makeChain({ data: null, error: null }));
    mockRpc.mockResolvedValueOnce({
      data: [{ gym_id: gymId, gym_name: "Iron Temple", member_status: "inactive" }],
      error: null,
    });

    const layoutHtml = renderToString(
      await MemberPortalLayout({
        params: Promise.resolve({ gymId }),
        children: React.createElement("div", null, "receipts-child"),
      })
    ).replace(/<!-- -->/g, "");

    expect(layoutHtml).toContain("Historical Receipts");
    expect(layoutHtml).toContain("Payment Receipts");
    expect(layoutHtml).not.toContain(">Attendance<");
    expect(layoutHtml).not.toContain(">Notices<");
    expect(layoutHtml).not.toContain(">Home<");

    mockRpc.mockResolvedValueOnce({
      data: [
        {
          payment_id: "pay-1",
          receipt_number: "#PAY12345",
          gym_name: "Iron Temple",
          plan_name: "Monthly Pass",
          membership_start_date: "2026-01-01",
          membership_end_date: "2026-01-31",
          amount: 1500,
          currency: "INR",
          payment_date: "2026-01-01",
          payment_method: "upi",
          payment_status: "paid",
        },
      ],
      error: null,
    });

    const paymentsHtml = renderToString(
      await MemberPaymentsPage({ params: Promise.resolve({ gymId }) })
    ).replace(/<!-- -->/g, "");

    expect(paymentsHtml).toContain("Historical Payment Receipts");
    expect(paymentsHtml).toContain('data-readonly="true"');
    expect(paymentsHtml).toContain('data-has-member-phone="false"');
    expect(paymentsHtml).toContain('data-has-member-email="false"');
    expect(paymentsHtml).not.toContain("pay-dues-modal");
  });

  it("redirects inactive members away from portal dashboard/attendance/notices to payments, and kicks suspended members to select-workspace", async () => {
    mockGetCachedUser.mockResolvedValue({ id: "u-inactive" });
    mockFrom.mockReturnValue(makeChain({ data: null, error: null }));
    mockRpc.mockResolvedValue({
      data: [{ gym_id: gymId, gym_name: "Iron Temple", member_status: "inactive" }],
      error: null,
    });

    await expect(MemberDashboardPage({ params: Promise.resolve({ gymId }) })).rejects.toThrow(
      `NEXT_REDIRECT:/portal/${gymId}/payments`
    );
    await expect(MemberAttendancePage({ params: Promise.resolve({ gymId }) })).rejects.toThrow(
      `NEXT_REDIRECT:/portal/${gymId}/payments`
    );
    await expect(MemberNoticesPage({ params: Promise.resolve({ gymId }) })).rejects.toThrow(
      `NEXT_REDIRECT:/portal/${gymId}/payments`
    );

    // Suspended member denied on layout, payments, and dashboard
    mockGetCachedUser.mockResolvedValue({ id: "u-suspended" });
    mockFrom.mockReturnValue(makeChain({ data: null, error: null }));
    mockRpc.mockResolvedValueOnce({ data: [], error: null });
    await expect(
      MemberPortalLayout({
        params: Promise.resolve({ gymId }),
        children: React.createElement("div", null, "blocked"),
      })
    ).rejects.toThrow("NEXT_REDIRECT:/select-workspace");

    mockRpc.mockResolvedValueOnce({ data: null, error: { message: "Member account is suspended" } });
    await expect(MemberPaymentsPage({ params: Promise.resolve({ gymId }) })).rejects.toThrow(
      "NEXT_REDIRECT:/select-workspace"
    );
  });

  it("routes single inactive member workspace to /payments and excludes suspended workspaces in resolvePostLoginRedirect", async () => {
    const fakeSupabase = {
      from: vi.fn((table: string) => {
        if (table === "accounts" || table === "gym_users" || table === "members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockImplementation(function (this: unknown) {
              return this;
            }),
            then: (resolve: (val: unknown) => void) => resolve({ data: [], error: null }),
          };
        }
        return makeChain({ data: [], error: null });
      }),
      rpc: vi.fn().mockResolvedValue({
        data: [{ gym_id: gymId, gym_name: "Iron Temple", member_status: "inactive" }],
        error: null,
      }),
    };

    const res = await resolvePostLoginRedirect(fakeSupabase as never, { id: "u-inactive" });
    expect(res).toEqual({ path: `/portal/${gymId}/payments`, type: "member" });

    fakeSupabase.rpc.mockResolvedValueOnce({ data: [], error: null });
    const suspendedRes = await resolvePostLoginRedirect(fakeSupabase as never, { id: "u-suspended" });
    expect(suspendedRes).toEqual({ path: "/onboarding", type: "onboarding" });
  });
});
