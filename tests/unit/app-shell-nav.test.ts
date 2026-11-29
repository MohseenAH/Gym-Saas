import { describe, it, expect } from "vitest";
import {
  getAppNavItems,
  getPermittedNavItems,
  getMobileBottomNavItems,
  isNavItemActive,
  buildBranchHref,
  getPageTitleFromPathname,
} from "@/lib/navigation/app-nav";
import {
  getInitials,
  resolveBranchSelectorState,
} from "@/components/layout/shell-controls";

describe("App Shell Navigation & Helpers", () => {
  const gymId = "gym-abc";

  it("defines the exact 13 flat navigation destinations in order without Getting Started", () => {
    const items = getAppNavItems(gymId);
    expect(items.map((i) => i.label)).toEqual([
      "Dashboard",
      "Members",
      "Memberships",
      "Attendance",
      "Payments",
      "Expenses",
      "Reports",
      "Follow-Ups & Dues",
      "Staff & Team",
      "Branches",
      "Notices",
      "Settings",
      "Help & Support",
    ]);
    expect(items.some((i) => i.href?.includes("getting-started"))).toBe(false);
  });

  it("enforces role capabilities cleanly across owner, manager, staff, and trainer", () => {
    const ownerLabels = getPermittedNavItems(gymId, "owner").map((i) => i.label);
    expect(ownerLabels).toContain("Settings");
    expect(ownerLabels).toContain("Branches");
    expect(ownerLabels).toContain("Staff & Team");
    expect(ownerLabels).toContain("Help & Support");

    const managerLabels = getPermittedNavItems(gymId, "manager").map((i) => i.label);
    expect(managerLabels).toContain("Expenses");
    expect(managerLabels).toContain("Reports");
    expect(managerLabels).not.toContain("Settings");
    expect(managerLabels).not.toContain("Branches");
    expect(managerLabels).not.toContain("Staff & Team");

    const staffLabels = getPermittedNavItems(gymId, "staff").map((i) => i.label);
    expect(staffLabels).toContain("Payments");
    expect(staffLabels).not.toContain("Expenses");
    expect(staffLabels).not.toContain("Reports");

    const trainerLabels = getPermittedNavItems(gymId, "trainer").map((i) => i.label);
    expect(trainerLabels).toEqual([
      "Dashboard",
      "Members",
      "Memberships",
      "Attendance",
      "Follow-Ups & Dues",
      "Notices",
      "Help & Support",
    ]);
  });

  it("keeps 5 persistent mobile bottom tabs with Attendance centered and More last", () => {
    const ownerTabs = getMobileBottomNavItems(gymId, "owner");
    expect(ownerTabs).toHaveLength(5);
    expect(ownerTabs.map((t) => t.label)).toEqual([
      "Home",
      "Members",
      "Attendance",
      "Payments",
      "More",
    ]);
    expect(ownerTabs[2].id).toBe("attendance");
    expect(ownerTabs[4].action).toBe("more");

    // Trainer lacks payments:record; slot 4 adapts without exposing forbidden Payments route
    const trainerTabs = getMobileBottomNavItems(gymId, "trainer");
    expect(trainerTabs).toHaveLength(5);
    expect(trainerTabs[2].id).toBe("attendance");
    expect(trainerTabs[3].id).toBe("notices");
    expect(trainerTabs[4].action).toBe("more");
  });

  it("highlights parent navigation items on nested routes and resolves page titles", () => {
    expect(
      isNavItemActive(`/app/${gymId}/members/member-1`, `/app/${gymId}/members`)
    ).toBe(true);
    expect(
      isNavItemActive(`/app/${gymId}/memberships`, `/app/${gymId}/members`)
    ).toBe(false);
    expect(
      isNavItemActive(`/app/${gymId}/expenses/all`, `/app/${gymId}/expenses`)
    ).toBe(true);
    expect(
      isNavItemActive(`/app/${gymId}/reports/financial`, `/app/${gymId}/reports`)
    ).toBe(true);

    expect(getPageTitleFromPathname(`/app/${gymId}/dashboard`)).toBe("Dashboard");
    expect(getPageTitleFromPathname(`/app/${gymId}/members/123`)).toBe("Member Profile");
    expect(getPageTitleFromPathname(`/app/${gymId}/expenses/all`)).toBe("Expenses Ledger");
    expect(getPageTitleFromPathname(`/app/${gymId}/reports/financial`)).toBe(
      "Financial Reports"
    );
    expect(getPageTitleFromPathname(`/app/${gymId}/follow-ups`)).toBe(
      "Follow-Ups & Dues"
    );
  });

  it("formats branch query URLs and avatar initials cleanly", () => {
    expect(buildBranchHref(`/app/${gymId}/members`, null)).toBe(
      `/app/${gymId}/members`
    );
    expect(buildBranchHref(`/app/${gymId}/members`, "all")).toBe(
      `/app/${gymId}/members`
    );
    expect(buildBranchHref(`/app/${gymId}/members`, "branch-1")).toBe(
      `/app/${gymId}/members?branchId=branch-1`
    );

    expect(getInitials("Aarav Kulkarni", "a@test.com")).toBe("AK");
    expect(getInitials("Rohan", "r@test.com")).toBe("RO");
    expect(getInitials("", "owner@gymapra.com")).toBe("OW");
  });

  it("handles single-branch vs multi-branch selector states cleanly without hardcoding Main Branch", () => {
    const singleState = resolveBranchSelectorState({
      branches: [{ id: "b1", name: "Indiranagar Hub" }],
      role: "owner",
      activeBranchId: null,
    });
    expect(singleState).toEqual({
      canSwitch: false,
      canSelectAll: false,
      isAllSelected: false,
      label: "Indiranagar Hub",
    });

    const multiOwnerAll = resolveBranchSelectorState({
      branches: [
        { id: "b1", name: "Indiranagar Hub" },
        { id: "b2", name: "Bandra West" },
      ],
      role: "owner",
      activeBranchId: null,
    });
    expect(multiOwnerAll).toEqual({
      canSwitch: true,
      canSelectAll: true,
      isAllSelected: true,
      label: "All Branches",
    });

    const multiStaffDefault = resolveBranchSelectorState({
      branches: [
        { id: "b1", name: "Indiranagar Hub" },
        { id: "b2", name: "Bandra West" },
      ],
      role: "staff",
      activeBranchId: null,
    });
    expect(multiStaffDefault).toEqual({
      canSwitch: true,
      canSelectAll: false,
      isAllSelected: false,
      label: "Indiranagar Hub",
    });
  });
});
