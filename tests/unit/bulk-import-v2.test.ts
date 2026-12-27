import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

import {
  BulkImportModal,
  CSV_SUPPORTED_HEADERS,
  MAX_IMPORT_ROWS,
  AI_CONVERSION_PROMPT,
  validateCsvStructure,
  categorizePreviewRows,
} from "@/components/members/bulk-import-modal";
import {
  buildExceptionRowsFromPreview,
  computeResultMetrics,
  computeReviewSummaryMetrics,
} from "@/components/members/migration/migration-format";
import type { PreviewImportRow } from "@/lib/actions/members";

function makeRawRow(
  overrides: Partial<PreviewImportRow["raw"]> = {}
): PreviewImportRow["raw"] {
  return {
    full_name: "",
    phone: "",
    email: "",
    joining_date: "",
    plan_name: "",
    start_date: "",
    expiry_date: "",
    agreed_fee: "",
    opening_paid_amount: "",
    opening_due_amount: "",
    payment_status: "",
    notes: "",
    ...overrides,
  };
}

function makeParsedRow(
  overrides: Partial<PreviewImportRow["parsed"]> = {}
): PreviewImportRow["parsed"] {
  return {
    fullName: "",
    phone: "",
    email: null,
    joiningDate: null,
    planId: null,
    planName: null,
    matchedPlanPrice: null,
    startDate: null,
    endDate: null,
    effectiveStatus: "unassigned",
    agreedFee: null,
    openingPaidAmount: null,
    openingDueAmount: null,
    isFinancialUnknown: false,
    notes: null,
    ...overrides,
  };
}

beforeEach(() => {
  if (typeof globalThis.document === "undefined") {
    (globalThis as unknown as { document: Record<string, unknown> }).document = {
      body: { style: { overflow: "" } },
    };
  }
});

