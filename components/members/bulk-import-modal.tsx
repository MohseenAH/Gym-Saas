"use client";

import { useState, useRef, useMemo, startTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Download,
  Loader2,
  Upload,
} from "lucide-react";
import {
  previewBulkImportMembersAction,
  bulkImportMembersAction,
  createStandardMigrationPlansAction,
  reconcileBulkImportRowsAction,
  type BulkImportExecutionResult,
  type BulkImportPreviewResult,
  type BulkImportRowPayload,
  type PreviewImportRow,
  type StandardPlanCreateInput,
} from "@/lib/actions/members";
import {
  buildNotImportedCsvText,
  buildNotImportedXlsxBytes,
  CANONICAL_MIGRATION_HEADERS,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  type MigrationFieldKey,
  NOT_IMPORTED_WORKBOOK_FILENAME_BASE,
  type NotImportedDiagnosticRow,
  OFFICIAL_TEMPLATE_EXAMPLE_ROWS,
  OFFICIAL_TEMPLATE_HEADERS,
  type ParsedMigrationRowInput,
  parseCsvMatrix,
  parseMigrationSpreadsheet,
  resolveMigrationHeaderField,
  triggerMigrationDownload,
} from "@/lib/migration/spreadsheet";
import type { PlanDurationBucket } from "@/lib/migration/plan-intent";
import type { ReconciliationRowResult } from "@/lib/migration/row-validator";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { MigrationUploadStep } from "./migration/upload-step";
import {
  type DurationGroupSummary,
  MigrationReviewStep,
} from "./migration/review-step";
import { MigrationResultStep } from "./migration/result-step";
import {
  buildExceptionRowsFromPreview,
  computeResultMetrics,
  computeReviewSummaryMetrics,
  suggestFixForReason,
} from "./migration/migration-format";

export const CSV_SUPPORTED_HEADERS = CANONICAL_MIGRATION_HEADERS;
export { MAX_IMPORT_ROWS, MAX_IMPORT_FILE_BYTES };

export const AI_CONVERSION_PROMPT = `Convert my gym member register photo / spreadsheet into a clean GymApra CSV using these exact 12 column headers in order:
Full Name,Phone,Email,Joining Date,Membership Plan,Start Date,Expiry Date,Amount to Pay,Previously Paid,Pending Dues,Payment Status,Notes

Rules:
1. Output raw CSV only (one row per member, no extra commentary or formulas inside cells).
2. Normalize plan names to: "1 Month Plan", "3 Months Plan", "6 Months Plan", or "1 Year Plan" when clear (otherwise copy the exact label).
3. Use DD-MM-YYYY dates (e.g., 27-12-2026). Leave unreadable or unknown dates blank.
4. Preserve Indian 10-digit phone numbers as plain text (no scientific notation).
5. Put plain numbers only in money cells (no Rs/₹ symbols). Leave unknown fees, paid amounts, and dues blank — never guess 0.
6. Use Payment Status values: Paid, Partial, or Unpaid when clear from the register.`;

export type ImportValidationCategoryId =
  | "ready"
  | "existing"
  | "unmatched_plan"
  | "duplicate"
  | "missing"
  | "invalid";

export interface CategorizedImportRow {
  category: ImportValidationCategoryId;
  row: PreviewImportRow;
  displayName: string;
  displayPhone: string;
}

const UNMATCHED_PLAN_REASON_PATTERNS = [
  "membership plan",
  "unmatched plan",
  "no matching active plan",
  "not found in active plans",
];

function createFallbackRowId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return (
    "00000000-0000-4000-8000-" +
    Math.random().toString(16).slice(2, 14).padEnd(12, "0")
  );
}

function createEmptyRaw(): Record<MigrationFieldKey, string> {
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
  };
}

