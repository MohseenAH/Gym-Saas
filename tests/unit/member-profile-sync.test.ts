import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const {
  mockRevalidatePath,
  mockGetAuthorizedActionContext,
  mockCreateClient,
} = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockGetAuthorizedActionContext: vi.fn(),
  mockCreateClient: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

vi.mock("@/lib/auth/guard", () => ({
  AuthorizationError: class AuthorizationError extends Error {},
  getAuthorizedActionContext: mockGetAuthorizedActionContext,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

import {
  calculateAgeFromDOB,
  formatGenderLabel,
  isMissingMemberExtendedColumnError,
} from "@/lib/member-form-utils";
import {
  quickEnrollMemberAction,
  updateMemberAction,
} from "@/lib/actions/members";
import { MemberProfileClient } from "@/components/members/member-profile-client";
import { EditMemberModal } from "@/components/members/edit-member-modal";
import { QuickEnrollModal } from "@/components/members/quick-enroll-modal";
import { ExpandableMemberCard } from "@/components/ui/expandable-member-card";

const GYM_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_ID = "22222222-2222-4222-8222-222222222222";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";

describe("Batch 05-B — Member Profile Synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof globalThis.document === "undefined") {
      (globalThis as unknown as { document: Record<string, unknown> }).document = {
        body: { style: { overflow: "" } },
      };
    }
    mockGetAuthorizedActionContext.mockResolvedValue({
      userId: "user-1",
      gymId: GYM_ID,
      role: "owner",
      branchIds: [BRANCH_ID],
    });
  });

  it("calculates age dynamically from DOB without storing age and rejects invalid/future dates", () => {
    expect(calculateAgeFromDOB("1996-12-15", "2026-12-15")).toBe(30);
    expect(calculateAgeFromDOB("1996-12-16", "2026-12-15")).toBe(29);
    expect(calculateAgeFromDOB("2026-02-30", "2026-12-15")).toBeNull();
    expect(calculateAgeFromDOB("2027-01-01", "2026-12-15")).toBeNull();
    expect(calculateAgeFromDOB(null, "2026-12-15")).toBeNull();
    expect(formatGenderLabel("female")).toBe("Female");
    expect(formatGenderLabel(null)).toBe("Not provided");
  });

  it("detects missing extended member columns cleanly for pre-migration compatibility", () => {
    expect(
      isMissingMemberExtendedColumnError({
        code: "42703",
        message: "column members.date_of_birth does not exist",
      })
    ).toBe(true);
    expect(
      isMissingMemberExtendedColumnError({
        code: "PGRST204",
        message: "Could not find the 'emergency_contact_name' column of 'members' in the schema cache",
      })
    ).toBe(true);
    expect(
      isMissingMemberExtendedColumnError({
        code: "42501",
        message: "new row violates row-level security policy",
      })
    ).toBe(false);
  });

  it("updateMemberAction persists joiningDate, avatarUrl, and extended profile fields, and enforces validation", async () => {
    const updatePayloads: Array<Record<string, unknown>> = [];
    mockCreateClient.mockResolvedValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              neq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          updatePayloads.push(payload);
          return {
            eq: async () => ({ error: null }),
          };
        },
      }),
    });

    const badDob = await updateMemberAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_ID,
      fullName: "Aarav Sharma",
      phone: "9876543210",
      status: "active",
      dateOfBirth: "2099-01-01",
    });
    expect(badDob.success).toBe(false);
    expect(badDob.error).toContain("future");

    const ok = await updateMemberAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_ID,
      fullName: "Aarav Sharma",
      phone: "9876543210",
      status: "active",
      joiningDate: "2026-06-01",
      avatarUrl: "https://cdn.example.com/storage/v1/object/public/member-avatars/a.jpg",
      gender: "male",
      dateOfBirth: "1996-12-15",
      address: "Kothrud, Pune",
      emergencyContactName: "Meera Sharma",
      emergencyContactPhone: "+91 98220 99887",
    });

    expect(ok).toEqual({ success: true });
    expect(updatePayloads[0]).toMatchObject({
      full_name: "Aarav Sharma",
      joining_date: "2026-06-01",
      avatar_url: "https://cdn.example.com/storage/v1/object/public/member-avatars/a.jpg",
      gender: "male",
      date_of_birth: "1996-12-15",
      address: "Kothrud, Pune",
      emergency_contact_name: "Meera Sharma",
      emergency_contact_phone: "9822099887",
    });
  });

  it("quickEnrollMemberAction keeps 15-param QM-03 RPC call and gracefully handles pre-migration extended columns", async () => {
    const rpcArgsCaptured: Array<Record<string, unknown>> = [];
    mockCreateClient.mockResolvedValue({
      rpc: async (_fn: string, args: Record<string, unknown>) => {
        rpcArgsCaptured.push(args);
        return {
          data: {
            success: true,
            is_duplicate: false,
            member_id: MEMBER_ID,
            membership_id: null,
            payment_id: null,
            pending_dues: 0,
          },
          error: null,
        };
      },
      from: (table: string) => {
        if (table === "members") {
          return {
            update: () => ({
              eq: async () => ({
                error: {
                  code: "PGRST204",
                  message: "Could not find the 'gender' column of 'members' in the schema cache",
                },
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { name: "Iron Gym" }, error: null }),
            }),
          }),
        };
      },
    });

    const res = await quickEnrollMemberAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      fullName: "Riya Joshi",
      phone: "9876501234",
      joiningDate: "2026-12-10",
      gender: "female",
      dateOfBirth: "1999-04-20",
      address: "Baner, Pune",
      emergencyContactName: "Suresh Joshi",
      emergencyContactPhone: "9823012345",
    });

    expect(res.success).toBe(true);
    expect(res.extendedFieldsPendingMigration).toBe(true);
    expect(Object.keys(rpcArgsCaptured[0])).toHaveLength(15);
    expect(rpcArgsCaptured[0].p_joining_date).toBe("2026-12-10");
  });

  it("displays avatar, computed age from DOB, gender, address, emergency contact, and unrecorded migrated joining date cleanly", () => {
    const html = renderToStaticMarkup(
      React.createElement(MemberProfileClient, {
        gymId: GYM_ID,
        gymName: "Iron Gym",
        todayStr: "2026-12-15",
        permissions: {
          canManageMembers: true,
          canRecordPayments: true,
          canRecordAttendance: true,
        },
        member: {
          id: MEMBER_ID,
          fullName: "Aarav Sharma",
          phone: "9876543210",
          email: "aarav@example.com",
          avatarUrl: "https://cdn.example.com/a.jpg",
          branchId: BRANCH_ID,
          branchName: "Main Branch",
          status: "active",
          notes: null,
          createdAt: "2026-12-15T00:00:00Z",
          joiningDate: null,
          importedAt: "2026-12-15T00:00:00Z",
          gender: "male",
          dateOfBirth: "1996-12-15",
          address: "Kothrud, Pune",
          emergencyContactName: "Meera Sharma",
          emergencyContactPhone: "9822099887",
          extendedProfileSupported: true,
        },
        branches: [{ id: BRANCH_ID, name: "Main Branch" }],
        plans: [],
        activeMembership: null,
        memberships: [],
        payments: [],
        attendance: [],
        totalPaid: 0,
        outstandingDues: 0,
        totalWorkouts: 0,
        currentMonthAttendance: 0,
      })
    );

    expect(html).toContain('src="https://cdn.example.com/a.jpg"');
    expect(html).toContain("Not recorded");
    expect(html).toContain("Male");
    expect(html).toContain("(30 yrs)");
    expect(html).toContain("Kothrud, Pune");
    expect(html).toContain("Meera Sharma · 9822099887");

    const cardHtml = renderToStaticMarkup(
      React.createElement(ExpandableMemberCard, {
        fullName: "Aarav Sharma",
        avatarUrl: "https://cdn.example.com/a.jpg",
        status: "active",
      })
    );
    expect(cardHtml).toContain('src="https://cdn.example.com/a.jpg"');

    const editHtml = renderToStaticMarkup(
      React.createElement(EditMemberModal, {
        gymId: GYM_ID,
        isOpen: true,
        onClose: vi.fn(),
        branches: [{ id: BRANCH_ID, name: "Main Branch" }],
        member: {
          id: MEMBER_ID,
          fullName: "Aarav Sharma",
          phone: "9876543210",
          avatarUrl: "https://cdn.example.com/a.jpg",
          branchId: BRANCH_ID,
          status: "active",
          joiningDate: null,
          importedAt: "2026-12-15T00:00:00Z",
          dateOfBirth: "1996-12-15",
          address: "Kothrud, Pune",
          emergencyContactName: "Meera Sharma",
          emergencyContactPhone: "9822099887",
          extendedProfileSupported: true,
        },
      })
    );
    expect(editHtml).toContain("Change photo");
    expect(editHtml).toContain("Joined date not recorded");
    expect(editHtml).toContain("Age 30 yrs");
    expect(editHtml).toContain("Kothrud, Pune");

    const addHtml = renderToStaticMarkup(
      React.createElement(QuickEnrollModal, {
        gymId: GYM_ID,
        branchId: BRANCH_ID,
        branches: [{ id: BRANCH_ID, name: "Main Branch" }],
        plans: [{ id: "p1", name: "Monthly", price: 1500, durationDays: 30 }],
        controlledOpen: true,
        onControlledClose: vi.fn(),
        hideTrigger: true,
      })
    );
    expect(addHtml).toContain("Joining Date");
    expect(addHtml).toContain("Gender");
    expect(addHtml).toContain("Date of Birth");
    expect(addHtml).toContain("Address");
    expect(addHtml).toContain("Emergency Contact");
    expect(addHtml).not.toContain("DB sync pending");
  });
});
