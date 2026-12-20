import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaffClientView } from "@/app/app/[gymId]/staff/client";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/actions/invitations", () => ({
  createStaffInvitationAction: vi.fn(),
  revokeInvitationAction: vi.fn(),
  toggleStaffStatusAction: vi.fn(),
  updateStaffRoleAction: vi.fn(),
}));

describe("Module 7 — Staff & Invitations UI", () => {
  it("renders solid compact KPIs, staff cards with owner protection, Edit role and Suspend controls", () => {
    const html = renderToStaticMarkup(
      createElement(StaffClientView, {
        gymId: "gym-1",
        gymName: "Iron Foundry Gym",
        currentUserId: "u-owner",
        currentUserRole: "owner",
        branches: [{ id: "b-1", name: "Main Branch" }],
        canManageStaff: true,
        canInviteStaff: true,
        staffList: [
          {
            id: "gu-1",
            userId: "u-owner",
            role: "owner",
            status: "active",
            profiles: { full_name: "Mohsin Khan", phone: "9800011111" },
          },
          {
            id: "gu-2",
            userId: "u-staff",
            role: "staff",
            status: "active",
            profiles: { full_name: "Sneha Joshi", phone: "9800022222" },
          },
        ],
        invitations: [
          {
            id: "inv-1",
            role: "manager",
            email: "9800033333@wa.invite",
            phone: "9800033333",
            status: "pending",
            expiresAt: "2099-01-01T00:00:00Z",
            createdAt: "2026-12-20T00:00:00Z",
          },
        ],
      })
    );

    expect(html).toContain("Staff &amp; Invitations");
    expect(html).toContain("Active staff");
    expect(html).toContain("Pending invites");
    expect(html).toContain("Mohsin Khan");
    expect(html).toContain("Workspace owner · protected account");
    expect(html).toContain("Sneha Joshi");
    expect(html).toContain("Edit role");
    expect(html).toContain("Suspend");
    expect(html).toContain("Invite staff");
    // No decorative gradient KPI classes left
    expect(html).not.toContain("from-purple-50");
  });

  it("shows read-only view cleanly when user lacks manage/invite capabilities", () => {
    const html = renderToStaticMarkup(
      createElement(StaffClientView, {
        gymId: "gym-1",
        gymName: "Iron Foundry Gym",
        currentUserId: "u-trainer",
        currentUserRole: "trainer",
        branches: [{ id: "b-1", name: "Main Branch" }],
        canManageStaff: false,
        canInviteStaff: false,
        staffList: [],
        invitations: [],
      })
    );

    expect(html).toContain("Read-only view");
    expect(html).not.toContain("Invite staff");
  });
});
