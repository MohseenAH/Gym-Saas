import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";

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

import {
  MembersTableClient,
  type MemberListItem,
} from "@/components/members/members-table-client";
import { QuickEnrollModal } from "@/components/members/quick-enroll-modal";
import { EditMemberModal } from "@/components/members/edit-member-modal";
import { ExpandableMemberCard } from "@/components/ui/expandable-member-card";

beforeEach(() => {
  if (typeof globalThis.document === "undefined") {
    (globalThis as unknown as { document: Record<string, unknown> }).document = {
      body: { style: { overflow: "" } },
    };
  }
});

const SINGLE_BRANCH = [{ id: "b1", name: "Main Branch" }];
const MULTI_BRANCHES = [
  { id: "b1", name: "Main Branch" },
  { id: "b2", name: "East Branch" },
];
const PLANS = [
  { id: "p1", name: "Monthly Plan", price: 1500, durationDays: 30 },
  { id: "p2", name: "Annual Plan", price: 12000, durationDays: 365 },
];

function stripComments(html: string): string {
  return html.replace(/<!-- -->/g, "");
}

describe("Run 2 — Members V4 Layout, KPIs, Cards & Permissions", () => {
  it("renders separate Add member & Bulk import controls, responsive B-Inline mobile KPIs, and search+filter toolbar", () => {
    const sampleMembers: MemberListItem[] = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        fullName: "Rahul Sharma",
        phone: "9876543210",
        status: "active",
        createdAt: "2026-11-01T00:00:00Z",
        branchId: "b1",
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
        id: "22222222-2222-4222-8222-222222222222",
        fullName: "Arjun Mehta",
        phone: "9811122233",
        status: "active",
        createdAt: "2026-10-01T00:00:00Z",
        branchId: "b2",
        branchName: "East Branch",
        activePlan: {
          name: "Monthly Plan",
          endDate: "2026-12-01",
          daysLeft: -6,
          isExpired: true,
          isExpiringSoon: false,
          isTrial: false,
        },
        outstandingDues: 500,
        hasPendingInvite: false,
      },
    ];

    const html = stripComments(
      renderToString(
        React.createElement(MembersTableClient, {
          gymId: "gym-1",
          branchId: "b1",
          branches: MULTI_BRANCHES,
          plans: PLANS,
          members: sampleMembers,
        })
      )
    );

    expect(html).toContain("Members");
    expect(html).toContain('aria-label="Add member"');
    expect(html).toContain('aria-label="Bulk import members"');
    expect(html).toContain("hidden md:inline");
    // Mobile B-Inline + Desktop stacked responsive KPI classes
    expect(html).toContain("min-h-[57px] md:min-h-[71px]");
    expect(html).toContain("Total members");
    expect(html).toContain("Active members");
    expect(html).toContain("Expiring soon");
    expect(html).toContain("Expired");
    // Trial & Unassigned hidden when counts are 0
    expect(html).not.toContain(">Trial<");
    expect(html).not.toContain(">Unassigned<");
    // Search by name or phone + right-aligned filter toggle
    expect(html).toContain('placeholder="Search by name or phone"');
    expect(html).toContain('aria-controls="members-filter-panel"');
    // Multi-branch visible
    expect(html).toContain("East Branch");
    // No visible internal IDs
    expect(html).not.toContain("#MBR-");
  });

  it("hides Add member, Bulk import, and financial dues for restricted roles (trainer / view-only)", () => {
    const html = stripComments(
      renderToString(
        React.createElement(MembersTableClient, {
          gymId: "gym-1",
          branchId: "b1",
          branches: SINGLE_BRANCH,
          plans: PLANS,
          permissions: {
            canManageMembers: false,
            canViewFinancials: false,
          },
          members: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              fullName: "Rahul Sharma",
              phone: "9876543210",
              status: "active",
              createdAt: "2026-11-01T00:00:00Z",
              branchId: "b1",
              branchName: "Main Branch",
              activePlan: {
                name: "Monthly Plan",
                endDate: "2026-12-24",
                daysLeft: 17,
                isExpired: false,
                isExpiringSoon: false,
              },
              outstandingDues: 750,
              hasPendingInvite: false,
            },
          ],
        })
      )
    );

    expect(html).not.toContain('aria-label="Add member"');
    expect(html).not.toContain('aria-label="Bulk import members"');
    expect(html).not.toContain("750");
    expect(html).not.toContain("Pending fees");
  });

  it("displays phone contact fact inside expanded ExpandableMemberCard when permitted", () => {
    const html = stripComments(
      renderToString(
        React.createElement(ExpandableMemberCard, {
          fullName: "Amit Patil",
          status: "expiring",
          planName: "Quarterly Plan",
          phone: "9876543210",
          expiryLabel: "Expires",
          expiryValue: "10 Dec 2026",
          pendingBalance: 500,
          profileHref: "/app/gym-1/members/m2",
          defaultExpanded: true,
        })
      )
    );

    expect(html).toContain("Phone");
    expect(html).toContain("9876543210");
    expect(html).toContain("Expires");
    expect(html).toContain("Pending fees");
    expect(html).toContain("View profile");
  });
});

