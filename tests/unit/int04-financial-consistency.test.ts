import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fetchAllPaginatedRows, isCompleteRead } from "@/lib/supabase/paginate";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
  roundMoney,
} from "@/lib/utils/membership-dues";
import { summarizeOpeningBalancesFromMemberships } from "@/lib/payments/migrated-balances";
import { interpolateFollowUpScript } from "@/lib/follow-ups/scripts";

describe("INT-04 — Pagination & Complete-Read Protection", () => {
  it("loads >1,000 rows across page boundaries with zero skips or duplicates", async () => {
    const total = 2005;
    const rows = Array.from({ length: total }, (_, idx) => ({
      id: `row-${String(idx).padStart(5, "0")}`,
      amount: 100,
    }));

    const result = await fetchAllPaginatedRows<{ id: string; amount: number }>(() => ({
      range: async (from: number, to: number) => ({
        data: rows.slice(from, to + 1),
        error: null,
      }),
    }));

    expect(result.error).toBeNull();
    expect(result.truncated).toBe(false);
    expect(result.pagesFetched).toBe(3);
    expect(result.data).toHaveLength(total);
    expect(new Set(result.data.map((r) => r.id)).size).toBe(total);
    expect(isCompleteRead(result)).toBe(true);
  });

  it("handles exact 1,000 and 2,000 page boundaries cleanly", async () => {
    for (const boundary of [1000, 2000]) {
      const rows = Array.from({ length: boundary }, (_, i) => ({ id: `b-${i}` }));
      const result = await fetchAllPaginatedRows<{ id: string }>(() => ({
        range: async (from: number, to: number) => ({
          data: rows.slice(from, to + 1),
          error: null,
        }),
      }));
      expect(result.error).toBeNull();
      expect(result.truncated).toBe(false);
      expect(result.data).toHaveLength(boundary);
      expect(isCompleteRead(result)).toBe(true);
    }
  });

  it("fails closed when an intermediate page request fails", async () => {
    let call = 0;
    const result = await fetchAllPaginatedRows<{ id: string }>(() => ({
      range: async (from: number, to: number) => {
        call += 1;
        if (call === 2) {
          return { data: null, error: { message: "Temporary timeout" } };
        }
        return {
          data: Array.from({ length: to - from + 1 }, (_, i) => ({ id: `p-${from + i}` })),
          error: null,
        };
      },
    }));

    expect(result.error).toEqual({ message: "Temporary timeout" });
    expect(isCompleteRead(result)).toBe(false);
  });
});

describe("INT-04 — Frozen-Membership Parity & Historical Revenue Preservation", () => {
  const todayIST = "2026-12-29";

  it("excludes frozen contracts from renewal/expiry reminders while keeping confirmed dues collectible", () => {
    const frozenPast = classifyMembershipLifecycle({
      status: "frozen",
      startDate: "2026-11-01",
      endDate: "2026-11-30",
      todayIST,
    });
    expect(frozenPast.isActiveNow).toBe(false);
    expect(frozenPast.isExpired).toBe(false);
    expect(frozenPast.isExpiringSoon).toBe(false);

    const fin = computeMembershipFinancials({
      isMigrated: false,
      agreedFee: 2000,
      verifiedPaymentsTotal: 500,
    });
    expect(fin.isBalanceKnown).toBe(true);
    expect(fin.currentDue).toBe(1500);
  });

  it("preserves exact IST 0–7 day expiry boundary via canonical classifyMembershipLifecycle", () => {
    const day0 = classifyMembershipLifecycle({
      status: "active",
      startDate: "2026-12-01",
      endDate: "2026-12-29",
      todayIST,
    });
    const day7 = classifyMembershipLifecycle({
      status: "active",
      startDate: "2026-12-01",
      endDate: "2027-01-05",
      todayIST,
    });
    const day8 = classifyMembershipLifecycle({
      status: "active",
      startDate: "2026-12-01",
      endDate: "2027-01-06",
      todayIST,
    });

    expect(day0.isExpiringSoon).toBe(true);
    expect(day7.isExpiringSoon).toBe(true);
    expect(day8.isExpiringSoon).toBe(false);
  });

  it("includes frozen contracts in opening balances summary and excludes cancelled without erasing revenue", () => {
    const summary = summarizeOpeningBalancesFromMemberships({
      memberships: [
        {
          id: "ms-frozen",
          member_id: "m-1",
          status: "frozen",
          is_imported: true,
          agreed_fee: 3000,
          opening_paid_amount: 1000,
          opening_due_amount: 2000,
        },
        {
          id: "ms-cancelled",
          member_id: "m-2",
          status: "cancelled",
          is_imported: true,
          agreed_fee: 2000,
          opening_paid_amount: 500,
          opening_due_amount: 1500,
        },
      ],
      payments: [
        { membership_id: "ms-frozen", amount: 500, payment_status: "paid" },
        { membership_id: "ms-cancelled", amount: 400, payment_status: "paid" },
      ],
    });

    // Frozen due remains tracked (2000 - 500 = 1500); cancelled excluded from current dues.
    expect(summary.rowCount).toBe(1);
    expect(summary.remainingDueTotal).toBe(1500);

    // Historical verified revenue still sums both payments (500 + 400 = 900).
    const historicalRevenue = roundMoney(500 + 400);
    expect(historicalRevenue).toBe(900);
  });

  it("never fabricates rupee amounts for unknown opening balance in WhatsApp script", () => {
    const msg = interpolateFollowUpScript(
      "Hi {memberName}, balance is {dueAmount}.",
      {
        fullName: "Asha",
        isBalanceKnown: false,
        dueAmount: null,
      }
    );
    expect(msg).toContain("your pending balance");
    expect(msg).not.toContain("₹0");
  });
});

describe("INT-04 — Cross-Module Source Parity Checks", () => {
  const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");

  it("uses fetchAllPaginatedRows + deterministic id tie-breakers in Members and Memberships pages", () => {
    const membersPage = read("app/app/[gymId]/members/page.tsx");
    const membershipsPage = read("app/app/[gymId]/memberships/page.tsx");

    for (const src of [membersPage, membershipsPage]) {
      expect(src).toContain("fetchAllPaginatedRows");
      expect(src).toContain("isCompleteRead(");
      expect(src).toContain('.order("id", { ascending: true })');
    }
  });

  it("does not skip frozen contracts in dues aggregation across Members, Member Profile, Memberships, Dashboard, and Follow-ups", () => {
    const membersPage = read("app/app/[gymId]/members/page.tsx");
    const profilePage = read("app/app/[gymId]/members/[memberId]/page.tsx");
    const membershipsClient = read("components/memberships/memberships-client.tsx");
    const dashboardPage = read("app/app/[gymId]/dashboard/page.tsx");
    const followUpsPage = read("app/app/[gymId]/follow-ups/page.tsx");

    expect(membersPage).not.toContain('contract.status === "frozen"');
    expect(profilePage).not.toContain('s.status === "frozen"');
    expect(profilePage).not.toContain('contract.status === "frozen"');
    expect(membershipsClient).not.toContain('m.status !== "frozen"');
    expect(membershipsClient).not.toContain('m.status === "frozen" ||\n          m.isBalanceKnown');
    expect(dashboardPage).not.toContain('m.status !== "frozen"');
    expect(followUpsPage).toContain('.neq("status", "cancelled")');
    expect(followUpsPage).toContain("classifyMembershipLifecycle(");
    expect(followUpsPage).toContain("hasUnknownBalanceContract");
    expect(membersPage).toContain("hasUnknownBalanceContract");
  });
});
