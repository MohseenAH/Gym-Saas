import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { Users, CheckCircle2 } from "lucide-react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...rest }, children),
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import {
  ExpandableMemberCard,
  MemberCardGrid,
  getInitials,
  formatWhatsAppHref,
} from "@/components/ui/expandable-member-card";
import {
  MembersTableClient,
  type MemberListItem,
} from "@/components/members/members-table-client";

beforeEach(() => {
  if (typeof globalThis.document === "undefined") {
    (globalThis as unknown as { document: Record<string, unknown> }).document = {
      body: { style: { overflow: "" } },
    };
  }
});

const SINGLE_BRANCH = [{ id: "branch-main", name: "Main Branch" }];
const MULTI_BRANCHES = [
  { id: "branch-main", name: "Main Branch" },
  { id: "branch-east", name: "East Branch" },
];

function stripComments(html: string): string {
  return html.replace(/<!-- -->/g, "");
}

describe("Compact KpiCard & KpiGrid", () => {
  it("renders interactive button with aria-pressed and non-interactive div without aria-pressed", () => {
    const html = stripComments(
      renderToString(
        React.createElement(
          KpiGrid,
          { ariaLabel: "Summary" },
          React.createElement(KpiCard, {
            solid: true,
            label: "Active",
            value: 42,
            variant: "green",
            icon: React.createElement(CheckCircle2),
            active: true,
            onClick: vi.fn(),
          }),
          React.createElement(KpiCard, {
            solid: true,
            density: "inline",
            label: "Total members",
            value: 50,
            variant: "slate",
            icon: React.createElement(Users),
            subtext: "Across gym",
          })
        )
      )
    );

    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Active");
    expect(html).toContain("42");
    expect(html).toContain("Total members");
    expect(html).toContain("Across gym");
    expect(html).toContain("min-h-[71px]");
    expect(html).toContain("min-h-[57px]");
    expect(html).toContain("border-primary");
  });

  it("prevents character-by-character label breaks and hides trend badges on mobile for responsive KPI cards", () => {
    const html = stripComments(
      renderToString(
        React.createElement(
          KpiGrid,
          { columns: "4", ariaLabel: "Financial KPIs" },
          React.createElement(KpiCard, {
            solid: true,
            density: "responsive",
            label: "Net cash surplus",
            value: "−₹1,24,50,000",
            variant: "blue",
            icon: React.createElement(CheckCircle2),
            trend: React.createElement("span", null, "+12%"),
          }),
          React.createElement(KpiCard, {
            solid: true,
            density: "responsive",
            label: "Collections",
            value: "₹0",
            variant: "green",
            icon: React.createElement(Users),
          })
        )
      )
    );

    expect(html).toContain("flex-wrap");
    expect(html).toContain("break-normal");
    expect(html).toContain("[word-break:normal]");
    expect(html).toContain("min-w-min");
    expect(html).not.toContain("[overflow-wrap:anywhere]");
    expect(html).toContain("hidden md:inline-flex");
    expect(html).toContain("−₹1,24,50,000");
    expect(html).toContain("₹0");
  });
});