describe("Run 2 — Add Member 3-Step & Edit Member Forms", () => {
  it("renders QuickEnrollModal Step 1 with three-step progress, WhatsApp toggle, conditional branch, and Additional Info section", () => {
    const multiHtml = stripComments(
      renderToString(
        React.createElement(QuickEnrollModal, {
          gymId: "gym-1",
          branchId: "b1",
          branches: MULTI_BRANCHES,
          plans: PLANS,
          controlledOpen: true,
          onControlledClose: vi.fn(),
          hideTrigger: true,
        })
      )
    );

    expect(multiHtml).toContain("Add Member");
    expect(multiHtml).toContain("Step 1 of 3");
    expect(multiHtml).toContain("1. Member details");
    expect(multiHtml).toContain("2. Membership");
    expect(multiHtml).toContain("3. Payment");
    expect(multiHtml).toContain("Same number for WhatsApp");
    expect(multiHtml).toContain("Additional information");
    expect(multiHtml).toContain("Medical / Physical Notes");
    expect(multiHtml).toContain("East Branch");
    expect(multiHtml).toContain("Continue");
    expect(multiHtml).toContain("100dvh");
    expect(multiHtml).toContain("safe-area-inset-bottom");

    const singleHtml = stripComments(
      renderToString(
        React.createElement(QuickEnrollModal, {
          gymId: "gym-1",
          branchId: "b1",
          branches: SINGLE_BRANCH,
          plans: PLANS,
          controlledOpen: true,
          onControlledClose: vi.fn(),
          hideTrigger: true,
        })
      )
    );

    expect(singleHtml).not.toContain('id="add-member-branch"');
  });

  it("renders EditMemberModal with populated member fields, mobile tabs, desktop 2-col layout, and no visible internal ID", () => {
    const html = stripComments(
      renderToString(
        React.createElement(EditMemberModal, {
          gymId: "gym-1",
          isOpen: true,
          onClose: vi.fn(),
          branches: MULTI_BRANCHES,
          member: {
            id: "99999999-9999-4999-8999-999999999999",
            fullName: "Priya Desai",
            phone: "+91 9820011223",
            email: "priya@example.com",
            branchId: "b2",
            status: "active",
            notes: "Morning batch",
            createdAt: "2026-10-15T00:00:00Z",
          },
        })
      )
    );

    expect(html).toContain("Edit Member");
    expect(html).toContain("Priya Desai");
    expect(html).toContain("9820011223");
    expect(html).toContain("priya@example.com");
    expect(html).toContain("Morning batch");
    expect(html).toContain("Personal details");
    expect(html).toContain("Additional info");
    expect(html).toContain('role="tablist"');
    expect(html).toContain("md:grid-cols-2");
    expect(html).toContain("Save Changes");
    expect(html).toContain("No unsaved changes");
    expect(html).toContain("never alters existing memberships");
    expect(html).not.toContain("99999999");
  });
});
