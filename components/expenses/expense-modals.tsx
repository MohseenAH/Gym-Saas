"use client";

import { useState, useEffect, useMemo, useRef, startTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Receipt,
  Loader2,
  Trash2,
  Edit2,
  Plus,
  Check,
  AlertTriangle,
  AlertCircle,
  Calendar,
  Building2,
  CreditCard,
  Tag,
  FileText,
  Hash,
  User,
  ExternalLink,
  X,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import {
  fetchPrivateSignedUrl,
  uploadStorageImage,
} from "@/lib/storage/client-upload";
import {
  createExpenseAction,
  updateExpenseAction,
  deleteExpenseAction,
  type CreateExpenseInput,
  type UpdateExpenseInput,
} from "@/lib/actions/expenses";
import { getTodayIST, formatDate } from "@/lib/utils";
import { isValidCalendarISODate } from "@/lib/member-form-utils";

export interface ExpenseItem {
  id: string;
  branch_id: string;
  category:
    | "rent"
    | "electricity"
    | "salaries"
    | "equipment"
    | "maintenance"
    | "marketing"
    | "miscellaneous"
    | "other";
  amount: number;
  expense_date: string;
  payment_method: "cash" | "bank_transfer" | "upi" | "card" | "cheque" | "other";
  description: string | null;
  receipt_url?: string | null;
  status?: string | null;
  created_by_name?: string | null;
  created_at?: string;
  branches?: { name?: string } | null;
  branch_name?: string;
}

export const EXPENSE_CATEGORIES = [
  { value: "rent", label: "Rent" },
  { value: "electricity", label: "Electricity / Utilities" },
  { value: "salaries", label: "Salaries & Payroll" },
  { value: "equipment", label: "Equipment / Purchase" },
  { value: "maintenance", label: "Repairs & Maintenance" },
  { value: "marketing", label: "Marketing & Ads" },
  { value: "miscellaneous", label: "Miscellaneous" },
  { value: "other", label: "Other" },
] as const;

export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "card", label: "Card" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
] as const;

export function getCategoryLabel(category: string): string {
  return (
    EXPENSE_CATEGORIES.find((c) => c.value === category)?.label || category
  );
}

export function getPaymentMethodLabel(method: string): string {
  return PAYMENT_METHODS.find((m) => m.value === method)?.label || method;
}

export function getCategoryBadgeClass(category: string): string {
  switch (category) {
    case "rent":
      return "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30";
    case "electricity":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30";
    case "salaries":
      return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30";
    case "equipment":
      return "bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30";
    case "maintenance":
      return "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30";
    case "marketing":
      return "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30";
    case "miscellaneous":
      return "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30";
    default:
      return "bg-muted text-muted-foreground border-border";
  }
}

export function formatVoucherId(id: string): string {
  return `#EXP-${id.slice(0, 6).toUpperCase()}`;
}

