"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import type {
  DetectedPlanSummary,
  PreviewImportRow,
  StandardPlanCreateInput,
} from "@/lib/actions/members";
import {
  STANDARD_PLAN_BY_BUCKET,
  type ActiveBranchPlanRef,
  type PlanDurationBucket,
} from "@/lib/migration/plan-intent";
import { FilterPillBar } from "@/components/ui/filter-pill-bar";
import {
  formatMoneyOrDash,
  formatShortDateLabel,
  type ReviewSummaryMetrics,
} from "./migration-format";

export type ReviewInspectFilter = "all" | "ready" | "warnings" | "not_imported";

const PAGE_SIZE = 50;

export interface DurationGroupSummary {
  bucket: PlanDurationBucket;
  rowCount: number;
  selectedPlanId: string;
}

export interface MigrationReviewStepProps {
  activePlans: readonly ActiveBranchPlanRef[];
  detectedPlans: readonly DetectedPlanSummary[];
  suggestedStandardPlans: readonly StandardPlanCreateInput[];
  durationGroups: readonly DurationGroupSummary[];
  planMappings: Record<string, string>;
  planPriceDrafts: Record<string, string>;
  isCreatingPlans: boolean;
  isPreviewing: boolean;
  useJoiningDateAsStart: boolean;
  onUseJoiningDateChange: (checked: boolean) => void;
  onPlanPriceDraftChange: (bucket: string, value: string) => void;
  onCreateSuggestedPlans: () => void;
  onOverridePlanMapping: (normalizedKey: string, value: string) => void;
  onDurationGroupMapping: (bucket: PlanDurationBucket, planId: string) => void;
  summary: ReviewSummaryMetrics;
  rows: readonly PreviewImportRow[];
  inspectOpen: boolean;
  onInspectToggle: () => void;
}

function getRowBadge(row: PreviewImportRow): { label: string; cls: string } {
  if (row.status === "VALID") {
    if ((row.warnings?.length ?? 0) > 0) {
      return {
        label: "Ready · Warning",
        cls: "bg-warning-bg text-warning-foreground border-warning-border",
      };
    }
    return {
      label: "Ready",
      cls: "bg-success-bg text-success-foreground border-success-border",
    };
  }
  if (row.status === "ALREADY_EXISTS") {
    return {
      label: "Already in GymApra",
      cls: "bg-warning-bg text-warning-foreground border-warning-border",
    };
  }
  if (
    row.reasons.some((r) =>
      /duplicate phone number within this import file/i.test(r)
    )
  ) {
    return {
      label: "Duplicate in file",
      cls: "bg-warning-bg text-warning-foreground border-warning-border",
    };
  }
  return {
    label: "Not Imported",
    cls: "bg-destructive-bg text-destructive-foreground border-destructive-border",
  };
}

