"use client";

import { useState, useRef, useTransition, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Upload,
  FileSpreadsheet,
  Download,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Building2,
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  Copy,
  Check,
  PhoneCall,
  Sparkles,
  Users,
  AlertTriangle,
  FileX2,
  RefreshCw,
  Tag,
  Info,
  X,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import {
  previewBulkImportMembersAction,
  bulkImportMembersAction,
  type BulkImportExecutionResult,
  type BulkImportPreviewResult,
  type BulkImportRowPayload,
  type PreviewImportRow,
} from "@/lib/actions/members";
import {
  CANONICAL_MIGRATION_HEADERS,
  EXAMPLE_MIGRATION_ROWS,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  type MigrationFieldKey,
  type ParsedMigrationRowInput,
  parseCsvMatrix,
  parseMigrationSpreadsheet,
  resolveMigrationHeaderField,
  triggerMigrationDownload,
} from "@/lib/migration/spreadsheet";
import { COMPANY_CONTACT } from "@/lib/config/company";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";

export const CSV_SUPPORTED_HEADERS = CANONICAL_MIGRATION_HEADERS;
export { MAX_IMPORT_ROWS, MAX_IMPORT_FILE_BYTES };

export const AI_CONVERSION_PROMPT = `Convert my existing gym member records into a GymApra spreadsheet using these exact column headers in order:
Full Name, Phone, Email, Joining Date, Membership Plan, Start Date, Expiry Date, Amount to Pay, Previously Paid, Pending Dues, Notes

Rules:
1. Include one row per member. Leave any unknown field completely blank—never guess "0" for unknown fees, payments, or dues.
2. Preserve full names and Indian phone numbers as plain text (do not format phones in scientific notation or drop digits).
3. Use unambiguous YYYY-MM-DD dates (for example 2026-03-15) for Joining Date, Start Date, and Expiry Date. Do not use ambiguous DD/MM/YY or numeric XX/YY formats.
4. Copy Membership Plan names accurately so they match the gym's active plans in GymApra.
5. Do not add formulas, merged cells, extra summary rows, or currency symbols inside number cells.
6. Flag duplicate phone numbers or illegible values in a separate list outside the table for manual review.`;

const UNMATCHED_PLAN_REASON_PATTERNS = [
  "membership plan",
  "unmatched plan",
  "not found in active plans",
  "no active membership plan",
];

function createFallbackRowId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "00000000-0000-4000-8000-" + Math.random().toString(16).slice(2, 14).padEnd(12, "0");
}

function getRawField(raw: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = raw[key];
    if (typeof val === "string" && val.trim()) return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return "";
}

function mapLegacyCsvRowToRaw(
  headers: string[],
  cells: string[]
): Record<MigrationFieldKey, string> {
  const raw: Record<MigrationFieldKey, string> = {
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
    notes: "",
  };
  headers.forEach((h, idx) => {
    const field = resolveMigrationHeaderField(h);
    if (!field) return;
    if (!raw[field]) {
      raw[field] = String(cells[idx] ?? "").trim();
    }
  });
  return raw;
}

/**
 * Synchronous CSV structural validation helper retained for CSV diagnostics & unit tests.
 * Supports canonical 11-column headers and minimum required columns (Full Name + Phone).
 */
export function validateCsvStructure(
  rawText: string
):
  | { valid: true; rows: ParsedMigrationRowInput[] }
  | { valid: false; error: string } {
  const cleanText = rawText.replace(/^\uFEFF/, "");
  if (!cleanText.trim()) {
    return { valid: false, error: "The uploaded CSV file is empty." };
  }

  const matrix = parseCsvMatrix(cleanText);
  if (matrix.length === 0) {
    return { valid: false, error: "The uploaded CSV file has no headers." };
  }

  const headers = matrix[0] || [];
  const mappedHeaders = headers.map((h) => resolveMigrationHeaderField(h));
  const hasNameColumn = mappedHeaders.includes("full_name");
  const hasPhoneColumn = mappedHeaders.includes("phone");

  if (!hasNameColumn || !hasPhoneColumn) {
    return {
      valid: false,
      error:
        "Invalid spreadsheet headers. Download the GymApra CSV/Excel template and include at least Full Name and Phone columns.",
    };
  }

  const dataRows = matrix.slice(1);
  if (dataRows.length === 0) {
    return {
      valid: false,
      error: "No member records found below the CSV header row.",
    };
  }

  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      valid: false,
      error: `File contains ${dataRows.length} rows. Maximum limit is ${MAX_IMPORT_ROWS} rows per batch.`,
    };
  }

  const rows: ParsedMigrationRowInput[] = dataRows.map((cells, idx) => ({
    rowId: createFallbackRowId(),
    sourceRowNumber: idx + 2,
    raw: mapLegacyCsvRowToRaw(headers, cells),
  }));

  return { valid: true, rows };
}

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

export function categorizePreviewRows(
  rows: PreviewImportRow[]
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
    const rawMap = (row.raw || {}) as Record<string, unknown>;
    const rawName = getRawField(rawMap, [
      "full_name",
      "Full Name",
      "fullName",
      "Name",
      "name",
    ]);
    const rawPhone = getRawField(rawMap, [
      "phone",
      "Phone",
      "Mobile",
      "mobile",
      "Contact",
    ]);
    const displayName = row.parsed?.fullName || rawName || "Name missing";
    const displayPhone = row.parsed?.phone || rawPhone || "Phone missing";

    if (row.status === "VALID") {
      buckets.ready.push({ category: "ready", row, displayName, displayPhone });
      continue;
    }

    if (row.status === "ALREADY_EXISTS") {
      buckets.existing.push({
        category: "existing",
        row,
        displayName,
        displayPhone,
      });
      continue;
    }

    const reasonText = (row.reasons || []).join(" ").toLowerCase();
    if (reasonText.includes("duplicate phone number within this import file")) {
      buckets.duplicate.push({
        category: "duplicate",
        row,
        displayName,
        displayPhone,
      });
      continue;
    }

    if (UNMATCHED_PLAN_REASON_PATTERNS.some((pattern) => reasonText.includes(pattern))) {
      buckets.unmatched_plan.push({
        category: "unmatched_plan",
        row,
        displayName,
        displayPhone,
      });
      continue;
    }

    const isMissingRequired =
      !rawName ||
      !rawPhone ||
      reasonText.includes("phone number is required") ||
      reasonText.includes("full name must be");

    if (isMissingRequired) {
      buckets.missing.push({
        category: "missing",
        row,
        displayName,
        displayPhone,
      });
    } else {
      buckets.invalid.push({
        category: "invalid",
        row,
        displayName,
        displayPhone,
      });
    }
  }

  return buckets;
}

