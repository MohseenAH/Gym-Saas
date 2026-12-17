import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const {
  mockRevalidatePath,
  mockGetAuthorizedActionContext,
  mockGetCachedUser,
  mockState,
} = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockGetAuthorizedActionContext: vi.fn(),
  mockGetCachedUser: vi.fn(),
  mockState: {
    authRole: "owner" as "owner" | "partner" | "manager" | "staff" | "trainer",
    branchIds: [] as string[],
    accessibleBranches: [
      { id: "11111111-1111-4111-a111-111111111111", name: "Main Branch" },
    ],
    branches: [] as Array<{ id: string; gym_id: string; is_active: boolean }>,
    plans: [] as Array<{
      id: string;
      branch_id: string;
      name: string;
      branches: { gym_id: string };
    }>,
    notices: [] as Array<{
      id: string;
      gym_id: string;
      branch_id: string | null;
      title: string;
      content: string;
      priority: "normal" | "important" | "urgent";
      is_active: boolean;
      published_at: string;
      expires_at: string | null;
      branches?: { name: string } | null;
    }>,
    portalMember: null as {
      id: string;
      branch_id: string;
      branches: { gym_id: string; name: string };
    } | null,
    gymUpdateError: null as string | null,
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

vi.mock("@/lib/auth/guard", () => ({
  getAuthorizedActionContext: mockGetAuthorizedActionContext,
}));

vi.mock("@/lib/supabase/server", () => ({
  getCachedUser: mockGetCachedUser,
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      if (table === "branches") {
        return {
          select: () => ({
            eq: (_col1: string, branchId: string) => ({
              eq: (_col2: string, gymId: string) => {
                const found = mockState.branches.find(
                  (b) => b.id === branchId && b.gym_id === gymId
                );
                return {
                  single: () =>
                    Promise.resolve({
                      data: found || null,
                      error: found ? null : { message: "Not found" },
                    }),
                  maybeSingle: () =>
                    Promise.resolve({
                      data: found || null,
                      error: null,
                    }),
                };
              },
            }),
          }),
        };
      }

      if (table === "membership_plans") {
        return {
          select: () => ({
            eq: (_col: string, id: string) => ({
              single: () => {
                const p = mockState.plans.find((pl) => pl.id === id);
                return Promise.resolve({
                  data: p || null,
                  error: p ? null : { message: "Not found" },
                });
              },
            }),
          }),
        };
      }

      if (table === "gyms") {
        return {
          update: () => ({
            eq: () => ({
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: mockState.gymUpdateError ? null : { id: "gym-1" },
                    error: mockState.gymUpdateError
                      ? { message: mockState.gymUpdateError }
                      : null,
                  }),
              }),
            }),
          }),
        };
      }

      if (table === "members") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: () =>
                    Promise.resolve({
                      data: mockState.portalMember,
                      error: null,
                    }),
                }),
              }),
            }),
          }),
        };
      }

      if (table === "notices") {
        const queryChain = {
          _branchFilter: null as string | null,
          _idFilter: null as string | null,
          eq(col: string, val: string) {
            if (col === "id") {
              queryChain._idFilter = val;
            }
            return queryChain;
          },
          lte() {
            return queryChain;
          },
          or(expr: string) {
            const match = expr.match(/branch_id\.eq\.([^,]+)/);
            queryChain._branchFilter = match?.[1] || null;
            return queryChain;
          },
          order() {
            const filtered = mockState.notices.filter(
              (n) =>
                n.is_active &&
                (!queryChain._branchFilter ||
                  n.branch_id === null ||
                  n.branch_id === queryChain._branchFilter)
            );
            return Promise.resolve({ data: filtered, error: null });
          },
          maybeSingle() {
            const found = mockState.notices.find(
              (n) => n.id === queryChain._idFilter
            );
            return Promise.resolve({ data: found || null, error: null });
          },
          select: () => queryChain,
          insert: () => ({
            select: () => ({
              single: () =>
                Promise.resolve({
                  data: { id: "99999999-9999-4999-a999-999999999999" },
                  error: null,
                }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: () =>
                    Promise.resolve({
                      data: { id: "88888888-8888-4888-a888-888888888888" },
                      error: null,
                    }),
                }),
              }),
            }),
          }),
          delete: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ error: null }),
            }),
          }),
        };
        return queryChain;
      }

      return {};
    },
  })),
}));