export function MigrationReviewStep({
  activePlans,
  detectedPlans,
  suggestedStandardPlans,
  durationGroups,
  planMappings,
  planPriceDrafts,
  isCreatingPlans,
  isPreviewing,
  useJoiningDateAsStart,
  onUseJoiningDateChange,
  onPlanPriceDraftChange,
  onCreateSuggestedPlans,
  onOverridePlanMapping,
  onDurationGroupMapping,
  summary,
  rows,
  inspectOpen,
  onInspectToggle,
}: MigrationReviewStepProps) {
  const [inspectFilter, setInspectFilter] = useState<ReviewInspectFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);

  const unknownPlans = useMemo(
    () =>
      detectedPlans.filter(
        (dp) => dp.source === "needs_plan" || Boolean(planMappings[dp.normalizedKey])
      ),
    [detectedPlans, planMappings]
  );

  const hasMappingHelpers =
    unknownPlans.length > 0 ||
    suggestedStandardPlans.length > 0 ||
    durationGroups.length > 0 ||
    summary.joiningDateFallbackCount > 0;

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (inspectFilter === "ready" && r.status !== "VALID") return false;
      if (
        inspectFilter === "warnings" &&
        !(r.status === "VALID" && (r.warnings?.length ?? 0) > 0)
      ) {
        return false;
      }
      if (inspectFilter === "not_imported" && r.status === "VALID") return false;
      if (q) {
        const name = (r.parsed.fullName || r.raw.full_name || "").toLowerCase();
        const phone = (r.parsed.phone || r.raw.phone || "").toLowerCase();
        if (!name.includes(q) && !phone.includes(q)) return false;
      }
      return true;
    });
  }, [rows, inspectFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageRows = filteredRows.slice(startIdx, startIdx + PAGE_SIZE);

  return (
    <div className="space-y-4">
      <p className="text-xs font-medium text-muted-foreground tabular-nums">
        {summary.totalRows} uploaded record{summary.totalRows === 1 ? "" : "s"}
      </p>

      {/* Hero 2-Card Summary (Strict Non-Exclusive Counts) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Card 1: Ready to Import */}
        <div className="rounded-2xl border border-success-border bg-success-bg/50 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success-foreground">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Ready to Import</span>
            </span>
            {summary.warningsCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-warning-border bg-warning-bg text-warning-foreground text-[10.5px] font-semibold tabular-nums">
                <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Includes {summary.warningsCount} with warnings</span>
              </span>
            )}
          </div>
          <p className="text-3xl font-bold text-foreground tabular-nums leading-none">
            {summary.readyCount}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {summary.membershipsCount} with membership · {summary.unassignedCount} unassigned · ₹
            {summary.pendingDuesTotal.toLocaleString("en-IN")} pending dues
          </p>
        </div>

        {/* Card 2: Not Imported */}
        <div className="rounded-2xl border border-border bg-card-elevated p-4 space-y-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <AlertTriangle className="w-4 h-4 text-warning-foreground shrink-0" aria-hidden="true" />
            <span>Not Imported</span>
          </span>
          <p className="text-3xl font-bold text-foreground tabular-nums leading-none">
            {summary.notImportedCount}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {summary.inGymDupCount} already in GymApra · {summary.inFileDupCount} duplicate in file ·{" "}
            {summary.defectCount} need fixes
          </p>
          <p className="text-[11px] font-medium text-warning-foreground">
            Editable Excel file provided after import.
          </p>
        </div>
      </div>

      {/* Conditional Targeted Mapping Helpers */}
      {hasMappingHelpers && (
        <div className="rounded-xl border border-border bg-card p-3.5 space-y-3.5">
          {/* Missing standard plans 1-click creator */}
          {suggestedStandardPlans.length > 0 && (
            <div className="rounded-lg border border-warning-border bg-warning-bg/40 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Sparkles className="w-4 h-4 text-warning-foreground shrink-0" aria-hidden="true" />
                  <span>Missing standard plans in this branch</span>
                </div>
                <button
                  type="button"
                  disabled={isCreatingPlans || isPreviewing}
                  onClick={onCreateSuggestedPlans}
                  className="h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isCreatingPlans && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>Create Missing Standard Plans</span>
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {suggestedStandardPlans.map((sp) => (
                  <label
                    key={sp.bucket}
                    className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] flex flex-col gap-1"
                  >
                    <span className="font-semibold text-foreground truncate">
                      {sp.name} ({sp.durationDays}d)
                    </span>
                    <div className="flex items-center gap-1">
                      <span className="text-muted-foreground">₹</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={planPriceDrafts[sp.bucket] ?? String(sp.price)}
                        onChange={(e) =>
                          onPlanPriceDraftChange(
                            sp.bucket,
                            e.target.value.replace(/[^\d.]/g, "")
                          )
                        }
                        className="w-full bg-input-bg border border-input rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums text-foreground"
                      />
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Distinct unknown plan labels -> separate SelectField per unique label */}
          {unknownPlans.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground">
                Match plan names from your file
              </p>
              <div className="divide-y divide-divider rounded-lg border border-border overflow-hidden">
                {unknownPlans.map((dp) => {
                  const selectVal =
                    planMappings[dp.normalizedKey] ||
                    (dp.source === "unassigned"
                      ? "__unassigned__"
                      : dp.matchedPlanId || "");
                  return (
                    <div
                      key={dp.normalizedKey}
                      className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-card"
                    >
                      <div className="text-xs min-w-0">
                        <span className="font-semibold text-foreground">
                          &ldquo;{dp.rawLabel}&rdquo;
                        </span>
                        <span className="text-muted-foreground ml-1.5 tabular-nums">
                          {dp.rowCount} row{dp.rowCount === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="w-full sm:w-[220px] shrink-0">
                        <select
                          aria-label={`Map plan ${dp.rawLabel}`}
                          value={selectVal}
                          disabled={isPreviewing || isCreatingPlans}
                          onChange={(e) =>
                            onOverridePlanMapping(dp.normalizedKey, e.target.value)
                          }
                          className="w-full h-8 px-2 rounded-lg border border-input bg-input-bg text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer disabled:opacity-60"
                        >
                          <option value="" disabled className="bg-popover text-popover-foreground">
                            Choose plan…
                          </option>
                          {activePlans.map((ap) => (
                            <option key={ap.id} value={ap.id} className="bg-popover text-popover-foreground">
                              {ap.name} (₹{ap.price.toLocaleString("en-IN")})
                            </option>
                          ))}
                          <option value="__unassigned__" className="bg-popover text-popover-foreground">
                            Leave unassigned
                          </option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Blank-plan rows grouped by unambiguous duration bucket (1m/3m/6m/12m) */}
          {durationGroups.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground">
                Choose a plan for rows with dates only
              </p>
              <div className="divide-y divide-divider rounded-lg border border-border overflow-hidden">
                {durationGroups.map((group) => {
                  const def = STANDARD_PLAN_BY_BUCKET[group.bucket];
                  return (
                    <div
                      key={group.bucket}
                      className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-card"
                    >
                      <div className="text-xs min-w-0">
                        <span className="font-semibold text-foreground">
                          {def.name} ({def.durationDays} days)
                        </span>
                        <span className="text-muted-foreground ml-1.5 tabular-nums">
                          {group.rowCount} row{group.rowCount === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="w-full sm:w-[220px] shrink-0">
                        <select
                          aria-label={`Map ${group.bucket} duration rows`}
                          value={group.selectedPlanId}
                          disabled={isPreviewing || isCreatingPlans}
                          onChange={(e) =>
                            onDurationGroupMapping(group.bucket, e.target.value)
                          }
                          className="w-full h-8 px-2 rounded-lg border border-input bg-input-bg text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer disabled:opacity-60"
                        >
                          <option value="" disabled className="bg-popover text-popover-foreground">
                            Choose plan…
                          </option>
                          {activePlans.map((ap) => (
                            <option key={ap.id} value={ap.id} className="bg-popover text-popover-foreground">
                              {ap.name} (₹{ap.price.toLocaleString("en-IN")})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Opt-in Joining Date fallback (unchecked by default) */}
          {summary.joiningDateFallbackCount > 0 && (
            <label className="flex items-start gap-2.5 rounded-lg border border-border bg-card-elevated px-3 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={useJoiningDateAsStart}
                disabled={isPreviewing}
                onChange={(e) => onUseJoiningDateChange(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border-strong accent-primary shrink-0"
              />
              <span className="text-xs text-foreground leading-snug">
                Use Joining Date as Membership Start Date for{" "}
                <strong className="tabular-nums">
                  {summary.joiningDateFallbackCount}
                </strong>{" "}
                row{summary.joiningDateFallbackCount === 1 ? "" : "s"} missing both Start and Expiry Date
              </span>
            </label>
          )}
        </div>
      )}

      {/* Optional Read-Only Row Inspection (Collapsed by Default) */}
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={onInspectToggle}
          className="h-9 px-3 rounded-lg border border-border bg-card hover:bg-hover text-xs font-semibold text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Inspect rows (optional)</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${inspectOpen ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>

        {inspectOpen && (
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0 overflow-x-auto pb-0.5">
                <FilterPillBar
                  ariaLabel="Filter inspected rows"
                  value={inspectFilter}
                  onChange={(val) => {
                    setInspectFilter(val);
                    setPage(1);
                  }}
                  items={[
                    { id: "all", label: `All (${summary.totalRows})` },
                    { id: "ready", label: `Ready (${summary.readyCount})` },
                    { id: "warnings", label: `Warnings (${summary.warningsCount})` },
                    {
                      id: "not_imported",
                      label: `Not Imported (${summary.notImportedCount})`,
                    },
                  ]}
                />
              </div>
              <div className="relative w-full sm:w-[220px] shrink-0">
                <Search
                  className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search name or phone…"
                  aria-label="Search rows by name or phone"
                  className="w-full h-9 pl-8 pr-3 rounded-lg border border-input bg-input-bg text-xs text-foreground placeholder:text-muted-foreground"
                />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="hidden md:grid grid-cols-[1.35fr_1.25fr_1fr_1fr] gap-3 px-4 py-2.5 bg-card-elevated border-b border-border text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <span>Member</span>
                <span>Membership</span>
                <span>Payment</span>
                <span className="text-right">Status</span>
              </div>

              {pageRows.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-muted-foreground">
                  No rows match this filter.
                </p>
              ) : (
                <div className="max-h-[44dvh] overflow-y-auto divide-y divide-border">
                  {pageRows.map((row) => {
                    const badge = getRowBadge(row);
                    const displayName =
                      row.parsed.fullName || row.raw.full_name || "Unnamed";
                    const displayPhone =
                      row.parsed.phone || row.raw.phone || "—";
                    const hasMoney =
                      row.parsed.openingPaidAmount !== null ||
                      row.parsed.openingDueAmount !== null;

                    return (
                      <div key={row.rowId} className="px-3.5 py-2.5 md:px-4 space-y-1">
                        <div className="grid grid-cols-1 md:grid-cols-[1.35fr_1.25fr_1fr_1fr] gap-1.5 md:gap-3 md:items-center">
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-foreground truncate">
                              {displayName}
                            </p>
                            <p className="text-[11px] text-muted-foreground font-mono truncate">
                              {displayPhone}
                            </p>
                          </div>

                          <div className="min-w-0">
                            {row.parsed.planName ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-accent border border-border text-[11px] font-semibold text-accent-foreground truncate max-w-full">
                                  {row.parsed.planName}
                                </span>
                                <p className="text-[11px] text-muted-foreground tabular-nums">
                                  {formatShortDateLabel(row.parsed.startDate)} →{" "}
                                  {formatShortDateLabel(row.parsed.endDate)}
                                </p>
                              </div>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-muted text-muted-foreground text-[11px] font-medium">
                                Unassigned
                              </span>
                            )}
                          </div>

                          <div className="text-[11.5px] tabular-nums">
                            {hasMoney ? (
                              <div className="flex flex-wrap md:flex-col gap-x-3 gap-y-0.5">
                                <span className="font-semibold text-success-foreground">
                                  Paid {formatMoneyOrDash(row.parsed.openingPaidAmount)}
                                </span>
                                <span
                                  className={
                                    (row.parsed.openingDueAmount ?? 0) > 0
                                      ? "font-semibold text-warning-foreground"
                                      : "text-muted-foreground"
                                  }
                                >
                                  Due {formatMoneyOrDash(row.parsed.openingDueAmount)}
                                </span>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </div>

                          <div className="flex md:justify-end">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                        </div>

                        {row.reasons.length > 0 && (
                          <p className="text-[11px] font-medium text-destructive-foreground">
                            {row.reasons.join(" · ")}
                          </p>
                        )}
                        {row.status === "VALID" &&
                          (row.warnings?.length ?? 0) > 0 && (
                            <p className="text-[11px] font-medium text-warning-foreground">
                              {row.warnings!.join(" · ")}
                            </p>
                          )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Pagination Footer (50 rows per page) */}
              {filteredRows.length > 0 && (
                <div className="px-3.5 py-2 bg-card-elevated border-t border-border flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground tabular-nums">
                    Showing {startIdx + 1}–
                    {Math.min(startIdx + PAGE_SIZE, filteredRows.length)} of{" "}
                    {filteredRows.length}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="h-7 px-2 rounded-md border border-border bg-card hover:bg-hover text-foreground inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="h-7 px-2 rounded-md border border-border bg-card hover:bg-hover text-foreground inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-40"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
