"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import type { BulkImportExecutionResult } from "@/lib/actions/members";
import type { ReconciliationRowResult } from "@/lib/migration/row-validator";
import {
  NOT_IMPORTED_WORKBOOK_FILENAME_BASE,
  type NotImportedDiagnosticRow,
} from "@/lib/migration/spreadsheet";

export interface MigrationResultStepProps {
  executionResult: BulkImportExecutionResult | null;
  networkInterrupted: boolean;
  isReconciling: boolean;
  reconciledResults: readonly ReconciliationRowResult[] | null;
  isRetrying: boolean;
  metrics: {
    membersImported: number;
    membershipsCreated: number;
    unassignedImported: number;
    openingPaidTotal: number;
    pendingDuesTotal: number;
  };
  exceptionRows: readonly NotImportedDiagnosticRow[];
  exceptionBreakdown: {
    alreadyInGym: number;
    inFileDup: number;
    needFixes: number;
  };
  onDownloadExceptionWorkbook: (format: "xlsx" | "csv") => void;
  onRetryFailedRows: () => void;
  onReconcileStatus: () => void;
  onRetryUnresolvedRows: () => void;
}

export function MigrationResultStep({
  executionResult,
  networkInterrupted,
  isReconciling,
  reconciledResults,
  isRetrying,
  metrics,
  exceptionRows,
  exceptionBreakdown,
  onDownloadExceptionWorkbook,
  onRetryFailedRows,
  onReconcileStatus,
  onRetryUnresolvedRows,
}: MigrationResultStepProps) {
  const failedCount = executionResult?.failedRows.length ?? 0;

  const confirmedImportedCount = reconciledResults
    ? reconciledResults.filter((r) => r.status === "confirmed_imported").length
    : 0;
  const confirmedDuplicateCount = reconciledResults
    ? reconciledResults.filter((r) => r.status === "confirmed_duplicate").length
    : 0;
  const confirmedAbsentCount = reconciledResults
    ? reconciledResults.filter((r) => r.status === "confirmed_absent").length
    : 0;
  const unverifiedCount = reconciledResults
    ? reconciledResults.filter((r) => r.status === "unverified").length
    : 0;
  const outcomeUnknownCount = reconciledResults
    ? reconciledResults.filter((r) => r.status === "outcome_unknown").length
    : 0;
  const unresolvedRetryCount = confirmedAbsentCount + unverifiedCount;

  const previewExceptions = exceptionRows.slice(0, 5);

  return (
    <div className="space-y-4">
      {/* Status Header */}
      {networkInterrupted && !reconciledResults ? (
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-warning-bg border border-warning-border text-warning-foreground inline-flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-base font-bold text-foreground">
              Connection interrupted
            </h3>
            <p className="text-xs text-muted-foreground">
              We couldn&apos;t confirm the server response. Reconcile before retrying so nothing is assumed.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-success-bg border border-success-border text-success-foreground inline-flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-base font-bold text-foreground">
              {reconciledResults ? "Import status reconciled" : "Import complete"}
            </h3>
            <p className="text-xs text-muted-foreground">
              Opening balances are stored separately from Today&apos;s Collection.
            </p>
          </div>
        </div>
      )}

      {/* 4 Server-Reconciled Summary Cards */}
      {(!networkInterrupted || reconciledResults) && (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Members Imported
            </p>
            <p className="text-2xl font-bold text-foreground tabular-nums mt-1">
              {metrics.membersImported}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Memberships Created
            </p>
            <p className="text-2xl font-bold text-foreground tabular-nums mt-1">
              {metrics.membershipsCreated}
            </p>
            {metrics.unassignedImported > 0 && (
              <p className="text-[10.5px] text-muted-foreground mt-0.5 tabular-nums">
                {metrics.unassignedImported} unassigned
              </p>
            )}
          </div>
          <div className="rounded-xl border border-border bg-card p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Opening Paid (₹)
            </p>
            <p className="text-2xl font-bold text-success-foreground tabular-nums mt-1">
              ₹{metrics.openingPaidTotal.toLocaleString("en-IN")}
            </p>
          </div>
          <div className="rounded-xl border border-warning-border bg-warning-bg/50 p-3.5">
            <p className="text-[11px] font-medium text-warning-foreground">
              Pending Dues (₹)
            </p>
            <p className="text-2xl font-bold text-warning-foreground tabular-nums mt-1">
              ₹{metrics.pendingDuesTotal.toLocaleString("en-IN")}
            </p>
          </div>
        </div>
      )}

      {/* Network Interruption / Unknown Outcome Recovery Card */}
      {networkInterrupted && (
        <div className="rounded-xl border border-warning-border bg-warning-bg/50 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-foreground">
                Verify which rows actually reached the database
              </p>
              <p className="text-[11px] text-muted-foreground">
                Uses safe read-only reconciliation with your existing access level.
              </p>
            </div>
            <button
              type="button"
              disabled={isReconciling}
              onClick={onReconcileStatus}
              className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isReconciling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Reconcile Import Status</span>
            </button>
          </div>

          {reconciledResults && (
            <div className="rounded-lg border border-border bg-card p-3 space-y-2 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 tabular-nums">
                <div>
                  <span className="text-muted-foreground">Confirmed imported:</span>{" "}
                  <strong className="text-success-foreground">{confirmedImportedCount}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Confirmed duplicate:</span>{" "}
                  <strong className="text-warning-foreground">{confirmedDuplicateCount}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Confirmed absent:</span>{" "}
                  <strong className="text-foreground">{confirmedAbsentCount}</strong>
                </div>
                {unverifiedCount > 0 && (
                  <div className="col-span-2 sm:col-span-3 text-warning-foreground">
                    <strong>{unverifiedCount}</strong> unverified — Not visible in accessible
                    branches — retry safely with idempotency.
                  </div>
                )}
                {outcomeUnknownCount > 0 && (
                  <div className="col-span-2 sm:col-span-3 text-destructive-foreground font-medium">
                    <strong>{outcomeUnknownCount}</strong> Outcome unknown — try reconciling again.
                  </div>
                )}
              </div>

              {unresolvedRetryCount > 0 && (
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    disabled={isRetrying}
                    onClick={onRetryUnresolvedRows}
                    className="h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isRetrying ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Retry {unresolvedRetryCount} Unresolved Rows</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Primary Exception Download Card (Pre-import not-imported + RPC skipped + reconciled duplicates) */}
      {exceptionRows.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-lg bg-warning-bg border border-warning-border text-warning-foreground inline-flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">
                  {NOT_IMPORTED_WORKBOOK_FILENAME_BASE}.xlsx
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                  {exceptionRows.length} record{exceptionRows.length === 1 ? "" : "s"} · Editable Excel workbook
                </p>
              </div>
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              {exceptionBreakdown.alreadyInGym} already in GymApra ·{" "}
              {exceptionBreakdown.inFileDup} duplicate in file ·{" "}
              {exceptionBreakdown.needFixes} need fixes
            </div>
          </div>

          {previewExceptions.length > 0 && (
            <div className="divide-y divide-divider rounded-lg border border-border bg-card-elevated/40 overflow-hidden">
              {previewExceptions.map((item) => (
                <div
                  key={`${item.rowId}-${item.importStatus}`}
                  className="px-3 py-2 text-[11.5px] flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-semibold text-foreground">
                      {item.raw.full_name || "Unnamed"}
                    </span>
                    <span className="text-muted-foreground font-mono ml-1.5">
                      {item.raw.phone || "—"}
                    </span>
                  </div>
                  <span className="text-warning-foreground truncate max-w-full sm:max-w-[55%]">
                    {item.reason}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onDownloadExceptionWorkbook("xlsx")}
              className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Download Not Imported Members (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => onDownloadExceptionWorkbook("csv")}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
            >
              Download .csv instead
            </button>
          </div>

          <p className="text-[11px] text-muted-foreground">
            Fix the highlighted rows in Excel and re-upload — already-imported members will not duplicate.
          </p>
        </div>
      )}

      {/* Separate Technical Error Card (ONLY when RPC returns `failed` rows) */}
      {failedCount > 0 && (
        <div className="rounded-xl border border-destructive-border bg-destructive-bg/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="w-4 h-4 text-destructive-foreground shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-foreground">
                Technical error — your data does not need editing
              </p>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {failedCount} row{failedCount === 1 ? "" : "s"} could not be saved due to a server error.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isRetrying}
            onClick={onRetryFailedRows}
            className="h-9 px-3.5 rounded-lg bg-destructive hover:opacity-90 text-destructive-foreground border border-destructive-border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
          >
            {isRetrying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Retry {failedCount} Failed Rows</span>
          </button>
        </div>
      )}
    </div>
  );
}
