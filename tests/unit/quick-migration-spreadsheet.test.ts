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
});