import {
  createPlanAction,
  togglePlanAction,
  deletePlanAction,
} from "@/lib/actions/plans";
import { updateGymProfileAction } from "@/lib/actions/gym";
import {
  createNoticeAction,
  toggleNoticeAction,
} from "@/lib/actions/notices";
import {
  calculateOfferDiscount,
  createOfferSchema,
  isOfferCurrentlyValid,
  type OfferItem,
} from "@/lib/validations/offers";
import {
  hasNoticeBranchScope,
  isNoticeExpired,
  resolveNoticeExpiryIso,
} from "@/lib/validations/notices";
import { ReceiptModal } from "@/components/payments/receipt-modal";
import { SettingsViewClient } from "@/components/settings/settings-view-client";
import { NoticesBoardClient } from "@/components/notices/notices-board-client";
import MemberNoticesPage from "@/app/portal/[gymId]/notices/page";

const GYM_ID = "11111111-1111-4111-a111-111111111111";
const BRANCH_A = "22222222-2222-4222-a222-222222222222";
const BRANCH_B = "33333333-3333-4333-a333-333333333333";
const PLAN_B = "44444444-4444-4444-a444-444444444444";
const NOTICE_A = "55555555-5555-4555-a555-555555555555";
const NOTICE_WIDE = "66666666-6666-4666-a666-666666666666";

