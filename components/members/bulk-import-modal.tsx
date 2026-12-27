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
  Edit2,
  Trash2,
  RotateCcw,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { SelectField } from "@/components/ui/select-field";
import { FilterPillBar } from "@/components/ui/filter-pill-bar";
import { MigrationInlineEditor } from "@/components/members/migration-inline-editor";
import {
  autoBalanceRowFees,
  buildFinalImportPayloads,
  resolveInFileDuplicatesKeepLatest,
  validateMigrationRows,
  type ValidatedMigrationRow,
} from "@/lib/migration/row-validator";
import {
  previewBulkImportMembersAction,
  bulkImportMembersAction,
  createStandardMigrationPlansAction,
  type BulkImportExecutionResult,
  type BulkImportPreviewResult,
  type BulkImportRowPayload,
  type PreviewImportRow,
  type StandardPlanCreateInput,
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

export const AI_CONVERSION_PROMPT = `Convert my gym member register photo / spreadsheet into a clean GymApra CSV using these exact 12 column headers in order:
Full Name,Phone,Email,Joining Date,Membership Plan,Start Date,Expiry Date,Amount to Pay,Previously Paid,Pending Dues,Payment Status,Notes

Rules:
1. Output raw CSV only (one row per member, no extra commentary or formulas inside cells).
2. Normalize plan names to: "1 Month Plan", "3 Months Plan", "6 Months Plan", or "1 Year Plan" when clear (otherwise copy the exact label).
3. Use DD-MM-YYYY dates (e.g., 27-12-2026). Leave unreadable or unknown dates blank.
4. Preserve Indian 10-digit phone numbers as plain text (no scientific notation).
5. Put plain numbers only in money cells (no Rs/₹ symbols). Leave unknown fees, paid amounts, and dues blank — never guess 0.
6. Use Payment Status values: Paid, Partial, or Unpaid when clear from the register.`;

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
    payment_status: "",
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
  const [planMappings, setPlanMappings] = useState<Record<string, string>>({});
  const [isCreatingPlans, setIsCreatingPlans] = useState(false);
  const [planPriceDrafts, setPlanPriceDrafts] = useState<Record<string, string>>({});
  const [triageTab, setTriageTab] = useState<
    "all" | "needs_fix" | "duplicates" | "ready" | "excluded"
  >("all");
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [excludedRowIds, setExcludedRowIds] = useState<Set<string>>(() => new Set());
  const [dirtyPhoneRowIds, setDirtyPhoneRowIds] = useState<Set<string>>(() => new Set());
  const [knownDbDuplicatePhones, setKnownDbDuplicatePhones] = useState<Set<string>>(
    () => new Set()
  );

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

  const runPreview = async (nextMappings: Record<string, string>) => {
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
        parsedRows,
        nextMappings
      );

      setServerRequiresPlanCreation(Boolean(res.requiresPlanCreation));

      if (res.suggestedStandardPlans?.length) {
        setPlanPriceDrafts((prev) => {
          const next = { ...prev };
          for (const sp of res.suggestedStandardPlans!) {
            if (!next[sp.bucket]) next[sp.bucket] = String(sp.price);
          }
          return next;
        });
      }

      if (!res.success) {
        setError(res.error || "Failed to validate member records.");
        return;
      }

      setPreviewResult(res);
      const dbDups = new Set<string>();
      for (const r of res.rows) {
        if (r.status === "ALREADY_EXISTS" && r.parsed.phone) {
          dbDups.add(r.parsed.phone);
        }
      }
      setKnownDbDuplicatePhones(dbDups);
      setDirtyPhoneRowIds(new Set());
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

  const handleReviewRecords = async () => {
    setPlanMappings({});
    await runPreview({});
  };

  const handleOverridePlanMapping = async (
    normalizedKey: string,
    targetValue: string
  ) => {
    const nextMappings = { ...planMappings, [normalizedKey]: targetValue };
    setPlanMappings(nextMappings);
    await runPreview(nextMappings);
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
          price:
            Number.isFinite(draftNum) && draftNum >= 0 ? draftNum : sp.price,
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
      setServerRequiresPlanCreation(false);
      await runPreview(planMappings);
    } finally {
      setIsCreatingPlans(false);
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

  const liveValidatedRows: ValidatedMigrationRow[] = useMemo(() => {
    if (!previewResult) return [];
    const inputs: ParsedMigrationRowInput[] =
      parsedRows.length > 0
        ? parsedRows
        : previewResult.rows.map((r) => ({
            rowId: r.rowId,
            sourceRowNumber: r.sourceRowNumber,
            raw: r.raw,
          }));
    return validateMigrationRows({
      inputs,
      activePlans: previewResult.activePlans || [],
      planMappings,
      excludedIds: excludedRowIds,
      existingDbPhones: knownDbDuplicatePhones,
    });
  }, [previewResult, parsedRows, planMappings, excludedRowIds, knownDbDuplicatePhones]);

  const triageCounts = useMemo(() => {
    let needsFix = 0;
    let duplicates = 0;
    let ready = 0;
    let feeMismatches = 0;
    let inFileDuplicates = 0;
    let unfixableInvalid = 0;
    let excluded = 0;
    for (const r of liveValidatedRows) {
      if (excludedRowIds.has(r.rowId)) {
        excluded += 1;
        continue;
      }
      if (r.status === "VALID") ready += 1;
      if (r.status === "ALREADY_EXISTS" || r.isInFileDuplicate) {
        duplicates += 1;
        if (r.isInFileDuplicate) inFileDuplicates += 1;
      } else if (r.status === "INVALID") {
        needsFix += 1;
        if (r.hasFeeMismatch) feeMismatches += 1;
        else unfixableInvalid += 1;
      }
    }
    return {
      all: liveValidatedRows.length,
      needsFix,
      duplicates,
      ready,
      excluded,
      feeMismatches,
      inFileDuplicates,
      unfixableInvalid,
    };
  }, [liveValidatedRows, excludedRowIds]);

  const visibleTriageRows = useMemo(() => {
    return liveValidatedRows.filter((r) => {
      const isEx = excludedRowIds.has(r.rowId);
      if (triageTab === "excluded") return isEx;
      if (isEx) return false;
      if (triageTab === "ready") return r.status === "VALID";
      if (triageTab === "duplicates") {
        return r.status === "ALREADY_EXISTS" || r.isInFileDuplicate;
      }
      if (triageTab === "needs_fix") {
        return r.status === "INVALID" && !r.isInFileDuplicate;
      }
      return true;
    });
  }, [liveValidatedRows, excludedRowIds, triageTab]);

  const handleSaveEditedRow = (
    rowId: string,
    nextRaw: Record<MigrationFieldKey, string>,
    phoneChanged: boolean
  ) => {
    setParsedRows((prev) =>
      prev.map((row) => (row.rowId === rowId ? { ...row, raw: nextRaw } : row))
    );
    if (phoneChanged) {
      setDirtyPhoneRowIds((prev) => {
        const next = new Set(prev);
        next.add(rowId);
        return next;
      });
    }
    setEditingRowId(null);
  };

  const handleToggleExcludeRow = (rowId: string) => {
    setExcludedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
    if (editingRowId === rowId) setEditingRowId(null);
  };

  const handleKeepLatestDuplicates = () => {
    const { newlyExcludedIds } = resolveInFileDuplicatesKeepLatest(
      liveValidatedRows,
      excludedRowIds
    );
    if (newlyExcludedIds.length === 0) return;
    setExcludedRowIds((prev) => {
      const next = new Set(prev);
      for (const id of newlyExcludedIds) next.add(id);
      return next;
    });
  };

  const handleAutoBalanceAllFeeMismatches = () => {
    const targetIds = new Set(
      liveValidatedRows
        .filter((r) => !excludedRowIds.has(r.rowId) && r.hasFeeMismatch)
        .map((r) => r.rowId)
    );
    if (targetIds.size === 0) return;
    setParsedRows((prev) =>
      prev.map((row) =>
        targetIds.has(row.rowId)
          ? { ...row, raw: autoBalanceRowFees(row.raw) }
          : row
      )
    );
  };

  const handleAutoBalanceSingleRow = (rowId: string) => {
    setParsedRows((prev) =>
      prev.map((row) =>
        row.rowId === rowId
          ? { ...row, raw: autoBalanceRowFees(row.raw) }
          : row
      )
    );
  };

  const handleExcludeAllUnfixable = () => {
    const ids = liveValidatedRows
      .filter(
        (r) =>
          !excludedRowIds.has(r.rowId) &&
          r.status === "INVALID" &&
          !r.isInFileDuplicate &&
          !r.hasFeeMismatch
      )
      .map((r) => r.rowId);
    if (ids.length === 0) return;
    setExcludedRowIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });
  };

  const handleExecuteImport = async () => {
    if (!previewResult) return;

    // If any edited row changed its phone number, run a final server DB-duplicate verification first
    let rowsForSubmission = liveValidatedRows;
    if (dirtyPhoneRowIds.size > 0 && effectiveBranchId) {
      setIsPreviewing(true);
      setError(null);
      try {
        const recheck = await previewBulkImportMembersAction(
          gymId,
          effectiveBranchId,
          parsedRows,
          planMappings
        );
        if (!recheck.success) {
          setError(recheck.error || "Could not re-verify edited phone numbers.");
          return;
        }
        const refreshedDbDups = new Set<string>();
        const newlyCollided: string[] = [];
        for (const r of recheck.rows) {
          if (r.status === "ALREADY_EXISTS" && r.parsed.phone) {
            refreshedDbDups.add(r.parsed.phone);
            if (dirtyPhoneRowIds.has(r.rowId) && !excludedRowIds.has(r.rowId)) {
              newlyCollided.push(r.parsed.phone);
            }
          }
        }
        setKnownDbDuplicatePhones(refreshedDbDups);
        setDirtyPhoneRowIds(new Set());
        setPreviewResult(recheck);
        if (newlyCollided.length > 0) {
          setTriageTab("duplicates");
          setError(
            `Edited phone number (${newlyCollided.join(", ")}) already exists in this gym. Skip or update that row before importing.`
          );
          return;
        }
        rowsForSubmission = validateMigrationRows({
          inputs: parsedRows,
          activePlans: recheck.activePlans || [],
          planMappings,
          excludedIds: excludedRowIds,
          existingDbPhones: refreshedDbDups,
        });
      } finally {
        setIsPreviewing(false);
      }
    }

    const readyRows = buildFinalImportPayloads(
      rowsForSubmission.filter((r) => r.status === "VALID"),
      excludedRowIds
    );
    const validPayloads: BulkImportRowPayload[] = readyRows.map((r) => ({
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
      ...(isMultiBranch
        ? [["Summary", "", "Target branch", selectedBranchName, "Confirmed by server"]]
        : []),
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
                  {isMultiBranch
                    ? `Saving member profiles and opening balances to ${selectedBranchName}. Keep this window open until confirmation returns.`
                    : "Saving member profiles and opening balances to your gym. Keep this window open until confirmation returns."}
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

              {/* A. Destination branch row (multi-branch selector only) */}
              {isMultiBranch && (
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
                  <div className="sm:min-w-[210px]">
                    <SelectField
                      id="bulk-import-branch"
                      ariaLabel="Destination branch"
                      value={effectiveBranchId}
                      onChange={(val) => {
                        setSelectedBranchId(val);
                        setPreviewResult(null);
                        setServerRequiresPlanCreation(false);
                        setError(null);
                      }}
                      disabled={isPreviewing}
                      placeholder="Select destination branch…"
                      options={branches.map((b) => ({
                        value: b.id,
                        label: b.name,
                      }))}
                    />
                  </div>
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
                        {hasZeroPlansAnywhere || !isMultiBranch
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
                      Smart 12-column format with Payment Status &amp; auto-expiry support.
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
                    {file?.name || "Uploaded spreadsheet"}
                    {isMultiBranch && (
                      <>
                        {" "}·{" "}
                        <span className="font-medium text-foreground">
                          {selectedBranchName}
                        </span>
                      </>
                    )}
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

              {/* 1-Click Create Missing Standard Plans Banner */}
              {(previewResult.suggestedStandardPlans?.length ?? 0) > 0 && (
                <div className="rounded-xl border border-warning-border bg-warning-bg/70 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-xs sm:text-sm font-semibold text-warning-foreground flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          Create missing standard plans ({previewResult.suggestedStandardPlans!.length})
                        </span>
                      </h4>
                      <p className="text-[11.5px] text-muted-foreground mt-0.5">
                        Prices are inferred from your file. Adjust if needed, then create in 1 click to auto-map matching rows.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isCreatingPlans || isPreviewing}
                      onClick={handleCreateSuggestedPlans}
                      className="min-h-[36px] px-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isCreatingPlans && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      )}
                      <span>Create &amp; Auto-Map</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {previewResult.suggestedStandardPlans!.map((sp) => (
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
                              setPlanPriceDrafts((prev) => ({
                                ...prev,
                                [sp.bucket]: e.target.value.replace(/[^\d.]/g, ""),
                              }))
                            }
                            className="w-full bg-input-bg border border-input rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums text-foreground"
                          />
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Smart Plan Mapping Panel */}
              {(previewResult.detectedPlans?.length ?? 0) > 0 && (
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-border flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                      <strong className="text-[13px] font-semibold text-foreground">
                        Plan mapping
                      </strong>
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {previewResult.detectedPlans!.length} plan label(s) detected
                    </span>
                  </div>
                  <div className="divide-y divide-divider">
                    {previewResult.detectedPlans!.map((dp) => {
                      const selectVal =
                        planMappings[dp.normalizedKey] ||
                        (dp.source === "unassigned" ? "__unassigned__" : dp.matchedPlanId || "");
                      const activeList = previewResult.activePlans || [];
                      return (
                        <div
                          key={dp.normalizedKey}
                          className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold text-foreground truncate">
                              &ldquo;{dp.rawLabel}&rdquo;
                            </span>
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              ({dp.rowCount} {dp.rowCount === 1 ? "row" : "rows"})
                            </span>
                            <span
                              className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-full border ${
                                dp.source === "exact" || dp.source === "override"
                                  ? "bg-success-bg text-success-foreground border-success-border"
                                  : dp.source === "auto_matched"
                                    ? "bg-info-bg text-info-foreground border-info-border"
                                    : dp.source === "unassigned"
                                      ? "bg-muted text-muted-foreground border-border"
                                      : "bg-warning-bg text-warning-foreground border-warning-border"
                              }`}
                            >
                              {dp.source === "exact"
                                ? "Exact match"
                                : dp.source === "override"
                                  ? "Custom map"
                                  : dp.source === "auto_matched"
                                    ? "Matched by intent"
                                    : dp.source === "unassigned"
                                      ? "Unassigned"
                                      : "Needs plan"}
                            </span>
                          </div>
                          <div className="w-full sm:w-[220px] shrink-0">
                            <SelectField
                              ariaLabel={`Map plan ${dp.rawLabel}`}
                              value={selectVal}
                              disabled={isPreviewing || isCreatingPlans}
                              placeholder="Choose GymApra plan…"
                              className="h-9 md:h-9 text-xs font-medium"
                              onChange={(val) =>
                                handleOverridePlanMapping(dp.normalizedKey, val)
                              }
                              options={[
                                ...activeList.map((ap) => ({
                                  value: ap.id,
                                  label: `${ap.name} (₹${ap.price.toLocaleString("en-IN")})`,
                                })),
                                { value: "__unassigned__", label: "Leave unassigned" },
                              ]}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 5-column Smart Summary Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] text-muted-foreground">
                    With membership
                  </p>
                  <p className="text-lg sm:text-xl font-bold tracking-tight text-success-foreground tabular-nums mt-0.5">
                    {previewResult.summary.readyWithMembership}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] text-muted-foreground">
                    Pending dues
                  </p>
                  <p className="text-lg sm:text-xl font-bold tracking-tight text-warning-foreground tabular-nums mt-0.5">
                    ₹{(previewResult.summary.pendingDuesTotal || 0).toLocaleString("en-IN")}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] text-muted-foreground">
                    Unassigned
                  </p>
                  <p className="text-lg sm:text-xl font-bold tracking-tight text-foreground tabular-nums mt-0.5">
                    {previewResult.summary.readyUnassigned}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 min-w-0">
                  <p className="text-[11px] text-muted-foreground">
                    Duplicates
                  </p>
                  <p className="text-lg sm:text-xl font-bold tracking-tight text-muted-foreground tabular-nums mt-0.5">
                    {duplicateAndExistingCount}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 min-w-0 col-span-2 sm:col-span-1">
                  <p className="text-[11px] text-muted-foreground">
                    Needs attention
                  </p>
                  <p className="text-lg sm:text-xl font-bold tracking-tight text-destructive-foreground tabular-nums mt-0.5">
                    {needsAttentionCount}
                  </p>
                </div>
              </div>

              {/* V2.1 Triage Pills + Quick-Fix Toolbar + Inline Row Editor */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <FilterPillBar
                      ariaLabel="Preview triage filter"
                      value={triageTab}
                      onChange={(val) => {
                        setTriageTab(val);
                        setEditingRowId(null);
                      }}
                      items={[
                        { id: "all", label: `All (${triageCounts.all})` },
                        { id: "needs_fix", label: `Needs Fix (${triageCounts.needsFix})` },
                        { id: "duplicates", label: `Duplicates (${triageCounts.duplicates})` },
                        { id: "ready", label: `Ready (${triageCounts.ready})` },
                        { id: "excluded", label: `Excluded (${triageCounts.excluded})` },
                      ]}
                    />
                  </div>
                  {triageCounts.needsFix > 0 && triageTab !== "needs_fix" && (
                    <button
                      type="button"
                      onClick={() => setTriageTab("needs_fix")}
                      className="h-8 px-3 rounded-full bg-destructive-bg border border-destructive-border text-destructive-foreground text-[11px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                    >
                      Review {triageCounts.needsFix} issue{triageCounts.needsFix === 1 ? "" : "s"}
                    </button>
                  )}
                </div>

                {/* Contextual Quick-Fix Toolbar */}
                {(triageCounts.inFileDuplicates > 0 ||
                  triageCounts.feeMismatches > 0 ||
                  triageCounts.unfixableInvalid > 0) && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card-elevated px-3 py-2">
                    <span className="text-[11px] font-semibold text-muted-foreground mr-1">
                      Quick fix:
                    </span>
                    {triageCounts.inFileDuplicates > 0 && (
                      <button
                        type="button"
                        onClick={handleKeepLatestDuplicates}
                        className="h-8 px-2.5 rounded-lg border border-warning-border bg-warning-bg text-warning-foreground text-[11px] font-semibold cursor-pointer"
                      >
                        Keep latest &amp; skip {triageCounts.inFileDuplicates} repeat{triageCounts.inFileDuplicates === 1 ? "" : "s"}
                      </button>
                    )}
                    {triageCounts.feeMismatches > 0 && (
                      <button
                        type="button"
                        onClick={handleAutoBalanceAllFeeMismatches}
                        className="h-8 px-2.5 rounded-lg border border-info-border bg-info-bg text-info-foreground text-[11px] font-semibold cursor-pointer"
                      >
                        Auto-balance {triageCounts.feeMismatches} fee mismatch{triageCounts.feeMismatches === 1 ? "" : "es"}
                      </button>
                    )}
                    {triageCounts.unfixableInvalid > 0 && (
                      <button
                        type="button"
                        onClick={handleExcludeAllUnfixable}
                        className="h-8 px-2.5 rounded-lg border border-destructive-border bg-destructive-bg text-destructive-foreground text-[11px] font-semibold cursor-pointer"
                      >
                        Exclude all {triageCounts.unfixableInvalid} unfixable
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Filterable Responsive Preview Table with Inline Editor */}
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-border flex items-center justify-between gap-2">
                  <strong className="text-[13px] font-semibold text-foreground">
                    Member preview ({visibleTriageRows.length})
                  </strong>
                  {dirtyPhoneRowIds.size > 0 && (
                    <span className="text-[11px] font-medium text-warning-foreground">
                      {dirtyPhoneRowIds.size} edited phone{dirtyPhoneRowIds.size === 1 ? "" : "s"} will re-verify before import
                    </span>
                  )}
                </div>

                {visibleTriageRows.length === 0 ? (
                  <p className="px-3.5 py-6 text-center text-xs text-muted-foreground">
                    No records match this filter.
                  </p>
                ) : (
                  <div className="max-h-96 overflow-y-auto divide-y divide-border">
                    {visibleTriageRows.map((row) => {
                      const isExcluded = excludedRowIds.has(row.rowId);
                      const isEditing = editingRowId === row.rowId;
                      const displayName = row.parsed.fullName || row.raw.full_name || "Unnamed";
                      const displayPhone = row.parsed.phone || row.raw.phone || "—";
                      const rowNum = row.sourceRowNumber || row.rowIndex;

                      if (isEditing) {
                        return (
                          <div key={row.rowId} className="p-2.5">
                            <MigrationInlineEditor
                              rowNumber={rowNum}
                              initialRaw={row.raw}
                              activePlans={previewResult.activePlans || []}
                              onSave={(nextRaw, phoneChanged) =>
                                handleSaveEditedRow(row.rowId, nextRaw, phoneChanged)
                              }
                              onCancel={() => setEditingRowId(null)}
                              onExclude={() => handleToggleExcludeRow(row.rowId)}
                            />
                          </div>
                        );
                      }

                      const badgeClass = isExcluded
                        ? "bg-muted text-muted-foreground border border-border"
                        : row.status === "VALID"
                          ? "bg-success-bg text-success-foreground border border-success-border"
                          : row.status === "ALREADY_EXISTS" || row.isInFileDuplicate
                            ? "bg-warning-bg text-warning-foreground border border-warning-border"
                            : "bg-destructive-bg text-destructive-foreground border border-destructive-border";
                      const badgeLabel = isExcluded
                        ? "Excluded"
                        : row.status === "VALID"
                          ? "Ready"
                          : row.status === "ALREADY_EXISTS"
                            ? "Existing"
                            : row.isInFileDuplicate
                              ? "Repeat"
                              : "Needs Fix";

                      return (
                        <div
                          key={row.rowId}
                          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-hover/40 transition-colors"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                #{rowNum}
                              </span>
                              <span className="text-[13px] font-semibold text-foreground truncate">
                                {displayName}
                              </span>
                              <span className="text-[11px] text-muted-foreground font-mono">
                                {displayPhone}
                              </span>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${badgeClass}`}
                              >
                                {badgeLabel}
                              </span>
                            </div>

                            {row.reasons.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setEditingRowId(row.rowId)}
                                className="text-left text-[11px] text-destructive-foreground font-medium hover:underline cursor-pointer"
                              >
                                {row.reasons.join(" · ")}
                              </button>
                            ) : row.parsed.planName ? (
                              <div className="text-[11px] text-muted-foreground space-y-0.5">
                                <p className="text-foreground font-medium">
                                  {row.parsed.planName}
                                  <span className="text-muted-foreground font-normal">
                                    {" "}· {row.parsed.effectiveStatus}
                                    {row.parsed.startDate && row.parsed.endDate
                                      ? ` (${row.parsed.startDate} → ${row.parsed.endDate})`
                                      : ""}
                                  </span>
                                </p>
                                <p>
                                  {row.parsed.isFinancialUnknown
                                    ? "Opening balance: Not recorded"
                                    : `Fee ${formatPreviewMoney(row.parsed.agreedFee)} · Paid ${formatPreviewMoney(row.parsed.openingPaidAmount)} · Due ${formatPreviewMoney(row.parsed.openingDueAmount)}`}
                                </p>
                                {row.autoNotes.length > 0 && (
                                  <p className="text-[10.5px] text-info-foreground font-medium">
                                    {row.autoNotes.join(" · ")}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="text-[11px] text-muted-foreground">
                                Unassigned
                                {row.parsed.joiningDate
                                  ? ` · Joined ${row.parsed.joiningDate}`
                                  : ""}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {row.hasFeeMismatch && !isExcluded && (
                              <button
                                type="button"
                                onClick={() => handleAutoBalanceSingleRow(row.rowId)}
                                className="h-8 px-2.5 rounded-lg border border-info-border bg-info-bg text-info-foreground text-[11px] font-semibold cursor-pointer"
                              >
                                Fix fee
                              </button>
                            )}
                            {!isExcluded && (
                              <button
                                type="button"
                                onClick={() => setEditingRowId(row.rowId)}
                                aria-label={`Edit row ${rowNum}`}
                                className="h-8 px-2.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>Edit</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleToggleExcludeRow(row.rowId)}
                              aria-label={isExcluded ? `Restore row ${rowNum}` : `Exclude row ${rowNum}`}
                              className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                isExcluded
                                  ? "border-success-border bg-success-bg text-success-foreground"
                                  : "border-border bg-card hover:bg-hover text-muted-foreground hover:text-destructive-foreground"
                              }`}
                            >
                              {isExcluded ? (
                                <>
                                  <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  <span>Restore</span>
                                </>
                              ) : (
                                <Trash2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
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
                        ? `${executionResult.importedCount} added to ${
                            isMultiBranch ? selectedBranchName : "your gym"
                          }, and ${executionResult.failedCount} need attention.`
                        : `${executionResult.importedCount} ${
                            executionResult.importedCount === 1 ? "member" : "members"
                          } added to ${isMultiBranch ? selectedBranchName : "your gym"}${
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
