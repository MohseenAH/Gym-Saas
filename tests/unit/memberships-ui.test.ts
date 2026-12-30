import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// Ensure createPortal renders inline during SSR unit tests
vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

import { CreatePlanModal } from "@/components/memberships/create-plan-modal";
import { EditPlanModal } from "@/components/memberships/edit-plan-modal";
import {
  computePlanFormDirty,
  resolveInitialDurationChoice,
  shouldShowPlanBranchSelector,
} from "@/components/memberships/plan-form-modal";
import { CreateOfferModal } from "@/components/memberships/create-offer-modal";
import { EditOfferModal } from "@/components/memberships/edit-offer-modal";
import {
  AssignMembershipModal,
  buildMemberAssignmentEligibilityMap,
  getMemberAssignmentEligibility,
} from "@/components/memberships/assign-membership-modal";
import { stepCurrencyValue } from "@/components/ui/form-field";
import { RenewMembershipModal } from "@/components/members/renew-membership-modal";
import { ManageMembershipModal } from "@/components/memberships/manage-membership-modal";
import { MembershipsClient } from "@/components/memberships/memberships-client";
import { PlansManagerClient } from "@/components/memberships/plans-manager-client";
import { getTodayIST, calculateMembershipEndDate, getISTDateString } from "@/lib/utils";
import fs from "node:fs";
import path from "node:path";

// Provide minimal document stub so ResponsiveMemberDialog renders in node Vitest
beforeEach(() => {
  if (typeof globalThis.document === "undefined") {
    (globalThis as unknown as { document: Record<string, unknown> }).document = {
      body: { style: { overflow: "" } },
    };
  }
});

const SAMPLE_BRANCHES = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Main Branch" },
  { id: "22222222-2222-4222-8222-222222222222", name: "West Branch" },
];

const SAMPLE_PLANS = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    name: "Monthly Standard",
    price: 1500,
    durationDays: 30,
    branchId: "11111111-1111-4111-8111-111111111111",
    isActive: true,
  },
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    name: "Annual Gold",
    price: 12000,
    durationDays: 365,
    branchId: "11111111-1111-4111-8111-111111111111",
    isActive: true,
  },
];

