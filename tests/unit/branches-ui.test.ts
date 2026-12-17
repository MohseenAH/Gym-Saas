import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  usePathname: () => "/app/gym-1/branches",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

vi.mock("@/lib/actions/branches", () => ({
  createBranchAction: vi.fn(),
  updateBranchAction: vi.fn(),
}));

import {
  BranchManagerClient,
  type BranchItem,
} from "@/components/branches/branch-manager-client";

const multiBranches: BranchItem[] = [
  {
    id: "b-main",
    name: "Main Branch",
    address: "FC Road, Shivajinagar",
    city: "Pune",
    isActive: true,
    isMain: true,
    memberCount: 186,
    activeMemberCount: 142,
    staffCount: 3,
    managerName: "Aarav Kulkarni",
    monthlyCollections: 245000,
    pendingVerificationsCount: 2,
  },
  {
    id: "b-east",
    name: "East Branch",
    address: "Kharadi",
    city: "Pune",
    isActive: true,
    isMain: false,
    memberCount: 100,
    activeMemberCount: 84,
    staffCount: 2,
    managerName: null,
    monthlyCollections: 118000,
    pendingVerificationsCount: 0,
  },
  {
    id: "b-old",
    name: "Old West Branch",
    address: null,
    city: null,
    isActive: false,
    isMain: false,
    memberCount: 0,
    activeMemberCount: 0,
    staffCount: 0,
    managerName: null,
    monthlyCollections: 0,
    pendingVerificationsCount: 0,
  },
];

describe("Module 8 — Branch Management UI", () => {
  it("renders multi-branch summary KPIs, financial metrics for financial roles, and Active/Archived/Attention filters", () => {
    const html = renderToStaticMarkup(
      React.createElement(BranchManagerClient, {
        gymId: "gym-1",
        branches: multiBranches,
        currentBranchId: "b-main",
        canManageBranches: true,
        canViewFinancials: true,
      })
    );

    expect(html).toContain("Branch Management");
    expect(html).toContain("Add branch");
    expect(html).toContain("Active branches");
    expect(html).toContain("Total members");
    expect(html).toContain("Staff assignments");
    expect(html).toContain("This month");
    expect(html).toContain("2,45,000");
    expect(html).toContain("pending UPI verification");
    expect(html).toContain("Active (2)");
    expect(html).toContain("Archived (1)");
    expect(html).toContain("Attention (1)");
    expect(html).toContain("Primary branch");
    expect(html).toContain("Current");
    expect(html).toContain("View members");
  });

  it("hides financial metrics, add/edit actions, and displays read-only notice for non-financial restricted staff", () => {
    const html = renderToStaticMarkup(
      React.createElement(BranchManagerClient, {
        gymId: "gym-1",
        branches: multiBranches.slice(0, 2),
        currentBranchId: null,
        canManageBranches: false,
        canViewFinancials: false,
      })
    );

    expect(html).toContain("Read-only view");
    expect(html).not.toContain("Add branch");
    expect(html).not.toContain("Edit Main Branch");
    expect(html).not.toContain("This month");
    expect(html).not.toContain("2,45,000");
    expect(html).not.toContain("pending UPI verification");
  });

  it("renders single-branch guidance without redundant multi-branch summary KPIs", () => {
    const html = renderToStaticMarkup(
      React.createElement(BranchManagerClient, {
        gymId: "gym-1",
        branches: [multiBranches[0]],
        currentBranchId: "b-main",
        canManageBranches: true,
        canViewFinancials: true,
      })
    );

    expect(html).toContain("Your branch");
    expect(html).toContain("Opening another location?");
    expect(html).not.toContain("Active branches");
    expect(html).not.toContain("Staff assignments");
  });
});