describe("Universal ExpandableMemberCard", () => {
  it("supports empty grid safely and handles long names, active/expiring/expired/trial/unassigned statuses", () => {
    const html = stripComments(
      renderToString(
        React.createElement(
          MemberCardGrid,
          { ariaLabel: "Roster" },
          React.createElement(ExpandableMemberCard, {
            fullName: "Aditya Rajendra Vishwanath Joshi",
            status: "active",
            planName: "Annual Plan",
            branchName: "East Branch",
            showBranch: true,
            phone: "9876543210",
            expiryLabel: "Expires",
            expiryValue: "15 Mar 2027",
            lastVisit: "Today",
            pendingBalance: 0,
            profileHref: "/app/gym-1/members/m-long",
            defaultExpanded: true,
          }),
          React.createElement(ExpandableMemberCard, {
            fullName: "Amit Patil",
            status: "expiring",
            planName: "Quarterly Plan",
            phone: "9123456789",
            expiryLabel: "Expires",
            expiryValue: "10 Dec 2026",
            pendingBalance: 500,
            profileHref: "/app/gym-1/members/m-expiring",
          }),
          React.createElement(ExpandableMemberCard, {
            fullName: "Arjun Mehta",
            status: "expired",
            planName: "Monthly Plan",
            phone: "9123456780",
            expiryLabel: "Expired on",
            expiryValue: "02 Dec 2026",
            pendingBalance: 1200,
            profileHref: "/app/gym-1/members/m-expired",
          }),
          React.createElement(ExpandableMemberCard, {
            fullName: "Sneha Kulkarni",
            status: "trial",
            planName: "7-day Trial",
            phone: "9123456781",
            expiryLabel: "Trial ends",
            expiryValue: "11 Dec 2026",
            profileHref: "/app/gym-1/members/m-trial",
          })
        )
      )
    );

    expect(html).toContain("items-start");
    expect(html).toContain("Aditya Rajendra Vishwanath Joshi");
    expect(html).toContain("[overflow-wrap:anywhere]");
    expect(html).toContain("East Branch");
    expect(html).toContain("Annual Plan");
    expect(html).toContain("Expiring soon");
    expect(html).toContain("Expired");
    expect(html).toContain("Trial");
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('href="tel:9876543210"');
    expect(html).toContain('href="https://wa.me/919876543210"');
    expect(html).toContain("View profile");
    expect(html).toContain("Due");
    expect(html).toContain("500");
  });

  it("handles missing plan, unknown balance vs zero balance, and missing lastVisit without fabricating values", () => {
    const unknownBalanceHtml = stripComments(
      renderToString(
        React.createElement(ExpandableMemberCard, {
          fullName: "Rohan Verma",
          status: "unassigned",
          planName: null,
          pendingBalance: undefined,
          lastVisit: undefined,
          showBranch: false,
          branchName: "Main Branch",
          profileHref: "/app/gym-1/members/m-unassigned",
          defaultExpanded: true,
        })
      )
    );

    expect(unknownBalanceHtml).toContain("Rohan Verma");
    expect(unknownBalanceHtml).toContain("Unassigned");
    expect(unknownBalanceHtml).not.toContain("Main Branch");
    expect(unknownBalanceHtml).not.toContain("Pending fees");
    expect(unknownBalanceHtml).not.toContain("Last visit");
    expect(unknownBalanceHtml).not.toContain("₹0");

    const zeroBalanceHtml = stripComments(
      renderToString(
        React.createElement(ExpandableMemberCard, {
          fullName: "Priya Desai",
          status: "active",
          planName: "Monthly Plan",
          pendingBalance: 0,
          expiryLabel: "Expires",
          expiryValue: "24 Dec 2026",
          defaultExpanded: true,
        })
      )
    );

    expect(zeroBalanceHtml).toContain("Pending fees");
    expect(zeroBalanceHtml).toContain("₹0");
    expect(zeroBalanceHtml).not.toContain("Due");
  });

  it("respects restricted permissions for call, whatsapp, profile, and financials", () => {
    const restrictedHtml = stripComments(
      renderToString(
        React.createElement(ExpandableMemberCard, {
          fullName: "Vikram Nair",
          status: "active",
          planName: "Annual Plan",
          phone: "9988776655",
          pendingBalance: 1500,
          showFinancials: false,
          canCall: false,
          canWhatsApp: false,
          canViewProfile: false,
          profileHref: "/app/gym-1/members/m-restricted",
          defaultExpanded: true,
        })
      )
    );

    expect(restrictedHtml).toContain("Vikram Nair");
    expect(restrictedHtml).not.toContain("Pending fees");
    expect(restrictedHtml).not.toContain("1,500");
    expect(restrictedHtml).not.toContain("tel:");
    expect(restrictedHtml).not.toContain("wa.me");
    expect(restrictedHtml).not.toContain("View profile");
  });

  it("formats initials and WhatsApp numbers safely", () => {
    expect(getInitials("  Aditya  Joshi ")).toBe("AJ");
    expect(getInitials("")).toBe("?");
    expect(formatWhatsAppHref("9876543210")).toBe("https://wa.me/919876543210");
    expect(formatWhatsAppHref("+91 98765-43210")).toBe(
      "https://wa.me/919876543210"
    );
    expect(formatWhatsAppHref("")).toBeNull();
  });
});

