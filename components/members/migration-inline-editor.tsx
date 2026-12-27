"use client";

import { useState, type KeyboardEvent } from "react";
import { Check, CheckCircle2, Trash2, AlertCircle, X } from "lucide-react";
import { normalizeIndianPhone } from "@/lib/utils";
import type { MigrationFieldKey } from "@/lib/migration/spreadsheet";
import type { ActiveBranchPlanRef } from "@/lib/migration/plan-intent";
import { autoBalanceRowFees } from "@/lib/migration/row-validator";
import { FormField, TextInput } from "@/components/ui/form-field";
import { SelectField } from "@/components/ui/select-field";
import { DatePicker } from "@/components/ui/date-picker";
import { MoneyInput } from "@/components/ui/money-input";

export interface MigrationInlineEditorProps {
  rowNumber: number;
  initialRaw: Record<MigrationFieldKey, string>;
  activePlans: readonly ActiveBranchPlanRef[];
  onSave: (nextRaw: Record<MigrationFieldKey, string>, phoneChanged: boolean) => void;
  onCancel: () => void;
  onExclude: () => void;
}

const PAYMENT_STATUS_OPTIONS = [
  { value: "", label: "Not specified" },
  { value: "Paid", label: "Paid" },
  { value: "Partial", label: "Partial" },
  { value: "Unpaid", label: "Unpaid" },
];

export function MigrationInlineEditor({
  rowNumber,
  initialRaw,
  activePlans,
  onSave,
  onCancel,
  onExclude,
}: MigrationInlineEditorProps) {
  const [draft, setDraft] = useState<Record<MigrationFieldKey, string>>(() => ({
    ...initialRaw,
  }));

  const phoneCheck = normalizeIndianPhone(draft.phone);
  const originalPhone = normalizeIndianPhone(initialRaw.phone);
  const phoneChanged =
    (phoneCheck.isValid ? phoneCheck.phone : draft.phone.trim()) !==
    (originalPhone.isValid ? originalPhone.phone : initialRaw.phone.trim());

  const setField = (key: MigrationFieldKey, val: string) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
  };

  const handleSave = () => {
    onSave(draft, phoneChanged);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" && !e.shiftKey && (e.target as HTMLElement).tagName === "INPUT") {
      e.preventDefault();
      handleSave();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div
      onKeyDown={handleKeyDown}
      className="rounded-xl border border-primary/40 bg-card-elevated p-3 space-y-3"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-divider">
        <span className="text-xs font-bold text-foreground">
          Editing Row {rowNumber}
        </span>
        <div className="flex items-center gap-1.5">
          {draft.phone.trim() && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                phoneCheck.isValid
                  ? "bg-success-bg text-success-foreground border-success-border"
                  : "bg-destructive-bg text-destructive-foreground border-destructive-border"
              }`}
            >
              {phoneCheck.isValid ? (
                <>
                  <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Valid 10-digit</span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Fix phone</span>
                </>
              )}
            </span>
          )}
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel row edit"
            className="h-7 w-7 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        <FormField label="Full Name" required>
          <TextInput
            value={draft.full_name}
            onChange={(e) => setField("full_name", e.target.value)}
            placeholder="Member full name"
            className="h-10 md:h-9 text-xs"
          />
        </FormField>

        <FormField label="Phone" required>
          <TextInput
            value={draft.phone}
            onChange={(e) => setField("phone", e.target.value)}
            placeholder="10-digit mobile"
            hasError={Boolean(draft.phone.trim()) && !phoneCheck.isValid}
            className="h-10 md:h-9 text-xs font-mono"
          />
        </FormField>

        <FormField label="Membership Plan">
          <SelectField
            value={draft.plan_name}
            onChange={(val) => setField("plan_name", val)}
            placeholder="Leave unassigned"
            className="h-10 md:h-9 text-xs"
            options={[
              { value: "", label: "Leave unassigned" },
              ...activePlans.map((p) => ({
                value: p.name,
                label: `${p.name} (₹${p.price.toLocaleString("en-IN")})`,
              })),
            ]}
            ariaLabel="Membership Plan"
          />
        </FormField>

        <FormField label="Start Date">
          <DatePicker
            value={draft.start_date}
            onChange={(iso) => setField("start_date", iso)}
            clearable
            className="h-10 md:h-9 text-xs"
            ariaLabel="Start Date"
          />
        </FormField>

        <FormField label="Expiry Date">
          <DatePicker
            value={draft.expiry_date}
            onChange={(iso) => setField("expiry_date", iso)}
            clearable
            className="h-10 md:h-9 text-xs"
            ariaLabel="Expiry Date"
          />
        </FormField>

        <FormField label="Payment Status">
          <SelectField
            value={draft.payment_status}
            onChange={(val) => setField("payment_status", val)}
            className="h-10 md:h-9 text-xs"
            options={PAYMENT_STATUS_OPTIONS}
            ariaLabel="Payment Status"
          />
        </FormField>

        <FormField label="Agreed Fee (₹)">
          <MoneyInput
            value={draft.agreed_fee}
            onChange={(val) => setField("agreed_fee", val)}
            stepAmount={100}
            className="h-10 md:h-9 text-xs"
            placeholder="0"
          />
        </FormField>

        <FormField label="Previously Paid (₹)">
          <MoneyInput
            value={draft.opening_paid_amount}
            onChange={(val) => setField("opening_paid_amount", val)}
            stepAmount={100}
            className="h-10 md:h-9 text-xs"
            placeholder="0"
          />
        </FormField>

        <FormField label="Pending Dues (₹)">
          <MoneyInput
            value={draft.opening_due_amount}
            onChange={(val) => setField("opening_due_amount", val)}
            stepAmount={100}
            className="h-10 md:h-9 text-xs"
            placeholder="0"
          />
        </FormField>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-divider">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDraft((prev) => autoBalanceRowFees(prev))}
            className="h-9 md:h-8 px-2.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
          >
            Auto-balance fees
          </button>
          <button
            type="button"
            onClick={onExclude}
            className="h-9 md:h-8 px-2.5 rounded-lg border border-destructive-border bg-destructive-bg text-destructive-foreground text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Exclude Row</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 ml-auto">
          <button
            type="button"
            onClick={onCancel}
            className="h-9 md:h-8 px-3 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="h-9 md:h-8 px-3.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Save Row</span>
          </button>
        </div>
      </div>
    </div>
  );
}
