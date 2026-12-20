import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FollowUpsClient } from "@/components/follow-ups/follow-ups-client";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/actions/payments", () => ({
  recordPaymentAction: vi.fn(),
}));

vi.mock("@/lib/actions/members", () => ({
  renewMembershipAction: vi.fn(),
}));

describe("Module 5 — Follow-ups & Dues V2 UI", () => {
  it("does not infer an empty dues queue from missing payment data", () => {
    const html = renderToStaticMarkup(createElement(FollowUpsClient, {
      gymId: "gym-1", gymName: "Gym", todayStr: "2026-12-24",
      branches: [{ id: "b-1", name: "Main" }], plans: [], members: [], allMembersForPayment: [],
      canManageMembers: true, canRecordPayments: true, balancesUnavailable: true,
    }));
    expect(html).toContain("Payment follow-ups are unavailable");
    expect(html).not.toMatch(/Pending dues|No follow-ups required|₹0/);
  });

  it("renders 3 tabs, compact KPI filters, expandable cards without internal member code, and honest browser-local messaging", () => {
    const html = renderToStaticMarkup(
      createElement(FollowUpsClient, {
        gymId: "gym-1",
        gymName: "Iron Foundry Gym",
        todayStr: "2026-12-24",
        branches: [{ id: "b-1", name: "Main Branch" }],
        plans: [
          {
            id: "p-1",
            name: "Quarterly Plan",
            price: 4500,
            durationDays: 90,
          },
        ],
        allMembersForPayment: [
          {
            id: "mem-1",
            fullName: "Neha Kulkarni",
            phone: "9876501122",
            branchId: "b-1",
          },
        ],
        members: [
          {
            id: "mem-1",
            memberId: "mem-1",
            membershipId: "ms-1",
            code: "#MEM1122",
            fullName: "Neha Kulkarni",
            phone: "9876501122",
            branchId: "b-1",
            branchName: "Main Branch",
            planId: "p-1",
            planName: "Quarterly Plan",
            planPrice: 4500,
            totalPaid: 3000,
            dueAmount: 1500,
            endDate: "2026-12-26",
            formattedEndDate: "26 Dec",
            startDate: "2026-09-26",
            formattedStartDate: "26 Sep",
            daysDiff: 2,
            daysOverdue: 0,
            isExpiring: true,
            isPending: true,
            isOverdue: false,
            isTrialEnding: false,
            isTrial: false,
            membershipStatus: "active",
          },
        ],
        canRecordPayments: true,
        canManageMembers: true,
      })
    );

    expect(html).toContain("Follow-ups &amp; Dues");
    expect(html).toContain("Follow-ups");
    expect(html).toContain("Activity logs");
    expect(html).toContain("Scripts");
    expect(html).toContain("Expiring soon");
    expect(html).toContain("Pending dues");
    expect(html).toContain("1,500");
    expect(html).toContain("Neha Kulkarni");
    expect(html).toContain("Expires in 2d");
    expect(html).toContain("No outcome logged on this browser");

    // Conditional Trial Ending KPI hidden when count is 0
    expect(html).not.toContain("Trial ending");

    // No internal member code badge leaked
    expect(html).not.toContain("#MEM1122");
  });

  it("renders readable sample-message previews on Script cards instead of unresolved template variables while retaining edit functionality", () => {
    const html = renderToStaticMarkup(
      createElement(FollowUpsClient, {
        gymId: "gym-1",
        gymName: "Iron Foundry Gym",
        todayStr: "2026-12-24",
        branches: [{ id: "b-1", name: "Main Branch" }],
        plans: [
          {
            id: "p-1",
            name: "Quarterly Plan",
            price: 4500,
            durationDays: 90,
          },
        ],
        allMembersForPayment: [],
        members: [],
        canRecordPayments: true,
        canManageMembers: true,
        initialSection: "scripts",
      })
    );

    expect(html).toContain("Message scripts");
    expect(html).toContain("Sample preview");
    expect(html).toContain("Aarav Sharma");
    expect(html).toContain("Quarterly Plan");
    expect(html).toContain("Iron Foundry Gym");
    expect(html).toContain("1,500");

    // Raw template variables must not be displayed unrendered on script cards
    expect(html).not.toContain("{memberName}");
    expect(html).not.toContain("{planName}");
    expect(html).not.toContain("{dueAmount}");
    expect(html).not.toContain("{statusInfo}");
    expect(html).not.toContain("{gymName}");
  });
});
