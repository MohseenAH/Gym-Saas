"use client";

import { useState, useMemo, useRef, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  ShieldAlert,
  ArrowUpRight,
  Clock,
  Sparkles,
  Ban,
  Layers,
  Phone,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { manageMembershipAction } from "@/lib/actions/memberships";
import { formatDate, calculateMembershipEndDate } from "@/lib/utils";
import { shiftISTDateString } from "@/lib/attendance-utils";
import { MembershipItem } from "./memberships-client";

export interface ManageMembershipPlanOption {
  id: string;
  name: string;
  price: number;
  durationDays: number;
}

export type MembershipPlanOption = ManageMembershipPlanOption;

interface ManageMembershipModalProps {
  gymId: string;
  membership: MembershipItem | null;
  plans: ManageMembershipPlanOption[];
  isOpen: boolean;
  onClose: () => void;
  onOpenAssignModal?: (memberId: string) => void;
  onOpenRenewModal?: (membership: MembershipItem) => void;
  onSuccess?: (message: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function ManageMembershipModal({
  gymId,
  membership,
  plans,
  isOpen,
  onClose,
  onOpenAssignModal,
  onOpenRenewModal,
  onSuccess,
}: ManageMembershipModalProps) {
  if (!isOpen || !membership) return null;

  return (
    <ManageMembershipBody
      key={membership.id}
      gymId={gymId}
      membership={membership}
      plans={plans}
      isOpen={isOpen}
      onClose={onClose}
      onOpenAssignModal={onOpenAssignModal}
      onOpenRenewModal={onOpenRenewModal}
      onSuccess={onSuccess}
    />
  );
}

function ManageMembershipBody({
  gymId,
  membership,
  plans,
  isOpen,
  onClose,
  onOpenAssignModal,
  onOpenRenewModal,
  onSuccess,
}: Omit<ManageMembershipModalProps, "membership"> & { membership: MembershipItem }) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  const [activeTab, setActiveTab] = useState<"validity" | "plan">("validity");
  const [freezeDays, setFreezeDays] = useState<number | null>(null);
  const [customEndDate, setCustomEndDate] = useState<string>(membership.endDate);
  const [selectedNewPlanId, setSelectedNewPlanId] = useState<string>(
    membership.planId || plans[0]?.id || ""
  );
  const [allowEarlyRenew, setAllowEarlyRenew] = useState<boolean>(false);
  const [reason, setReason] = useState<string>("");
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const selectedNewPlan = useMemo(() => {
    if (!selectedNewPlanId) return null;
    return plans.find((p) => p.id === selectedNewPlanId) || null;
  }, [plans, selectedNewPlanId]);

  const projectedNewPlanEndDate = useMemo(() => {
    if (!selectedNewPlan) return "";
    return calculateMembershipEndDate(membership.startDate, selectedNewPlan.durationDays);
  }, [membership.startDate, selectedNewPlan]);

  const priceDifference = useMemo(() => {
    if (!selectedNewPlan) return 0;
    return selectedNewPlan.price - membership.planPrice;
  }, [membership.planPrice, selectedNewPlan]);

  const daysLeft = membership.daysRemaining ?? 0;
  const isExpiringSoonOrExpired =
    daysLeft <= 7 || membership.status === "expired";
  const canProceedToRenew = isExpiringSoonOrExpired || allowEarlyRenew;

  function handleSelectFreeze(days: number) {
    if (!membership) return;
    setFreezeDays(days);
    setCustomEndDate(shiftISTDateString(membership.endDate, days));
  }

  async function handleSaveValidity(e: React.FormEvent) {
    e.preventDefault();
    if (!membership || submittingRef.current || loading) return;
    submittingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const res = await manageMembershipAction({
        gymId,
        membershipId: membership.id,
        memberId: membership.memberId,
        operation: "adjust_dates",
        endDate: customEndDate,
        freezeDays: freezeDays || undefined,
        reason: reason.trim() || undefined,
      });

      if (!res.success) {
        setError(res.error || "Failed to adjust validity");
        return;
      }

      onClose();
      onSuccess?.(`Validity updated for ${membership.memberName}!`);
      setTimeout(() => {
        startTransition(() => router.refresh());
      }, 200);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to adjust validity");
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  async function handleSaveChangePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!membership || submittingRef.current || loading) return;
    if (!selectedNewPlanId || selectedNewPlanId === membership.planId) {
      setError("Please select a different membership plan");
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const res = await manageMembershipAction({
        gymId,
        membershipId: membership.id,
        memberId: membership.memberId,
        operation: "change_plan",
        newPlanId: selectedNewPlanId,
        reason: reason.trim() || undefined,
      });

      if (!res.success) {
        setError(res.error || "Failed to change membership plan");
        return;
      }

      onClose();
      onSuccess?.(`Plan changed to ${res.planName} for ${membership.memberName}!`);
      setTimeout(() => {
        startTransition(() => router.refresh());
      }, 200);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to change membership plan");
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  async function handleCancelMembership() {
    if (!membership || submittingRef.current || loading) return;
    submittingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const res = await manageMembershipAction({
        gymId,
        membershipId: membership.id,
        memberId: membership.memberId,
        operation: "cancel_membership",
        reason: reason.trim() || "Cancelled via plan management",
      });

      if (!res.success) {
        setError(res.error || "Failed to cancel membership");
        return;
      }

      onClose();
      onSuccess?.(`Membership cancelled for ${membership.memberName}.`);
      setTimeout(() => {
        startTransition(() => router.refresh());
      }, 200);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to cancel membership");
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  const activeFormId = activeTab === "validity" ? "manage-validity-form" : "manage-plan-form";
  const isSubmitDisabled =
    loading ||
    (activeTab === "validity"
      ? customEndDate === membership.endDate
      : selectedNewPlanId === membership.planId);

  return (
    <ResponsiveMemberDialog
      isOpen={isOpen}
      onRequestClose={() => {
        if (!loading) onClose();
      }}
      title="Manage Membership"
      subtitle="Update, adjust validity or switch an existing membership."
      icon={<Layers className="w-5 h-5" />}
      maxWidthClass="md:max-w-[720px]"
      footer={
        <div className="flex items-center justify-between gap-2.5">
          {activeTab === "validity" ? (
            <button
              type="button"
              onClick={() => setIsCancelling((prev) => !prev)}
              disabled={loading}
              className="min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] text-xs sm:text-sm font-semibold text-destructive-foreground hover:bg-destructive-bg transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50 shrink-0"
            >
              <Ban className="w-4 h-4" />
              <span>Cancel Plan</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="min-h-[44px] md:min-h-0 md:h-10 px-4 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
            >
              Close
            </button>
            <button
              type="submit"
              form={activeFormId}
              disabled={isSubmitDisabled}
              className="min-h-[44px] md:min-h-0 md:h-10 px-5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-2"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : activeTab === "validity" ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{activeTab === "validity" ? "Save Validity" : "Confirm Plan Change"}</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3.5">
        {error && (
          <div
            role="alert"
            className="p-3 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[10px] text-xs font-medium flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Member Summary Bar */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-[11px] bg-card-elevated border border-border">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-accent text-accent-foreground border border-border flex items-center justify-center text-xs font-bold shrink-0">
              {getInitials(membership.memberName)}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-foreground truncate">
                {membership.memberName}
              </div>
              <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                {membership.memberCode && <span>{membership.memberCode}</span>}
                {membership.memberPhone && (
                  <span className="inline-flex items-center gap-1">
                    <Phone className="w-3 h-3" />
                    {membership.memberPhone}
                  </span>
                )}
              </div>
            </div>
          </div>
          <span
            className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
              membership.status === "expired" || membership.status === "cancelled"
                ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                : membership.isExpiringSoon
                ? "bg-warning-bg text-warning-foreground border-warning-border"
                : "bg-success-bg text-success-foreground border-success-border"
            }`}
          >
            {membership.status === "expired"
              ? "Expired"
              : membership.status === "cancelled"
              ? "Cancelled"
              : `${membership.daysRemaining}d left`}
          </span>
        </div>

        {/* Tab Controls (Preserved 2-tab structure) */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-muted/60 border border-border/80 rounded-[11px]">
          <button
            type="button"
            onClick={() => setActiveTab("validity")}
            className={`min-h-[44px] md:min-h-0 md:h-9 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === "validity"
                ? "bg-card text-foreground shadow-[var(--shadow-card)] border border-border/70"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Validity &amp; Freeze</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("plan")}
            className={`min-h-[44px] md:min-h-0 md:h-9 text-xs font-semibold rounded-[8px] transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === "plan"
                ? "bg-card text-foreground shadow-[var(--shadow-card)] border border-border/70"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Upgrade / Change Plan</span>
          </button>
        </div>

        {/* Tab 1: Validity & Freeze */}
        {activeTab === "validity" && (
          <form
            id="manage-validity-form"
            onSubmit={handleSaveValidity}
            className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.9fr)] gap-5 items-start"
          >
            <div className="space-y-3.5 min-w-0">
              <div>
                <span className="block text-sm font-medium text-foreground mb-1.5">
                  Quick freeze &amp; validity extension
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: "+7 Days", days: 7 },
                    { label: "+15 Days", days: 15 },
                    { label: "+30 Days", days: 30 },
                  ].map((item) => (
                    <button
                      key={item.days}
                      type="button"
                      onClick={() => handleSelectFreeze(item.days)}
                      className={`min-h-[44px] md:min-h-0 md:h-10 px-2 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer flex items-center justify-center ${
                        freezeDays === item.days
                          ? "bg-accent border-primary text-accent-foreground"
                          : "bg-card-elevated border-border text-muted-foreground hover:bg-hover hover:text-foreground"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="manage-expiry-date"
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Adjust expiry date<span className="ml-0.5 text-destructive-foreground">*</span>
                </label>
                <div className="relative flex items-center">
                  <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                  <input
                    id="manage-expiry-date"
                    type="date"
                    value={customEndDate}
                    min={membership.startDate}
                    onChange={(e) => {
                      setCustomEndDate(e.target.value);
                      setFreezeDays(null);
                    }}
                    required
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer tabular-nums transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="manage-validity-reason"
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Reason / internal note{" "}
                  <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                </label>
                <input
                  id="manage-validity-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Travel freeze, medical leave, goodwill extension"
                  className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                />
              </div>

              {isCancelling && (
                <div className="p-3.5 rounded-[11px] bg-destructive-bg border border-destructive-border space-y-2.5">
                  <div className="text-xs font-semibold text-destructive-foreground flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Confirm Plan Cancellation</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    This terminates this membership contract immediately. Check-ins will be gated.
                  </p>
                  <button
                    type="button"
                    onClick={handleCancelMembership}
                    disabled={loading}
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 bg-destructive hover:opacity-90 border border-destructive-border text-destructive-foreground font-semibold text-xs rounded-[10px] transition-opacity cursor-pointer disabled:opacity-50"
                  >
                    {loading ? "Cancelling..." : "Confirm Cancellation"}
                  </button>
                </div>
              )}
            </div>

            {/* Right Column: Current Plan & Validity Preview Card */}
            <aside className="space-y-3 lg:sticky lg:top-0 lg:border-l lg:border-divider lg:pl-5 min-w-0">
              <div className="p-3.5 rounded-[11px] bg-card-elevated border border-border space-y-2 text-xs sm:text-sm">
                <div className="flex items-center gap-2 pb-1.5 border-b border-divider text-sm font-semibold text-foreground">
                  <Layers className="w-3.5 h-3.5 text-primary" />
                  <span>Current membership</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Plan</span>
                  <span className="font-semibold text-foreground text-right truncate max-w-[160px]">
                    {membership.planName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Duration</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {membership.durationDays} days
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Plan Price</span>
                  <span className="font-bold text-foreground tabular-nums">
                    ₹{membership.planPrice.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                  <span className="text-muted-foreground">Current Expiry</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatDate(membership.endDate)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">New Expiry</span>
                  <span
                    className={`text-base font-bold tabular-nums ${
                      customEndDate !== membership.endDate
                        ? "text-primary"
                        : "text-foreground"
                    }`}
                  >
                    {customEndDate ? formatDate(customEndDate) : "—"}
                  </span>
                </div>
              </div>
              {freezeDays && (
                <div className="p-2.5 rounded-[10px] bg-accent border border-primary/25 text-xs font-semibold text-accent-foreground">
                  Extending expiry by +{freezeDays} days from current end date.
                </div>
              )}
            </aside>
          </form>
        )}

        {/* Tab 2: Upgrade / Change Plan */}
        {activeTab === "plan" && (
          <form
            id="manage-plan-form"
            onSubmit={handleSaveChangePlan}
            className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.9fr)] gap-5 items-start"
          >
            <div className="space-y-3.5 min-w-0">
              <div>
                <label
                  htmlFor="manage-new-plan"
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Select new membership plan<span className="ml-0.5 text-destructive-foreground">*</span>
                </label>
                <select
                  id="manage-new-plan"
                  value={selectedNewPlanId}
                  onChange={(e) => setSelectedNewPlanId(e.target.value)}
                  required
                  className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id} className="bg-card text-foreground">
                      {p.name} — ₹{p.price.toLocaleString("en-IN")} ({p.durationDays} Days)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="manage-plan-reason"
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Reason for plan change{" "}
                  <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                </label>
                <input
                  id="manage-plan-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Member requested upgrade to Annual Pro"
                  className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                />
              </div>
            </div>

            {/* Right Column: Current Plan & Switch Preview Card */}
            <aside className="space-y-3 lg:sticky lg:top-0 lg:border-l lg:border-divider lg:pl-5 min-w-0">
              {selectedNewPlan && (
                <div className="p-3.5 rounded-[11px] bg-card-elevated border border-border space-y-2.5 text-xs sm:text-sm">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-divider">
                    <span className="text-sm font-semibold text-foreground">
                      Plan switch preview
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                        priceDifference > 0
                          ? "bg-success-bg text-success-foreground border-success-border"
                          : "bg-muted text-muted-foreground border-border"
                      }`}
                    >
                      {priceDifference > 0
                        ? `+₹${priceDifference.toLocaleString("en-IN")} Upgrade`
                        : priceDifference < 0
                        ? `₹${Math.abs(priceDifference).toLocaleString("en-IN")} Diff`
                        : "Same Price"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Current</span>
                    <span className="font-medium text-foreground text-right truncate max-w-[160px]">
                      {membership.planName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">New Plan</span>
                    <span className="font-semibold text-foreground text-right truncate max-w-[160px]">
                      {selectedNewPlan.name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                    <span className="text-muted-foreground">Calculated Expiry</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatDate(projectedNewPlanEndDate)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                    <span className="font-semibold text-foreground">New Plan Price</span>
                    <span className="text-base font-bold text-foreground tabular-nums">
                      ₹{selectedNewPlan.price.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-divider text-xs text-muted-foreground leading-relaxed">
                    <strong>Financial Guardrail:</strong> Switching plans updates contract validity.
                    Any unpaid plan balance remains on the member&apos;s ledger for the financial
                    desk.
                  </div>
                </div>
              )}
            </aside>
          </form>
        )}

        {/* Persistent Guardrails: Pending Dues & Renewal Operations */}
        <div className="pt-3 border-t border-divider space-y-3">
          {typeof membership.totalDue === "number" && membership.totalDue > 0 && (
            <div className="p-3.5 rounded-[11px] bg-warning-bg border border-warning-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-warning-foreground">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Pending Balance: ₹{membership.totalDue.toLocaleString("en-IN")}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Direct cash settlement is locked in plan management to prevent unrecorded
                  payments.
                </p>
              </div>
              <Link
                href={`/app/${gymId}/follow-ups?search=${encodeURIComponent(membership.memberName)}`}
                className="shrink-0 min-h-[44px] md:min-h-0 md:h-9 flex items-center gap-1.5 px-3 bg-card hover:bg-hover border border-warning-border text-warning-foreground text-xs font-semibold rounded-[10px] transition-colors cursor-pointer"
              >
                <span>Go to Follow-Ups &amp; Dues</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}

          <div className="p-3.5 rounded-[11px] bg-card-elevated border border-border space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Renewal Operations</span>
              {membership.status === "active" && daysLeft > 7 && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                  Locked ({daysLeft}d left)
                </span>
              )}
            </div>

            {membership.status === "active" && daysLeft > 7 && !allowEarlyRenew ? (
              <div className="text-xs text-muted-foreground space-y-2">
                <div className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Renewal unlocks when plan is within 7 days of expiry (currently {daysLeft}d
                    left).
                  </span>
                </div>
                <label className="min-h-[44px] md:min-h-0 flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={allowEarlyRenew}
                    onChange={(e) => setAllowEarlyRenew(e.target.checked)}
                    className="w-4 h-4 rounded border-input accent-primary cursor-pointer"
                  />
                  <span>Override &amp; Early Renew (Stack contract in advance)</span>
                </label>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
                <p className="text-xs text-muted-foreground">
                  {canProceedToRenew
                    ? "Eligible for contract renewal and validity extension."
                    : "Unlock early renewal to proceed."}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onOpenRenewModal) {
                      onOpenRenewModal(membership);
                    } else {
                      onOpenAssignModal?.(membership.memberId);
                    }
                  }}
                  className="min-h-[44px] md:min-h-0 md:h-9 flex items-center gap-1.5 px-3.5 bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold rounded-[10px] transition-colors cursor-pointer shrink-0"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>Proceed to Renew Plan</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </ResponsiveMemberDialog>
  );
}