export function validateCsvStructure(
  csvText: string
):
  | { valid: true; rows: ParsedMigrationRowInput[] }
  | { valid: false; error: string } {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length === 0) {
    return { valid: false, error: "The uploaded CSV file is empty." };
  }
  const headers = matrix[0] || [];
  const mappedFields = headers.map((h) => resolveMigrationHeaderField(h));
  const hasName = mappedFields.includes("full_name");
  const hasPhone = mappedFields.includes("phone");
  if (!hasName || !hasPhone) {
    return {
      valid: false,
      error: "Invalid spreadsheet headers. CSV must include both 'Full Name' and 'Phone' columns.",
    };
  }
  const dataRows = matrix.slice(1).filter((r) => r.some((c) => c.trim().length > 0));
  if (dataRows.length === 0) {
    return { valid: false, error: "No member rows found below the header row." };
  }
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      valid: false,
      error: `Maximum limit is ${MAX_IMPORT_ROWS} rows per upload. Found ${dataRows.length}.`,
    };
  }

  const rows: ParsedMigrationRowInput[] = dataRows.map((cells, idx) => {
    const raw = createEmptyRaw();
    mappedFields.forEach((field, cIdx) => {
      if (field && !raw[field]) raw[field] = String(cells[cIdx] ?? "").trim();
    });
    return {
      rowId: createFallbackRowId(),
      sourceRowNumber: idx + 2,
      raw,
    };
  });

  return { valid: true, rows };
}

export function categorizePreviewRows(
  rows: readonly PreviewImportRow[]
): Record<ImportValidationCategoryId, CategorizedImportRow[]> {
  const buckets: Record<ImportValidationCategoryId, CategorizedImportRow[]> = {
    ready: [],
    existing: [],
    unmatched_plan: [],
    duplicate: [],
    missing: [],
    invalid: [],
  };

  for (const row of rows) {
    const displayName = row.parsed?.fullName || row.raw?.full_name || "Name missing";
    const displayPhone = row.parsed?.phone || row.raw?.phone || "Phone missing";
    let category: ImportValidationCategoryId = "invalid";

    if (row.status === "VALID") {
      category = "ready";
    } else if (row.status === "ALREADY_EXISTS") {
      category = "existing";
    } else {
      const joined = row.reasons.join(" ").toLowerCase();
      if (joined.includes("duplicate phone")) {
        category = "duplicate";
      } else if (UNMATCHED_PLAN_REASON_PATTERNS.some((p) => joined.includes(p))) {
        category = "unmatched_plan";
      } else if (
        joined.includes("required") ||
        joined.includes("at least 2 characters")
      ) {
        category = "missing";
      } else {
        category = "invalid";
      }
    }

    buckets[category].push({ category, row, displayName, displayPhone });
  }

  return buckets;
}

