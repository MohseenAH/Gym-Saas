"use client";

import { useState } from "react";
import {
  Tag,
  Percent,
  IndianRupee,
  Trash2,
  Power,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Calendar,
  ShieldAlert,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { OfferItem } from "@/lib/validations/offers";

interface AvailablePlanOption {
  id: string;
  name: string;
  price: number;
}

interface OfferFormBaseProps {
  gymId: string;
  availablePlans: AvailablePlanOption[];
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
      onToggleStatus: (offerId: string, nextActive: boolean) => void;
      onDelete: (offerId: string) => void;
    });

function OfferFormBody(props: OfferFormModalProps) {
  const { gymId, availablePlans, isOpen, onClose, mode } = props;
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
  const [targetAudience, setTargetAudience] = useState<"all" | "new_members" | "renewals">(
    editOffer?.targetAudience || "all"
  );
  const [usageLimit, setUsageLimit] = useState(
    editOffer?.usageLimit ? String(editOffer.usageLimit) : ""
  );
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
  const [confirmingDelete, setConfirmingDelete] = useState(false);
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

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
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

    if (mode === "create") {
      const newOffer: OfferItem = {
        id: "offer_" + Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
        gymId,
        title: cleanTitle,
        discountType,
        discountValue: val,
        maxDiscountAmount: maxCap,
        applicablePlanIds: applicableIds,
        applicablePlanNames: applicableNames,
        targetAudience,
        usageCount: 0,
        usageLimit: parsedUsageLimit,
        validUntil: validUntil.trim() ? validUntil.trim() : null,
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      props.onSuccess(newOffer);
      onClose();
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
      targetAudience,
      usageLimit: parsedUsageLimit,
      validUntil: validUntil.trim() ? validUntil.trim() : null,
      isActive,
    };
    props.onUpdate(updatedOffer);
    onClose();
  }

  function handleToggleStatus() {
    if (mode !== "edit") return;
    const next = !isActive;
    props.onToggleStatus(editOffer!.id, next);
    setIsActive(next);
  }

  function handleConfirmDelete() {
    if (mode !== "edit") return;
    props.onDelete(editOffer!.id);
    onClose();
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
      maxWidthClass="md:max-w-[560px]"
      footer={
        <div className="flex items-center justify-between gap-2.5">
          {mode === "edit" ? (
            <button
              type="button"
              onClick={() => setConfirmingDelete((prev) => !prev)}
              className="h-10 sm:h-11 px-3 rounded-xl text-xs sm:text-sm font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors flex items-center gap-1.5 cursor-pointer shrink-0"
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
              className="h-10 sm:h-11 px-4 rounded-xl border border-border bg-card hover:bg-muted text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              className="h-10 sm:h-11 px-5 rounded-xl bg-primary hover:opacity-95 text-primary-foreground text-sm font-bold shadow-md shadow-primary/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{mode === "create" ? "Create Offer" : "Save Changes"}</span>
            </button>
          </div>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div
            role="alert"
            className="p-3 bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 rounded-xl text-xs font-semibold"
          >
            {error}
          </div>
        )}

        {/* Delete Confirmation Strip (Edit Mode) */}
        {mode === "edit" && confirmingDelete && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-400">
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
                className="px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                Keep Offer
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        )}

        {/* Quick Status Bar (Edit Mode) */}
        {mode === "edit" && (
          <div className="flex items-center justify-between p-3 rounded-xl bg-muted/35 border border-border">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block w-2.5 h-2.5 rounded-full ${
                  isActive ? "bg-emerald-500" : "bg-muted-foreground/40"
                }`}
              />
              <span className="text-xs font-semibold text-foreground">
                Status: {isActive ? "Active" : "Inactive"}
              </span>
            </div>
            <button
              type="button"
              onClick={handleToggleStatus}
              className={`text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? "border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                  : "border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{isActive ? "Deactivate" : "Activate"}</span>
            </button>
          </div>
        )}

        {/* Section 1: Offer Information */}
        <section className="space-y-3.5">
          <div className="border-b border-border/70 pb-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Offer Information
            </h3>
          </div>

          <div>
            <label
              htmlFor={`${formId}-title`}
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Offer name <span className="text-rose-500">*</span>
            </label>
            <input
              id={`${formId}-title`}
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., New Year Offer, Summer Discount"
              className="w-full h-11 px-3.5 bg-muted/40 border border-input rounded-xl text-sm font-medium text-foreground placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <span className="block text-xs font-semibold text-foreground mb-1.5">
                Discount type <span className="text-rose-500">*</span>
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDiscountType("percentage")}
                  className={`h-11 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-1.5 transition-all cursor-pointer ${
                    discountType === "percentage"
                      ? "bg-primary/12 border-primary text-primary shadow-2xs"
                      : "bg-muted/30 border-border text-muted-foreground hover:text-foreground"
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
                  className={`h-11 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-1.5 transition-all cursor-pointer ${
                    discountType === "flat"
                      ? "bg-primary/12 border-primary text-primary shadow-2xs"
                      : "bg-muted/30 border-border text-muted-foreground hover:text-foreground"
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

            <div className="sm:col-span-5">
              <label
                htmlFor={`${formId}-value`}
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Discount value <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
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
                  className="w-full h-11 pl-3.5 pr-10 bg-muted/40 border border-input rounded-xl text-sm font-bold text-foreground tabular-nums placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
                />
                <span className="absolute right-3.5 top-3 text-xs font-bold text-muted-foreground">
                  {discountType === "percentage" ? "%" : "₹"}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Applicable Membership Plans */}
        <section className="space-y-2.5">
          <div className="border-b border-border/70 pb-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Applicable Membership Plans
            </h3>
          </div>

          <div className="rounded-xl border border-border bg-muted/25 divide-y divide-border/70 overflow-hidden">
            <label className="flex items-center gap-2.5 p-3 cursor-pointer text-xs font-semibold text-foreground hover:bg-muted/40 transition-colors">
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
              <div className="max-h-40 overflow-y-auto divide-y divide-border/50">
                {availablePlans.length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground">No active plans found.</p>
                ) : (
                  availablePlans.map((plan) => (
                    <label
                      key={plan.id}
                      className="flex items-center justify-between p-3 hover:bg-muted/40 cursor-pointer text-xs text-foreground transition-colors"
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

        {/* Section 3: Offer Validity */}
        <section className="space-y-2.5">
          <div className="border-b border-border/70 pb-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Offer Validity
            </h3>
          </div>

          <div>
            <label
              htmlFor={`${formId}-valid-until`}
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Valid until <span className="text-muted-foreground font-normal">(optional)</span>
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
              <input
                id={`${formId}-valid-until`}
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="w-full h-11 pl-10 pr-3.5 bg-muted/40 border border-input rounded-xl text-sm font-medium text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
              />
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Leave empty for an ongoing promotional offer.
            </p>
          </div>
        </section>

        {/* Progressive Disclosure: Optional / Advanced Settings */}
        <div className="rounded-xl border border-border bg-muted/20 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdvanced((prev) => !prev)}
            aria-expanded={showAdvanced}
            className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-bold text-foreground hover:bg-muted/40 transition-colors cursor-pointer"
          >
            <span>Optional &amp; Advanced Settings</span>
            {showAdvanced ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            )}
          </button>

          {showAdvanced && (
            <div className="p-3.5 pt-2 border-t border-border/70 space-y-3.5">
              {discountType === "percentage" && (
                <div>
                  <label
                    htmlFor={`${formId}-max-cap`}
                    className="block text-xs font-semibold text-foreground mb-1.5"
                  >
                    Maximum discount cap (₹)
                  </label>
                  <div className="relative">
                    <input
                      id={`${formId}-max-cap`}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      value={maxDiscountAmount}
                      onChange={(e) => setMaxDiscountAmount(e.target.value)}
                      placeholder="e.g. 500 (uncapped if empty)"
                      className="w-full h-10 pl-3.5 pr-14 bg-muted/40 border border-input rounded-xl text-sm font-medium text-foreground tabular-nums focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
                    />
                    <span className="absolute right-3.5 top-2.5 text-xs font-bold text-muted-foreground">
                      ₹ Max
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`${formId}-audience`}
                    className="block text-xs font-semibold text-foreground mb-1.5"
                  >
                    Target audience
                  </label>
                  <select
                    id={`${formId}-audience`}
                    value={targetAudience}
                    onChange={(e) =>
                      setTargetAudience(e.target.value as "all" | "new_members" | "renewals")
                    }
                    className="w-full h-10 px-3 bg-muted/40 border border-input rounded-xl text-sm font-medium text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
                  >
                    <option value="all" className="bg-popover text-popover-foreground">
                      All Members
                    </option>
                    <option value="new_members" className="bg-popover text-popover-foreground">
                      New Members Only
                    </option>
                    <option value="renewals" className="bg-popover text-popover-foreground">
                      Renewals Only
                    </option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`${formId}-usage-limit`}
                    className="block text-xs font-semibold text-foreground mb-1.5"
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
                    className="w-full h-10 px-3.5 bg-muted/40 border border-input rounded-xl text-sm font-medium text-foreground tabular-nums focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
                  />
                </div>
              </div>
            </div>
          )}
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