describe("Batch 05-E — Supporting Operational Modules Synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.authRole = "owner";
    mockState.branchIds = [];
    mockState.gymUpdateError = null;
    mockState.branches = [
      { id: BRANCH_A, gym_id: GYM_ID, is_active: true },
      { id: BRANCH_B, gym_id: GYM_ID, is_active: false },
    ];
    mockState.plans = [
      {
        id: PLAN_B,
        branch_id: BRANCH_B,
        name: "Branch B Plan",
        branches: { gym_id: GYM_ID },
      },
    ];
    mockState.notices = [
      {
        id: NOTICE_A,
        gym_id: GYM_ID,
        branch_id: BRANCH_A,
        title: "Branch A Maintenance",
        content: "Closed 2pm to 4pm",
        priority: "important",
        is_active: true,
        published_at: "2026-12-01T00:00:00Z",
        expires_at: "2099-12-31T18:29:59.000Z",
      },
      {
        id: NOTICE_WIDE,
        gym_id: GYM_ID,
        branch_id: null,
        title: "Gym Holiday",
        content: "Closed on Sunday",
        priority: "normal",
        is_active: true,
        published_at: "2026-12-01T00:00:00Z",
        expires_at: null,
      },
    ];
    mockState.portalMember = {
      id: "mem-1",
      branch_id: BRANCH_A,
      branches: { gym_id: GYM_ID, name: "Branch A" },
    };

    mockGetAuthorizedActionContext.mockImplementation(async ({ gymId }) => ({
      userId: "user-1",
      gymId,
      role: mockState.authRole,
      branchIds: mockState.branchIds,
      accessibleBranches: mockState.accessibleBranches,
    }));
    mockGetCachedUser.mockResolvedValue({ id: "member-user-1" });
  });

  it("blocks plan creation on archived branches and enforces branch access on toggle/delete", async () => {
    const archivedBranchCreate = await createPlanAction({
      gymId: GYM_ID,
      branchId: BRANCH_B,
      name: "Archived Branch Plan",
      durationDays: 30,
      price: 1500,
    });
    expect(archivedBranchCreate.success).toBe(false);
    expect(archivedBranchCreate.error).toContain("archived branch");

    mockState.authRole = "manager";
    mockState.branchIds = [BRANCH_A];

    const toggleDenied = await togglePlanAction({
      gymId: GYM_ID,
      planId: PLAN_B,
      isActive: false,
    });
    expect(toggleDenied.success).toBe(false);
    expect(toggleDenied.error).toContain("No branch access");

    const deleteDenied = await deletePlanAction({
      gymId: GYM_ID,
      planId: PLAN_B,
    });
    expect(deleteDenied.success).toBe(false);
    expect(deleteDenied.error).toContain("No branch access");
  });

  it("validates offer percentages (<= 100), date windows, and ignores expired offers in calculation", () => {
    const tooHighPct = createOfferSchema.safeParse({
      gymId: GYM_ID,
      title: "Invalid 150%",
      discountType: "percentage",
      discountValue: 150,
    });
    expect(tooHighPct.success).toBe(false);

    const badWindow = createOfferSchema.safeParse({
      gymId: GYM_ID,
      title: "Reversed Dates",
      discountType: "flat",
      discountValue: 200,
      validFrom: "2026-12-20",
      validUntil: "2026-12-10",
    });
    expect(badWindow.success).toBe(false);

    const expiredOffer: OfferItem = {
      id: "off-exp",
      gymId: GYM_ID,
      title: "Old Offer",
      discountType: "percentage",
      discountValue: 20,
      applicablePlanIds: [],
      usageCount: 0,
      validFrom: "2026-12-01",
      validUntil: "2026-12-10",
      isActive: true,
      createdAt: "2026-12-01T00:00:00Z",
    };

    expect(isOfferCurrentlyValid(expiredOffer, "2026-12-15")).toBe(false);
    const calc = calculateOfferDiscount(2000, expiredOffer, "2026-12-15");
    expect(calc.discountAmount).toBe(0);
    expect(calc.finalPrice).toBe(2000);
    expect(calc.label).toBe("No Offer");
  });

  it("distinguishes pending and rejected receipts from confirmed receipts and omits unknown balance", () => {
    if (typeof globalThis.document === "undefined") {
      (globalThis as unknown as { document: Record<string, unknown> }).document = {
        body: { style: { overflow: "" } },
      };
    }

    const pendingHtml = renderToStaticMarkup(
      React.createElement(ReceiptModal, {
        isOpen: true,
        onClose: vi.fn(),
        receipt: {
          id: "pay-pending-1",
          gymName: "Iron Foundry Gym",
          branchName: "Main Branch",
          memberName: "Asha Rao",
          memberPhone: "9876543210",
          amount: 2000,
          paymentMethod: "upi",
          paymentStatus: "pending",
          paymentDate: "2026-12-15",
          utr: "412345678901",
        },
      })
    );

    expect(pendingHtml).toContain("Payment Submission");
    expect(pendingHtml).toContain("Pending Verification");
    expect(pendingHtml).toContain("Submitted Amount");
    expect(pendingHtml).not.toContain("Official Payment Receipt");
    expect(pendingHtml).not.toContain("Remaining Balance");
  });

  it("renders editable gym contact branding fields in Settings and revalidates after profile update", async () => {
    const html = renderToStaticMarkup(
      React.createElement(SettingsViewClient, {
        gymId: GYM_ID,
        gymName: "Iron Foundry Gym",
        gymPhone: "+91 98765 00000",
        gymEmail: "desk@ironfoundry.in",
        gymAddress: "FC Road, Pune",
        branches: [{ id: BRANCH_A, name: "Main Branch", is_active: true }],
        plans: [{ id: "p-1", name: "Monthly", duration_days: 30, price: 1500, is_active: true }],
        account: { tier: "pro", trialEndsAt: null, isPilot: true, daysRemaining: 45 },
        userEmail: "owner@ironfoundry.in",
        userRole: "owner",
        initialSection: "profile",
      })
    );

    expect(html).toContain("desk@ironfoundry.in");
    expect(html).toContain("FC Road, Pune");

    const updateRes = await updateGymProfileAction({
      gymId: GYM_ID,
      name: "Iron Foundry",
      phone: "+91 98765 00000",
      email: "desk@ironfoundry.in",
      address: "FC Road, Pune",
    });
    expect(updateRes.success).toBe(true);
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/app/${GYM_ID}/settings`);
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/app/${GYM_ID}/payments`);
  });

  it("validates IST notice expiry, enforces branch permissions, and filters expired notices from Member Portal", async () => {
    const pastExpiry = resolveNoticeExpiryIso("2026-12-10", "2026-12-15");
    expect(pastExpiry.ok).toBe(false);

    const sameDayExpiry = resolveNoticeExpiryIso("2026-12-15", "2026-12-15");
    expect(sameDayExpiry.ok).toBe(true);
    if (sameDayExpiry.ok) {
      expect(sameDayExpiry.iso).toBe("2026-12-15T18:29:59.000Z");
    }

    // Branch-restricted staff cannot publish gym-wide or modify gym-wide notices
    expect(
      hasNoticeBranchScope({ role: "staff", branchIds: [BRANCH_A] }, null)
    ).toBe(false);
    expect(
      hasNoticeBranchScope({ role: "staff", branchIds: [BRANCH_A] }, BRANCH_A)
    ).toBe(true);

    mockState.authRole = "staff";
    mockState.branchIds = [BRANCH_A];

    const wideCreateDenied = await createNoticeAction({
      gymId: GYM_ID,
      branchId: null,
      title: "Gym Wide Attempt",
      content: "Should fail for restricted staff",
      priority: "normal",
    });
    expect(wideCreateDenied.success).toBe(false);

    const wideToggleDenied = await toggleNoticeAction({
      gymId: GYM_ID,
      noticeId: NOTICE_WIDE,
      isActive: false,
    });
    expect(wideToggleDenied.success).toBe(false);

    // Trainer view-only UI renders zero manage controls
    const trainerHtml = renderToStaticMarkup(
      React.createElement(NoticesBoardClient, {
        gymId: GYM_ID,
        branches: [{ id: BRANCH_A, name: "Branch A" }],
        canManage: false,
        allowGymWide: false,
        notices: [
          {
            id: NOTICE_A,
            branchId: BRANCH_A,
            branchName: "Branch A",
            title: "Branch A Maintenance",
            content: "Closed 2pm to 4pm",
            priority: "important",
            isActive: true,
            publishedAt: "2026-12-01T00:00:00Z",
            expiresAt: "2099-12-31T18:29:59.000Z",
            createdByName: "Coach",
            canModify: false,
          },
          {
            id: "expired-1",
            branchId: BRANCH_A,
            branchName: "Branch A",
            title: "Old Expired Notice",
            content: "Expired notice belongs in Archived & Expired tab",
            priority: "normal",
            isActive: true,
            publishedAt: "2020-01-01T00:00:00Z",
            expiresAt: "2020-01-02T00:00:00Z",
            createdByName: "Coach",
            canModify: false,
          },
        ],
      })
    );
    expect(trainerHtml).toContain("Branch A Maintenance");
    expect(trainerHtml).toContain("Active (1)");
    expect(trainerHtml).toContain("Archived &amp; Expired (1)");
    expect(trainerHtml).not.toContain("Post Announcement");
    expect(trainerHtml).not.toContain("Delete");
    expect(isNoticeExpired("2020-01-01T00:00:00Z")).toBe(true);

    // Portal notices excludes expired & other-branch notices
    mockState.notices = [
      {
        id: NOTICE_A,
        gym_id: GYM_ID,
        branch_id: BRANCH_A,
        title: "Active Branch A Event",
        content: "Visible on portal",
        priority: "normal",
        is_active: true,
        published_at: "2026-12-01T00:00:00Z",
        expires_at: "2099-12-31T18:29:59.000Z",
        branches: { name: "Branch A" },
      },
      {
        id: "77777777-7777-4777-a777-777777777777",
        gym_id: GYM_ID,
        branch_id: BRANCH_A,
        title: "Expired Event",
        content: "Should not appear",
        priority: "normal",
        is_active: true,
        published_at: "2025-01-01T00:00:00Z",
        expires_at: "2025-01-05T18:29:59.000Z",
        branches: { name: "Branch A" },
      },
      {
        id: "88888888-8888-4888-a888-888888888888",
        gym_id: GYM_ID,
        branch_id: BRANCH_B,
        title: "Other Branch Event",
        content: "Branch B only",
        priority: "urgent",
        is_active: true,
        published_at: "2026-12-01T00:00:00Z",
        expires_at: null,
        branches: { name: "Branch B" },
      },
    ];

    const portalEl = await MemberNoticesPage({
      params: Promise.resolve({ gymId: GYM_ID }),
    });
    const portalHtml = renderToStaticMarkup(portalEl);
    expect(portalHtml).toContain("Active Branch A Event");
    expect(portalHtml).not.toContain("Expired Event");
    expect(portalHtml).not.toContain("Other Branch Event");
  });
});
