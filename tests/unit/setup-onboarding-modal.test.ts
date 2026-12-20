import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import {
  SetupOnboardingModal,
  DashboardHelpSupportBar,
} from "@/components/dashboard/setup-onboarding-modal";

// Exercise the controlled, mounted dialog in the Node renderer. Only the
// external-store snapshot and portal destination differ from browser rendering.
const state = vi.hoisted(() => ({ mounted: true }));
vi.mock("react", async (load) => {
  const react = await load<typeof import("react")>();
  return {
    ...react,
    useSyncExternalStore: <T,>(_subscribe: unknown, client: () => T, server: () => T) =>
      state.mounted ? client() : server(),
  };
});
vi.mock("react-dom", async (load) => ({
  ...(await load<typeof import("react-dom")>()),
  createPortal: (children: React.ReactNode) => children,
}));

describe("SetupOnboardingModal & DashboardHelpSupportBar", () => {
  const baseProps = {
    manualOpen: true,
    gymId: "gym-123",
    branchId: "branch-1",
    canManagePlans: true,
    canManageMembers: true,
    onOpenCreatePlan: () => {},
    onOpenAddMember: () => {},
  };

  beforeEach(() => {
    state.mounted = true;
    vi.stubGlobal("document", { body: {} });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("defers even a controlled dialog until hydration", () => {
    state.mounted = false;
    expect(renderToString(React.createElement(SetupOnboardingModal, {
      ...baseProps, plansCount: 0, membersCount: 0,
    }))).toBe("");
  });

  it("shows 0% progress and both steps when 0 plans and 0 members", () => {
    const html = renderToString(
      React.createElement(SetupOnboardingModal, {
        ...baseProps,
        plansCount: 0,
        membersCount: 0,
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-labelledby="setup-gym-title"');
    expect(html).toContain("Set up ");
    expect(html).toContain("your gym");
    expect(html).toContain("0 of 2 steps complete");
    expect(html).toContain("0%");
    expect(html).toContain("1. Create Plans");
    expect(html).toContain("2. Add Members");
    expect(html).toContain("How to create plans");
    expect(html).toContain("How to add members");
    expect(html).toContain("Bulk import members");
    expect(html).toContain("Contact Support");
  });

  it("shows 50% progress when plans >= 1 and members === 0", () => {
    const html = renderToString(
      React.createElement(SetupOnboardingModal, {
        ...baseProps,
        plansCount: 2,
        membersCount: 0,
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("1 of 2 steps complete");
    expect(html).toContain("50%");
    expect(html).toContain("Add Another Plan");
    expect(html).toContain("Add Members");
  });

  it("shows 50% progress when plans === 0 and members >= 1", () => {
    const html = renderToString(
      React.createElement(SetupOnboardingModal, {
        ...baseProps,
        plansCount: 0,
        membersCount: 3,
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("1 of 2 steps complete");
    expect(html).toContain("50%");
  });

  it("hides popup, reminder, and permanent 'You're all set' card when setup is complete", () => {
    const html = renderToString(
      React.createElement(SetupOnboardingModal, {
        ...baseProps,
        plansCount: 1,
        membersCount: 1,
      })
    ).replace(/<!-- -->/g, "");

    expect(html).toBe("");
    expect(html).not.toContain("You're all set");
    expect(html).not.toContain("Complete Setup");
  });

  it("keeps Help & Support bar available after setup completion", () => {
    const html = renderToString(
      React.createElement(DashboardHelpSupportBar, { gymId: "gym-123" })
    ).replace(/<!-- -->/g, "");

    expect(html).toContain("Help &amp; Support");
    expect(html).toContain("How to create plans");
    expect(html).toContain("How to add members");
    expect(html).toContain("Bulk import");
    expect(html).toContain("Contact Support");
  });
});
