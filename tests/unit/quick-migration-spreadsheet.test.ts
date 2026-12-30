import { describe, it, expect } from "vitest";
import { strToU8, zipSync } from "fflate";
import {
  CANONICAL_MIGRATION_HEADERS,
  MAX_DECOMPRESSED_WORKSHEET_BYTES,
  MAX_IMPORT_ROWS,
  buildMigrationXlsxBytes,
  parseMigrationSpreadsheet,
  parseStrictMigrationDate,
  parseStrictMigrationMoney,
  sanitizeMigrationCsvCell,
  serializeMigrationCsv,
} from "@/lib/migration/spreadsheet";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
} from "@/lib/utils/membership-dues";
import { isMembershipValidForAttendance } from "@/lib/utils";
import {
  canRunQuickMigration,
  getQuickMigrationAuthorizedBranches,
} from "@/lib/auth/migration-access";

describe("QM-01 Spreadsheet Parser, XLSX Writer & Financial/Lifecycle Rules", () => {
  it("parses CSV with quoted fields, BOM, Indian phones, and blank unknown financial cells", async () => {
    const csv =
      "\uFEFFFull Name,Phone,Email,Joining Date,Membership Plan,Start Date,Expiry Date,Amount to Pay,Previously Paid,Pending Dues,Notes\n" +
      '"Sharma, Rahul",+91 98765 43210,rahul@example.com,2026-09-01,Monthly Standard,2026-11-01,2026-11-30,1500,1000,500,"Locker 4, AM"\n' +
      "Anita Verma,09876543211,,15 Mar 2026,Quarterly Pass,2026-10-01,2026-12-29,,,,Unknown balance left blank\n";

    const parsed = await parseMigrationSpreadsheet({
      fileName: "members.csv",
      bytes: strToU8(csv),
    });

    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;

    expect(parsed.fileType).toBe("csv");
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].raw.full_name).toBe("Sharma, Rahul");
    expect(parsed.rows[0].raw.phone).toBe("+91 98765 43210");
    expect(parsed.rows[0].raw.notes).toBe("Locker 4, AM");

    // Blank financials remain empty strings -> null on server, never "0"
    expect(parsed.rows[1].raw.agreed_fee).toBe("");
    expect(parsed.rows[1].raw.opening_paid_amount).toBe("");
    expect(parsed.rows[1].raw.opening_due_amount).toBe("");
    expect(parseStrictMigrationMoney(parsed.rows[1].raw.opening_due_amount)).toEqual({
      valid: true,
      amount: null,
      canonicalString: null,
    });
  });

  it("generates and round-trip parses a genuine .xlsx workbook preserving phone numbers & blanks", async () => {
    const rows = [
      [
        "Priya Patel",
        "9876543210",
        "priya@example.com",
        "2026-01-10",
        "Quarterly Plan",
        "2026-10-01",
        "2026-12-29",
        3000,
        2000,
        1000,
        "Morning batch",
      ],
      [
        "Aman Gupta",
        "+91 98765 43212",
        "",
        "",
        "Monthly Plan",
        "2099-01-01",
        "2099-01-30",
        "",
        "",
        "",
        "Future start with unknown balance",
      ],
    ];

    const xlsxBytes = buildMigrationXlsxBytes({
      headers: [...CANONICAL_MIGRATION_HEADERS],
      rows,
      sheetName: "Members",
    });

    const parsed = await parseMigrationSpreadsheet({
      fileName: "members.xlsx",
      bytes: xlsxBytes,
    });

    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;

    expect(parsed.fileType).toBe("xlsx");
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].raw.phone).toBe("9876543210");
    expect(parsed.rows[0].raw.agreed_fee).toBe("3000");
    expect(parsed.rows[1].raw.phone).toBe("+91 98765 43212");
    expect(parsed.rows[1].raw.opening_due_amount).toBe("");
  });

  it("rejects ambiguous numeric dates (03/04/2026), impossible dates, and oversized ZIP bombs", async () => {
    expect(parseStrictMigrationDate("2026-03-04")).toEqual({
      valid: true,
      isoDate: "2026-03-04",
    });
    expect(parseStrictMigrationDate("04 Mar 2026")).toEqual({
      valid: true,
      isoDate: "2026-03-04",
    });
    expect(parseStrictMigrationDate("03/04/2026").valid).toBe(false);
    expect(parseStrictMigrationDate("2026-02-30").valid).toBe(false);

    // Oversized decompressed XML worksheet exceeding MAX_DECOMPRESSED_WORKSHEET_BYTES (8 MB)
    const hugePayload = "A".repeat(MAX_DECOMPRESSED_WORKSHEET_BYTES + 1024);
    const bombZip = zipSync(
      { "xl/worksheets/sheet1.xml": strToU8(hugePayload) },
      { level: 9 }
    );
    expect(bombZip.byteLength).toBeLessThan(2 * 1024 * 1024); // Small compressed size

    const bombRes = await parseMigrationSpreadsheet({
      fileName: "bomb.xlsx",
      bytes: bombZip,
    });
    expect(bombRes.valid).toBe(false);
    if (!bombRes.valid) {
      expect(bombRes.error).toContain("8 MB limit");
    }
  });

  it("sanitizes spreadsheet formulas in retry CSV while keeping +91 phone numbers re-uploadable", async () => {
    expect(sanitizeMigrationCsvCell("=CMD()")).toBe(`"'=CMD()"`);
    expect(sanitizeMigrationCsvCell("+91 98765 43210")).toBe('"+91 98765 43210"');

    const failedCsv = serializeMigrationCsv(
      [...CANONICAL_MIGRATION_HEADERS],
      [
        [
          "Meera Nair",
          "+91 98765 43210",
          "",
          "2026-02-15",
          "Monthly Standard",
          "2026-11-01",
          "2026-11-30",
          "1500",
          "1000",
          "500",
          "Retry clean",
        ],
      ]
    );
    const reparsed = await parseMigrationSpreadsheet({
      fileName: "retry.csv",
      bytes: strToU8(failedCsv),
    });
    expect(reparsed.valid).toBe(true);
    if (reparsed.valid) {
      expect(reparsed.rows[0].raw.phone).toBe("+91 98765 43210");
      expect(reparsed.rows[0].raw.opening_due_amount).toBe("500");
    }
  });

  it("measures 500-row XLSX build + parse latency well within limits", async () => {
    const fiveHundredRows = Array.from({ length: MAX_IMPORT_ROWS }, (_, i) => [
      `Member ${i + 1}`,
      `98765${String(i).padStart(5, "0")}`,
      `member${i + 1}@example.com`,
      "2026-01-10",
      "Monthly Standard",
      "2026-11-01",
      "2026-11-30",
      1500,
      1000,
      500,
      `Row ${i + 1}`,
    ]);

    const t0 = performance.now();
    const xlsxBytes = buildMigrationXlsxBytes({
      headers: [...CANONICAL_MIGRATION_HEADERS],
      rows: fiveHundredRows,
    });
    const parsed = await parseMigrationSpreadsheet({
      fileName: "500-members.xlsx",
      bytes: xlsxBytes,
    });
    const elapsedMs = performance.now() - t0;

    expect(parsed.valid).toBe(true);
    if (parsed.valid) {
      expect(parsed.rows).toHaveLength(500);
    }
    expect(xlsxBytes.byteLength).toBeLessThan(2 * 1024 * 1024);
    expect(elapsedMs).toBeLessThan(5000);
    console.info(
      `[benchmark] 500-row XLSX roundtrip (${xlsxBytes.byteLength} bytes): ${elapsedMs.toFixed(1)} ms`
    );
  });

  it("computes migrated opening balances without fabricating 0 and tracks post-migration payments", () => {
    // Unknown opening balance -> currentDue === null, isBalanceKnown === false
    const unknown = computeMembershipFinancials({
      agreedFee: null,
      openingPaidAmount: null,
      openingDueAmount: null,
      planPrice: 1500,
      verifiedPaymentsTotal: 0,
      memberImportedAt: "2026-11-01T10:00:00Z",
    });
    expect(unknown.isBalanceKnown).toBe(false);
    expect(unknown.currentDue).toBeNull();

    // Known opening due minus verified collection after migration
    const reconciled = computeMembershipFinancials({
      agreedFee: 3000,
      openingPaidAmount: 2000,
      openingDueAmount: 1000,
      planPrice: 3500, // plan catalog change must NOT overwrite agreedFee
      verifiedPaymentsTotal: 400,
      memberImportedAt: "2026-11-01T10:00:00Z",
    });
    expect(reconciled.isBalanceKnown).toBe(true);
    expect(reconciled.currentDue).toBe(600);
    expect(reconciled.effectiveAgreedFee).toBe(3000);

    // Upcoming membership blocks early attendance check-in
    const lifecycle = classifyMembershipLifecycle({
      status: "active",
      startDate: "2026-12-20",
      endDate: "2027-01-19",
      todayIST: "2026-12-14",
    });
    expect(lifecycle.isUpcoming).toBe(true);
    expect(lifecycle.isActiveNow).toBe(false);

    const gate = isMembershipValidForAttendance(
      {
        status: "active",
        start_date: "2026-12-20",
        end_date: "2027-01-19",
      },
      "2026-12-14"
    );
    expect(gate.isValid).toBe(false);
    expect(gate.isUpcoming).toBe(true);
    expect(gate.reason).toContain("starts on 2026-12-20");
  });

  it("enforces fail-closed branch access for managers and excludes staff/trainer/partner", () => {
    const b1 = { id: "b1", name: "Branch 1", is_active: true };
    const b2 = { id: "b2", name: "Branch 2", is_active: true };

    expect(
      canRunQuickMigration({
        role: "staff",
        gymUser: { id: "1", status: "active", role: "staff", user_branch_access: [{ branch_id: "b1" }] },
      })
    ).toBe(false);

    expect(
      getQuickMigrationAuthorizedBranches({
        role: "manager",
        gymUser: { id: "2", status: "active", role: "manager", user_branch_access: [] },
        branches: [b1, b2],
      })
    ).toEqual([]);

    expect(
      getQuickMigrationAuthorizedBranches({
        role: "manager",
        gymUser: { id: "3", status: "active", role: "manager", user_branch_access: [{ branch_id: "b2" }] },
        branches: [b1, b2],
      })
    ).toEqual([b2]);
  });

  it("QM-01: preserves data export End Date column, accepts legacy End Date override, and rejects missing contact/bad financials", async () => {
    const {
      OFFICIAL_TEMPLATE_HEADERS,
      buildNotImportedWorkbookData,
      parseMigrationSpreadsheet,
    } = await import("@/lib/migration/spreadsheet");
    const { validateMigrationRows } = await import("@/lib/migration/row-validator");

    expect(OFFICIAL_TEMPLATE_HEADERS).toEqual([
      "Member Name",
      "Phone Number",
      "WhatsApp Number",
      "Membership Plan",
      "Start Date",
      "Paid",
      "Pending Dues",
    ]);

    // Data export still preserves historical End Date
    const exportData = buildNotImportedWorkbookData([
      {
        rowId: "exp-1",
        raw: {
          full_name: "Legacy Member",
          phone: "9876543210",
          email: "legacy@example.com",
          joining_date: "01-10-2026",
          plan_name: "Monthly",
          start_date: "01-10-2026",
          expiry_date: "25-10-2026",
          agreed_fee: "3000",
          opening_paid_amount: "3000",
          opening_due_amount: "0",
          payment_status: "Paid",
          notes: "Custom historical end",
        },
        importStatus: "Skipped",
        reason: "Duplicate",
        suggestedFix: "Review",
      },
    ]);
    expect(exportData.headers).toContain("End Date");
    expect(exportData.matrix[0][exportData.headers.indexOf("End Date")]).toBe("25-10-2026");

    // Legacy sheet with explicit End Date override + optional columns stays preserved verbatim
    const legacyCsv =
      "Member Name,Phone,Plan,Start Date,End Date,Agreed Fee,Email,Joining Date,Payment Status,Notes\n" +
      "Legacy User,9876543201,Monthly,01-12-2026,20-12-2026,2800,a@b.com,01-12-2026,Paid,Override note";
    const parsedLegacy = await parseMigrationSpreadsheet({
      fileName: "legacy.csv",
      bytes: new TextEncoder().encode(legacyCsv),
    });
    expect(parsedLegacy.valid).toBe(true);
    if (parsedLegacy.valid) {
      const validated = validateMigrationRows({
        inputs: parsedLegacy.rows,
        activePlans: [{ id: "p-1", name: "Monthly", duration_days: 30, price: 3000 }],
        todayIST: "2026-12-29",
      });
      expect(validated[0].status).toBe("VALID");
      expect(validated[0].parsed.endDate).toBe("2026-12-20");
      expect(validated[0].parsed.agreedFee).toBe(2800);
    }

    // Invalid rows: both phone & whatsapp blank; negative/contradictory amounts; bad date; duplicate via WhatsApp fallback
    const invalidValidated = validateMigrationRows({
      inputs: [
        {
          rowId: "i-1",
          sourceRowNumber: 2,
          raw: { full_name: "No Contact", phone: "", whatsapp_number: "", email: "", joining_date: "", plan_name: "", start_date: "", expiry_date: "", agreed_fee: "", opening_paid_amount: "", opening_due_amount: "", payment_status: "", notes: "" },
        },
        {
          rowId: "i-2",
          sourceRowNumber: 3,
          raw: { full_name: "Neg Amt", phone: "9876543202", email: "", joining_date: "", plan_name: "Monthly", start_date: "01-12-2026", expiry_date: "", agreed_fee: "", opening_paid_amount: "-100", opening_due_amount: "0", payment_status: "", notes: "" },
        },
        {
          rowId: "i-3",
          sourceRowNumber: 4,
          raw: { full_name: "Bad Date", phone: "9876543203", email: "", joining_date: "", plan_name: "Monthly", start_date: "31-02-2026", expiry_date: "", agreed_fee: "", opening_paid_amount: "", opening_due_amount: "", payment_status: "", notes: "" },
        },
        {
          rowId: "i-4",
          sourceRowNumber: 5,
          raw: { full_name: "Primary Phone", phone: "9876543204", email: "", joining_date: "", plan_name: "", start_date: "", expiry_date: "", agreed_fee: "", opening_paid_amount: "", opening_due_amount: "", payment_status: "", notes: "" },
        },
        {
          rowId: "i-5",
          sourceRowNumber: 6,
          raw: { full_name: "WA Dup", phone: "", whatsapp_number: "+91 98765 43204", email: "", joining_date: "", plan_name: "", start_date: "", expiry_date: "", agreed_fee: "", opening_paid_amount: "", opening_due_amount: "", payment_status: "", notes: "" },
        },
      ],
      activePlans: [{ id: "p-1", name: "Monthly", duration_days: 30, price: 3000 }],
      todayIST: "2026-12-29",
    });

    expect(invalidValidated[0].status).toBe("INVALID");
    expect(invalidValidated[1].status).toBe("INVALID");
    expect(invalidValidated[2].status).toBe("INVALID");
    expect(invalidValidated[3].status).toBe("VALID");
    expect(invalidValidated[4].status).toBe("INVALID");
    expect(invalidValidated[4].isInFileDuplicate).toBe(true);
  });
});