describe("Batch 02 — Memberships UI Components", () => {
  it("02-A CreatePlanModal renders responsive shell, presets, custom duration, and required fields", () => {
    const html = renderToString(
      React.createElement(CreatePlanModal, {
        gymId: "gym-1",
        branches: SAMPLE_BRANCHES,
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Create plan");
    expect(html).toContain("15 days");
    expect(html).toContain("30 days");
    expect(html).toContain("90 days");
    expect(html).toContain("180 days");
    expect(html).toContain("365 days");
    expect(html).toContain("Custom duration…");
    expect(html).toContain("safe-area-inset-bottom"); // sticky safe-area footer
    expect(html).toContain("Plan active");
  });

  it("02-A EditPlanModal populates existing plan values and shows custom duration when non-preset", () => {
    const html = renderToString(
      React.createElement(EditPlanModal, {
        gymId: "gym-1",
        branches: SAMPLE_BRANCHES,
        plan: {
          id: "plan-custom",
          branchId: SAMPLE_BRANCHES[0].id,
          name: "45-Day Bootcamp",
          description: "Intensive conditioning",
          durationDays: 45,
          price: 2500,
          isActive: true,
          usageCount: 3,
        },
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Edit plan");
    expect(html).toContain("45-Day Bootcamp");
    expect(html).toContain("2500");
    expect(html).toContain("45");
    expect(html).toContain("Intensive conditioning");
    expect(html).toContain("Save changes");
    expect(html).toContain("Custom duration (days)");
  });

  it("UI-04 PlanFormModal preserves edit-mode branch scope and tracks custom duration dirty state accurately", () => {
    // Single-branch create hides selector; edit with different/missing scope shows selector to prevent silent conversion
    expect(
      shouldShowPlanBranchSelector({
        mode: "create",
        branches: [SAMPLE_BRANCHES[0]],
      })
    ).toBe(false);
    expect(
      shouldShowPlanBranchSelector({
        mode: "edit",
        branches: [SAMPLE_BRANCHES[0]],
        editPlanBranchId: SAMPLE_BRANCHES[0].id,
      })
    ).toBe(false);
    expect(
      shouldShowPlanBranchSelector({
        mode: "edit",
        branches: [SAMPLE_BRANCHES[0]],
        editPlanBranchId: SAMPLE_BRANCHES[1].id,
      })
    ).toBe(true);
    expect(
      shouldShowPlanBranchSelector({
        mode: "edit",
        branches: [SAMPLE_BRANCHES[0]],
        editPlanBranchId: "",
      })
    ).toBe(true);

    // Non-preset duration initializes to custom and unchanged form is NOT dirty
    expect(resolveInitialDurationChoice(45)).toBe("custom");
    expect(resolveInitialDurationChoice(30)).toBe("30");
    const base = {
      name: "45-Day Bootcamp",
      branchId: SAMPLE_BRANCHES[0].id,
      durationDays: 45,
      price: "2500",
      description: "",
      isActive: true,
    };
    expect(
      computePlanFormDirty({
        mode: "edit",
        initial: base,
        current: { ...base, effectiveDays: 45 },
      })
    ).toBe(false);
    expect(
      computePlanFormDirty({
        mode: "edit",
        initial: base,
        current: { ...base, effectiveDays: 30 },
      })
    ).toBe(true);
    expect(
      computePlanFormDirty({
        mode: "edit",
        initial: base,
        current: { ...base, effectiveDays: 60 },
      })
    ).toBe(true);

    // Single-branch create omits Target branch selector and pairs Price + Duration side-by-side
    const singleBranchHtml = renderToString(
      React.createElement(CreatePlanModal, {
        gymId: "gym-1",
        branches: [SAMPLE_BRANCHES[0]],
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");
    expect(singleBranchHtml).not.toContain("Target branch");
    expect(singleBranchHtml).toContain("Plan duration");
    expect(singleBranchHtml).toContain("Increase amount by ₹100");
  });

  it("02-C CreateOfferModal and EditOfferModal share form, retain fields, and support progressive disclosure", () => {
    const createHtml = renderToString(
      React.createElement(CreateOfferModal, {
        gymId: "gym-1",
        availablePlans: SAMPLE_PLANS,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(createHtml).toContain("Create Offer");
    expect(createHtml).toContain("Percentage (%)");
    expect(createHtml).toContain("Fixed (₹)");
    expect(createHtml).toContain("Apply to All Membership Plans");
    expect(createHtml).toContain("Valid until");
    expect(createHtml).toContain("Optional &amp; Advanced Settings");

    const editHtml = renderToString(
      React.createElement(EditOfferModal, {
        gymId: "gym-1",
        offer: {
          id: "offer-1",
          gymId: "gym-1",
          title: "New Year Special",
          discountType: "percentage",
          discountValue: 20,
          maxDiscountAmount: 500,
          applicablePlanIds: [],
          targetAudience: "renewals",
          usageCount: 4,
          usageLimit: 50,
          validUntil: "2026-12-31",
          isActive: true,
          createdAt: "2026-01-01T00:00:00Z",
        },
        availablePlans: SAMPLE_PLANS,
        isOpen: true,
        onClose: vi.fn(),
        onUpdate: vi.fn(),
        onToggleStatus: vi.fn(),
        onDelete: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(editHtml).toContain("Edit Offer");
    expect(editHtml).toContain("New Year Special");
    expect(editHtml).toContain("Delete Offer");
    expect(editHtml).toContain("Deactivate");
    expect(editHtml).toContain("Maximum discount cap");
    expect(editHtml).toContain("Target audience");
    expect(editHtml).toContain("Usage limit");
  });

  it("02-B AssignMembershipModal displays auto-calculated read-only expiry, payment summary, and no duration selector", () => {
    const html = renderToString(
      React.createElement(AssignMembershipModal, {
        gymId: "gym-1",
        members: [
          {
            id: "mem-1",
            fullName: "Aarav Rajput",
            phone: "9876543210",
            branchId: SAMPLE_BRANCHES[0].id,
            branchName: "Main Branch",
          },
        ],
        plans: SAMPLE_PLANS,
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Assign Membership");
    expect(html).toContain("Aarav Rajput");
    expect(html).toContain("Auto-calculated");
    expect(html).toContain("Payment Summary");
    expect(html).toContain("Full Payment");
    expect(html).toContain("Partial");
    expect(html).toContain("Pay Later");
    expect(html).not.toContain("Custom duration");
  });

  it("UI-02B AssignMembershipModal enforces lifecycle-safe member eligibility, preselected safety, strict partial cap, and 2025-01-01 start date floor", () => {
    const eligibility = buildMemberAssignmentEligibilityMap([
      { memberId: "m-active", status: "active" },
      { memberId: "m-expiring", status: "active", isExpiringSoon: true },
      { memberId: "m-upcoming", status: "active", isUpcoming: true },
      { memberId: "m-frozen", status: "frozen" },
      { memberId: "m-expired", status: "expired" },
      { memberId: "m-cancelled", status: "cancelled" },
    ]);

    expect(getMemberAssignmentEligibility("m-unassigned", eligibility).eligible).toBe(true);
    expect(getMemberAssignmentEligibility("m-cancelled", eligibility).eligible).toBe(true);
    expect(getMemberAssignmentEligibility("m-active", eligibility).eligible).toBe(false);
    expect(getMemberAssignmentEligibility("m-expiring", eligibility).eligible).toBe(false);
    expect(getMemberAssignmentEligibility("m-upcoming", eligibility).eligible).toBe(false);
    expect(getMemberAssignmentEligibility("m-frozen", eligibility).eligible).toBe(false);
    expect(getMemberAssignmentEligibility("m-expired", eligibility).eligible).toBe(false);

    // Zero eligible members shows distinct empty state
    const emptyEligibleHtml = renderToString(
      React.createElement(AssignMembershipModal, {
        gymId: "gym-1",
        members: [
          {
            id: "m-active",
            fullName: "Active Member",
            phone: "9999999999",
            branchId: SAMPLE_BRANCHES[0].id,
          },
        ],
        eligibilityByMemberId: eligibility,
        plans: SAMPLE_PLANS,
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");
    expect(emptyEligibleHtml).toContain("No eligible members available for assignment.");

    // Ineligible preselectedMemberId blocks assignment and explains why
    const blockedPreselectHtml = renderToString(
      React.createElement(AssignMembershipModal, {
        gymId: "gym-1",
        members: [
          {
            id: "m-expired",
            fullName: "Expired Member",
            phone: "8888888888",
            branchId: SAMPLE_BRANCHES[0].id,
          },
        ],
        initialMemberId: "m-expired",
        eligibilityByMemberId: eligibility,
        plans: SAMPLE_PLANS,
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");
    expect(blockedPreselectHtml).toContain("Renew Membership instead");

    // Operational start date floor (2025-01-01) rendered on Start date input
    const eligibleHtml = renderToString(
      React.createElement(AssignMembershipModal, {
        gymId: "gym-1",
        members: [
          {
            id: "m-cancelled",
            fullName: "Cancelled History Member",
            phone: "7777777777",
            branchId: SAMPLE_BRANCHES[0].id,
          },
        ],
        eligibilityByMemberId: eligibility,
        plans: SAMPLE_PLANS,
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");
    expect(eligibleHtml).toContain('min="2025-01-01"');

    // Strict partial cap: ₹900 against ₹1,000 plan never steps to ₹1,000
    expect(
      stepCurrencyValue({
        currentValue: "900",
        direction: 1,
        minAmount: 0,
        maxAmount: (Math.round(1000 * 100) - 1) / 100,
      })
    ).toBe("999.99");
  });

  it("02-B RenewMembershipModal stacks active contract start date as read-only and keeps expired start date editable", () => {
    const today = getTodayIST();
    const tomorrowDate = new Date(today + "T00:00:00+05:30");
    tomorrowDate.setDate(tomorrowDate.getDate() + 5);
    const activeEnd = getISTDateString(tomorrowDate);

    const expectedStackedStartDate = new Date(activeEnd + "T00:00:00+05:30");
    expectedStackedStartDate.setDate(expectedStackedStartDate.getDate() + 1);
    const stackedStartStr = getISTDateString(expectedStackedStartDate);
    const expectedStackedEnd = calculateMembershipEndDate(stackedStartStr, 30);

    const activeHtml = renderToString(
      React.createElement(RenewMembershipModal, {
        gymId: "gym-1",
        branchId: SAMPLE_BRANCHES[0].id,
        memberId: "mem-1",
        memberName: "Rahul Deshmukh",
        currentPlanId: SAMPLE_PLANS[0].id,
        currentMembership: {
          planName: "Monthly Standard",
          startDate: today,
          endDate: activeEnd,
          status: "active",
          daysRemaining: 5,
        },
        plans: SAMPLE_PLANS,
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(activeHtml).toContain("Renew Membership");
    expect(activeHtml).toContain("Auto-stacked");
    expect(activeHtml).toContain("Auto-calculated");
    expect(activeHtml).not.toContain('id="renew-start-date"'); // read-only when stacking
    expect(expectedStackedEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const expiredHtml = renderToString(
      React.createElement(RenewMembershipModal, {
        gymId: "gym-1",
        branchId: SAMPLE_BRANCHES[0].id,
        memberId: "mem-1",
        memberName: "Rahul Deshmukh",
        currentPlanId: SAMPLE_PLANS[0].id,
        currentMembership: {
          planName: "Monthly Standard",
          startDate: "2025-01-01",
          endDate: "2025-01-30",
          status: "expired",
          daysRemaining: -10,
        },
        plans: SAMPLE_PLANS,
        isOpen: true,
        onClose: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(expiredHtml).toContain('id="renew-start-date"'); // editable when expired
    expect(expiredHtml).not.toContain("Auto-stacked");
  });

  it("02-B ManageMembershipModal preserves 2 tabs, pending dues link, and routes renewal via onOpenRenewModal", () => {
    const html = renderToString(
      React.createElement(ManageMembershipModal, {
        gymId: "gym-1",
        membership: {
          id: "ms-1",
          memberId: "mem-1",
          memberName: "Rohan Patil",
          memberPhone: "9876543210",
          branchId: SAMPLE_BRANCHES[0].id,
          branchName: "Main Branch",
          planId: SAMPLE_PLANS[0].id,
          planName: "Monthly Standard",
          planPrice: 1500,
          durationDays: 30,
          startDate: getTodayIST(),
          endDate: getTodayIST(),
          status: "active",
          daysRemaining: 2,
          isExpiringSoon: true,
          totalPaid: 1000,
          totalDue: 500,
        },
        plans: SAMPLE_PLANS,
        isOpen: true,
        onClose: vi.fn(),
        onOpenRenewModal: vi.fn(),
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Manage Membership");
    expect(html).toContain("Validity &amp; Freeze");
    expect(html).toContain("Upgrade / Change Plan");
    expect(html).toContain("Pending Balance: ₹500");
    expect(html).toContain("Go to Follow-Ups &amp; Dues");
    expect(html).toContain("Proceed to Renew Plan");

    // Verify memberships-client.tsx wires onOpenRenewModal to RenewMembershipModal
    const clientSource = fs.readFileSync(
      path.join(process.cwd(), "components/memberships/memberships-client.tsx"),
      "utf8"
    );
    expect(clientSource).toContain("onOpenRenewModal");
    expect(clientSource).toContain("<RenewMembershipModal");
  });
});

describe("Module 2 — Memberships Option B V2 UI", () => {
  it("renders Option B Overview with Plan distribution, Active offers without seeded fake offers, and shared ExpandableMemberCard", () => {
    const html = renderToString(
      React.createElement(MembershipsClient, {
        gymId: "gym-1",
        memberships: [
          {
            id: "ms-1",
            memberId: "mem-1",
            memberName: "Priya Deshmukh",
            memberPhone: "9876501234",
            branchId: SAMPLE_BRANCHES[0].id,
            branchName: "Main Branch",
            planId: SAMPLE_PLANS[0].id,
            planName: "Monthly Standard",
            planPrice: 1500,
            durationDays: 30,
            startDate: "2026-12-01",
            endDate: "2026-12-30",
            status: "active",
            daysRemaining: 6,
            isExpiringSoon: true,
            totalPaid: 1000,
            totalDue: 500,
            memberCode: "#1234",
          },
        ],
        unassignedMembers: [],
        plans: SAMPLE_PLANS,
        detailedPlans: [
          {
            ...SAMPLE_PLANS[0],
            branchName: "Main Branch",
            usageCount: 1,
            activeSubscribersCount: 1,
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
        branches: SAMPLE_BRANCHES,
        canManagePlans: true,
        canManageMembers: true,
      })
    );

    expect(html).toContain("Overview");
    expect(html).toContain("Plans &amp; Offers");
    expect(html).toContain("Plan distribution");
    expect(html).toContain("Active offers");
    expect(html).toContain("No active offers right now.");
    expect(html).toContain("Current plans");
    expect(html).toContain("Priya Deshmukh");
    expect(html).toContain("View profile");

    // Conditional Trial and Unassigned KPIs hidden when counts are 0
    expect(html).not.toContain(">Trial<");
    expect(html).not.toContain(">Unassigned<");

    // No internal member code badge leaked & no seeded fictional offers
    expect(html).not.toContain("#1234");
    expect(html).not.toContain("New Year Special");
    expect(html).not.toContain("Referral Discount");
  });

  it("renders Plans & Offers management table headings, consistent alignment slots across Delete/non-Delete rows, and no seeded fake offers", () => {
    const html = renderToString(
      React.createElement(PlansManagerClient, {
        gymId: "gym-1",
        plans: [
          {
            ...SAMPLE_PLANS[0],
            branchName: "Main Branch",
            usageCount: 0,
            activeSubscribersCount: 0,
            createdAt: "2026-01-01T00:00:00Z",
          },
          {
            ...SAMPLE_PLANS[1],
            branchName: "Main Branch",
            usageCount: 4,
            activeSubscribersCount: 4,
            createdAt: "2026-01-02T00:00:00Z",
          },
        ],
        branches: SAMPLE_BRANCHES,
        canManagePlans: true,
      })
    );

    expect(html).toContain("Membership plans");
    expect(html).toContain("Create plan");
    expect(html).toContain(">Plan<");
    expect(html).toContain(">Price<");
    expect(html).toContain(">Subscribers<");
    expect(html).toContain(">Status<");
    expect(html).toContain(">Actions<");
    expect(html).toContain("Monthly Standard");
    expect(html).toContain("Annual Gold");
    expect(html).toContain("Archive");
    expect(html).not.toContain(">Delete<");
    expect(html).toContain("md:grid-cols-3");
    expect(html).toContain("Offers &amp; promotions");
    expect(html).toContain("No offers yet");
    expect(html).not.toContain("New Year Special");
  });

  it("hides Actions column and management buttons when canManagePlans is false", () => {
    const html = renderToString(
      React.createElement(PlansManagerClient, {
        gymId: "gym-1",
        plans: [
          {
            ...SAMPLE_PLANS[0],
            branchName: "Main Branch",
            usageCount: 0,
            activeSubscribersCount: 0,
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
        branches: SAMPLE_BRANCHES,
        canManagePlans: false,
      })
    );

    expect(html).not.toContain("Create plan");
    expect(html).not.toContain(">Actions<");
    expect(html).not.toContain(">Archive<");
  });
});