function downloadDiagnosticBlob(
  format: "xlsx" | "csv",
  rows: ReadonlyArray<NotImportedDiagnosticRow>
) {
  const blob =
    format === "xlsx"
      ? new Blob([buildNotImportedXlsxBytes(rows) as unknown as BlobPart], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        })
      : new Blob(["\uFEFF" + buildNotImportedCsvText(rows)], {
          type: "text/csv;charset=utf-8;",
        });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute(
    "download",
    `${NOT_IMPORTED_WORKBOOK_FILENAME_BASE}.${format}`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface QuickMigrationPlanSummary {
  id: string;
  name: string;
  branchId?: string | null;
  isActive?: boolean;
}

interface BulkImportModalProps {
  gymId: string;
  branchId: string;
  branches?: { id: string; name: string }[];
  plans?: QuickMigrationPlanSummary[];
  triggerLabel?: string;
  triggerAriaLabel?: string;
  triggerClassName?: string;
  compactIconOnMobile?: boolean;
  defaultOpen?: boolean;
  onSuccess?: () => void;
  renderTrigger?: (openModal: () => void) => React.ReactNode;
}

type WizardStage = 1 | 2 | 3;

export function BulkImportModal({
  gymId,
  branchId: initialBranchId,
  branches = [],
  plans: _plans,
  triggerLabel = "Smart Quick Migration",
  triggerAriaLabel,
  triggerClassName,
  compactIconOnMobile = false,
  defaultOpen = false,
  onSuccess,
  renderTrigger,
}: BulkImportModalProps) {
  void _plans;
  const router = useRouter();
  const isMultiBranch = branches.length > 1;
  const executeInFlightRef = useRef(false);
  const hasImportedInSessionRef = useRef(false);

  const resolveInitialBranch = () => {
    if (!isMultiBranch) {
      return initialBranchId || branches[0]?.id || "";
    }
    return branches.some((b) => b.id === initialBranchId)
      ? initialBranchId
      : branches[0]?.id || "";
  };

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [stage, setStage] = useState<WizardStage>(1);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(resolveInitialBranch);
  const [file, setFile] = useState<File | null>(null);
  const [detectedFileType, setDetectedFileType] = useState<"csv" | "xlsx" | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedMigrationRowInput[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Conditional column mapper state (used only when Full Name / Phone aren't auto-detected)
  const [needsColumnMapping, setNeedsColumnMapping] = useState(false);
  const [detectedHeaders, setDetectedHeaders] = useState<string[]>([]);
  const [columnMapping, setColumnMapping] = useState<Partial<Record<MigrationFieldKey, string>>>({});
  const [rawUploadedBytes, setRawUploadedBytes] = useState<Uint8Array | null>(null);

  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isCreatingPlans, setIsCreatingPlans] = useState(false);
  const [isReconciling, setIsReconciling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [previewResult, setPreviewResult] = useState<BulkImportPreviewResult | null>(null);
  const [planMappings, setPlanMappings] = useState<Record<string, string>>({});
  const [durationGroupMappings, setDurationGroupMappings] = useState<
    Partial<Record<PlanDurationBucket, string>>
  >({});
  const [planPriceDrafts, setPlanPriceDrafts] = useState<Record<string, string>>({});
  const [useJoiningDateAsStart, setUseJoiningDateAsStart] = useState(false);
  const [inspectOpen, setInspectOpen] = useState(false);

  const [submittedPayloads, setSubmittedPayloads] = useState<BulkImportRowPayload[]>([]);
  const [executionResult, setExecutionResult] = useState<BulkImportExecutionResult | null>(
    null
  );
  const [networkInterrupted, setNetworkInterrupted] = useState(false);
  const [reconciledResults, setReconciledResults] = useState<
    ReconciliationRowResult[] | null
  >(null);

  const effectiveBranchId = isMultiBranch
    ? selectedBranchId
    : selectedBranchId || branches[0]?.id || initialBranchId;

  const resetAll = () => {
    setStage(1);
    setFile(null);
    setDetectedFileType(null);
    setParsedRows([]);
    setNeedsColumnMapping(false);
    setDetectedHeaders([]);
    setColumnMapping({});
    setRawUploadedBytes(null);
    setError(null);
    setPreviewResult(null);
    setPlanMappings({});
    setDurationGroupMappings({});
    setPlanPriceDrafts({});
    setUseJoiningDateAsStart(false);
    setInspectOpen(false);
    setSubmittedPayloads([]);
    setExecutionResult(null);
    setNetworkInterrupted(false);
    setReconciledResults(null);
  };

  const openModal = () => {
    setSelectedBranchId(resolveInitialBranch());
    resetAll();
    setIsOpen(true);
  };

  const closeModal = () => {
    if (isImporting) return;
    setIsOpen(false);
    if (hasImportedInSessionRef.current) {
      hasImportedInSessionRef.current = false;
      onSuccess?.();
      startTransition(() => router.refresh());
    }
  };

  const runPreview = async (
    rowsToValidate: ParsedMigrationRowInput[],
    nextMappings: Record<string, string>,
    nextUseJoiningDate = useJoiningDateAsStart
  ) => {
    if (!effectiveBranchId) {
      setError("Select a destination branch before reviewing records.");
      return;
    }
    setError(null);
    setIsPreviewing(true);
    try {
      const res = await previewBulkImportMembersAction(
        gymId,
        effectiveBranchId,
        rowsToValidate,
        nextMappings,
        { useJoiningDateAsStart: nextUseJoiningDate }
      );
      if (!res.success) {
        setError(res.error || "Failed to validate spreadsheet rows.");
        return;
      }
      if (res.suggestedStandardPlans?.length) {
        setPlanPriceDrafts((prev) => {
          const next = { ...prev };
          for (const sp of res.suggestedStandardPlans!) {
            if (!next[sp.bucket]) next[sp.bucket] = String(sp.price);
          }
          return next;
        });
      }
      setPreviewResult(res);
      setStage(2);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Network error while reviewing rows."
      );
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleFileSelected = async (selectedFile: File) => {
    setError(null);
    setNeedsColumnMapping(false);
    setDetectedHeaders([]);
    setColumnMapping({});
    setRawUploadedBytes(null);

    const lowerName = selectedFile.name.toLowerCase();
    if (!lowerName.endsWith(".csv") && !lowerName.endsWith(".xlsx")) {
      setError("Upload a .xlsx or .csv spreadsheet file.");
      return;
    }
    if (selectedFile.size > MAX_IMPORT_FILE_BYTES) {
      setError("File exceeds the 2 MB limit. Split it into smaller batches.");
      return;
    }

    try {
      const bytes =
        typeof selectedFile.arrayBuffer === "function"
          ? new Uint8Array(await selectedFile.arrayBuffer())
          : new TextEncoder().encode(await selectedFile.text());
      const parsed = await parseMigrationSpreadsheet({
        fileName: selectedFile.name,
        bytes,
      });
      if (!parsed.valid) {
        setFile(selectedFile);
        setParsedRows([]);
        if (parsed.needsColumnMapping && parsed.detectedHeaders?.length) {
          setRawUploadedBytes(bytes);
          setDetectedHeaders(parsed.detectedHeaders);
          setNeedsColumnMapping(true);
          setError(
            "Full Name or Phone column wasn't auto-detected. Map your columns below."
          );
          return;
        }
        setError(parsed.error);
        return;
      }
      setFile(selectedFile);
      setDetectedFileType(parsed.fileType);
      setParsedRows(parsed.rows);
      setPlanMappings({});
      setDurationGroupMappings({});
      setUseJoiningDateAsStart(false);
      await runPreview(parsed.rows, {}, false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not read file.");
    }
  };

  const handleApplyColumnMapping = async () => {
    if (!file || !rawUploadedBytes) return;
    if (!columnMapping.full_name || !columnMapping.phone) {
      setError("Map both Full Name and Phone columns to continue.");
      return;
    }
    setError(null);
    try {
      // Rewrite header row in CSV matrix or re-read XLSX through standard parser
      const isCsv = file.name.toLowerCase().endsWith(".csv");
      let nextBytes = rawUploadedBytes;
      if (isCsv) {
        const text = new TextDecoder("utf-8").decode(rawUploadedBytes);
        const matrix = parseCsvMatrix(text);
        if (matrix.length > 0) {
          const headerMap = new Map<string, string>();
          for (const [field, srcHeader] of Object.entries(columnMapping)) {
            if (srcHeader) {
              headerMap.set(
                srcHeader,
                CANONICAL_MIGRATION_HEADERS[
                  Object.keys({
                    full_name: 0,
                    phone: 1,
                    email: 2,
                    joining_date: 3,
                    plan_name: 4,
                    start_date: 5,
                    expiry_date: 6,
                    agreed_fee: 7,
                    opening_paid_amount: 8,
                    opening_due_amount: 9,
                    payment_status: 10,
                    notes: 11,
                  }).indexOf(field)
                ] || srcHeader
              );
            }
          }
          const remapped = [
            matrix[0].map((h) => headerMap.get(h) || h),
            ...matrix.slice(1),
          ];
          const csvText = remapped
            .map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(","))
            .join("\r\n");
          nextBytes = new TextEncoder().encode(csvText);
        }
      }
      const parsed = await parseMigrationSpreadsheet({
        fileName: file.name,
        bytes: nextBytes,
      });
      if (!parsed.valid) {
        setError(parsed.error);
        return;
      }
      setNeedsColumnMapping(false);
      setDetectedFileType(parsed.fileType);
      setParsedRows(parsed.rows);
      setPlanMappings({});
      setDurationGroupMappings({});
      setUseJoiningDateAsStart(false);
      await runPreview(parsed.rows, {}, false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not remap columns.");
    }
  };

  const handleDownloadTemplate = (format: "csv" | "xlsx") => {
    triggerMigrationDownload({
      format,
      filenameBase: "gymapra-migration-template",
      headers: [...OFFICIAL_TEMPLATE_HEADERS],
      rows: OFFICIAL_TEMPLATE_EXAMPLE_ROWS.map((row) => [...row]),
      sheetName: "Quick Migration",
    });
  };

  const reviewSummary = useMemo(
    () => computeReviewSummaryMetrics(previewResult?.rows || []),
    [previewResult]
  );

  const durationGroups: DurationGroupSummary[] = useMemo(() => {
    if (!previewResult) return [];
    const counts = new Map<PlanDurationBucket, number>();
    for (const r of previewResult.rows) {
      if (r.durationBucketGroup) {
        counts.set(
          r.durationBucketGroup,
          (counts.get(r.durationBucketGroup) || 0) + 1
        );
      }
    }
    return Array.from(counts.entries()).map(([bucket, rowCount]) => ({
      bucket,
      rowCount,
      selectedPlanId: durationGroupMappings[bucket] || "",
    }));
  }, [previewResult, durationGroupMappings]);

  const handleDurationGroupMapping = (bucket: PlanDurationBucket, planId: string) => {
    const activePlans = previewResult?.activePlans || [];
    const selectedPlan = activePlans.find((p) => p.id === planId);
    if (!selectedPlan || !previewResult) return;

    const targetRowIds = new Set(
      previewResult.rows
        .filter((r) => r.durationBucketGroup === bucket)
        .map((r) => r.rowId)
    );
    if (targetRowIds.size === 0) return;

    const nextRows = parsedRows.map((row) =>
      targetRowIds.has(row.rowId)
        ? { ...row, raw: { ...row.raw, plan_name: selectedPlan.name } }
        : row
    );
    setDurationGroupMappings((prev) => ({ ...prev, [bucket]: planId }));
    setParsedRows(nextRows);
    void runPreview(nextRows, planMappings);
  };

  const handleCreateSuggestedPlans = async () => {
    const suggested = previewResult?.suggestedStandardPlans || [];
    if (!effectiveBranchId || suggested.length === 0) return;
    setIsCreatingPlans(true);
    setError(null);
    try {
      const payload: StandardPlanCreateInput[] = suggested.map((sp) => {
        const draftNum = Number(planPriceDrafts[sp.bucket]);
        return {
          ...sp,
          price: Number.isFinite(draftNum) && draftNum >= 0 ? draftNum : sp.price,
        };
      });
      const res = await createStandardMigrationPlansAction(
        gymId,
        effectiveBranchId,
        payload
      );
      if (!res.success) {
        setError(res.error || "Could not create standard plans.");
        return;
      }
      await runPreview(parsedRows, planMappings);
    } finally {
      setIsCreatingPlans(false);
    }
  };

  const runImportPayloads = async (payloads: BulkImportRowPayload[]) => {
    if (executeInFlightRef.current || isImporting || !effectiveBranchId) return;
    if (payloads.length === 0) {
      setError("No ready rows to import.");
      return;
    }
    executeInFlightRef.current = true;
    setSubmittedPayloads(payloads);
    setIsImporting(true);
    setError(null);
    setNetworkInterrupted(false);
    setReconciledResults(null);

    try {
      const res = await bulkImportMembersAction(gymId, effectiveBranchId, payloads);
      if (!res.success && res.importedCount === 0 && res.alreadyImportedCount === 0) {
        setError(res.error || "Smart Quick Migration could not complete.");
        return;
      }
      if (res.importedCount > 0 || res.alreadyImportedCount > 0) {
        hasImportedInSessionRef.current = true;
      }
      setExecutionResult(res);
      setStage(3);
    } catch {
      // Never claim success on thrown/interrupted network call; move to recovery card
      setExecutionResult(null);
      setNetworkInterrupted(true);
      setStage(3);
    } finally {
      executeInFlightRef.current = false;
      setIsImporting(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!previewResult || !effectiveBranchId) return;
    const readyRows = previewResult.rows.filter((r) => r.status === "VALID");
    const payloads: BulkImportRowPayload[] = readyRows.map((r) => ({
      rowId: r.rowId,
      rowIndex: r.rowIndex,
      sourceRowNumber: r.sourceRowNumber,
      raw: r.raw,
      full_name: r.parsed.fullName,
      phone: r.parsed.phone,
      email: r.parsed.email,
      notes: r.parsed.notes,
      joining_date: r.parsed.joiningDate,
      plan_id: r.parsed.planId,
      start_date: r.parsed.startDate,
      end_date: r.parsed.endDate,
      agreed_fee: r.parsed.agreedFee,
      opening_paid_amount: r.parsed.openingPaidAmount,
      opening_due_amount: r.parsed.openingDueAmount,
    }));

    await runImportPayloads(payloads);
  };

  const handleRetryFailedRows = async () => {
    if (!executionResult || executionResult.failedRows.length === 0) return;
    const failedIds = new Set(executionResult.failedRows.map((f) => f.rowId));
    await runImportPayloads(submittedPayloads.filter((p) => failedIds.has(p.rowId)));
  };

  const handleReconcileStatus = async () => {
    if (!effectiveBranchId || submittedPayloads.length === 0) return;
    setIsReconciling(true);
    setError(null);
    try {
      const res = await reconcileBulkImportRowsAction(
        gymId,
        effectiveBranchId,
        submittedPayloads.map((p) => ({
          rowId: p.rowId,
          normalizedPhone: p.phone,
        }))
      );
      setReconciledResults(res.results);
      if (res.results.some((r) => r.status === "confirmed_imported")) {
        hasImportedInSessionRef.current = true;
      }
      if (!res.success && res.error) {
        setError(res.error);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Reconciliation failed — outcome unknown. Try reconciling again."
      );
    } finally {
      setIsReconciling(false);
    }
  };

  const handleRetryUnresolvedRows = async () => {
    if (!reconciledResults) return;
    const retryIds = new Set(
      reconciledResults
        .filter((r) => r.status === "confirmed_absent" || r.status === "unverified")
        .map((r) => r.rowId)
    );
    if (retryIds.size === 0) return;
    await runImportPayloads(submittedPayloads.filter((p) => retryIds.has(p.rowId)));
  };

  const preImportExceptionRows = useMemo(
    () => buildExceptionRowsFromPreview(previewResult?.rows || []),
    [previewResult]
  );

  const stage3ExceptionRows = useMemo<NotImportedDiagnosticRow[]>(() => {
    const combined: NotImportedDiagnosticRow[] = [...preImportExceptionRows];
    if (executionResult) {
      for (const r of executionResult.rowResults) {
        if (r.status === "skipped") {
          const reason = r.reason || "Skipped during import";
          combined.push({
            rowId: r.rowId,
            raw: r.raw,
            importStatus: "Skipped",
            reason,
            suggestedFix: suggestFixForReason(reason),
          });
        }
      }
    }
    if (reconciledResults) {
      const payloadByRowId = new Map(submittedPayloads.map((p) => [p.rowId, p]));
      for (const rec of reconciledResults) {
        if (rec.status === "confirmed_duplicate") {
          const p = payloadByRowId.get(rec.rowId);
          if (p) {
            combined.push({
              rowId: rec.rowId,
              raw: p.raw,
              importStatus: "Already in GymApra",
              reason: rec.reason,
              suggestedFix: suggestFixForReason(rec.reason),
            });
          }
        }
      }
    }
    return combined;
  }, [preImportExceptionRows, executionResult, reconciledResults, submittedPayloads]);

  const stage3ExceptionBreakdown = useMemo(() => {
    let alreadyInGym = 0;
    let inFileDup = 0;
    let needFixes = 0;
    for (const r of stage3ExceptionRows) {
      const lower = r.reason.toLowerCase();
      if (
        r.importStatus === "Already in GymApra" ||
        lower.includes("already exists") ||
        lower.includes("duplicate in gym")
      ) {
        alreadyInGym += 1;
      } else if (lower.includes("duplicate phone number within this import file")) {
        inFileDup += 1;
      } else {
        needFixes += 1;
      }
    }
    return { alreadyInGym, inFileDup, needFixes };
  }, [stage3ExceptionRows]);

  const resultMetrics = useMemo(
    () =>
      computeResultMetrics(
        executionResult,
        submittedPayloads,
        reconciledResults ?? undefined
      ),
    [executionResult, submittedPayloads, reconciledResults]
  );

  const stepLabels = ["1. Upload", "2. Review & Confirm", "3. Import Results"];
  const modalWidthClass =
    stage === 1
      ? "max-w-xl"
      : stage === 2
        ? inspectOpen
          ? "max-w-5xl"
          : "max-w-2xl"
        : "max-w-2xl";

  return (
    <>
      {renderTrigger ? (
        renderTrigger(openModal)
      ) : (
        <button
          type="button"
          onClick={openModal}
          aria-label={triggerAriaLabel || triggerLabel}
          className={
            triggerClassName ||
            "h-[39px] px-3.5 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          }
        >
          <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className={compactIconOnMobile ? "hidden md:inline" : undefined}>
            {triggerLabel}
          </span>
        </button>
      )}

      <ResponsiveDialog
        isOpen={isOpen}
        onRequestClose={closeModal}
        preventClose={isImporting}
        title="Smart Quick Migration"
        subtitle={
          stage === 1
            ? "Upload Excel or CSV to import members, plans & opening balances."
            : stage === 2
              ? "Review summary & confirm import. Editable Excel fixes follow."
              : "Review saved members and download any skipped rows."
        }
        icon={<Upload className="w-4 h-4" aria-hidden="true" />}
        maxWidthClass={modalWidthClass}
        footer={
          stage === 1 ? (
            <div className="flex items-center justify-end gap-2 w-full">
              <button
                type="button"
                onClick={closeModal}
                className="h-10 px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={parsedRows.length === 0 || isPreviewing || !effectiveBranchId}
                onClick={() => runPreview(parsedRows, planMappings)}
                className="h-10 px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isPreviewing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Review &amp; Confirm</span>
              </button>
            </div>
          ) : stage === 2 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <button
                type="button"
                disabled={isImporting}
                onClick={() => {
                  setStage(1);
                  setError(null);
                }}
                className="h-10 px-3.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back</span>
              </button>
              <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
                {reviewSummary.readyCount === 0 && reviewSummary.notImportedCount > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      downloadDiagnosticBlob("xlsx", preImportExceptionRows)
                    }
                    className="h-10 px-3.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Download Not Imported Members (.xlsx)</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={
                    reviewSummary.readyCount === 0 ||
                    isImporting ||
                    isPreviewing ||
                    isCreatingPlans
                  }
                  onClick={handleExecuteImport}
                  className="h-10 px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isImporting || isPreviewing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>
                    {isImporting
                      ? "Importing..."
                      : `Confirm & Import ${reviewSummary.readyCount} Members`}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <button
                type="button"
                onClick={resetAll}
                className="h-10 px-3.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
              >
                Import Another File
              </button>
              <div className="flex items-center gap-2 ml-auto">
                <Link
                  href={`/app/${gymId}/payments?view=migrated`}
                  onClick={closeModal}
                  className="h-10 px-3.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center"
                >
                  View Opening Balances
                </Link>
                <button
                  type="button"
                  onClick={closeModal}
                  className="h-10 px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )
        }
      >
        <div className="space-y-4">
          {/* Calm 3-Step Indicator */}
          <div className="flex items-center gap-2 pb-1 overflow-x-auto">
            {stepLabels.map((label, idx) => {
              const stepNum = (idx + 1) as WizardStage;
              const isCurrent = stage === stepNum;
              const isDone = stage > stepNum;
              return (
                <div key={label} className="flex items-center gap-2 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                      isCurrent
                        ? "text-primary"
                        : isDone
                          ? "text-success-foreground"
                          : "text-muted-foreground"
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isCurrent
                          ? "bg-primary"
                          : isDone
                            ? "bg-success-foreground"
                            : "bg-border-strong"
                      }`}
                    />
                    <span>{label}</span>
                  </span>
                  {idx < 2 && <span className="w-5 h-px bg-border" aria-hidden="true" />}
                </div>
              );
            })}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-destructive-border bg-destructive-bg px-3.5 py-2.5 text-xs font-medium text-destructive-foreground flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {stage === 1 && (
            <MigrationUploadStep
              isMultiBranch={isMultiBranch}
              branches={branches}
              selectedBranchId={effectiveBranchId}
              onBranchChange={setSelectedBranchId}
              file={file}
              detectedFileType={detectedFileType}
              parsedRowCount={parsedRows.length}
              isDragging={isDragging}
              isPreviewing={isPreviewing}
              needsColumnMapping={needsColumnMapping}
              detectedHeaders={detectedHeaders}
              columnMapping={columnMapping}
              onColumnMappingChange={(field, headerName) =>
                setColumnMapping((prev) => ({ ...prev, [field]: headerName }))
              }
              onApplyColumnMapping={handleApplyColumnMapping}
              onDragStateChange={setIsDragging}
              onFileSelected={handleFileSelected}
              onClearFile={() => {
                setFile(null);
                setDetectedFileType(null);
                setParsedRows([]);
                setNeedsColumnMapping(false);
                setDetectedHeaders([]);
                setColumnMapping({});
                setRawUploadedBytes(null);
                setError(null);
              }}
              onDownloadCsvTemplate={() => handleDownloadTemplate("csv")}
              onDownloadXlsxTemplate={() => handleDownloadTemplate("xlsx")}
            />
          )}

          {stage === 2 && previewResult && (
            <MigrationReviewStep
              activePlans={previewResult.activePlans || []}
              detectedPlans={previewResult.detectedPlans || []}
              suggestedStandardPlans={previewResult.suggestedStandardPlans || []}
              durationGroups={durationGroups}
              planMappings={planMappings}
              planPriceDrafts={planPriceDrafts}
              isCreatingPlans={isCreatingPlans}
              isPreviewing={isPreviewing}
              useJoiningDateAsStart={useJoiningDateAsStart}
              onUseJoiningDateChange={(checked) => {
                setUseJoiningDateAsStart(checked);
                void runPreview(parsedRows, planMappings, checked);
              }}
              onPlanPriceDraftChange={(bucket, value) =>
                setPlanPriceDrafts((prev) => ({ ...prev, [bucket]: value }))
              }
              onCreateSuggestedPlans={handleCreateSuggestedPlans}
              onOverridePlanMapping={(key, value) => {
                const next = { ...planMappings, [key]: value };
                setPlanMappings(next);
                void runPreview(parsedRows, next);
              }}
              onDurationGroupMapping={handleDurationGroupMapping}
              summary={reviewSummary}
              rows={previewResult.rows}
              inspectOpen={inspectOpen}
              onInspectToggle={() => setInspectOpen((prev) => !prev)}
            />
          )}

          {stage === 3 && (
            <MigrationResultStep
              executionResult={executionResult}
              networkInterrupted={networkInterrupted}
              isReconciling={isReconciling}
              reconciledResults={reconciledResults}
              isRetrying={isImporting}
              metrics={resultMetrics}
              exceptionRows={stage3ExceptionRows}
              exceptionBreakdown={stage3ExceptionBreakdown}
              onDownloadExceptionWorkbook={(format) =>
                downloadDiagnosticBlob(format, stage3ExceptionRows)
              }
              onRetryFailedRows={handleRetryFailedRows}
              onReconcileStatus={handleReconcileStatus}
              onRetryUnresolvedRows={handleRetryUnresolvedRows}
            />
          )}
        </div>
      </ResponsiveDialog>
    </>
  );
}
