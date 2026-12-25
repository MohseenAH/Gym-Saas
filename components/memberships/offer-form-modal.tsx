"use client";

import { saveOfferAction } from "@/lib/actions/offers";

import { useState } from "react";
import {
  Tag,
  Trash2,
  ShieldAlert,
  Percent,
  IndianRupee,
  Power,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Calendar,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import {
  OfferItem,
  createOfferSchema,
  updateOfferSchema,
} from "@/lib/validations/offers";
import { getTodayIST } from "@/lib/utils";

interface AvailablePlanOption {
  id: string;
  name: string;
  price: number;
}

interface AvailableBranchOption {
  id: string;
  name: string;
}

interface OfferFormBaseProps {
  gymId: string;
  availablePlans: AvailablePlanOption[];
  availableBranches?: AvailableBranchOption[];
  isOpen: boolean;
  onClose: () => void;
}

type OfferFormModalProps =
  | (OfferFormBaseProps & {
      mode: "create";
      onSuccess: (newOffer: OfferItem) => void;
    })
  | (OfferFormBaseProps & {
      mode: "edit";
      offer: OfferItem;
      onUpdate: (updatedOffer: OfferItem) => void;
      onDelete: (id: string) => Promise<boolean>;
      onToggleStatus: (offerId: string, nextActive: boolean) => Promise<boolean>;
    });

function OfferFormBody(props: OfferFormModalProps) {
  const { gymId, availablePlans, availableBranches = [], isOpen, onClose, mode } = props;
  const editOffer = mode === "edit" ? props.offer : null;

  const [title, setTitle] = useState(editOffer ? editOffer.title : "");
  const [discountType, setDiscountType] = useState<"percentage" | "flat">(
    editOffer ? editOffer.discountType : "percentage"
  );
  const [discountValue, setDiscountValue] = useState(
    editOffer ? String(editOffer.discountValue) : ""
  );
  const [maxDiscountAmount, setMaxDiscountAmount] = useState(
    editOffer?.maxDiscountAmount ? String(editOffer.maxDiscountAmount) : ""
  );
  const [applyToAllPlans, setApplyToAllPlans] = useState(
    editOffer ? !editOffer.applicablePlanIds || editOffer.applicablePlanIds.length === 0 : true
  );
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>(
    editOffer?.applicablePlanIds || []
  );
  const [applyToAllBranches, setApplyToAllBranches] = useState(
    editOffer ? !editOffer.applicableBranchIds || editOffer.applicableBranchIds.length === 0 : true
  );
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>(
    editOffer?.applicableBranchIds || []
  );
  const [targetAudience, setTargetAudience] = useState<"all" | "new_members" | "renewals">(
    editOffer?.targetAudience || "all"
  );
  const [usageLimit, setUsageLimit] = useState(
    editOffer?.usageLimit ? String(editOffer.usageLimit) : ""
  );
  const [validFrom, setValidFrom] = useState(editOffer?.validFrom || "");
  const [validUntil, setValidUntil] = useState(editOffer?.validUntil || "");
  const [isActive, setIsActive] = useState(editOffer ? editOffer.isActive : true);

  // Progressive disclosure: expand automatically in edit mode if any advanced field is already configured
  const hasAdvancedValues = Boolean(
    editOffer &&
      (editOffer.maxDiscountAmount ||
        (editOffer.targetAudience && editOffer.targetAudience !== "all") ||
        editOffer.usageLimit)
  );
  const [showAdvanced, setShowAdvanced] = useState(hasAdvancedValues);
  const [error, setError] = useState<string | null>(null);

  function togglePlan(planId: string) {
    if (applyToAllPlans) {
      setApplyToAllPlans(false);
      setSelectedPlanIds([planId]);
      return;
    }
    if (selectedPlanIds.includes(planId)) {
      const next = selectedPlanIds.filter((id) => id !== planId);
      if (next.length === 0) {
        setApplyToAllPlans(true);
      }
      setSelectedPlanIds(next);
    } else {
      setSelectedPlanIds([...selectedPlanIds, planId]);
    }
  }

  function toggleBranch(branchId: string) {
    if (applyToAllBranches) {
      setApplyToAllBranches(false);
      setSelectedBranchIds([branchId]);
      return;
    }
    if (selectedBranchIds.includes(branchId)) {
      const next = selectedBranchIds.filter((id) => id !== branchId);
      if (next.length === 0) {
        setApplyToAllBranches(true);
      }
      setSelectedBranchIds(next);
    } else {
      setSelectedBranchIds([...selectedBranchIds, branchId]);
    }
  }

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  async function save(value: unknown) {
    setSaving(true);
    try {
      const result = await saveOfferAction(mode, value);
      if (!result.success) setError(result.error || "Unable to save offer.");
      return result.success;
    } catch {
      setError("Save could not be confirmed. Reload before retrying.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);

    const cleanTitle = title.trim();
    if (!cleanTitle || cleanTitle.length < 2) {
      setError("Please provide an offer name (at least 2 characters)");
      return;
    }

    const val = parseFloat(discountValue);
    if (isNaN(val) || val <= 0) {
      setError("Please enter a valid discount value greater than 0");
      return;
    }
    if (discountType === "percentage" && val > 100) {
      setError("Percentage discount cannot exceed 100%");
      return;
    }
    if (discountType === "flat" && val > 1000000) {
      setError("Discount value cannot exceed ₹10,00,000");
      return;
    }

    let maxCap: number | null = null;
    if (discountType === "percentage" && maxDiscountAmount.trim()) {
      const parsedCap = parseFloat(maxDiscountAmount);
      if (isNaN(parsedCap) || parsedCap <= 0) {
        setError("Maximum discount cap must be greater than 0");
        return;
      }
      maxCap = parsedCap;
    }

    let parsedUsageLimit: number | null = null;
    if (usageLimit.trim()) {
      const limit = parseInt(usageLimit, 10);
      if (isNaN(limit) || limit <= 0) {
        setError("Usage limit must be a positive integer");
        return;
      }
      parsedUsageLimit = limit;
    }

    const applicableIds = applyToAllPlans ? [] : selectedPlanIds;
    const applicableNames = applyToAllPlans
      ? ["All Plans"]
      : availablePlans
          .filter((p) => selectedPlanIds.includes(p.id))
          .map((p) => p.name);
    const applicableBranchIds = applyToAllBranches ? [] : selectedBranchIds;
    const applicableBranchNames = applyToAllBranches
      ? ["All Branches"]
      : availableBranches
          .filter((b) => selectedBranchIds.includes(b.id))
          .map((b) => b.name);

    const trimmedFrom = validFrom.trim() || null;
    const trimmedUntil = validUntil.trim() || null;
    if (trimmedUntil && trimmedUntil < getTodayIST() && mode === "create") {
      setError("End date cannot be in the past");
      return;
    }

    if (mode === "create") {
      const parsed = createOfferSchema.safeParse({
        gymId,
        title: cleanTitle,
        discountType,
        discountValue: val,
        maxDiscountAmount: maxCap,
        applicablePlanIds: applicableIds,
        applicableBranchIds,
        targetAudience,
        usageLimit: parsedUsageLimit,
        validFrom: trimmedFrom,
        validUntil: trimmedUntil,
        isActive: true,
      });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message || "Invalid offer details");
        return;
      }

      const newOffer: OfferItem = {
        id: "offer_" + Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
        gymId,
        title: cleanTitle,
        discountType,
        discountValue: val,
        maxDiscountAmount: maxCap,
        applicablePlanIds: applicableIds,
        applicablePlanNames: applicableNames,
        applicableBranchIds,
        applicableBranchNames,
        targetAudience,
        usageCount: 0,
        usageLimit: parsedUsageLimit,
        validFrom: parsed.data.validFrom ?? null,
        validUntil: parsed.data.validUntil ?? null,
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      if (!await save(parsed.data)) return;
      props.onSuccess(newOffer);
      onClose();
      return;
    }

    const parsedUpdate = updateOfferSchema.safeParse({
      id: editOffer!.id,
      gymId,
      title: cleanTitle,
      discountType,
      discountValue: val,
      maxDiscountAmount: maxCap,
      applicablePlanIds: applicableIds,
      applicableBranchIds,
      targetAudience,
      usageLimit: parsedUsageLimit,
      validFrom: trimmedFrom,
      validUntil: trimmedUntil,
      isActive,
    });
    if (!parsedUpdate.success) {
      setError(parsedUpdate.error.issues[0]?.message || "Invalid offer details");
      return;
    }

    const updatedOffer: OfferItem = {
      ...editOffer!,
      title: cleanTitle,
      discountType,
      discountValue: val,
      maxDiscountAmount: maxCap,
      applicablePlanIds: applicableIds,
      applicablePlanNames: applicableNames,
      applicableBranchIds,
      applicableBranchNames,
      targetAudience,
      usageLimit: parsedUsageLimit,
      validFrom: parsedUpdate.data.validFrom ?? null,
      validUntil: parsedUpdate.data.validUntil ?? null,
      isActive,
    };
    if (!await save(parsedUpdate.data)) return;
    props.onUpdate(updatedOffer);
    onClose();
  }

  async function handleToggleStatus() {
    if (mode !== "edit") return;
    const next = !isActive;
    setSaving(true);
    if (await props.onToggleStatus(editOffer!.id, next)) setIsActive(next);
    setSaving(false);
  }

  async function handleConfirmDelete() {
    if (mode !== "edit" || saving) return;
    setSaving(true);
    if (await props.onDelete(props.offer.id)) onClose();
    else setError("Unable to remove offer.");
    setSaving(false);
  }

  const formId = mode === "create" ? "create-offer-form" : "edit-offer-form";

  return (
    <ResponsiveMemberDialog
      isOpen={isOpen}
      onRequestClose={onClose}
      title={mode === "create" ? "Create Offer" : "Edit Offer"}
      subtitle={
        mode === "create"
          ? "Create a membership promotion."
          : "Modify an existing membership offer."
      }
      icon={<Tag className="w-5 h-5" />}
      maxWidthClass="md:max-w-[720px]"
      footer={
        <div className="flex items-center justify-between gap-2.5">
          {mode === "edit" ? (
            <button
              type="button"
              onClick={() => setConfirmingDelete((prev) => !prev)}
              className="min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] text-xs sm:text-sm font-semibold text-destructive-foreground hover:bg-destructive-bg transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete Offer</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] md:min-h-0 md:h-10 px-4 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              disabled={saving}
              type="submit"
              form={formId}
              className="min-h-[44px] md:min-h-0 md:h-10 px-5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{mode === "create" ? "Create Offer" : "Save Changes"}</span>
            </button>
          </div>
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

        {/* Delete Confirmation Strip (Edit Mode) */}
        {mode === "edit" && confirmingDelete && (
          <div className="p-3.5 rounded-[11px] bg-destructive-bg border border-destructive-border space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-destructive-foreground">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Delete &ldquo;{editOffer?.title}&rdquo;?</span>
            </div>
            <p className="text-xs text-muted-foreground">
              This removes the promotional offer from this gym&apos;s offer list.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className="min-h-[44px] md:min-h-0 md:h-9 px-3 rounded-[8px] border border-border-strong bg-card text-xs font-semibold text-foreground hover:bg-hover cursor-pointer"
              >
                Keep Offer
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="min-h-[44px] md:min-h-0 md:h-9 px-3 rounded-[8px] bg-destructive hover:opacity-90 border border-destructive-border text-destructive-foreground text-xs font-semibold cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        )}

        {/* Quick Status Bar (Edit Mode) */}
        {mode === "edit" && (
          <div className="flex items-center justify-between p-3 rounded-[11px] bg-card-elevated border border-border">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block w-2.5 h-2.5 rounded-full ${
                  isActive ? "bg-success" : "bg-muted-foreground/40"
                }`}
              />
              <span className="text-xs font-semibold text-foreground">
                Status: {isActive ? "Active" : "Inactive"}
              </span>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={handleToggleStatus}
              className={`min-h-[44px] md:min-h-0 md:h-9 text-xs font-semibold px-3 rounded-[8px] border transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                isActive
                  ? "border-warning-border text-warning-foreground bg-warning-bg hover:opacity-90"
                  : "border-success-border text-success-foreground bg-success-bg hover:opacity-90"
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{isActive ? "Deactivate" : "Activate"}</span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(250px,0.85fr)] gap-5 items-start">
          {/* Left Column: Offer Configuration Controls */}
          <div className="space-y-4 min-w-0">
            {/* Section 1: Offer Information */}
            <section className="space-y-3.5">
              <div className="border-b border-divider pb-1.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Offer information
                </h3>
              </div>

              <div>
                <label
                  htmlFor={`${formId}-title`}
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Offer name<span className="ml-0.5 text-destructive-foreground">*</span>
                </label>
                <input
                  id={`${formId}-title`}
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., New Year Offer, Summer Discount"
                  className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                <div className="md:col-span-7">
                  <span className="block text-sm font-medium text-foreground mb-1.5">
                    Discount type<span className="ml-0.5 text-destructive-foreground">*</span>
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDiscountType("percentage")}
                      className={`min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border text-xs font-semibold flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                        discountType === "percentage"
                          ? "bg-accent border-primary text-accent-foreground"
                          : "bg-card-elevated border-border text-muted-foreground hover:text-foreground hover:bg-hover"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Percent className="w-3.5 h-3.5 shrink-0" />
                        <span>Percentage (%)</span>
                      </span>
                      {discountType === "percentage" && (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-primary" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscountType("flat")}
                      className={`min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border text-xs font-semibold flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                        discountType === "flat"
                          ? "bg-accent border-primary text-accent-foreground"
                          : "bg-card-elevated border-border text-muted-foreground hover:text-foreground hover:bg-hover"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <IndianRupee className="w-3.5 h-3.5 shrink-0" />
                        <span>Fixed (₹)</span>
                      </span>
                      {discountType === "flat" && (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-primary" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="md:col-span-5">
                  <label
                    htmlFor={`${formId}-value`}
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Discount value<span className="ml-0.5 text-destructive-foreground">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id={`${formId}-value`}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      max={discountType === "percentage" ? 100 : undefined}
                      required
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      placeholder={discountType === "percentage" ? "e.g. 20" : "e.g. 200"}
                      className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-3 pr-9 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-bold text-foreground tabular-nums placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                    />
                    <span className="absolute right-3 text-xs font-bold text-muted-foreground pointer-events-none">
                      {discountType === "percentage" ? "%" : "₹"}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Applicable Membership Plans */}
            <section className="space-y-2.5">
              <div className="border-b border-divider pb-1.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Applicable membership plans
                </h3>
              </div>

              <div className="rounded-[11px] border border-border bg-card-elevated divide-y divide-divider overflow-hidden">
                <label className="min-h-[44px] md:min-h-[38px] flex items-center gap-2.5 px-3 py-2 cursor-pointer text-xs font-semibold text-foreground hover:bg-hover transition-colors">
                  <input
                    type="checkbox"
                    checked={applyToAllPlans}
                    onChange={(e) => {
                      setApplyToAllPlans(e.target.checked);
                      if (e.target.checked) setSelectedPlanIds([]);
                    }}
                    className="w-4 h-4 rounded border-input accent-primary cursor-pointer"
                  />
                  <span>Apply to All Membership Plans</span>
                </label>

                {!applyToAllPlans && (
                  <div className="max-h-40 overflow-y-auto divide-y divide-divider">
                    {availablePlans.length === 0 ? (
                      <p className="p-3 text-xs text-muted-foreground">No active plans found.</p>
                    ) : (
                      availablePlans.map((plan) => (
                        <label
                          key={plan.id}
                          className="min-h-[44px] md:min-h-[38px] flex items-center justify-between px-3 py-2 hover:bg-hover cursor-pointer text-xs text-foreground transition-colors"
                        >
                          <span className="flex items-center gap-2.5 font-medium">
                            <input
                              type="checkbox"
                              checked={selectedPlanIds.includes(plan.id)}
                              onChange={() => togglePlan(plan.id)}
                              className="w-4 h-4 rounded border-input accent-primary cursor-pointer"
                            />
                            <span>{plan.name}</span>
                          </span>
                          <span className="text-muted-foreground tabular-nums font-semibold">
                            ₹{plan.price.toLocaleString("en-IN")}
                          </span>
                        </label>
                      ))
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Section 3: Eligible Branches (Multi-branch gyms) */}
            {availableBranches.length > 1 && (
              <section className="space-y-2.5">
                <div className="border-b border-divider pb-1.5">
                  <h3 className="text-sm font-semibold text-foreground">
                    Eligible branches
                  </h3>
                </div>

                <div className="rounded-[11px] border border-border bg-card-elevated divide-y divide-divider overflow-hidden">
                  <label className="min-h-[44px] md:min-h-[38px] flex items-center gap-2.5 px-3 py-2 cursor-pointer text-xs font-semibold text-foreground hover:bg-hover transition-colors">
                    <input
                      type="checkbox"
                      checked={applyToAllBranches}
                      onChange={(e) => {
                        setApplyToAllBranches(e.target.checked);
                        if (e.target.checked) setSelectedBranchIds([]);
                      }}
                      className="w-4 h-4 rounded border-input accent-primary cursor-pointer"
                    />
                    <span>All Authorized Branches</span>
                  </label>

                  {!applyToAllBranches && (
                    <div className="max-h-32 overflow-y-auto divide-y divide-divider">
                      {availableBranches.map((branch) => (
                        <label
                          key={branch.id}
                          className="min-h-[44px] md:min-h-[38px] flex items-center gap-2.5 px-3 py-2 hover:bg-hover cursor-pointer text-xs text-foreground font-medium transition-colors"
                        >
                          <input
                            type="checkbox"
                            checked={selectedBranchIds.includes(branch.id)}
                            onChange={() => toggleBranch(branch.id)}
                            className="w-4 h-4 rounded border-input accent-primary cursor-pointer"
                          />
                          <span>{branch.name}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Section 4: Offer Validity */}
            <section className="space-y-2.5">
              <div className="border-b border-divider pb-1.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Offer validity
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor={`${formId}-valid-from`}
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Start date{" "}
                    <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <div className="relative flex items-center">
                    <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                    <input
                      id={`${formId}-valid-from`}
                      type="date"
                      value={validFrom}
                      onChange={(e) => setValidFrom(e.target.value)}
                      className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={`${formId}-valid-until`}
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Valid until{" "}
                    <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <div className="relative flex items-center">
                    <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                    <input
                      id={`${formId}-valid-until`}
                      type="date"
                      value={validUntil}
                      min={validFrom || undefined}
                      onChange={(e) => setValidUntil(e.target.value)}
                      className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Progressive Disclosure: Optional / Advanced Settings */}
            <div className="rounded-[11px] border border-border bg-card-elevated overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvanced((prev) => !prev)}
                aria-expanded={showAdvanced}
                className="w-full min-h-[44px] md:min-h-0 md:h-10 flex items-center justify-between px-3.5 text-xs font-semibold text-foreground hover:bg-hover transition-colors cursor-pointer"
              >
                <span>Optional &amp; Advanced Settings</span>
                {showAdvanced ? (
                  <ChevronUp className="w-4 h-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-muted-foreground" />
                )}
              </button>

              {showAdvanced && (
                <div className="p-3.5 pt-3 border-t border-divider space-y-3.5">
                  {discountType === "percentage" && (
                    <div>
                      <label
                        htmlFor={`${formId}-max-cap`}
                        className="block text-sm font-medium text-foreground mb-1.5"
                      >
                        Maximum discount cap (₹)
                      </label>
                      <div className="relative flex items-center">
                        <input
                          id={`${formId}-max-cap`}
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min={0}
                          value={maxDiscountAmount}
                          onChange={(e) => setMaxDiscountAmount(e.target.value)}
                          placeholder="e.g. 500 (uncapped if empty)"
                          className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-3 pr-14 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground tabular-nums placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                        />
                        <span className="absolute right-3 text-xs font-bold text-muted-foreground pointer-events-none">
                          ₹ Max
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor={`${formId}-audience`}
                        className="block text-sm font-medium text-foreground mb-1.5"
                      >
                        Target audience
                      </label>
                      <select
                        id={`${formId}-audience`}
                        value={targetAudience}
                        onChange={(e) =>
                          setTargetAudience(e.target.value as "all" | "new_members" | "renewals")
                        }
                        className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                      >
                        <option value="all" className="bg-card text-foreground">
                          All Members
                        </option>
                        <option value="new_members" className="bg-card text-foreground">
                          New Members Only
                        </option>
                        <option value="renewals" className="bg-card text-foreground">
                          Renewals Only
                        </option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor={`${formId}-usage-limit`}
                        className="block text-sm font-medium text-foreground mb-1.5"
                      >
                        Usage limit
                      </label>
                      <input
                        id={`${formId}-usage-limit`}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={usageLimit}
                        onChange={(e) => setUsageLimit(e.target.value)}
                        placeholder="Unlimited if empty"
                        className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground tabular-nums placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Live Offer Summary & Status Card */}
          <aside className="space-y-3.5 lg:sticky lg:top-0 lg:border-l lg:border-divider lg:pl-5 min-w-0">
            <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-divider">
                <span className="text-sm font-semibold text-foreground">
                  Offer summary
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                    isActive
                      ? "bg-success-bg text-success-foreground border-success-border"
                      : "bg-muted text-muted-foreground border-border"
                  }`}
                >
                  {isActive ? "Active" : "Inactive"}
                </span>
              </div>

              <div className="space-y-1">
                <div className="text-sm font-bold text-foreground [overflow-wrap:anywhere]">
                  {title.trim() || "Untitled Offer"}
                </div>
                <div className="text-base font-bold text-primary tabular-nums">
                  {discountValue.trim() && !isNaN(parseFloat(discountValue)) && parseFloat(discountValue) > 0
                    ? discountType === "percentage"
                      ? `${parseFloat(discountValue)}% OFF`
                      : `₹${parseFloat(discountValue).toLocaleString("en-IN")} OFF`
                    : "No discount set"}
                </div>
                {discountType === "percentage" &&
                  maxDiscountAmount.trim() &&
                  !isNaN(parseFloat(maxDiscountAmount)) &&
                  parseFloat(maxDiscountAmount) > 0 && (
                    <div className="text-xs text-muted-foreground tabular-nums">
                      Capped at ₹{parseFloat(maxDiscountAmount).toLocaleString("en-IN")}
                    </div>
                  )}
              </div>

              <div className="space-y-2 pt-2 border-t border-divider">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Plans</span>
                  <span className="font-semibold text-foreground text-right">
                    {applyToAllPlans
                      ? "All Plans"
                      : `${selectedPlanIds.length} selected`}
                  </span>
                </div>
                {availableBranches.length > 1 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Branches</span>
                    <span className="font-semibold text-foreground text-right">
                      {applyToAllBranches
                        ? "All Branches"
                        : `${selectedBranchIds.length} selected`}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Audience</span>
                  <span className="font-semibold text-foreground text-right">
                    {targetAudience === "all"
                      ? "All Members"
                      : targetAudience === "new_members"
                      ? "New Members"
                      : "Renewals Only"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Validity</span>
                  <span className="font-semibold text-foreground text-right tabular-nums text-xs">
                    {validFrom || validUntil
                      ? `${validFrom || "Any"} – ${validUntil || "Any"}`
                      : "Open-ended"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Usage Limit</span>
                  <span className="font-semibold text-foreground text-right tabular-nums">
                    {usageLimit.trim() ? usageLimit.trim() : "Unlimited"}
                    {editOffer ? ` (${editOffer.usageCount} used)` : ""}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-divider text-xs text-muted-foreground leading-relaxed">
                Promotional reference only — offers do not automatically alter membership fees or payment ledgers.
              </div>
            </div>

            {mode === "edit" && (
              <div className="flex items-center justify-between gap-2.5 p-3 rounded-[11px] bg-card-elevated border border-border">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                      isActive ? "bg-success" : "bg-muted-foreground/40"
                    }`}
                  />
                  <span className="text-xs font-semibold text-foreground truncate">
                    {isActive ? "Active" : "Inactive"}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleToggleStatus}
                  className={`min-h-[44px] md:min-h-0 md:h-9 text-xs font-semibold px-3 rounded-[8px] border transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 ${
                    isActive
                      ? "border-warning-border text-warning-foreground bg-warning-bg hover:opacity-90"
                      : "border-success-border text-success-foreground bg-success-bg hover:opacity-90"
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{isActive ? "Deactivate" : "Activate"}</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      </form>
    </ResponsiveMemberDialog>
  );
}

export function OfferFormModal(props: OfferFormModalProps) {
  if (!props.isOpen) return null;
  const key = props.mode === "edit" ? `edit-offer-${props.offer.id}` : "create-offer";
  return <OfferFormBody key={key} {...props} />;
}