describe("Quick Member Migration V2 — Spreadsheet Validation & Category Mapping", () => {
  it("validates 11-column canonical headers, UTF-8 BOM, empty files, and max row limit", () => {
    expect(CSV_SUPPORTED_HEADERS).toEqual([
      "Full Name",
      "Phone",
      "Email",
      "Joining Date",
      "Membership Plan",
      "Start Date",
      "Expiry Date",
      "Amount to Pay",
      "Previously Paid",
      "Pending Dues",
      "Payment Status",
      "Notes",
    ]);

    expect(validateCsvStructure("").valid).toBe(false);
    expect(validateCsvStructure("   \r\n ").valid).toBe(false);
    expect(validateCsvStructure("Full Name,Phone,Email,Notes\n").valid).toBe(false);

    const badHeaders = validateCsvStructure("Foo,Bar\n1,2");
    expect(badHeaders.valid).toBe(false);
    if (!badHeaders.valid) {
      expect(badHeaders.error).toContain("Invalid spreadsheet headers");
    }

    const withBom = validateCsvStructure(
      "\uFEFFFull Name,Phone,Email,Joining Date,Membership Plan,Start Date,Expiry Date,Amount to Pay,Previously Paid,Pending Dues,Notes\n" +
        "Rahul Sharma,9876543210,rahul@example.com,2026-09-01,Monthly Standard,2026-11-01,2026-11-30,1500,1000,500,Morning"
    );
    expect(withBom.valid).toBe(true);
    if (withBom.valid) {
      expect(withBom.rows).toHaveLength(1);
      expect(withBom.rows[0].raw.full_name).toBe("Rahul Sharma");
      expect(withBom.rows[0].raw.plan_name).toBe("Monthly Standard");
      expect(withBom.rows[0].raw.opening_due_amount).toBe("500");
    }

    const tooManyLines = [
      CSV_SUPPORTED_HEADERS.join(","),
      ...Array.from(
        { length: MAX_IMPORT_ROWS + 1 },
        (_, i) => `Member ${i},98765${String(i).padStart(5, "0")},,,,,,,,,`
      ),
    ].join("\n");
    const overflowCheck = validateCsvStructure(tooManyLines);
    expect(overflowCheck.valid).toBe(false);
    if (!overflowCheck.valid) {
      expect(overflowCheck.error).toContain(`Maximum limit is ${MAX_IMPORT_ROWS}`);
    }
  });

  it("partitions preview rows accurately across ready, existing, unmatched_plan, duplicate, missing, and invalid buckets", () => {
    const sampleRows: PreviewImportRow[] = [
      {
        rowIndex: 1,
        sourceRowNumber: 2,
        rowId: "r-1",
        raw: makeRawRow({ full_name: "Aarav Patil", phone: "9876543210", plan_name: "Monthly" }),
        parsed: makeParsedRow({ fullName: "Aarav Patil", phone: "9876543210", planName: "Monthly" }),
        status: "VALID",
        reasons: [],
      },
      {
        rowIndex: 2,
        sourceRowNumber: 3,
        rowId: "r-2",
        raw: makeRawRow({ full_name: "Existing User", phone: "9876543211" }),
        parsed: makeParsedRow({ fullName: "Existing User", phone: "9876543211" }),
        status: "ALREADY_EXISTS",
        reasons: ["Member with this phone number already exists in this branch"],
      },
      {
        rowIndex: 3,
        sourceRowNumber: 4,
        rowId: "r-3",
        raw: makeRawRow({ full_name: "Unknown Plan User", phone: "9876543215", plan_name: "Old Gold" }),
        parsed: makeParsedRow({ fullName: "Unknown Plan User", phone: "9876543215", planName: "Old Gold" }),
        status: "INVALID",
        reasons: ["Membership Plan 'Old Gold' not found in destination branch active plans"],
      },
      {
        rowIndex: 4,
        sourceRowNumber: 5,
        rowId: "r-4",
        raw: makeRawRow({ full_name: "Dup Row", phone: "9876543210" }),
        parsed: makeParsedRow({ fullName: "Dup Row", phone: "9876543210" }),
        status: "INVALID",
        reasons: ["Duplicate phone number within this import file (matches row 1)"],
      },
      {
        rowIndex: 5,
        sourceRowNumber: 6,
        rowId: "r-5",
        raw: makeRawRow({ full_name: "", phone: "9876543212" }),
        parsed: makeParsedRow({ fullName: "", phone: "9876543212" }),
        status: "INVALID",
        reasons: ["Full Name must be at least 2 characters"],
      },
      {
        rowIndex: 6,
        sourceRowNumber: 7,
        rowId: "r-6",
        raw: makeRawRow({ full_name: "Missing Phone", phone: "" }),
        parsed: makeParsedRow({ fullName: "Missing Phone", phone: "" }),
        status: "INVALID",
        reasons: ["Phone number is required"],
      },
      {
        rowIndex: 7,
        sourceRowNumber: 8,
        rowId: "r-7",
        raw: makeRawRow({ full_name: "Bad Date Row", phone: "9876543219", start_date: "03/04/2026" }),
        parsed: makeParsedRow({ fullName: "Bad Date Row", phone: "9876543219" }),
        status: "INVALID",
        reasons: ["Start Date: Ambiguous date '03/04/2026'. Use YYYY-MM-DD (or '15 Mar 2026')."],
      },
    ];

    const grouped = categorizePreviewRows(sampleRows);
    expect(grouped.ready).toHaveLength(1);
    expect(grouped.existing).toHaveLength(1);
    expect(grouped.unmatched_plan).toHaveLength(1);
    expect(grouped.duplicate).toHaveLength(1);
    expect(grouped.missing).toHaveLength(2);
    expect(grouped.invalid).toHaveLength(1);

    expect(grouped.missing[0].displayName).toBe("Name missing");
    expect(grouped.missing[1].displayPhone).toBe("Phone missing");
    expect(grouped.unmatched_plan[0].displayName).toBe("Unknown Plan User");
    expect(grouped.invalid[0].row.reasons[0]).toContain("Ambiguous date");
  });

  it("aligns AI conversion prompt with the 12-column smart migration template", () => {
    expect(AI_CONVERSION_PROMPT).toContain(
      "Full Name,Phone,Email,Joining Date,Membership Plan,Start Date,Expiry Date,Amount to Pay,Previously Paid,Pending Dues,Payment Status,Notes"
    );
    expect(AI_CONVERSION_PROMPT).toContain("one row per member");
    expect(AI_CONVERSION_PROMPT).toContain("never guess 0");
    expect(AI_CONVERSION_PROMPT).toContain("DD-MM-YYYY");
    expect(AI_CONVERSION_PROMPT).toContain("Payment Status");
    expect(AI_CONVERSION_PROMPT).toContain("1 Month Plan");
  });

  it("renders Dashboard and Members entry-point triggers cleanly across branches", () => {
    const dashboardTriggerHtml = renderToString(
      React.createElement(BulkImportModal, {
        gymId: "gym-1",
        branchId: "",
        branches: [
          { id: "b1", name: "Main Branch" },
          { id: "b2", name: "East Branch" },
        ],
        plans: [{ id: "p1", name: "Monthly", branchId: "b1", isActive: true }],
        triggerLabel: "Quick Migration",
      })
    );

    expect(dashboardTriggerHtml).toContain("Quick Migration");

    const membersMobileIconTriggerHtml = renderToString(
      React.createElement(BulkImportModal, {
        gymId: "gym-1",
        branchId: "b1",
        branches: [{ id: "b1", name: "Main Branch" }],
        plans: [{ id: "p1", name: "Monthly", branchId: "b1", isActive: true }],
        compactIconOnMobile: true,
        triggerLabel: "Quick Migration",
        triggerAriaLabel: "Quick Migration",
      })
    );

    expect(membersMobileIconTriggerHtml).toContain('aria-label="Quick Migration"');
    expect(membersMobileIconTriggerHtml).toContain("hidden md:inline");
  });

  it("computes strict non-exclusive review summary counts and server-reconciled result totals", () => {
    const previewRows: PreviewImportRow[] = [
      {
        rowIndex: 1,
        sourceRowNumber: 2,
        rowId: "r-ready-plan",
        raw: makeRawRow({ full_name: "A", phone: "9876543210", plan_name: "Monthly", start_date: "2026-12-01" }),
        parsed: makeParsedRow({
          fullName: "A",
          phone: "9876543210",
          planId: "p-1",
          planName: "Monthly",
          openingPaidAmount: 1000,
          openingDueAmount: 500,
        }),
        status: "VALID",
        reasons: [],
        warnings: ["Expiry date auto-calculated from plan duration"],
      },
      {
        rowIndex: 2,
        sourceRowNumber: 3,
        rowId: "r-ready-unassigned",
        raw: makeRawRow({ full_name: "B", phone: "9876543211" }),
        parsed: makeParsedRow({ fullName: "B", phone: "9876543211", planId: null }),
        status: "VALID",
        reasons: [],
        warnings: [],
      },
      {
        rowIndex: 3,
        sourceRowNumber: 4,
        rowId: "r-in-gym",
        raw: makeRawRow({ full_name: "C", phone: "9876543212" }),
        parsed: makeParsedRow({ fullName: "C", phone: "9876543212" }),
        status: "ALREADY_EXISTS",
        reasons: ["Member with this phone number already exists in this branch"],
      },
      {
        rowIndex: 4,
        sourceRowNumber: 5,
        rowId: "r-in-file",
        raw: makeRawRow({ full_name: "D", phone: "9876543210" }),
        parsed: makeParsedRow({ fullName: "D", phone: "9876543210" }),
        status: "INVALID",
        reasons: ["Duplicate phone number within this import file (matches row 1)"],
      },
      {
        rowIndex: 5,
        sourceRowNumber: 6,
        rowId: "r-defect",
        raw: makeRawRow({ full_name: "E", phone: "9876543214", plan_name: "Monthly", joining_date: "2026-12-01" }),
        parsed: makeParsedRow({ fullName: "E", phone: "9876543214", joiningDate: "2026-12-01" }),
        status: "INVALID",
        reasons: ["Needs confirmation: no Start or Expiry Date provided"],
      },
    ];

    const summary = computeReviewSummaryMetrics(previewRows);
    expect(summary.totalRows).toBe(5);
    expect(summary.readyCount).toBe(2);
    expect(summary.notImportedCount).toBe(3);
    expect(summary.readyCount + summary.notImportedCount).toBe(summary.totalRows);
    expect(summary.warningsCount).toBe(1);
    expect(summary.warningsCount).toBeLessThanOrEqual(summary.readyCount);
    expect(summary.membershipsCount).toBe(1);
    expect(summary.unassignedCount).toBe(1);
    expect(summary.pendingDuesTotal).toBe(500);
    expect(summary.inGymDupCount).toBe(1);
    expect(summary.inFileDupCount).toBe(1);
    expect(summary.defectCount).toBe(1);
    expect(summary.joiningDateFallbackCount).toBe(1);

    const exceptions = buildExceptionRowsFromPreview(previewRows);
    expect(exceptions).toHaveLength(3);
    expect(exceptions[0].importStatus).toBe("Already in GymApra");

    // Server-reconciled result metrics from reconciledResults (no executionResult)
    const reconciledTotals = computeResultMetrics(
      null,
      [
        { rowId: "r-ready-plan", plan_id: "p-1", opening_paid_amount: 1000, opening_due_amount: 500 },
        { rowId: "r-ready-unassigned", plan_id: null, opening_paid_amount: null, opening_due_amount: null },
      ],
      [
        { rowId: "r-ready-plan", normalizedPhone: "9876543210", status: "confirmed_imported", memberId: "m-1", reason: "ok" },
        { rowId: "r-ready-unassigned", normalizedPhone: "9876543211", status: "unverified", reason: "restricted" },
      ]
    );
    expect(reconciledTotals.membersImported).toBe(1);
    expect(reconciledTotals.membershipsCreated).toBe(1);
    expect(reconciledTotals.unassignedImported).toBe(0);
    expect(reconciledTotals.openingPaidTotal).toBe(1000);
    expect(reconciledTotals.pendingDuesTotal).toBe(500);
  });
});