describe("MembersTableClient Run 1 Integration", () => {
  it("renders empty state safely and omits Trial & Unassigned KPIs when their counts are zero", () => {
    const emptyHtml = stripComments(
      renderToString(
        React.createElement(MembersTableClient, {
          gymId: "gym-1",
          branches: SINGLE_BRANCH,
          members: [],
        })
      )
    );

    expect(emptyHtml).toContain("No members yet");
    expect(emptyHtml).toContain("Total members");
    expect(emptyHtml).toContain("Active");
    expect(emptyHtml).toContain("Expiring soon");
    expect(emptyHtml).toContain("Expired");
    expect(emptyHtml).not.toContain(">Trial<");
    expect(emptyHtml).not.toContain(">Unassigned<");
  });

  it("shows Trial and Unassigned KPIs when > 0, hides internal IDs visually, and shows branch only on multi-branch", () => {
    const sampleMembers: MemberListItem[] = [
      {
        id: "7f42a911-2222-4333-8444-555566667777",
        fullName: "Rahul Sharma",
        phone: "9876543210",
        status: "active",
        createdAt: "2026-11-01T00:00:00Z",
        branchId: "branch-main",
        branchName: "Main Branch",
        activePlan: {
          name: "Monthly Plan",
          endDate: "2026-12-24",
          daysLeft: 17,
          isExpired: false,
          isExpiringSoon: false,
          isTrial: false,
        },
        outstandingDues: 0,
        hasPendingInvite: false,
      },
      {
        id: "8a11b222-2222-4333-8444-555566668888",
        fullName: "Sneha Kulkarni",
        phone: "9811112222",
        status: "active",
        createdAt: "2026-12-01T00:00:00Z",
        branchId: "branch-east",
        branchName: "East Branch",
        activePlan: {
          name: "7-day Trial",
          endDate: "2026-12-11",
          daysLeft: 4,
          isExpired: false,
          isExpiringSoon: true,
          isTrial: true,
        },
        outstandingDues: 0,
        hasPendingInvite: false,
      },
      {
        id: "9c33d444-2222-4333-8444-555566669999",
        fullName: "Kiran Rao",
        phone: "9822223333",
        status: "active",
        createdAt: "2026-12-05T00:00:00Z",
        branchId: "branch-main",
        branchName: "Main Branch",
        activePlan: null,
        outstandingDues: 0,
        hasPendingInvite: false,
      },
    ];

    const multiBranchHtml = stripComments(
      renderToString(
        React.createElement(MembersTableClient, {
          gymId: "gym-1",
          branches: MULTI_BRANCHES,
          members: sampleMembers,
        })
      )
    );

    expect(multiBranchHtml).toContain("Trial");
    expect(multiBranchHtml).toContain("Unassigned");
    expect(multiBranchHtml).toContain("East Branch");
    expect(multiBranchHtml).not.toContain("#MBR-");
    expect(multiBranchHtml).toContain(
      'href="/app/gym-1/members/7f42a911-2222-4333-8444-555566667777"'
    );

    const singleBranchHtml = stripComments(
      renderToString(
        React.createElement(MembersTableClient, {
          gymId: "gym-1",
          branches: SINGLE_BRANCH,
          members: sampleMembers.slice(0, 1),
        })
      )
    );

    expect(singleBranchHtml).toContain("Rahul Sharma");
    expect(singleBranchHtml).not.toContain("Main Branch");
    expect(singleBranchHtml).not.toContain(">Trial<");
    expect(singleBranchHtml).not.toContain(">Unassigned<");
  });
});