const VALIDATION_CATEGORY_META: Array<{
  id: ImportValidationCategoryId;
  label: string;
  badgeClass: string;
  icon: typeof CheckCircle2;
}> = [
  {
    id: "ready",
    label: "Ready to import",
    badgeClass: "bg-success-bg text-success-foreground border border-success-border",
    icon: CheckCircle2,
  },
  {
    id: "existing",
    label: "Already in GymApra",
    badgeClass: "bg-info-bg text-info-foreground border border-info-border",
    icon: Users,
  },
  {
    id: "unmatched_plan",
    label: "Unmatched plans",
    badgeClass: "bg-warning-bg text-warning-foreground border border-warning-border",
    icon: Tag,
  },
  {
    id: "duplicate",
    label: "Duplicates in file",
    badgeClass: "bg-warning-bg text-warning-foreground border border-warning-border",
    icon: Copy,
  },
  {
    id: "missing",
    label: "Missing required details",
    badgeClass:
      "bg-destructive-bg text-destructive-foreground border border-destructive-border",
    icon: FileX2,
  },
  {
    id: "invalid",
    label: "Invalid dates or amounts",
    badgeClass:
      "bg-destructive-bg text-destructive-foreground border border-destructive-border",
    icon: AlertTriangle,
  },
];

function buildCanonicalMatrixRow(
  raw: Record<MigrationFieldKey, string> | Record<string, unknown>
): string[] {
  const r = raw as Record<string, unknown>;
  const pick = (keys: string[]) => {
    for (const k of keys) {
      const val = r[k];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        return String(val).trim();
      }
    }
    return "";
  };
  return [
    pick(["full_name", "Full Name", "fullName", "Name"]),
    pick(["phone", "Phone", "Mobile", "Contact"]),
    pick(["email", "Email"]),
    pick(["joining_date", "Joining Date"]),
    pick(["plan_name", "Membership Plan", "Plan"]),
    pick(["start_date", "Start Date"]),
    pick(["expiry_date", "Expiry Date", "End Date"]),
    pick(["agreed_fee", "Amount to Pay", "Agreed Fee", "Plan Fee"]),
    pick(["opening_paid_amount", "Previously Paid", "Amount Paid"]),
    pick(["opening_due_amount", "Pending Dues", "Opening Due"]),
    pick(["notes", "Notes", "Remarks"]),
  ];
}

function formatPreviewMoney(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "Not recorded";
  }
  return `₹${val.toLocaleString("en-IN")}`;
}

type WizardStage = 1 | 2 | 3;

export interface QuickMigrationPlanSummary {
  id: string;
  name: string;
  branchId?: string | null;
  price?: number | null;
  durationDays?: number | null;
  isActive?: boolean;
}

interface BulkImportModalProps {
  gymId: string;
  branchId: string;
  branches?: Array<{ id: string; name: string }>;
  plans?: QuickMigrationPlanSummary[];
  triggerLabel?: string;
  triggerAriaLabel?: string;
  triggerClassName?: string;
  compactIconOnMobile?: boolean;
}

