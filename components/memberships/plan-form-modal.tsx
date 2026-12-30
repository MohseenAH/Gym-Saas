"use client";

import { useState, useRef, startTransition } from "react";
import { useRouter } from "next/navigation";
import { Layers, Loader2, ShieldCheck } from "lucide-react";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import {
  CurrencyInput,
  FormField,
  NativeSelect,
  TextArea,
  TextInput,
} from "@/components/ui/form-field";
import { ToggleSwitch } from "@/components/ui/choice-group";
import { createPlanAction, updatePlanAction } from "@/lib/actions/plans";
import { createPlanSchema, updatePlanSchema } from "@/lib/validations/plans";

export interface EditablePlan {
  id: string;
  branchId: string;
  branchName?: string;
  name: string;
  description?: string | null;
  durationDays: number;
  price: number;
  isActive: boolean;
  usageCount?: number;
}

export interface CreatePlanResult {
  id: string;
  name: string;
  price: number;
  durationDays: number;
  branchId: string;
  isActive?: boolean;
}

export interface UpdatePlanResult {
  planId: string;
  versioned?: boolean;
  name: string;
  price: number;
  durationDays: number;
  isActive: boolean;
}

const PRESET_DURATIONS = [
  { label: "15 days", days: 15 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
  { label: "180 days", days: 180 },
  { label: "365 days", days: 365 },
] as const;

export const PLAN_MAX_PRICE = 10000000;
export const PLAN_MIN_DURATION_DAYS = 1;
export const PLAN_MAX_DURATION_DAYS = 3650;

export type DurationChoice = "15" | "30" | "90" | "180" | "365" | "custom";

export function resolveInitialDurationChoice(days: number): DurationChoice {
  const match = PRESET_DURATIONS.find((p) => p.days === days);
  return match ? (String(match.days) as DurationChoice) : "custom";
}

export function resolveEffectiveDurationDays(
  choice: DurationChoice,
  customDaysInput: string
): number {
  return choice === "custom" ? parseInt(customDaysInput, 10) : Number(choice);
}

export function shouldShowPlanBranchSelector({
  mode,
  branches,
  editPlanBranchId,
}: {
  mode: "create" | "edit";
  branches: ReadonlyArray<{ id: string; name: string }>;
  editPlanBranchId?: string | null;
}): boolean {
  if (branches.length > 1) return true;
  if (mode === "edit") {
    if (!editPlanBranchId) return true;
    if (branches.length === 1 && editPlanBranchId !== branches[0].id) return true;
  }
  return false;
}

export function computePlanFormDirty(params: {
  mode: "create" | "edit";
  initial: {
    name: string;
    branchId: string;
    durationDays: number;
    price: string;
    description: string;
    isActive: boolean;
  };
  current: {
    name: string;
    branchId: string;
    effectiveDays: number;
    price: string;
    description: string;
    isActive: boolean;
  };
}): boolean {
  const { initial, current } = params;
  const priceChanged =
    current.price.trim() !== initial.price.trim() &&
    !(
      current.price.trim() !== "" &&
      initial.price.trim() !== "" &&
      Number.isFinite(Number(current.price)) &&
      Number.isFinite(Number(initial.price)) &&
      Number(current.price) === Number(initial.price)
    );
  const daysChanged =
    !Number.isFinite(current.effectiveDays) ||
    current.effectiveDays !== initial.durationDays;

  return (
    current.name !== initial.name ||
    current.branchId !== initial.branchId ||
    daysChanged ||
    priceChanged ||
    current.description !== initial.description ||
    current.isActive !== initial.isActive
  );
}

interface PlanFormModalBaseProps {
  gymId: string;
  branches: { id: string; name: string }[];
  isOpen: boolean;
  onClose: () => void;
}

type PlanFormModalProps =
  | (PlanFormModalBaseProps & {
      mode: "create";
      defaultBranchId?: string;
      onSuccess?: (plan: CreatePlanResult) => void;
    })
  | (PlanFormModalBaseProps & {
      mode: "edit";
      plan: EditablePlan;
      onSuccess?: (result: UpdatePlanResult) => void;
    });

function PlanFormBody(props: PlanFormModalProps) {
  const { gymId, branches, onClose, mode } = props;
  const editPlan = mode === "edit" ? props.plan : null;

  const router = useRouter();
  const initialName = editPlan ? editPlan.name : "";
  const initialBranchId = editPlan
    ? editPlan.branchId
    : (mode === "create" ? props.defaultBranchId : undefined) || branches[0]?.id || "";
  const initialDays = editPlan ? editPlan.durationDays : 30;
  const initialChoice = resolveInitialDurationChoice(initialDays);
  const initialPrice = editPlan ? String(editPlan.price) : "";
  const initialDescription = editPlan?.description || "";
  const initialIsActive = editPlan ? editPlan.isActive : true;

  const [name, setName] = useState(initialName);
  const [branchId, setBranchId] = useState(initialBranchId);
  const [durationChoice, setDurationChoice] = useState<DurationChoice>(initialChoice);
  const [customDaysInput, setCustomDaysInput] = useState<string>(
    initialChoice === "custom" ? String(initialDays) : ""
  );
  const [price, setPrice] = useState(initialPrice);
  const [description, setDescription] = useState(initialDescription);
  const [isActive, setIsActive] = useState(initialIsActive);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  const durationInputRef = useRef<HTMLInputElement>(null);

  const effectiveDays = resolveEffectiveDurationDays(durationChoice, customDaysInput);
  const showBranchSelector = shouldShowPlanBranchSelector({
    mode,
    branches,
    editPlanBranchId: editPlan?.branchId,
  });

  const hasUsage = Boolean(editPlan && (editPlan.usageCount || 0) > 0);
  const parsedPrice = parseFloat(price);
  const termsModified = Boolean(
    editPlan &&
      ((!isNaN(parsedPrice) && parsedPrice !== editPlan.price) ||
        (Number.isFinite(effectiveDays) && effectiveDays !== editPlan.durationDays))
  );

  const isDirty = computePlanFormDirty({
    mode,
    initial: {
      name: initialName,
      branchId: initialBranchId,
      durationDays: initialDays,
      price: initialPrice,
      description: initialDescription,
      isActive: initialIsActive,
    },
    current: {
      name,
      branchId,
      effectiveDays,
      price,
      description,
      isActive,
    },
  });

  const summaryPriceText =
    price.trim() !== "" && Number.isFinite(parsedPrice) && parsedPrice >= 0
      ? `₹${parsedPrice.toLocaleString("en-IN")}`
      : "₹0";
  const summaryDaysText =
    Number.isFinite(effectiveDays) && effectiveDays >= 1
      ? `${effectiveDays} ${effectiveDays === 1 ? "day" : "days"}`
      : "— days";

  function handleRequestClose() {
    if (loading) return;
    if (isDirty && !showUnsavedConfirm) {
      setShowUnsavedConfirm(true);
      return;
    }
    setShowUnsavedConfirm(false);
    onClose();
  }

  function handleDurationChange(nextValue: string) {
    const nextChoice = nextValue as DurationChoice;
    setDurationChoice(nextChoice);
    if (nextChoice === "custom") {
      if (!customDaysInput) {
        setCustomDaysInput(String(durationChoice === "custom" ? initialDays : 45));
      }
      setTimeout(() => {
        durationInputRef.current?.focus();
        durationInputRef.current?.select();
      }, 40);
    }
    if (error) setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);

    if (!name.trim()) {
      setError("Please enter a plan name");
      return;
    }
    const resolvedBranchId = mode === "edit" ? branchId || editPlan!.branchId : branchId;
    if (!resolvedBranchId) {
      setError("Please select a gym branch");
      return;
    }
    const numPrice = parseFloat(price);
    if (isNaN(numPrice) || numPrice < 0) {
      setError("Please enter a valid price (₹0 or greater)");
      return;
    }
    if (numPrice > PLAN_MAX_PRICE) {
      setError("Price cannot exceed ₹1,00,00,000");
      return;
    }
    if (
      isNaN(effectiveDays) ||
      effectiveDays < PLAN_MIN_DURATION_DAYS ||
      effectiveDays > PLAN_MAX_DURATION_DAYS
    ) {
      setError("Duration must be between 1 and 3,650 days (up to 10 years)");
      return;
    }

    if (mode === "create") {
      const parsed = createPlanSchema.safeParse({
        gymId,
        branchId: resolvedBranchId,
        name: name.trim(),
        description: description.trim() || null,
        durationDays: effectiveDays,
        price: numPrice,
        isActive: Boolean(isActive),
      });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message || "Invalid plan details");
        return;
      }

      setLoading(true);
      try {
        const res = await createPlanAction(parsed.data);
        if (!res || !res.success) {
          setError(res?.error || "Failed to create membership plan");
          setLoading(false);
          return;
        }
        setLoading(false);
        setShowUnsavedConfirm(false);
        onClose();
        try {
          props.onSuccess?.({
            id: res.planId!,
            name: parsed.data.name,
            price: parsed.data.price,
            durationDays: parsed.data.durationDays,
            branchId: parsed.data.branchId,
            isActive: parsed.data.isActive,
          });
        } catch {
          console.warn("Post-save UI update warning");
        }
        setTimeout(() => {
          startTransition(() => router.refresh());
        }, 200);
      } catch {
        setError("Failed to create membership plan");
        setLoading(false);
      }
      return;
    }

    // Edit mode — preserve original plan branch scope whenever branch selector is hidden
    const parsed = updatePlanSchema.safeParse({
      gymId,
      planId: editPlan!.id,
      branchId: resolvedBranchId,
      name: name.trim(),
      description: description.trim() || null,
      durationDays: effectiveDays,
      price: numPrice,
      isActive: Boolean(isActive),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Invalid plan details");
      return;
    }

    setLoading(true);
    try {
      const res = await updatePlanAction(parsed.data);
      if (!res || !res.success) {
        setError(res?.error || "Failed to update membership plan");
        setLoading(false);
        return;
      }
      setLoading(false);
      setShowUnsavedConfirm(false);
      onClose();
      try {
        props.onSuccess?.({
          planId: res.planId!,
          versioned: res.versioned,
          name: parsed.data.name,
          price: parsed.data.price,
          durationDays: parsed.data.durationDays,
          isActive: Boolean(parsed.data.isActive),
        });
      } catch {
        console.warn("Post-update UI update warning");
      }
      setTimeout(() => {
        startTransition(() => router.refresh());
      }, 200);
    } catch {
      setError("Failed to update membership plan");
      setLoading(false);
    }
  }

  const formId = mode === "create" ? "create-plan-form" : "edit-plan-form";

  const durationField = (
    <FormField label="Plan duration" htmlFor={`${formId}-duration`} required>
      <NativeSelect
        id={`${formId}-duration`}
        value={durationChoice}
        onChange={(e) => handleDurationChange(e.target.value)}
        aria-label="Plan duration"
      >
        {PRESET_DURATIONS.map((opt) => (
          <option
            key={opt.days}
            value={String(opt.days)}
            className="bg-popover text-popover-foreground"
          >
            {opt.label}
          </option>
        ))}
        <option value="custom" className="bg-popover text-popover-foreground">
          Custom duration…
        </option>
      </NativeSelect>
    </FormField>
  );

  return (
    <ResponsiveDialog
      isOpen={props.isOpen}
      onRequestClose={handleRequestClose}
      preventClose={loading}
      title={mode === "create" ? "Create plan" : "Edit plan"}
      subtitle=""
      icon={<Layers className="w-4 h-4" aria-hidden="true" />}
      maxWidthClass="md:max-w-[500px]"
      showUnsavedConfirm={showUnsavedConfirm}
      onConfirmDiscard={() => {
        setShowUnsavedConfirm(false);
        onClose();
      }}
      onCancelDiscard={() => setShowUnsavedConfirm(false)}
      footer={
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs sm:text-sm font-medium text-muted-foreground tabular-nums">
            <span className="font-semibold text-foreground">{summaryPriceText}</span>
            {" · "}
            <span>{summaryDaysText}</span>
          </div>
          <div className="flex items-center gap-2 sm:justify-end">
            <button
              type="button"
              onClick={handleRequestClose}
              disabled={loading}
              className="flex-1 sm:flex-none min-h-[44px] md:min-h-0 md:h-10 px-4 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              disabled={loading}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 md:h-10 px-5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{mode === "create" ? "Create plan" : "Save changes"}</span>
            </button>
          </div>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} noValidate className="space-y-3.5">
        {error && (
          <div
            role="alert"
            className="p-3 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[10px] text-xs font-medium"
          >
            {error}
          </div>
        )}

        {hasUsage && termsModified && (
          <div
            role="status"
            className="p-3 bg-warning-bg border border-warning-border text-warning-foreground rounded-[10px] text-xs flex items-start gap-2.5"
          >
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed break-words min-w-0">
              <strong>Historical terms protected:</strong> Because {editPlan?.usageCount} member
              contract(s) reference this plan, modifying price or duration will preserve existing
              contracts at their original terms while creating a new active version for new
              subscribers.
            </p>
          </div>
        )}

        {/* 1. Plan name */}
        <FormField label="Plan name" htmlFor={`${formId}-name`} required>
          <TextInput
            id={`${formId}-name`}
            type="text"
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            placeholder="e.g., Monthly Membership, Annual Gold"
          />
        </FormField>

        {/* 2. Plan price + Target branch (or Plan duration when single-branch) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <FormField label="Plan price (₹)" htmlFor={`${formId}-price`} required>
            <CurrencyInput
              id={`${formId}-price`}
              min={0}
              max={PLAN_MAX_PRICE}
              minAmount={0}
              maxAmount={PLAN_MAX_PRICE}
              stepAmount={100}
              required
              value={price}
              onValueChange={(nextValue) => {
                setPrice(nextValue);
                if (error) setError(null);
              }}
              placeholder="1500"
            />
          </FormField>

          {showBranchSelector ? (
            <FormField label="Target branch" htmlFor={`${formId}-branch`} required>
              <NativeSelect
                id={`${formId}-branch`}
                value={branchId}
                onChange={(e) => {
                  setBranchId(e.target.value);
                  if (error) setError(null);
                }}
                required
                aria-label="Target branch"
              >
                {branches.map((b) => (
                  <option
                    key={b.id}
                    value={b.id}
                    className="bg-popover text-popover-foreground"
                  >
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : (
            durationField
          )}
        </div>

        {/* 3. Plan duration (when branch selector is visible) */}
        {showBranchSelector && durationField}

        {/* Custom duration integer input (only revealed when Custom duration… is selected) */}
        {durationChoice === "custom" && (
          <FormField
            label="Custom duration (days)"
            htmlFor={`${formId}-custom-days`}
            required
          >
            <TextInput
              ref={durationInputRef}
              id={`${formId}-custom-days`}
              type="number"
              inputMode="numeric"
              min={PLAN_MIN_DURATION_DAYS}
              max={PLAN_MAX_DURATION_DAYS}
              required
              aria-label="Custom duration in days"
              value={customDaysInput}
              onChange={(e) => {
                setCustomDaysInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g., 45"
              className="tabular-nums"
            />
          </FormField>
        )}

        {/* 4. Description (optional) */}
        <FormField label="Description" htmlFor={`${formId}-description`} optional>
          <TextArea
            id={`${formId}-description`}
            rows={2}
            maxLength={500}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Includes gym access, basic facilities, and support."
            className="resize-y min-h-[68px]"
          />
        </FormField>

        {/* 5. Plan active toggle */}
        <div className="pt-2 border-t border-divider flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">Plan active</div>
            <div className="text-xs text-muted-foreground">
              {isActive
                ? "Available for member enrollment"
                : "Hidden from new assignments"}
            </div>
          </div>
          <ToggleSwitch
            id={`${formId}-active`}
            checked={isActive}
            onChange={setIsActive}
          />
        </div>
      </form>
    </ResponsiveDialog>
  );
}

export function PlanFormModal(props: PlanFormModalProps) {
  if (!props.isOpen) return null;
  const key = props.mode === "edit" ? `edit-${props.plan.id}` : "create-plan";
  return <PlanFormBody key={key} {...props} />;
}
