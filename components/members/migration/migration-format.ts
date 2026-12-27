import type { PreviewImportRow, BulkImportExecutionResult } from "@/lib/actions/members";
import {
  computeMigrationCounts,
  type ReconciliationRowResult,
} from "@/lib/migration/row-validator";
import type { NotImportedDiagnosticRow } from "@/lib/migration/spreadsheet";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatShortDateLabel(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";
  const y = iso.slice(2, 4);
  const m = Number.parseInt(iso.slice(5, 7), 10);
  const d = Number.parseInt(iso.slice(8, 10), 10);
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1] || ""} ${y}`.trim();
}

export function formatMoneyOrDash(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }
  return `₹${amount.toLocaleString("en-IN")}`;
}

export interface ReviewSummaryMetrics {
  totalRows: number;
  readyCount: number;
  warningsCount: number;
  notImportedCount: number;
  membershipsCount: number;
  unassignedCount: number;
  pendingDuesTotal: number;
  openingPaidTotal: number;
  inGymDupCount: number;
  inFileDupCount: number;
  defectCount: number;
  joiningDateFallbackCount: number;
}

/**
 * Strict non-exclusive summary metrics for Step 2 (Review & Confirm):
 * - `readyCount + notImportedCount === totalRows`
 * - `warningsCount <= readyCount` (strict subset of Ready)
 */
export function computeReviewSummaryMetrics(
  rows: ReadonlyArray<
    Pick<PreviewImportRow, "status" | "reasons" | "warnings" | "parsed" | "raw">
  >
): ReviewSummaryMetrics {
  const counts = computeMigrationCounts(
    rows.map((r) => ({
      status: r.status,
      warnings: r.warnings ?? [],
    }))
  );

  let membershipsCount = 0;
  let unassignedCount = 0;
  let pendingDuesTotal = 0;
  let openingPaidTotal = 0;
  let inGymDupCount = 0;
  let inFileDupCount = 0;
  let defectCount = 0;
  let joiningDateFallbackCount = 0;

  for (const r of rows) {
    if (r.status === "VALID") {
      if (r.parsed.planId) membershipsCount += 1;
      else unassignedCount += 1;

      if ((r.parsed.openingDueAmount ?? 0) > 0) {
        pendingDuesTotal += r.parsed.openingDueAmount ?? 0;
      }
      if ((r.parsed.openingPaidAmount ?? 0) > 0) {
        openingPaidTotal += r.parsed.openingPaidAmount ?? 0;
      }
    } else if (r.status === "ALREADY_EXISTS") {
      inGymDupCount += 1;
    } else {
      const joinedReasons = r.reasons.join(" ");
      if (/duplicate phone number within this import file/i.test(joinedReasons)) {
        inFileDupCount += 1;
      } else {
        defectCount += 1;
      }
    }

    // Count rows that have a plan, no Start Date, no Expiry Date, and a valid Joining Date
    const hasPlan = Boolean((r.raw.plan_name || "").trim());
    const missingStartAndExpiry =
      !(r.raw.start_date || "").trim() && !(r.raw.expiry_date || "").trim();
    const hasJoining = Boolean(r.parsed.joiningDate || (r.raw.joining_date || "").trim());
    if (hasPlan && missingStartAndExpiry && hasJoining) {
      joiningDateFallbackCount += 1;
    }
  }

  return {
    totalRows: counts.total,
    readyCount: counts.ready,
    warningsCount: counts.warnings,
    notImportedCount: counts.notImported,
    membershipsCount,
    unassignedCount,
    pendingDuesTotal: Math.round(pendingDuesTotal * 100) / 100,
    openingPaidTotal: Math.round(openingPaidTotal * 100) / 100,
    inGymDupCount,
    inFileDupCount,
    defectCount,
    joiningDateFallbackCount,
  };
}

export interface ServerResultMetrics {
  membersImported: number;
  membershipsCreated: number;
  unassignedImported: number;
  openingPaidTotal: number;
  pendingDuesTotal: number;
}

/**
 * Computes Step 3 totals strictly from actual server/RPC outcomes (`imported` or
 * reconciled `confirmed_imported`), never from submitted counts.
 */
export function computeResultMetrics(
  execution: BulkImportExecutionResult | null,
  submittedPayloads: ReadonlyArray<{
    rowId: string;
    plan_id: string | null;
    opening_paid_amount: number | null;
    opening_due_amount: number | null;
  }>,
  reconciledResults?: ReadonlyArray<ReconciliationRowResult>
): ServerResultMetrics {
  const importedIds = new Set<string>();

  if (execution) {
    for (const r of execution.rowResults) {
      if (r.status === "imported") {
        importedIds.add(r.rowId);
      }
    }
  }

  if (reconciledResults) {
    for (const rec of reconciledResults) {
      if (rec.status === "confirmed_imported") {
        importedIds.add(rec.rowId);
      }
    }
  }

  let membershipsCreated = 0;
  let unassignedImported = 0;
  let openingPaidTotal = 0;
  let pendingDuesTotal = 0;

  for (const p of submittedPayloads) {
    if (!importedIds.has(p.rowId)) continue;
    if (p.plan_id) membershipsCreated += 1;
    else unassignedImported += 1;
    if ((p.opening_paid_amount ?? 0) > 0) {
      openingPaidTotal += p.opening_paid_amount ?? 0;
    }
    if ((p.opening_due_amount ?? 0) > 0) {
      pendingDuesTotal += p.opening_due_amount ?? 0;
    }
  }

  return {
    membersImported: importedIds.size,
    membershipsCreated,
    unassignedImported,
    openingPaidTotal: Math.round(openingPaidTotal * 100) / 100,
    pendingDuesTotal: Math.round(pendingDuesTotal * 100) / 100,
  };
}

export function suggestFixForReason(reason: string): string {
  const r = reason.toLowerCase();
  if (r.includes("already exists") || r.includes("duplicate in gym")) {
    return "Verify member already exists or update phone number";
  }
  if (r.includes("duplicate phone number within this import file")) {
    return "Remove duplicate row or correct phone number";
  }
  if (r.includes("phone")) {
    return "Enter a valid 10-digit Indian mobile number";
  }
  if (r.includes("needs confirmation")) {
    return "Provide Start/Expiry Date or confirm Joining Date as Start Date";
  }
  if (r.includes("missing start date")) {
    return "Add a valid Start Date or Expiry Date";
  }
  if (r.includes("plan")) {
    return "Enter a matching active plan name or leave membership fields blank";
  }
  if (r.includes("opening amounts") || r.includes("cannot exceed")) {
    return "Ensure Amount to Pay = Previously Paid + Pending Dues";
  }
  if (r.includes("negative") || r.includes("invalid amount")) {
    return "Enter a non-negative number or leave blank";
  }
  if (r.includes("date")) {
    return "Use DD-MM-YYYY or YYYY-MM-DD date format";
  }
  return "Review row data and re-upload";
}

export function buildExceptionRowsFromPreview(
  previewRows: ReadonlyArray<PreviewImportRow>
): NotImportedDiagnosticRow[] {
  return previewRows
    .filter((r) => r.status !== "VALID")
    .map((r) => {
      const reason = r.reasons.join(" | ") || "Validation error";
      return {
        rowId: r.rowId,
        raw: r.raw,
        importStatus:
          r.status === "ALREADY_EXISTS" ? "Already in GymApra" : "Not Imported",
        reason,
        suggestedFix: suggestFixForReason(reason),
      };
    });
}