export function BulkImportModal({
  gymId,
  branchId: initialBranchId,
  branches = [],
  plans,
  triggerLabel = "Quick Migration",
  triggerAriaLabel,
  triggerClassName,
  compactIconOnMobile = false,
}: BulkImportModalProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const executeInFlightRef = useRef(false);
  const hasImportedInSessionRef = useRef(false);

  const isMultiBranch = branches.length > 1;
  const resolveInitialBranch = useCallback(() => {
    if (!isMultiBranch) {
      return initialBranchId || branches[0]?.id || "";
    }
    return branches.some((b) => b.id === initialBranchId) ? initialBranchId : "";
  }, [isMultiBranch, initialBranchId, branches]);

  const [isOpen, setIsOpen] = useState(false);
  const [stage, setStage] = useState<WizardStage>(1);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(resolveInitialBranch);

  const [file, setFile] = useState<File | null>(null);
  const [detectedFileType, setDetectedFileType] = useState<"csv" | "xlsx" | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedMigrationRowInput[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverRequiresPlanCreation, setServerRequiresPlanCreation] = useState(false);

  const [previewResult, setPreviewResult] =
    useState<BulkImportPreviewResult | null>(null);
  const [submittedPayloads, setSubmittedPayloads] = useState<BulkImportRowPayload[]>([]);
  const [executionResult, setExecutionResult] =
    useState<BulkImportExecutionResult | null>(null);

  const [promptCopied, setPromptCopied] = useState(false);
  const [showPromptBox, setShowPromptBox] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<"all" | ImportValidationCategoryId>("all");

  const effectiveBranchId = useMemo(() => {
    if (!isMultiBranch) {
      return selectedBranchId || branches[0]?.id || initialBranchId;
    }
    return branches.some((b) => b.id === selectedBranchId) ? selectedBranchId : "";
  }, [isMultiBranch, selectedBranchId, branches, initialBranchId]);

  const selectedBranchName = useMemo(() => {
    const match = branches.find((b) => b.id === effectiveBranchId);
    return match?.name || "Selected branch";
  }, [branches, effectiveBranchId]);

  // Active membership plan prerequisite check
  const activePlansOverall = useMemo(() => {
    if (plans === undefined) return null;
    return plans.filter((p) => p.isActive !== false);
  }, [plans]);

  const activePlansForBranch = useMemo(() => {
    if (activePlansOverall === null) return null;
    if (!effectiveBranchId) return activePlansOverall;
    return activePlansOverall.filter(
      (p) => !p.branchId || p.branchId === effectiveBranchId
    );
  }, [activePlansOverall, effectiveBranchId]);

  const hasZeroPlansAnywhere =
    activePlansOverall !== null && activePlansOverall.length === 0;
  const hasZeroPlansInSelectedBranch =
    activePlansForBranch !== null &&
    effectiveBranchId !== "" &&
    activePlansForBranch.length === 0;
  const isBlockedByMissingPlans =
    hasZeroPlansAnywhere || hasZeroPlansInSelectedBranch || serverRequiresPlanCreation;

  const categorized = useMemo(
    () => categorizePreviewRows(previewResult?.rows || []),
    [previewResult]
  );

  const excludedCategorizedRows = useMemo(
    () => [
      ...categorized.existing,
      ...categorized.unmatched_plan,
      ...categorized.duplicate,
      ...categorized.missing,
      ...categorized.invalid,
    ],
    [categorized]
  );

  const resetWizardState = useCallback(() => {
    executeInFlightRef.current = false;
    setStage(1);
    setSelectedBranchId(resolveInitialBranch());
    setFile(null);
    setDetectedFileType(null);
    setParsedRows([]);
    setPreviewResult(null);
    setSubmittedPayloads([]);
    setExecutionResult(null);
    setError(null);
    setServerRequiresPlanCreation(false);
    setIsPreviewing(false);
    setIsImporting(false);
    setPromptCopied(false);
    setReviewFilter("all");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [resolveInitialBranch]);

  const handleOpen = () => {
    hasImportedInSessionRef.current = false;
    resetWizardState();
    setIsOpen(true);
  };

  const handleClose = useCallback(() => {
    if (isPreviewing || isImporting) return;
    const hadConfirmedImports = Boolean(
      hasImportedInSessionRef.current ||
        (executionResult && executionResult.importedCount > 0)
    );
    hasImportedInSessionRef.current = false;
    setIsOpen(false);
    resetWizardState();
    if (hadConfirmedImports) {
      startTransition(() => {
        router.refresh();
      });
    }
  }, [isPreviewing, isImporting, executionResult, resetWizardState, router]);

  const handleClearFile = () => {
    setFile(null);
    setDetectedFileType(null);
    setParsedRows([]);
    setPreviewResult(null);
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSelectFile = async (selectedFile: File) => {
    setError(null);
    setPreviewResult(null);
    setServerRequiresPlanCreation(false);

    const lowerName = selectedFile.name.toLowerCase();
    if (!lowerName.endsWith(".csv") && !lowerName.endsWith(".xlsx")) {
      setFile(selectedFile);
      setDetectedFileType(null);
      setParsedRows([]);
      setError(
        "Only CSV (.csv) and Excel (.xlsx) files are supported. Download the GymApra template or contact our team for migration help."
      );
      return;
    }

    if (selectedFile.size > MAX_IMPORT_FILE_BYTES) {
      setFile(selectedFile);
      setDetectedFileType(null);
      setParsedRows([]);
      setError(
        "File exceeds the 2 MB upload limit. Split the file into batches of up to 500 rows."
      );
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
      setFile(selectedFile);

      if (!parsed.valid) {
        setDetectedFileType(null);
        setParsedRows([]);
        setError(parsed.error);
        return;
      }

      setDetectedFileType(parsed.fileType);
      setParsedRows(parsed.rows);
    } catch (err: unknown) {
      setDetectedFileType(null);
      setParsedRows([]);
      setError(
        err instanceof Error ? err.message : "Failed to read spreadsheet file."
      );
    }
  };

  const handleReviewRecords = async () => {
    if (isBlockedByMissingPlans) {
      setError(
        "Create at least one active membership plan in the destination branch before migrating members."
      );
      return;
    }
    if (!effectiveBranchId) {
      setError("Select a destination branch before reviewing records.");
      return;
    }
    if (parsedRows.length === 0) {
      setError("Upload a valid CSV or Excel (.xlsx) file with member records first.");
      return;
    }

    setError(null);
    setIsPreviewing(true);

    try {
      const res = await previewBulkImportMembersAction(
        gymId,
        effectiveBranchId,
        parsedRows
      );

      if (res.requiresPlanCreation) {
        setServerRequiresPlanCreation(true);
      }

      if (!res.success) {
        setError(res.error || "Failed to validate member records.");
        return;
      }

      setPreviewResult(res);
      setStage(2);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while validating records. Please retry."
      );
    } finally {
      setIsPreviewing(false);
    }
  };

  const runImportPayloads = async (payloads: BulkImportRowPayload[]) => {
    if (executeInFlightRef.current || isImporting || !effectiveBranchId) {
      return;
    }
    if (payloads.length === 0) {
      setError("No valid records available to import.");
      return;
    }

    executeInFlightRef.current = true;
    setSubmittedPayloads(payloads);
    setIsImporting(true);
    setError(null);

    try {
      const res = await bulkImportMembersAction(
        gymId,
        effectiveBranchId,
        payloads
      );

      if (!res.success && res.importedCount === 0 && res.alreadyImportedCount === 0) {
        setError(res.error || "Quick Migration could not complete.");
        return;
      }

      if (res.importedCount > 0 || res.alreadyImportedCount > 0) {
        hasImportedInSessionRef.current = true;
      }
      setExecutionResult(res);
      setStage(3);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? `${err.message}. Check Members or click Retry safely—previously saved rows are idempotent.`
          : "Connection interrupted during import. Check Members or retry safely—previously saved rows will not duplicate."
      );
    } finally {
      executeInFlightRef.current = false;
      setIsImporting(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!previewResult) return;
    const validPayloads: BulkImportRowPayload[] = previewResult.rows
      .filter((r) => r.status === "VALID")
      .map((r) => ({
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

    await runImportPayloads(validPayloads);
  };

  const handleRetryFailedRows = async () => {
    if (!executionResult || executionResult.failedRows.length === 0) return;
    const failedRowIdSet = new Set(executionResult.failedRows.map((f) => f.rowId));
    const retryPayloads = submittedPayloads.filter((p) =>
      failedRowIdSet.has(p.rowId)
    );
    if (retryPayloads.length === 0) {
      setError("Original failed row payloads are unavailable. Download and re-upload the failed rows spreadsheet.");
      return;
    }
    await runImportPayloads(retryPayloads);
  };

  const handleDownloadTemplate = (
    format: "csv" | "xlsx",
    withExampleRows: boolean
  ) => {
    const rows = withExampleRows ? EXAMPLE_MIGRATION_ROWS : [];
    const filenameBase = withExampleRows
      ? "gymapra-member-migration-example"
      : "gymapra-member-migration-template";
    triggerMigrationDownload({
      format,
      filenameBase,
      headers: [...CANONICAL_MIGRATION_HEADERS],
      rows,
      sheetName: "Members",
    });
  };

  const handleDownloadExcludedReuploadable = (format: "csv" | "xlsx") => {
    if (excludedCategorizedRows.length === 0) return;
    const rows = excludedCategorizedRows.map((item) =>
      buildCanonicalMatrixRow(item.row.raw)
    );
    triggerMigrationDownload({
      format,
      filenameBase: "gymapra-excluded-records-for-correction",
      headers: [...CANONICAL_MIGRATION_HEADERS],
      rows,
      sheetName: "Fix and Reupload",
    });
  };

  const handleDownloadFailedRowsReuploadable = (format: "csv" | "xlsx") => {
    if (!executionResult || executionResult.failedRows.length === 0) return;
    const rows = executionResult.failedRows.map((item) =>
      buildCanonicalMatrixRow(item.raw)
    );
    triggerMigrationDownload({
      format,
      filenameBase: "gymapra-failed-rows-for-retry",
      headers: [...CANONICAL_MIGRATION_HEADERS],
      rows,
      sheetName: "Fix and Retry",
    });
  };

  const handleDownloadImportReport = () => {
    if (!executionResult) return;
    const headers = [
      "Section",
      "Source Row",
      "Name / Metric",
      "Phone / Count",
      "Status / Reason",
    ];
    const rows: Array<Array<string | number>> = [
      ["Summary", "", "Target branch", selectedBranchName, "Confirmed by server"],
      ["Summary", "", "Imported members", executionResult.importedCount, "Saved to GymApra"],
      [
        "Summary",
        "",
        "Already imported (safe retry)",
        executionResult.alreadyImportedCount,
        "Matched migration row ID",
      ],
      [
        "Summary",
        "",
        "Skipped records",
        excludedCategorizedRows.length + executionResult.skippedCount,
        "Excluded at review or skipped as duplicate",
      ],
      [
        "Summary",
        "",
        "Failed records",
        executionResult.failedCount,
        executionResult.error ||
          (executionResult.failedCount > 0 ? "Failed during write" : "None"),
      ],
      [
        "Summary",
        "",
        "Measured import time (ms)",
        executionResult.durationMs,
        executionResult.payloadBytes
          ? `Payload ${Math.round(executionResult.payloadBytes / 1024)} KB`
          : "RPC call",
      ],
    ];

    const metaById = new Map(VALIDATION_CATEGORY_META.map((m) => [m.id, m.label]));
    for (const item of excludedCategorizedRows) {
      rows.push([
        "Excluded before import",
        item.row.sourceRowNumber || item.row.rowIndex,
        item.displayName,
        item.displayPhone,
        `${metaById.get(item.category) || item.category}: ${item.row.reasons.join("; ")}`,
      ]);
    }
    for (const item of executionResult.failedRows) {
      rows.push([
        "Failed during import",
        item.sourceRowNumber || item.rowIndex,
        item.raw.full_name || "Member",
        item.phone,
        item.reason,
      ]);
    }

    triggerMigrationDownload({
      format: "csv",
      filenameBase: "gymapra-import-summary-report",
      headers,
      rows,
    });
  };

  const handleCopyAiPrompt = async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(AI_CONVERSION_PROMPT);
        setPromptCopied(true);
        setTimeout(() => setPromptCopied(false), 2500);
        return;
      }
    } catch {
      // Fallback to read-only textarea cleanly
    }
    setShowPromptBox(true);
  };

  const stepLabels: Array<{ num: WizardStage; label: string }> = [
    { num: 1, label: "Upload" },
    { num: 2, label: "Review" },
    { num: 3, label: "Complete" },
  ];

  const allCategorizedRows = useMemo(
    () => [
      ...categorized.ready,
      ...categorized.existing,
      ...categorized.unmatched_plan,
      ...categorized.duplicate,
      ...categorized.missing,
      ...categorized.invalid,
    ].sort(
      (a, b) =>
        (a.row.sourceRowNumber || a.row.rowIndex) -
        (b.row.sourceRowNumber || b.row.rowIndex)
    ),
    [categorized]
  );

  const filteredPreviewRows = useMemo(
    () =>
      reviewFilter === "all"
        ? allCategorizedRows
        : categorized[reviewFilter],
    [reviewFilter, allCategorizedRows, categorized]
  );

  const duplicateAndExistingCount =
    categorized.existing.length + categorized.duplicate.length;
  const needsAttentionCount =
    categorized.unmatched_plan.length +
    categorized.missing.length +
    categorized.invalid.length;

  const dialogSubtitle =
    stage === 1
      ? "Bring your existing members into GymApra."
      : stage === 2
        ? "Review records before importing."
        : "Migration summary and next steps.";

  const footer =
    stage === 1 ? (
      <div className="flex items-center justify-between gap-3 w-full">
        <span className="hidden md:inline text-xs text-muted-foreground">
          Your existing data stays intact.
        </span>
        <div className="flex items-center gap-2 w-full md:w-auto md:ml-auto">
          <button
            type="button"
            onClick={handleClose}
            disabled={isPreviewing}
            className="flex-1 md:flex-none min-h-[44px] md:min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleReviewRecords}
            disabled={
              isBlockedByMissingPlans ||
              parsedRows.length === 0 ||
              !effectiveBranchId ||
              isPreviewing
            }
            className="flex-1 md:flex-none min-h-[44px] md:min-h-[40px] px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isPreviewing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Validating…</span>
              </>
            ) : (
              <>
                <span>Review records</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>
    ) : stage === 2 ? (
      <div className="flex items-center justify-between gap-3 w-full">
        <span className="hidden md:inline text-xs text-muted-foreground tabular-nums">
          {previewResult?.summary.validCount ?? 0}{" "}
          {previewResult?.summary.validCount === 1 ? "row" : "rows"} ready to import.
        </span>
        <div className="flex items-center gap-2 w-full md:w-auto md:ml-auto">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setStage(1);
            }}
            disabled={isImporting}
            className="flex-1 md:flex-none min-h-[44px] md:min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back</span>
          </button>
          <button
            type="button"
            onClick={handleExecuteImport}
            disabled={
              isBlockedByMissingPlans ||
              !previewResult ||
              previewResult.summary.validCount === 0 ||
              isImporting
            }
            className="flex-1 md:flex-none min-h-[44px] md:min-h-[40px] px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isImporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Importing…</span>
              </>
            ) : (
              <span>
                Import {previewResult?.summary.validCount ?? 0}{" "}
                {previewResult?.summary.validCount === 1 ? "member" : "members"}
              </span>
            )}
          </button>
        </div>
      </div>
    ) : (
      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 w-full">
        <button
          type="button"
          onClick={() => {
            setIsOpen(false);
            resetWizardState();
            router.push(`/app/${gymId}/dashboard`);
            startTransition(() => {
              router.refresh();
            });
          }}
          className="w-full sm:w-auto min-h-[44px] md:min-h-[40px] px-3.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer"
        >
          Dashboard
        </button>
        <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
          <button
            type="button"
            onClick={resetWizardState}
            className="flex-1 sm:flex-none min-h-[44px] md:min-h-[40px] px-3.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer"
          >
            Import another
          </button>
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              resetWizardState();
              router.push(`/app/${gymId}/members`);
              startTransition(() => {
                router.refresh();
              });
            }}
            className="flex-1 sm:flex-none min-h-[44px] md:min-h-[40px] px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs sm:text-sm font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>View members</span>
            <Check className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        aria-label={triggerAriaLabel || triggerLabel}
        title={triggerAriaLabel || triggerLabel}
        className={
          triggerClassName ||
          "inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-lg bg-card hover:bg-hover text-foreground border border-border-strong text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
        }
      >
        <Upload
          className={
            compactIconOnMobile
              ? "w-5 h-5 md:w-4 md:h-4 shrink-0"
              : "w-4 h-4 shrink-0"
          }
          aria-hidden="true"
        />
        <span className={compactIconOnMobile ? "hidden md:inline" : undefined}>
          {triggerLabel}
        </span>
      </button>

      <ResponsiveMemberDialog
        isOpen={isOpen}
        onRequestClose={handleClose}
        preventClose={isPreviewing || isImporting}
        title="Quick Migration"
        subtitle={dialogSubtitle}
        icon={<FileSpreadsheet className="w-4 h-4" aria-hidden="true" />}
        maxWidthClass="md:max-w-[840px]"
        footer={footer}
      >
        <div className="space-y-4">
          {/* Connected 3-stage progress stepper */}
          <ol
            aria-label="Migration progress"
            className="flex items-center gap-2 sm:gap-3 pb-3 border-b border-border/70"
          >
            {stepLabels.map((item, idx) => {
              const isCurrent = stage === item.num;
              const isDone = stage > item.num;
              return (
                <li
                  key={item.num}
                  aria-current={isCurrent ? "step" : undefined}
                  className={`flex items-center gap-2 sm:gap-3 ${idx < stepLabels.length - 1 ? "flex-1 min-w-0" : "shrink-0"}`}
                >
                  <div
                    className={`flex items-center gap-1.5 sm:gap-2 text-xs sm:text-[13px] font-medium whitespace-nowrap ${
                      isCurrent
                        ? "text-foreground font-semibold"
                        : isDone
                          ? "text-muted-foreground"
                          : "text-muted-foreground/80"
                    }`}
                  >
                    <span
                      className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full border inline-flex items-center justify-center text-[11px] sm:text-xs font-semibold shrink-0 transition-colors ${
                        isCurrent
                          ? "bg-primary text-primary-foreground border-primary"
                          : isDone
                            ? "bg-success-bg text-success-foreground border-success-border"
                            : "bg-card-elevated text-muted-foreground border-border"
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        item.num
                      )}
                    </span>
                    <span>{item.label}</span>
                  </div>
                  {idx < stepLabels.length - 1 && (
                    <span
                      aria-hidden="true"
                      className={`h-px flex-1 min-w-[8px] transition-colors ${
                        stage > item.num ? "bg-success-border" : "bg-border"
                      }`}
                    />
                  )}
                </li>
              );
            })}
          </ol>

          {/* Error banner */}
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive-border bg-destructive-bg px-3.5 py-2.5 text-xs font-medium text-destructive-foreground flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* Processing Overlay State during server write */}
          {isImporting && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-border bg-card-elevated p-6 sm:p-8 flex flex-col items-center justify-center text-center gap-3"
            >
              <Loader2 className="w-7 h-7 animate-spin text-primary" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-foreground">
                  Importing {submittedPayloads.length} verified{" "}
                  {submittedPayloads.length === 1 ? "member" : "members"}…
                </p>
                <p className="text-xs text-muted-foreground">
                  Saving member profiles and opening balances to {selectedBranchName}. Keep this window open until confirmation returns.
                </p>
              </div>
            </div>
          )}

          {/* ================= STAGE 1: UPLOAD ================= */}
          {!isImporting && stage === 1 && (
            <div className="space-y-3.5">
              {/* Section topline */}
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[15px] sm:text-base font-semibold tracking-tight text-foreground">
                  Upload member data
                </h3>
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  Step 1 of 3
                </span>
              </div>

              {/* A. Destination branch row (selector when multi-branch, compact badge when single-branch) */}
              {isMultiBranch ? (
                <div className="rounded-xl border border-border bg-card-elevated px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Building2 className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <label
                        htmlFor="bulk-import-branch"
                        className="text-[11px] text-muted-foreground block"
                      >
                        Destination branch<span className="ml-0.5 text-destructive-foreground">*</span>
                      </label>
                      <p className="text-xs font-medium text-foreground">
                        Select one authorized branch for this import.
                      </p>
                    </div>
                  </div>
                  <select
                    id="bulk-import-branch"
                    aria-label="Destination branch"
                    value={effectiveBranchId}
                    onChange={(e) => {
                      setSelectedBranchId(e.target.value);
                      setPreviewResult(null);
                      setServerRequiresPlanCreation(false);
                      setError(null);
                    }}
                    disabled={isPreviewing}
                    className="rounded-lg border border-border-strong bg-input-bg px-3 py-2 text-base md:text-sm font-normal text-foreground min-h-[40px] sm:min-w-[210px]"
                  >
                    <option value="">Select destination branch…</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="rounded-xl border border-border bg-card-elevated px-3.5 py-2.5 flex items-center gap-2.5">
                  <Building2 className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-muted-foreground leading-tight">
                      Destination branch
                    </p>
                    <p className="text-sm font-semibold text-foreground truncate">
                      {selectedBranchName}
                    </p>
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0">
                    Current branch
                  </span>
                </div>
              )}

              {/* Plan Prerequisite Blocker */}
              {isBlockedByMissingPlans && (
                <div
                  role="alert"
                  className="rounded-xl border border-warning-border bg-warning-bg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle
                      className="w-5 h-5 text-warning-foreground shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="space-y-1 min-w-0">
                      <h4 className="text-sm font-semibold text-warning-foreground">
                        Create a membership plan first
                      </h4>
                      <p className="text-xs text-warning-foreground/90 leading-relaxed">
                        {hasZeroPlansAnywhere
                          ? "Active membership plans must exist in GymApra before running Quick Migration so imported member plans match your catalog and lifecycle rules apply cleanly."
                          : `No active membership plans exist for ${selectedBranchName}. Create a plan in this branch or pick another branch above before migrating.`}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/app/${gymId}/memberships?tab=plans`}
                    onClick={() => setIsOpen(false)}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
                  >
                    <span>Create membership plan first</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              )}

              {/* B. Drag & Drop Upload Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isBlockedByMissingPlans) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (!isBlockedByMissingPlans && e.dataTransfer.files?.[0]) {
                    handleSelectFile(e.dataTransfer.files[0]);
                  }
                }}
                className={`rounded-xl border-[1.5px] border-dashed min-h-[176px] px-4 py-6 text-center transition-colors flex flex-col items-center justify-center gap-2 ${
                  isBlockedByMissingPlans
                    ? "border-border bg-muted/50 opacity-60"
                    : isDragging
                      ? "border-primary bg-primary/10"
                      : "border-border-strong bg-canvas"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  aria-label="Upload CSV or Excel member file"
                  disabled={isBlockedByMissingPlans}
                  onChange={(e) => {
                    if (e.target.files?.[0]) {
                      handleSelectFile(e.target.files[0]);
                    }
                  }}
                  className="hidden"
                />
                <span className="w-11 h-11 rounded-xl bg-card-elevated text-muted-foreground border border-border inline-flex items-center justify-center">
                  <Upload className="w-5 h-5" aria-hidden="true" />
                </span>
                <div className="space-y-0.5 pt-0.5">
                  <p className="text-[15px] font-semibold text-foreground">
                    Drag and drop your spreadsheet
                  </p>
                  <p className="text-xs sm:text-[13px] text-muted-foreground">
                    CSV or Excel (.xlsx) · {MAX_IMPORT_ROWS} rows max · 2 MB
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1.5">
                  <button
                    type="button"
                    disabled={isBlockedByMissingPlans}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[40px] px-4 py-2 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                    <span>{file ? "Replace file" : "Choose file"}</span>
                  </button>
                </div>
              </div>

              {/* Selected file card (matches reference green confirmation card) */}
              {file && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 flex items-center gap-3 ${
                    parsedRows.length > 0
                      ? "bg-success-bg border-success-border"
                      : "bg-destructive-bg border-destructive-border"
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 ${
                      parsedRows.length > 0
                        ? "bg-success-bg text-success-foreground border border-success-border"
                        : "bg-destructive-bg text-destructive-foreground border border-destructive-border"
                    }`}
                  >
                    <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground break-all leading-snug">
                      {file.name}
                    </p>
                    <p
                      className={`text-xs tabular-nums ${
                        parsedRows.length > 0
                          ? "text-success-foreground"
                          : "text-destructive-foreground"
                      }`}
                    >
                      {parsedRows.length > 0
                        ? `${parsedRows.length} member ${
                            parsedRows.length === 1 ? "record" : "records"
                          } ready for review${
                            detectedFileType ? ` · ${detectedFileType.toUpperCase()}` : ""
                          }`
                        : "File could not be parsed — review error above"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearFile}
                    aria-label="Remove file"
                    className="min-h-[36px] min-w-[36px] rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              {/* C. Compact Template Card */}
              <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
                  <span className="w-9 h-9 rounded-lg bg-card-elevated border border-border text-muted-foreground inline-flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-semibold text-foreground leading-snug">
                      Migration template
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Use the supported 11-column format. Leave unknown amounts blank.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => handleDownloadTemplate("xlsx", false)}
                      className="flex-1 sm:flex-none min-h-[36px] px-3 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>XLSX</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadTemplate("csv", false)}
                      className="flex-1 sm:flex-none min-h-[36px] px-3 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>CSV</span>
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-border/60 text-xs text-muted-foreground">
                  <span>Need sample rows?</span>
                  <button
                    type="button"
                    onClick={() => handleDownloadTemplate("xlsx", true)}
                    className="font-medium text-foreground hover:text-primary underline underline-offset-2 cursor-pointer"
                  >
                    Example Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadTemplate("csv", true)}
                    className="font-medium text-foreground hover:text-primary underline underline-offset-2 cursor-pointer"
                  >
                    Example CSV (.csv)
                  </button>
                </div>
              </div>

              {/* D. Prerequisite Info Notice */}
              <div className="rounded-lg border border-border bg-card-elevated px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-muted-foreground">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-muted-foreground" aria-hidden="true" />
                <span>
                  An active membership plan is required in the destination branch. Members can be imported without assigning a plan.
                </span>
              </div>

              {/* E. Collapsible Prep & Assisted Migration Help */}
              <details className="rounded-xl border border-border bg-card overflow-hidden">
                <summary className="flex items-center justify-between gap-2 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-foreground cursor-pointer hover:bg-hover select-none list-none">
                  <span className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                    <span className="truncate">Need help converting registers or spreadsheets?</span>
                  </span>
                  <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                </summary>
                <div className="border-t border-border/70 p-3.5 space-y-3 bg-card-elevated/40">
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Copy our conversion prompt for authorized offline formatting, or share your existing sheet/register photos with GymApra support. GymApra never sends member data to third-party AI tools automatically.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyAiPrompt}
                        className="min-h-[36px] px-3 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {promptCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-success-foreground" aria-hidden="true" />
                            <span>Prompt copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copy AI prompt</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowPromptBox((prev) => !prev)}
                        className="text-xs font-semibold text-foreground hover:text-primary underline underline-offset-2 cursor-pointer"
                      >
                        {showPromptBox ? "Hide prompt" : "View prompt"}
                      </button>
                      <a
                        href={COMPANY_CONTACT.callUrl}
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-card text-foreground border border-border-strong hover:bg-hover transition-colors sm:ml-auto"
                      >
                        <PhoneCall className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Call {COMPANY_CONTACT.phone}</span>
                      </a>
                      <a
                        href={COMPANY_CONTACT.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold bg-success-bg text-success-foreground border border-success-border hover:opacity-90 transition-opacity"
                      >
                        <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                        <span>WhatsApp</span>
                      </a>
                    </div>
                  </div>
                  {showPromptBox && (
                    <textarea
                      readOnly
                      aria-label="AI conversion prompt"
                      rows={6}
                      value={AI_CONVERSION_PROMPT}
                      className="w-full rounded-lg border border-border-strong bg-input-bg p-2.5 text-base md:text-xs font-normal text-foreground leading-relaxed"
                    />
                  )}
                </div>
              </details>
            </div>
          )}

          {/* ================= STAGE 2: REVIEW RECORDS ================= */}
          {!isImporting && stage === 2 && previewResult && (
            <div className="space-y-3.5">
              {/* Section topline */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-[15px] sm:text-base font-semibold tracking-tight text-foreground">
                    Review member data
                  </h3>
                  <p className="text-xs sm:text-[13px] text-muted-foreground truncate">
                    {file?.name || "Uploaded spreadsheet"} ·{" "}
                    <span className="font-medium text-foreground">
                      {selectedBranchName}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <span className="text-xs text-muted-foreground mr-1">
                    Step 2 of 3
                  </span>
                  {excludedCategorizedRows.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDownloadExcludedReuploadable("csv")}
                        className="min-h-[34px] px-2.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Excluded CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadExcludedReuploadable("xlsx")}
                        className="min-h-[34px] px-2.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Excluded XLSX</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* 4-column Summary Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    Total rows
                  </p>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight text-foreground tabular-nums mt-1">
                    {previewResult.summary.totalRows}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    Ready to import
                  </p>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight text-success-foreground tabular-nums mt-1">
                    {previewResult.summary.validCount}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    Duplicates / existing
                  </p>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight text-warning-foreground tabular-nums mt-1">
                    {duplicateAndExistingCount}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    Needs attention
                  </p>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight text-destructive-foreground tabular-nums mt-1">
                    {needsAttentionCount}
                  </p>
                </div>
              </div>

              {/* Filterable Responsive Preview Table */}
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-border flex items-center justify-between gap-2">
                  <strong className="text-[13px] font-semibold text-foreground">
                    Member preview
                  </strong>
                  <select
                    aria-label="Filter preview rows"
                    value={reviewFilter}
                    onChange={(e) =>
                      setReviewFilter(e.target.value as "all" | ImportValidationCategoryId)
                    }
                    className="rounded-lg border border-border-strong bg-card-elevated px-2.5 py-1.5 text-xs font-medium text-foreground min-h-[34px] max-w-[180px]"
                  >
                    <option value="all">
                      All rows ({allCategorizedRows.length})
                    </option>
                    {VALIDATION_CATEGORY_META.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label} ({categorized[cat.id].length})
                      </option>
                    ))}
                  </select>
                </div>

                {filteredPreviewRows.length === 0 ? (
                  <p className="px-3.5 py-6 text-center text-xs text-muted-foreground">
                    No records match this filter.
                  </p>
                ) : (
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead className="hidden sm:table-header-group sticky top-0 z-10 bg-card-elevated border-b border-border">
                        <tr>
                          <th className="px-3 py-2 font-medium text-muted-foreground whitespace-nowrap">
                            Row
                          </th>
                          <th className="px-3 py-2 font-medium text-muted-foreground">
                            Member
                          </th>
                          <th className="px-3 py-2 font-medium text-muted-foreground whitespace-nowrap">
                            Status
                          </th>
                          <th className="px-3 py-2 font-medium text-muted-foreground">
                            Details
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {filteredPreviewRows.map(({ category, row, displayName, displayPhone }) => {
                          const meta = VALIDATION_CATEGORY_META.find((m) => m.id === category)!;
                          const Icon = meta.icon;
                          const hasPlan = Boolean(row.parsed?.planName);
                          const rowNum = row.sourceRowNumber || row.rowIndex;
                          const shortLabel: Record<ImportValidationCategoryId, string> = {
                            ready: "Ready",
                            existing: "Existing",
                            unmatched_plan: "Plan missing",
                            duplicate: "Duplicate",
                            missing: "Missing",
                            invalid: "Invalid",
                          };
                          return (
                            <tr
                              key={row.rowId || row.rowIndex}
                              className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 px-3 py-2.5 sm:table-row sm:p-0"
                            >
                              <td className="col-span-2 text-[11px] text-muted-foreground tabular-nums sm:px-3 sm:py-2.5 sm:align-middle sm:whitespace-nowrap">
                                <span className="sm:hidden">Row </span>
                                {rowNum}
                              </td>
                              <td className="min-w-0 sm:px-3 sm:py-2.5 sm:align-middle">
                                <p className="text-[13px] font-semibold text-foreground truncate">
                                  {displayName}
                                </p>
                                <p className="text-[11px] text-muted-foreground font-mono truncate">
                                  {displayPhone}
                                </p>
                              </td>
                              <td className="justify-self-end self-start sm:px-3 sm:py-2.5 sm:align-middle sm:whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${meta.badgeClass}`}
                                >
                                  <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  <span>{shortLabel[category]}</span>
                                </span>
                              </td>
                              <td className="col-span-2 text-[11px] sm:text-xs text-muted-foreground sm:px-3 sm:py-2.5 sm:align-middle space-y-0.5">
                                {row.reasons.length > 0 ? (
                                  <p
                                    className={
                                      category === "existing"
                                        ? "text-info-foreground"
                                        : category === "unmatched_plan" || category === "duplicate"
                                          ? "text-warning-foreground"
                                          : "text-destructive-foreground font-medium"
                                    }
                                  >
                                    {row.reasons.join(" · ")}
                                  </p>
                                ) : hasPlan ? (
                                  <>
                                    <p className="text-foreground font-medium">
                                      {row.parsed.planName}
                                      <span className="text-muted-foreground font-normal">
                                        {" "}· {row.parsed.effectiveStatus}
                                        {row.parsed.startDate && row.parsed.endDate
                                          ? ` (${row.parsed.startDate} → ${row.parsed.endDate})`
                                          : ""}
                                      </span>
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                      {row.parsed.isFinancialUnknown
                                        ? "Opening balance: Not recorded"
                                        : `Fee ${formatPreviewMoney(row.parsed.agreedFee)} · Paid ${formatPreviewMoney(row.parsed.openingPaidAmount)} · Due ${formatPreviewMoney(row.parsed.openingDueAmount)}`}
                                    </p>
                                  </>
                                ) : (
                                  <p className="text-muted-foreground">
                                    Unassigned
                                    {row.parsed?.joiningDate
                                      ? ` · Joined ${row.parsed.joiningDate}`
                                      : ""}
                                  </p>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Compact breakdown strip */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground px-1">
                <span>
                  Unmatched plans:{" "}
                  <strong className="text-foreground tabular-nums">
                    {previewResult.summary.unmatchedPlanCount}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Expired:{" "}
                  <strong className="text-foreground tabular-nums">
                    {previewResult.summary.expiredCount}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Future start:{" "}
                  <strong className="text-foreground tabular-nums">
                    {previewResult.summary.upcomingCount}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  Balance unknown:{" "}
                  <strong className="text-foreground tabular-nums">
                    {previewResult.summary.unknownFinancialCount}
                  </strong>
                </span>
              </div>

              {/* Contextual warning / safety notice */}
              {previewResult.summary.validCount === 0 ? (
                <div
                  role="alert"
                  className="rounded-lg border border-warning-border bg-warning-bg px-3.5 py-2.5 flex items-start gap-2.5 text-xs font-medium text-warning-foreground"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    No valid records can be imported from this file. Download the excluded rows, fix the values, and re-upload.
                  </span>
                </div>
              ) : excludedCategorizedRows.length > 0 ? (
                <div className="rounded-lg border border-warning-border bg-warning-bg px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-warning-foreground">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {excludedCategorizedRows.length} {excludedCategorizedRows.length === 1 ? "row needs" : "rows need"} attention or already exist and will be skipped. Opening balances are preserved without creating false payment revenue.
                  </span>
                </div>
              ) : (
                <div className="rounded-lg border border-border bg-card-elevated px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-muted-foreground">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Opening balances are preserved at migration without creating false payment revenue.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ================= STAGE 3: COMPLETE ================= */}
          {!isImporting && stage === 3 && executionResult && (
            <div className="space-y-4">
              {/* Centered hero confirmation */}
              <div role="status" className="text-center pt-2 pb-1 space-y-2">
                <div
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full border mx-auto inline-flex items-center justify-center ${
                    executionResult.success && executionResult.failedCount === 0
                      ? "bg-success-bg border-success-border text-success-foreground"
                      : "bg-warning-bg border-warning-border text-warning-foreground"
                  }`}
                >
                  {executionResult.success && executionResult.failedCount === 0 ? (
                    <Check className="w-7 h-7 sm:w-8 sm:h-8" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-7 h-7 sm:w-8 sm:h-8" aria-hidden="true" />
                  )}
                </div>
                <div className="space-y-1">
                  <h3 className="text-xl sm:text-[22px] font-bold tracking-tight text-foreground">
                    {executionResult.success && executionResult.failedCount === 0
                      ? "Migration completed"
                      : executionResult.importedCount > 0 || executionResult.alreadyImportedCount > 0
                        ? "Migration partially completed"
                        : "Migration finished with issues"}
                  </h3>
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    {executionResult.error
                      ? executionResult.error
                      : executionResult.failedCount > 0
                        ? `${executionResult.importedCount} added to ${selectedBranchName}, and ${executionResult.failedCount} need attention.`
                        : `${executionResult.importedCount} ${
                            executionResult.importedCount === 1 ? "member" : "members"
                          } added to ${selectedBranchName}${
                            executionResult.alreadyImportedCount > 0
                              ? ` (${executionResult.alreadyImportedCount} already imported)`
                              : ""
                          }.`}
                  </p>
                </div>
              </div>

              {/* 4-column Result Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    Imported
                  </p>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight text-success-foreground tabular-nums mt-1">
                    {executionResult.importedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    Already imported
                  </p>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight text-foreground tabular-nums mt-1">
                    {executionResult.alreadyImportedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    Skipped
                  </p>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight text-foreground tabular-nums mt-1">
                    {excludedCategorizedRows.length + executionResult.skippedCount}
                  </p>
                </div>
                <div
                  className={`rounded-xl border p-3 min-w-0 ${
                    executionResult.failedCount > 0
                      ? "border-destructive-border bg-destructive-bg"
                      : "border-border bg-card"
                  }`}
                >
                  <p className="text-[11px] sm:text-xs text-muted-foreground">
                    Failed
                  </p>
                  <p
                    className={`text-xl sm:text-2xl font-bold tracking-tight tabular-nums mt-1 ${
                      executionResult.failedCount > 0
                        ? "text-destructive-foreground"
                        : "text-foreground"
                    }`}
                  >
                    {executionResult.failedCount}
                  </p>
                </div>
              </div>

              {/* Result file summary row */}
              <div className="rounded-xl border border-border bg-card px-3.5 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <FileSpreadsheet className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground break-all sm:truncate">
                      {file?.name || "Uploaded spreadsheet"}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {previewResult?.summary.totalRows ?? submittedPayloads.length} reviewed
                      {excludedCategorizedRows.length > 0
                        ? ` · ${excludedCategorizedRows.length} excluded`
                        : ""}
                      {` · ${executionResult.durationMs} ms`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={handleDownloadImportReport}
                    className="min-h-[34px] px-2.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Report</span>
                  </button>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${
                      executionResult.success && executionResult.failedCount === 0
                        ? "bg-success-bg text-success-foreground border-success-border"
                        : "bg-warning-bg text-warning-foreground border-warning-border"
                    }`}
                  >
                    {executionResult.success && executionResult.failedCount === 0 ? (
                      <>
                        <Check className="w-3 h-3" aria-hidden="true" />
                        <span>Complete</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                        <span>Review</span>
                      </>
                    )}
                  </span>
                </div>
              </div>

              {executionResult.failedRows.length > 0 && (
                <div className="rounded-xl border border-destructive-border bg-card overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-destructive-bg border-b border-destructive-border flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-semibold text-destructive-foreground">
                      Failed rows ({executionResult.failedRows.length}) — fix and retry safely
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleRetryFailedRows}
                        className="min-h-[34px] px-2.5 py-1 rounded-md bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" aria-hidden="true" />
                        <span>Retry failed rows</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadFailedRowsReuploadable("csv")}
                        className="min-h-[34px] px-2.5 py-1 rounded-md border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" aria-hidden="true" />
                        <span>CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadFailedRowsReuploadable("xlsx")}
                        className="min-h-[34px] px-2.5 py-1 rounded-md border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" aria-hidden="true" />
                        <span>XLSX</span>
                      </button>
                    </div>
                  </div>
                  <div className="max-h-48 overflow-y-auto divide-y divide-border">
                    {executionResult.failedRows.map((item) => (
                      <div key={item.rowId || item.rowIndex} className="px-3.5 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground truncate">
                            Row {item.sourceRowNumber || item.rowIndex} · {item.raw.full_name || "Member"}
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {item.phone}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-destructive-foreground">
                          {item.reason}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {excludedCategorizedRows.length > 0 && (
                <details className="rounded-xl border border-border bg-card overflow-hidden">
                  <summary className="flex items-center justify-between gap-2 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-foreground cursor-pointer hover:bg-hover select-none list-none">
                    <span>
                      Excluded during validation ({excludedCategorizedRows.length})
                    </span>
                    <ChevronDown className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                  </summary>
                  <div className="border-t border-border max-h-48 overflow-y-auto divide-y divide-border">
                    {excludedCategorizedRows.map(({ row, displayName, displayPhone }) => (
                      <div key={row.rowId || row.rowIndex} className="px-3.5 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground truncate">
                            Row {row.sourceRowNumber || row.rowIndex} · {displayName}
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {displayPhone}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {row.reasons.join(" · ")}
                        </p>
                      </div>
                    ))}
                  </div>
                </details>
              )}

              <div className="rounded-lg border border-border bg-card-elevated px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-muted-foreground">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-muted-foreground" aria-hidden="true" />
                <span>
                  Review your new members in Members. Assign a membership plan to unassigned members when ready.
                </span>
              </div>
            </div>
          )}
        </div>
      </ResponsiveMemberDialog>
    </>
  );
}
