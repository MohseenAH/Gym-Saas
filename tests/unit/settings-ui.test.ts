import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

vi.mock("@/lib/actions/gym", () => ({
  updateGymProfileAction: vi.fn(),
  redeemPilotCodeAction: vi.fn(),
}));

vi.mock("@/lib/actions/auth", () => ({
  logoutAction: vi.fn(),
}));

import { SettingsViewClient } from "@/components/settings/settings-view-client";

const baseProps = {
  gymId: "gym-1",
  gymName: "Iron Foundry Gym",
  gymPhone: "+91 98765 00000",
  branches: [
    {
      id: "b-1",
      name: "Main Branch",
      address: "FC Road",
      city: "Pune",
      phone: "+91 98765 00000",
      is_active: true,
    },
  ],
  plans: [
    {
      id: "p-1",
      name: "Monthly",
      duration_days: 30,
      price: 1500,
      is_active: true,
    },
  ],
  account: {
    tier: "pro",
    trialEndsAt: "2026-12-31T00:00:00Z",
    isPilot: true,
    daysRemaining: 45,
  },
  userEmail: "owner@ironfoundry.in",
  userRole: "owner",
};

describe("Module 9 — Settings UI", () => {
  it("renders grouped settings navigation and persisted Gym Profile controls without redundant plan/branch CRUD", () => {
    const html = renderToStaticMarkup(
      React.createElement(SettingsViewClient, {
        ...baseProps,
        initialSection: "profile",
      })
    );

    expect(html).toContain("Settings");
    expect(html).toContain("General");
    expect(html).toContain("Communication");
    expect(html).toContain("Preferences");
    expect(html).toContain("Gym Profile");
    expect(html).toContain("Iron Foundry Gym");
    expect(html).toContain("Save changes");
    expect(html).toContain("/app/gym-1/branches");
    expect(html).not.toContain("Quick Add Branch");
    expect(html).not.toContain("Add Plan Tier");
  });

  it("renders all four solid themes without wallpaper options in Appearance section", () => {
    const html = renderToStaticMarkup(
      React.createElement(SettingsViewClient, {
        ...baseProps,
        initialSection: "appearance",
      })
    );

    expect(html).toContain("Titanium Chalk");
    expect(html).toContain("Glacier Frost");
    expect(html).toContain("Obsidian Champagne");
    expect(html).toContain("Obsidian Ember");
    expect(html).toContain("INR (₹)");
    expect(html).not.toContain("Wallpaper");
  });

  it("renders truthful Billing, Membership cross-link, and Notifications disclosures without simulated saving", () => {
    const billingHtml = renderToStaticMarkup(
      React.createElement(SettingsViewClient, {
        ...baseProps,
        initialSection: "billing",
      })
    );
    expect(billingHtml).toContain("pro TIER");
    expect(billingHtml).toContain("45 days remaining");
    expect(billingHtml).toContain("Redeem Gym Pilot Invite Code");
    expect(billingHtml).toContain("owner@ironfoundry.in");

    const notificationsHtml = renderToStaticMarkup(
      React.createElement(SettingsViewClient, {
        ...baseProps,
        initialSection: "notifications",
      })
    );
    expect(notificationsHtml).toContain("Notice Broadcast Template");
    expect(notificationsHtml).toContain("Automated scheduled notifications are not yet enabled");

    const membershipHtml = renderToStaticMarkup(
      React.createElement(SettingsViewClient, {
        ...baseProps,
        initialSection: "membership",
      })
    );
    expect(membershipHtml).toContain("1 active of 1 configured plan");
    expect(membershipHtml).toContain("/app/gym-1/memberships?tab=plans");
    expect(membershipHtml).toContain("Coming soon");
  });
});
