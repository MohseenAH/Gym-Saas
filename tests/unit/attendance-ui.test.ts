import { describe, expect, it, vi, beforeEach } from "vitest";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaffCheckInClient } from "@/components/attendance/staff-checkin-client";
import { UndoCheckInDialog } from "@/components/attendance/attendance-dialogs";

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

vi.mock("@/lib/actions/attendance", () => ({
  staffCheckInAction: vi.fn(),
  undoCheckInAction: vi.fn(),
}));

beforeEach(() => {
  if (typeof globalThis.document === "undefined") {
    (globalThis as unknown as { document: Record<string, unknown> }).document = {
      body: { style: { overflow: "" } },
    };
  }
});

describe("Module 6 — Attendance V1 UI", () => {
  it("sorts unchecked members before present members, hides internal member codes, and respects single-branch views", () => {
    const html = renderToStaticMarkup(
      createElement(StaffCheckInClient, {
        gymId: "gym-1",
        branchId: "b-1",
        branches: [{ id: "b-1", name: "Main Branch" }],
        todayDate: "2026-12-24",
        selectedDate: "2026-12-24",
        canOverride: true,
        currentUserName: "Mohsin",
        initialMembers: [
          {
            id: "mem-11223344",
            fullName: "Aarav Checked",
            phone: "9800011111",
            branchId: "b-1",
            branchName: "Main Branch",
            status: "active",
            hasActiveMembership: true,
            planName: "Monthly",
            checkedInToday: true,
            checkInTime: "2026-12-24T02:00:00Z",
          },
          {
            id: "mem-55667788",
            fullName: "Zoya Pending",
            phone: "9800022222",
            branchId: "b-1",
            branchName: "Main Branch",
            status: "active",
            hasActiveMembership: true,
            planName: "Quarterly",
            checkedInToday: false,
          },
        ],
        initialLiveCheckIns: [],
      })
    );

    expect(html).toContain("Attendance");
    expect(html).toContain("Quick Check-In");
    expect(html).toContain("History");
    expect(html).toContain("1</span> checked in today");
    expect(html).toContain("Check In");
    expect(html).toContain("Present");

    // Unchecked member appears before already checked-in member
    expect(html.indexOf("Zoya Pending")).toBeLessThan(
      html.indexOf("Aarav Checked")
    );

    // No internal member code leaked
    expect(html).not.toContain("#MEM-1122");
    expect(html).not.toContain("Member Code");
  });

  it("renders UndoCheckInDialog above mobile bottom nav with sticky safe-area footer and without internal member ID", () => {
    const html = renderToStaticMarkup(
      createElement(UndoCheckInDialog, {
        target: {
          id: "att-1",
          memberId: "mem-11223344",
          memberName: "Aarav Checked",
          checkInDate: "2026-12-24",
          checkInTime: "2026-12-24T02:00:00Z",
          branchName: "Main Branch",
          verifiedByName: "Mohsin",
        },
        isSubmitting: false,
        error: null,
        showBranch: true,
        onClose: vi.fn(),
        onConfirm: vi.fn(),
      })
    );

    expect(html).toContain("Undo Check-In");
    expect(html).toContain("Cancel");
    expect(html).toContain("z-[80]");
    expect(html).toContain("safe-area-inset-bottom");
    expect(html).toContain("overflow-y-auto");
    expect(html).toContain("Aarav Checked");
    expect(html).toContain("Main Branch");
    expect(html).toContain("Mohsin");
    expect(html).not.toContain("#MEM-1122");

    const soloHtml = renderToStaticMarkup(
      React.createElement(UndoCheckInDialog, {
        target: {
          id: "att-1",
          memberId: "m-1",
          memberName: "Aarav Checked",
          checkInDate: "2026-12-24",
          checkInTime: "2026-12-24T02:00:00Z",
          branchName: "Main Branch",
          verifiedByName: "Mohsin",
        },
        isSubmitting: false,
        error: null,
        showBranch: false,
        onClose: vi.fn(),
        onConfirm: vi.fn(),
      })
    );
    expect(soloHtml).not.toContain("Main Branch");
  });
});
