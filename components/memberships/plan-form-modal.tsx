"use client";

import { useState, useRef, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Layers,
  Edit2,
  Loader2,
  IndianRupee,
  Calendar,
  Building2,
  ShieldCheck,
  CheckCircle2,
  PlusCircle,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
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
  const [name, setName] = useState(editPlan ? editPlan.name : "");
  const [branchId, setBranchId] = useState(
    editPlan
      ? editPlan.branchId
      : (mode === "create" ? props.defaultBranchId : undefined) || branches[0]?.id || ""
  );
  const initialDays = editPlan ? editPlan.durationDays : 30;
  const isPreset = PRESET_DURATIONS.some((p) => p.days === initialDays);
  const [isCustomDuration, setIsCustomDuration] = useState(!isPreset);
  const [durationDays, setDurationDays] = useState<number>(initialDays);
  const [customDaysInput, setCustomDaysInput] = useState<string>(
    !isPreset ? String(initialDays) : ""
  );
  const [price, setPrice] = useState(editPlan ? String(editPlan.price) : "");
  const [description, setDescription] = useState(editPlan?.description || "");
  const [isActive, setIsActive] = useState(editPlan ? editPlan.isActive : true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const durationInputRef = useRef<HTMLInputElement>(null);

  const hasUsage = Boolean(editPlan && (editPlan.usageCount || 0) > 0);
  const parsedPrice = parseFloat(price);
  const termsModified = Boolean(
    editPlan &&
      ((!isNaN(parsedPrice) && parsedPrice !== editPlan.price) ||
        durationDays !== editPlan.durationDays)
  );

  function handleSelectPreset(days: number) {
    setIsCustomDuration(false);
    setDurationDays(days);
    setError(null);
  }

  function handleEnableCustom() {
    setIsCustomDuration(true);
    if (!customDaysInput) {
      setCustomDaysInput(String(durationDays || 45));
    }
    setTimeout(() => {
      durationInputRef.current?.focus();
      durationInputRef.current?.select();
    }, 40);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);

    const effectiveDays = isCustomDuration
      ? parseInt(customDaysInput, 10)
      : durationDays;

    if (!name.trim()) {
      setError("Please enter a plan name");
      return;
    }
    if (!branchId) {
      setError("Please select a gym branch");
      return;
    }
    const numPrice = parseFloat(price);
    if (isNaN(numPrice) || numPrice < 0) {
      setError("Please enter a valid price (₹0 or greater)");
      return;
    }
    if (isNaN(effectiveDays) || effectiveDays < 1 || effectiveDays > 3650) {
      setError("Duration must be between 1 and 3,650 days (up to 10 years)");
      return;
    }

    if (mode === "create") {
      const parsed = createPlanSchema.safeParse({
        gymId,
        branchId,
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

    // Edit mode
    const parsed = updatePlanSchema.safeParse({
      gymId,
      planId: editPlan!.id,
      branchId: branchId || editPlan!.branchId,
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

  return (
    <ResponsiveMemberDialog
      isOpen={props.isOpen}
      onRequestClose={() => {
        if (!loading) onClose();
      }}
      title={mode === "create" ? "Create Membership Plan" : "Edit Membership Plan"}
      subtitle={
        mode === "create"
          ? "Create a new package for your gym."
          : "Modify an existing membership package."
      }
      icon={mode === "create" ? <Layers className="w-5 h-5" /> : <Edit2 className="w-5 h-5" />}
      maxWidthClass="md:max-w-[720px]"
      footer={
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="min-h-[44px] md:min-h-0 md:h-10 px-4 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            disabled={loading}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 md:h-10 px-5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mode === "create" ? (
              <PlusCircle className="w-4 h-4" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>{mode === "create" ? "Create Plan" : "Save Changes"}</span>
          </button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="p-3 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[10px] text-xs font-medium"
          >
            {error}
          </div>
        )}

        {hasUsage && termsModified && (
          <div className="p-3.5 bg-accent border border-primary/25 text-foreground rounded-[11px] text-xs flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              <strong>Historical terms protected:</strong> Because {editPlan?.usageCount} member
              contract(s) reference this plan, modifying price or duration will preserve existing
              contracts at their original terms while creating a new active version for new
              subscribers.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(250px,0.85fr)] gap-5 items-start">
          {/* Left Column: Plan Configuration Controls */}
          <div className="space-y-4 min-w-0">
            {/* Section 1: Plan Information */}
            <section className="space-y-3.5">
              <div className="flex items-center gap-2 border-b border-divider pb-1.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Plan information
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="md:col-span-2">
                  <label
                    htmlFor={`${formId}-name`}
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Plan name<span className="ml-0.5 text-destructive-foreground">*</span>
                  </label>
                  <input
                    id={`${formId}-name`}
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Monthly Membership, Annual Gold"
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                  />
                </div>

                <div className={mode === "create" || branches.length > 1 ? undefined : "md:col-span-2"}>
                  <label
                    htmlFor={`${formId}-price`}
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Plan price (₹)<span className="ml-0.5 text-destructive-foreground">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <IndianRupee className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                    <input
                      id={`${formId}-price`}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      required
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="e.g. 1500"
                      className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-bold text-foreground tabular-nums placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                    />
                  </div>
                </div>

                {(mode === "create" || branches.length > 1) && (
                  <div>
                    <label
                      htmlFor={`${formId}-branch`}
                      className="block text-sm font-medium text-foreground mb-1.5"
                    >
                      Target branch<span className="ml-0.5 text-destructive-foreground">*</span>
                    </label>
                    <div className="relative flex items-center">
                      <Building2 className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                      <select
                        id={`${formId}-branch`}
                        value={branchId}
                        onChange={(e) => setBranchId(e.target.value)}
                        required
                        className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                      >
                        {branches.map((b) => (
                          <option key={b.id} value={b.id} className="bg-card text-foreground">
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Duration Presets + Custom */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm font-medium text-foreground">
                    Duration<span className="ml-0.5 text-destructive-foreground">*</span>
                  </span>
                  <span className="text-xs font-semibold text-primary tabular-nums">
                    {isCustomDuration ? parseInt(customDaysInput, 10) || 0 : durationDays} days
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PRESET_DURATIONS.map((opt) => {
                    const selected = !isCustomDuration && durationDays === opt.days;
                    return (
                      <button
                        key={opt.days}
                        type="button"
                        onClick={() => handleSelectPreset(opt.days)}
                        className={`min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border text-xs font-semibold flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                          selected
                            ? "bg-accent border-primary text-accent-foreground"
                            : "bg-card-elevated border-border text-muted-foreground hover:text-foreground hover:bg-hover"
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <Calendar className="w-3.5 h-3.5 shrink-0" />
                          <span>{opt.label}</span>
                        </span>
                        {selected && <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-primary" />}
                      </button>
                    );
                  })}
                </div>

                {/* Custom Duration Row */}
                <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleEnableCustom}
                    className="min-h-[44px] md:min-h-0 md:h-9 inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer py-1"
                  >
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center transition-colors ${
                        isCustomDuration
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border-strong bg-transparent"
                      }`}
                    >
                      {isCustomDuration && <span className="w-1.5 h-1.5 rounded-full bg-current" />}
                    </span>
                    <span>Custom duration (days)</span>
                  </button>

                  {isCustomDuration && (
                    <input
                      ref={durationInputRef}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={3650}
                      required
                      aria-label="Custom duration in days"
                      value={customDaysInput}
                      onChange={(e) => {
                        setCustomDaysInput(e.target.value);
                        const parsed = parseInt(e.target.value, 10);
                        if (!isNaN(parsed)) setDurationDays(parsed);
                      }}
                      placeholder="e.g. 45"
                      className="w-28 min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-semibold text-foreground tabular-nums placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                    />
                  )}
                </div>
              </div>
            </section>

            {/* Section 2: Description */}
            <section className="space-y-3.5">
              <div className="flex items-center gap-2 border-b border-divider pb-1.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Details
                </h3>
              </div>

              <div>
                <label
                  htmlFor={`${formId}-description`}
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Description{" "}
                  <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                </label>
                <textarea
                  id={`${formId}-description`}
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Includes gym access, basic facilities, and support."
                  className="w-full px-3 py-2 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors resize-y"
                />
              </div>
            </section>
          </div>

          {/* Right Column: Live Plan Preview & Availability Card */}
          <aside className="space-y-3.5 lg:sticky lg:top-0 lg:border-l lg:border-divider lg:pl-5 min-w-0">
            <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-divider">
                <span className="text-sm font-semibold text-foreground">
                  Plan preview
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                    isActive
                      ? "bg-success-bg text-success-foreground border-success-border"
                      : "bg-muted text-muted-foreground border-border"
                  }`}
                >
                  {isActive ? "Active" : "Archived"}
                </span>
              </div>

              <div className="space-y-1">
                <div className="text-sm font-bold text-foreground [overflow-wrap:anywhere]">
                  {name.trim() || "Untitled Plan"}
                </div>
                {description.trim() && (
                  <p className="text-xs text-muted-foreground line-clamp-3">
                    {description.trim()}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                <span className="text-muted-foreground">Duration</span>
                <span className="font-semibold text-foreground tabular-nums">
                  {isCustomDuration ? parseInt(customDaysInput, 10) || 0 : durationDays} days
                </span>
              </div>

              {branches.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Branch</span>
                  <span className="font-semibold text-foreground text-right truncate max-w-[150px]">
                    {branches.find((b) => b.id === branchId)?.name || "—"}
                  </span>
                </div>
              )}

              {editPlan && typeof editPlan.usageCount === "number" && editPlan.usageCount > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Active Contracts</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {editPlan.usageCount}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                <span className="font-semibold text-foreground">Price</span>
                <span className="text-base font-bold text-foreground tabular-nums">
                  ₹{!isNaN(parsedPrice) && parsedPrice >= 0 ? parsedPrice.toLocaleString("en-IN") : "0"}
                </span>
              </div>
            </div>

            {/* Active / Archived Status Toggle */}
            <div className="flex items-center justify-between gap-3 p-3.5 bg-card-elevated rounded-[11px] border border-border">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground">Plan availability</div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {isActive
                    ? "Active — available for member enrollment"
                    : "Archived — hidden from new assignments"}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isActive}
                aria-label="Toggle plan active status"
                onClick={() => setIsActive(!isActive)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 ${
                  isActive ? "bg-primary" : "bg-border-strong"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-primary-foreground transition-transform ${
                    isActive ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          </aside>
        </div>
      </form>
    </ResponsiveMemberDialog>
  );
}

export function PlanFormModal(props: PlanFormModalProps) {
  if (!props.isOpen) return null;
  const key = props.mode === "edit" ? `edit-${props.plan.id}` : "create-plan";
  return <PlanFormBody key={key} {...props} />;
}