// ============================================================================
// SHARED FORM DIALOG (05-B Record Expense & 05-C Edit Expense)
// ============================================================================
interface ExpenseFormDialogProps {
  gymId: string;
  mode: "create" | "edit";
  branches: { id: string; name: string }[];
  selectedBranchId?: string | null;
  expense?: ExpenseItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

function ExpenseFormDialogInner({
  gymId,
  mode,
  branches,
  selectedBranchId,
  expense,
  isOpen,
  onClose,
  onSuccess,
}: ExpenseFormDialogProps) {
  const router = useRouter();

  const initialBranchId = useMemo(() => {
    if (mode === "edit" && expense) {
      return expense.branch_id;
    }
    if (
      selectedBranchId &&
      selectedBranchId !== "all" &&
      branches.some((b) => b.id === selectedBranchId)
    ) {
      return selectedBranchId;
    }
    if (branches.length === 1) {
      return branches[0].id;
    }
    return "";
  }, [mode, expense, selectedBranchId, branches]);

  const initialCategory =
    mode === "edit" && expense ? expense.category : "rent";
  const initialAmount =
    mode === "edit" && expense ? String(expense.amount) : "";
  const initialDate =
    mode === "edit" && expense ? expense.expense_date : getTodayIST();
  const initialMethod =
    mode === "edit" && expense ? expense.payment_method : "cash";
  const initialDescription =
    mode === "edit" && expense ? expense.description || "" : "";

  const [branchId, setBranchId] = useState<string>(initialBranchId);
  const [category, setCategory] = useState<string>(initialCategory);
  const [amount, setAmount] = useState<string>(initialAmount);
  const [expenseDate, setExpenseDate] = useState<string>(initialDate);
  const [paymentMethod, setPaymentMethod] = useState<string>(initialMethod);
  const [description, setDescription] = useState<string>(initialDescription);

  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);
  const idemKeyRef = useRef<string | null>(null);
  const idemDraftRef = useRef<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    amount?: string;
    branchId?: string;
    expenseDate?: string;
    description?: string;
  }>({});
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
  const [stagedReceiptFile, setStagedReceiptFile] = useState<File | null>(null);
  const [createdExpenseId, setCreatedExpenseId] = useState<string | null>(null);
  const [receiptUploadError, setReceiptUploadError] = useState<string | null>(null);
  const [retryingReceipt, setRetryingReceipt] = useState(false);

  const isDirty = useMemo(() => {
    return (
      branchId !== initialBranchId ||
      category !== initialCategory ||
      amount !== initialAmount ||
      expenseDate !== initialDate ||
      paymentMethod !== initialMethod ||
      description !== initialDescription
    );
  }, [
    branchId,
    initialBranchId,
    category,
    initialCategory,
    amount,
    initialAmount,
    expenseDate,
    initialDate,
    paymentMethod,
    initialMethod,
    description,
    initialDescription,
  ]);

  function handleRequestClose() {
    if (loading) return;
    if (isDirty && !showUnsavedConfirm) {
      setShowUnsavedConfirm(true);
      return;
    }
    setShowUnsavedConfirm(false);
    onClose();
  }

  function handleConfirmDiscard() {
    setShowUnsavedConfirm(false);
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || loading) return;

    setServerError(null);
    const nextErrors: {
      amount?: string;
      branchId?: string;
      expenseDate?: string;
      description?: string;
    } = {};

    const numAmount = Number(amount);
    if (
      !amount.trim() ||
      !Number.isFinite(numAmount) ||
      numAmount <= 0 ||
      numAmount > 99999999.99
    ) {
      nextErrors.amount =
        "Enter a valid positive amount (up to ₹9,99,99,999.99).";
    }

    if (!branchId) {
      nextErrors.branchId = "Please select a branch.";
    }

    if (!isValidCalendarISODate(expenseDate)) {
      nextErrors.expenseDate = "Please select a valid date.";
    }

    if (description.length > 500) {
      nextErrors.description = "Description cannot exceed 500 characters.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const draftSig = `${branchId}|${category}|${numAmount}|${expenseDate}|${paymentMethod}|${description.trim()}`;
    if (!idemKeyRef.current || idemDraftRef.current !== draftSig) {
      idemKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? `exp-${crypto.randomUUID()}`
          : `exp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      idemDraftRef.current = draftSig;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setLoading(true);

    try {
      if (mode === "create") {
        const res = await createExpenseAction({
          gymId,
          branchId,
          category: category as CreateExpenseInput["category"],
          amount: numAmount,
          expenseDate,
          paymentMethod: paymentMethod as CreateExpenseInput["paymentMethod"],
          description: description.trim() || null,
          idempotencyKey: idemKeyRef.current,
        });

        if (!res.success) {
          setServerError(res.error || "Failed to record expense.");
          return;
        }

        const newExpenseId = (res as { expenseId?: string | null }).expenseId ?? null;
        if (stagedReceiptFile && newExpenseId) {
          setCreatedExpenseId(newExpenseId);
          const uploadRes = await uploadStorageImage({
            file: stagedReceiptFile,
            category: "expense_receipt",
            gymId,
            entityId: newExpenseId,
          });
          if (!uploadRes.success) {
            setReceiptUploadError(
              uploadRes.error || "Optional receipt upload failed."
            );
            onSuccess?.();
            startTransition(() => router.refresh());
            return;
          }
          setStagedReceiptFile(null);
        }
      } else {
        if (!expense) {
          setServerError("Expense record not found.");
          return;
        }

        const res = await updateExpenseAction({
          gymId,
          expenseId: expense.id,
          branchId: expense.branch_id,
          category: category as UpdateExpenseInput["category"],
          amount: numAmount,
          expenseDate,
          paymentMethod: paymentMethod as UpdateExpenseInput["paymentMethod"],
          description: description.trim() || null,
        });

        if (!res.success) {
          setServerError(res.error || "Failed to update expense.");
          return;
        }
      }

      idemKeyRef.current = null;
      idemDraftRef.current = null;
      setShowUnsavedConfirm(false);
      onClose();
      onSuccess?.();
      startTransition(() => router.refresh());
    } catch (err: unknown) {
      setServerError(
        err instanceof Error ? err.message : "Failed to save expense record."
      );
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  const formId = `expense-form-${mode}-${expense?.id || "new"}`;
  const title = mode === "create" ? "Record Expense" : "Edit Expense";
  const subtitle =
    mode === "create"
      ? "Add a new gym expense to keep your finances up to date."
      : "Update the details of this expense.";

  const editBranchName =
    expense?.branch_name ||
    expense?.branches?.name ||
    branches.find((b) => b.id === expense?.branch_id)?.name ||
    "Main Branch";

  return (
    <ResponsiveMemberDialog
      isOpen={isOpen}
      onRequestClose={handleRequestClose}
      title={title}
      subtitle={subtitle}
      icon={
        mode === "create" ? (
          <Receipt className="w-5 h-5" />
        ) : (
          <Edit2 className="w-5 h-5" />
        )
      }
      maxWidthClass="md:max-w-[540px]"
      showUnsavedConfirm={showUnsavedConfirm}
      onConfirmDiscard={handleConfirmDiscard}
      onCancelDiscard={() => setShowUnsavedConfirm(false)}
      footer={
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={handleRequestClose}
            className="h-11 px-4 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            disabled={loading}
            className="h-11 w-full sm:w-auto px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold shadow-xs inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mode === "create" ? (
              <Plus className="w-4 h-4" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>
              {mode === "create" ? "Save Expense" : "Update Expense"}
            </span>
          </button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {serverError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs sm:text-sm font-medium flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{serverError}</span>
          </div>
        )}

        {mode === "edit" && expense && (
          <div className="p-3 rounded-xl bg-primary/8 border border-primary/20 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Voucher Reference
                </div>
                <div className="text-xs sm:text-sm font-mono font-bold text-foreground truncate">
                  {formatVoucherId(expense.id)}
                </div>
              </div>
            </div>
            <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-card border border-border text-xs font-semibold text-primary">
              <Edit2 className="w-3 h-3" />
              Edit Mode
            </span>
          </div>
        )}

        {/* Row 1: Category & Amount */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="min-w-0">
            <label
              htmlFor={`${formId}-category`}
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Category <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <Tag className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id={`${formId}-category`}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-11 pl-10 pr-3.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium cursor-pointer transition-all"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="min-w-0">
            <label
              htmlFor={`${formId}-amount`}
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Amount (₹) <span className="text-destructive">*</span>
            </label>
            <div className="relative flex items-center">
              <span className="absolute left-3.5 text-sm font-bold text-muted-foreground pointer-events-none">
                ₹
              </span>
              <input
                id={`${formId}-amount`}
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                placeholder="0.00"
                required
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (fieldErrors.amount) {
                    setFieldErrors((prev) => ({ ...prev, amount: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.amount)}
                className="w-full h-11 pl-8 pr-3.5 bg-background border border-border rounded-xl text-base font-bold text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary tabular-nums transition-all"
              />
            </div>
            {fieldErrors.amount && (
              <p className="mt-1 text-xs font-medium text-destructive">
                {fieldErrors.amount}
              </p>
            )}
          </div>
        </div>

        {/* Row 2: Payment Method & Expense Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="min-w-0">
            <label
              htmlFor={`${formId}-method`}
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Payment Method <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <CreditCard className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id={`${formId}-method`}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full h-11 pl-10 pr-3.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium cursor-pointer transition-all"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="min-w-0">
            <label
              htmlFor={`${formId}-date`}
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Expense Date <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id={`${formId}-date`}
                type="date"
                required
                value={expenseDate}
                onChange={(e) => {
                  setExpenseDate(e.target.value);
                  if (fieldErrors.expenseDate) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      expenseDate: undefined,
                    }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.expenseDate)}
                className="w-full h-11 pl-10 pr-3.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium cursor-pointer transition-all"
              />
            </div>
            {fieldErrors.expenseDate && (
              <p className="mt-1 text-xs font-medium text-destructive">
                {fieldErrors.expenseDate}
              </p>
            )}
          </div>
        </div>

        {/* Row 3: Branch (shown when multi-branch) */}
        {branches.length > 1 && (
          <div className="min-w-0">
            <label
              htmlFor={`${formId}-branch`}
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Branch <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <Building2 className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              {mode === "edit" ? (
                <input
                  id={`${formId}-branch`}
                  type="text"
                  readOnly
                  disabled
                  value={editBranchName}
                  className="w-full h-11 pl-10 pr-3.5 bg-muted/50 border border-border rounded-xl text-sm text-muted-foreground font-medium cursor-not-allowed"
                />
              ) : (
                <select
                  id={`${formId}-branch`}
                  required
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    if (fieldErrors.branchId) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        branchId: undefined,
                      }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.branchId)}
                  className="w-full h-11 pl-10 pr-3.5 bg-background border border-border rounded-xl text-sm text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium cursor-pointer transition-all"
                >
                  <option value="">Select branch...</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {fieldErrors.branchId && (
              <p className="mt-1 text-xs font-medium text-destructive">
                {fieldErrors.branchId}
              </p>
            )}
          </div>
        )}

        {/* Row 4: Description / Payee Note */}
        <div className="min-w-0">
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor={`${formId}-description`}
              className="block text-xs font-semibold text-foreground"
            >
              Description / Payee Note
            </label>
            <span className="text-[11px] font-medium text-muted-foreground px-2 py-0.5 rounded-md bg-muted/60 border border-border/60">
              Optional
            </span>
          </div>
          <textarea
            id={`${formId}-description`}
            rows={3}
            maxLength={500}
            placeholder="e.g. Monthly gym rent, equipment repair, or vendor note"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (fieldErrors.description) {
                setFieldErrors((prev) => ({
                  ...prev,
                  description: undefined,
                }));
              }
            }}
            aria-invalid={Boolean(fieldErrors.description)}
            className="w-full p-3.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium transition-all resize-none"
          />
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-destructive font-medium">
              {fieldErrors.description || ""}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {description.length} / 500
            </span>
          </div>
        </div>

        {/* Optional Receipt Image */}
        <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
          {mode === "edit" && expense?.receipt_url ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-primary shrink-0" />
                Receipt evidence attached
              </span>
              <span className="text-[11px] text-muted-foreground">
                Preserved for financial audit
              </span>
            </div>
          ) : (
            <ImageUploadField
              category="expense_receipt"
              label="Receipt Image (Optional)"
              helperText="JPEG, PNG, or WebP (max 1600px WebP). Preserved once attached."
              gymId={gymId}
              entityId={mode === "edit" && expense ? expense.id : createdExpenseId}
              allowRemove={false}
              captureMode="environment"
              onStagedFileChange={setStagedReceiptFile}
              onCommitted={() => {
                setReceiptUploadError(null);
                setStagedReceiptFile(null);
                onSuccess?.();
                startTransition(() => router.refresh());
              }}
            />
          )}

          {receiptUploadError && createdExpenseId && stagedReceiptFile && (
            <div
              role="alert"
              className="rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-foreground space-y-2"
            >
              <p>
                Expense recorded, but receipt upload failed:{" "}
                <span className="font-semibold">{receiptUploadError}</span>
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={retryingReceipt}
                  onClick={async () => {
                    setRetryingReceipt(true);
                    const retryRes = await uploadStorageImage({
                      file: stagedReceiptFile,
                      category: "expense_receipt",
                      gymId,
                      entityId: createdExpenseId,
                    });
                    setRetryingReceipt(false);
                    if (retryRes.success) {
                      setReceiptUploadError(null);
                      setStagedReceiptFile(null);
                      onClose();
                      onSuccess?.();
                      startTransition(() => router.refresh());
                    } else {
                      setReceiptUploadError(
                        retryRes.error || "Receipt upload failed again."
                      );
                    }
                  }}
                  className="px-3 py-1 rounded-md bg-primary text-primary-foreground font-semibold text-xs hover:bg-primary/90 disabled:opacity-50"
                >
                  {retryingReceipt ? "Retrying..." : "Retry Receipt Upload"}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1 rounded-md border border-border bg-card text-foreground font-medium text-xs"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </form>
    </ResponsiveMemberDialog>
  );
}

export function ExpenseFormDialog(props: ExpenseFormDialogProps) {
  if (!props.isOpen) return null;
  const instanceKey = `${props.mode}-${props.expense?.id || "new"}-${
    props.selectedBranchId || "all"
  }`;
  return <ExpenseFormDialogInner key={instanceKey} {...props} />;
}

// ============================================================================
// 1. RECORD EXPENSE MODAL (05-B Backward-Compatible Wrapper)
// ============================================================================
interface RecordExpenseModalProps {
  gymId: string;
  branches: { id: string; name: string }[];
  selectedBranchId?: string | null;
  isOpen?: boolean;
  onClose?: () => void;
  trigger?: React.ReactNode;
  onSuccess?: () => void;
}

export function RecordExpenseModal({
  gymId,
  branches,
  selectedBranchId,
  isOpen: controlledIsOpen,
  onClose: controlledOnClose,
  trigger,
  onSuccess,
}: RecordExpenseModalProps) {
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  const isOpen =
    controlledIsOpen !== undefined ? controlledIsOpen : internalIsOpen;

  function closeModal() {
    if (controlledOnClose) {
      controlledOnClose();
    } else {
      setInternalIsOpen(false);
    }
  }

  return (
    <>
      {trigger ? (
        <div onClick={() => setInternalIsOpen(true)}>{trigger}</div>
      ) : controlledIsOpen === undefined ? (
        <button
          type="button"
          onClick={() => setInternalIsOpen(true)}
          className="h-10 sm:h-11 flex items-center justify-center gap-2 px-4 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-all active:scale-[0.98] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Record Expense</span>
        </button>
      ) : null}

      <ExpenseFormDialog
        gymId={gymId}
        mode="create"
        branches={branches}
        selectedBranchId={selectedBranchId}
        isOpen={isOpen}
        onClose={closeModal}
        onSuccess={onSuccess}
      />
    </>
  );
}

// ============================================================================
// 2. EDIT EXPENSE MODAL (05-C Backward-Compatible Wrapper)
// ============================================================================
interface EditExpenseModalProps {
  gymId: string;
  expense: ExpenseItem | null;
  branches: { id: string; name: string }[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function EditExpenseModal({
  gymId,
  expense,
  branches,
  isOpen,
  onClose,
  onSuccess,
}: EditExpenseModalProps) {
  if (!isOpen || !expense) return null;
  return (
    <ExpenseFormDialog
      gymId={gymId}
      mode="edit"
      branches={branches}
      expense={expense}
      isOpen={isOpen}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  );
}

// ============================================================================
// 3. VIEW EXPENSE VOUCHER MODAL (05-E)
// ============================================================================
interface ViewExpenseModalProps {
  expense: ExpenseItem | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit?: (expense: ExpenseItem) => void;
}

export function ViewExpenseModal({
  expense,
  isOpen,
  onClose,
  onEdit,
}: ViewExpenseModalProps) {
  const [openingReceipt, setOpeningReceipt] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  if (!isOpen || !expense) return null;

  async function handleViewReceipt() {
    if (!expense?.receipt_url || openingReceipt) return;
    if (expense.receipt_url.startsWith("https://")) {
      window.open(expense.receipt_url, "_blank", "noopener,noreferrer");
      return;
    }
    const gymId = expense.receipt_url.split("/")[0] || null;
    if (!gymId) {
      setReceiptError("Workspace context missing.");
      return;
    }
    setOpeningReceipt(true);
    setReceiptError(null);
    const signedUrl = await fetchPrivateSignedUrl({
      category: "expense_receipt",
      gymId,
      entityId: expense.id,
      path: expense.receipt_url,
    });
    setOpeningReceipt(false);
    if (!signedUrl) {
      setReceiptError("Unable to load receipt. You may not have access.");
      return;
    }
    window.open(signedUrl, "_blank", "noopener,noreferrer");
  }

  const voucherId = formatVoucherId(expense.id);
  const branchName =
    expense.branch_name || expense.branches?.name || "Main Branch";

  return (
    <ResponsiveMemberDialog
      isOpen={isOpen}
      onRequestClose={onClose}
      title="Expense Voucher"
      subtitle={voucherId}
      icon={<Receipt className="w-5 h-5" />}
      maxWidthClass="md:max-w-[480px]"
      footer={
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-4 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold text-foreground transition-colors cursor-pointer"
          >
            Close
          </button>
          {onEdit && (
            <button
              type="button"
              onClick={() => {
                const target = expense;
                onClose();
                onEdit(target);
              }}
              className="h-11 w-full sm:w-auto px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold shadow-xs inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
            >
              <Edit2 className="w-4 h-4" />
              <span>Edit Voucher</span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {/* Prominent Amount Hero Card */}
        <div className="rounded-2xl bg-primary/8 border border-primary/20 p-5 text-center space-y-2">
          <div className="text-3xl font-black tracking-tight text-foreground tabular-nums">
            ₹
            {Number(expense.amount).toLocaleString("en-IN", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div>
            <span
              className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${getCategoryBadgeClass(
                expense.category
              )}`}
            >
              {getCategoryLabel(expense.category)}
            </span>
          </div>
        </div>

        {/* Structured Detail Rows */}
        <div className="rounded-2xl border border-border bg-card divide-y divide-border text-xs sm:text-sm">
          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-muted-foreground font-medium">
              <Hash className="w-4 h-4 shrink-0" />
              Voucher ID
            </span>
            <span className="font-mono font-bold text-foreground">
              {voucherId}
            </span>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-muted-foreground font-medium">
              <Tag className="w-4 h-4 shrink-0" />
              Category
            </span>
            <span className="font-semibold text-foreground">
              {getCategoryLabel(expense.category)}
            </span>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-muted-foreground font-medium">
              <Calendar className="w-4 h-4 shrink-0" />
              Expense Date
            </span>
            <span className="font-semibold text-foreground">
              {formatDate(expense.expense_date)}
            </span>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-muted-foreground font-medium">
              <CreditCard className="w-4 h-4 shrink-0" />
              Payment Method
            </span>
            <span className="font-semibold text-foreground">
              {getPaymentMethodLabel(expense.payment_method)}
            </span>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-muted-foreground font-medium">
              <Building2 className="w-4 h-4 shrink-0" />
              Branch
            </span>
            <span className="font-semibold text-foreground text-right truncate">
              {branchName}
            </span>
          </div>

          {expense.created_by_name && (
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-muted-foreground font-medium">
                <User className="w-4 h-4 shrink-0" />
                Recorded By
              </span>
              <span className="font-semibold text-foreground text-right truncate">
                {expense.created_by_name}
              </span>
            </div>
          )}

          {expense.receipt_url && (
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-muted-foreground font-medium">
                <Receipt className="w-4 h-4 shrink-0" />
                Receipt
              </span>
              {expense.receipt_url.startsWith("https://") ? (
                <a
                  href={expense.receipt_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                >
                  <span>View Receipt</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              ) : (
                <div className="text-right">
                  <button
                    type="button"
                    disabled={openingReceipt}
                    onClick={() => void handleViewReceipt()}
                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    <span>{openingReceipt ? "Loading..." : "View Receipt"}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </button>
                  {receiptError && (
                    <p className="text-[11px] text-destructive mt-0.5">{receiptError}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Description / Notes */}
        <div className="p-4 rounded-2xl border border-border bg-muted/30 space-y-1.5">
          <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Description / Notes</span>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed break-words">
            {expense.description || "No description provided."}
          </p>
        </div>
      </div>
    </ResponsiveMemberDialog>
  );
}

// ============================================================================
// 4. DELETE EXPENSE CONFIRMATION MODAL (05-D)
// ============================================================================
interface DeleteExpenseModalProps {
  gymId: string;
  expense: ExpenseItem | null;
  isOpen: boolean;
  canDelete: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function DeleteExpenseModal({
  gymId,
  expense,
  isOpen,
  canDelete,
  onClose,
  onSuccess,
}: DeleteExpenseModalProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, loading, onClose]);

  if (!isOpen || !expense || typeof document === "undefined") return null;

  const voucherId = formatVoucherId(expense.id);
  const branchName =
    expense.branch_name || expense.branches?.name || "Main Branch";

  async function handleDelete() {
    if (!expense || submittingRef.current || loading || !canDelete) return;

    submittingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const res = await deleteExpenseAction({
        gymId,
        expenseId: expense.id,
        branchId: expense.branch_id,
      });

      if (!res.success) {
        setError(res.error || "Failed to delete expense record.");
        return;
      }

      onClose();
      onSuccess?.();
      startTransition(() => router.refresh());
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to delete expense."
      );
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="delete-expense-title"
      aria-describedby="delete-expense-warning"
      className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-[440px] bg-card text-card-foreground rounded-t-3xl sm:rounded-3xl border border-border shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-destructive/12 text-destructive border border-destructive/20 flex items-center justify-center shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="delete-expense-title"
                className="text-base font-bold text-foreground truncate"
              >
                Delete Expense
              </h3>
              <p className="text-xs text-muted-foreground font-mono truncate">
                Voucher {voucherId}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close delete confirmation"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Destructive Warning */}
          <div
            id="delete-expense-warning"
            className="space-y-2"
          >
            <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {canDelete
                  ? "Are you sure you want to delete this expense?"
                  : "Permission required to delete expenses"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {canDelete
                ? "This expense record will be permanently removed from your workspace and will update your expense totals. This action cannot be undone."
                : "Only Gym Owners, Partners, and Managers have permission to delete recorded expense vouchers."}
            </p>
          </div>

          {/* Expense Summary Rows */}
          <div className="rounded-2xl border border-border bg-muted/30 divide-y divide-border text-xs">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 shrink-0" />
                Category
              </span>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-bold text-[11px] border ${getCategoryBadgeClass(
                  expense.category
                )}`}
              >
                {getCategoryLabel(expense.category)}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 shrink-0" />
                Amount
              </span>
              <span className="font-black text-foreground tabular-nums">
                ₹
                {Number(expense.amount).toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 shrink-0" />
                Payment Method
              </span>
              <span className="font-semibold text-foreground">
                {getPaymentMethodLabel(expense.payment_method)}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                Expense Date
              </span>
              <span className="font-semibold text-foreground">
                {formatDate(expense.expense_date)}
              </span>
            </div>

            {(expense.branch_name || expense.branches?.name) && (
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-muted-foreground font-medium flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  Branch
                </span>
                <span className="font-semibold text-foreground truncate">
                  {branchName}
                </span>
              </div>
            )}

            {expense.description && (
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-muted-foreground font-medium flex items-center gap-1.5 shrink-0">
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  Description
                </span>
                <span className="font-semibold text-foreground text-right truncate">
                  {expense.description}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Safe-Area Footer (Cancel focused by default) */}
        <div className="px-5 py-3.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] border-t border-border bg-card flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            autoFocus
            disabled={loading}
            onClick={onClose}
            className="sm:flex-1 h-11 px-4 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          {canDelete && (
            <button
              type="button"
              disabled={loading}
              onClick={handleDelete}
              className="sm:flex-1 h-11 px-4 rounded-xl bg-destructive hover:bg-destructive/90 text-white text-sm font-bold shadow-xs inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
              <span>Confirm Delete</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
