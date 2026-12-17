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
      maxWidthClass="md:max-w-[660px]"
      footer={
        <div className="flex items-center justify-between gap-2.5">
          {activeTab === "validity" ? (
            <button
              type="button"
              onClick={() => setIsCancelling((prev) => !prev)}
              disabled={loading}
              className="h-10 sm:h-11 px-3 rounded-xl text-xs sm:text-sm font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50 shrink-0"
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
              className="h-10 sm:h-11 px-4 rounded-xl border border-border bg-card hover:bg-muted text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
            >
              Close
            </button>
            <button
              type="submit"
              form={activeFormId}
              disabled={isSubmitDisabled}
              className="h-10 sm:h-11 px-5 rounded-xl bg-primary hover:opacity-95 text-primary-foreground text-sm font-bold shadow-md shadow-primary/20 transition-all disabled:opacity-50 cursor-pointer flex items-center gap-2"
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
      <div className="space-y-4">
        {error && (
          <div
            role="alert"
            className="p-3 bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 rounded-xl text-xs font-semibold flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Member Summary Card */}
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/35 border border-border">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-primary/15 text-primary border border-primary/25 flex items-center justify-center text-xs font-bold shrink-0">
              {getInitials(membership.memberName)}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-foreground truncate">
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
            className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
              membership.status === "expired" || membership.status === "cancelled"
                ? "bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25"
                : membership.isExpiringSoon
                ? "bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/25"
                : "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/25"
            }`}
          >
            {membership.status === "expired"
              ? "Expired"
              : membership.status === "cancelled"
              ? "Cancelled"
              : `${membership.daysRemaining}d left`}
          </span>
        </div>

        {/* Current Membership Box */}
        <div className="p-3.5 rounded-xl bg-muted/25 border border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-primary/12 text-primary flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-foreground truncate">
                {membership.planName}
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">
                {formatDate(membership.startDate)} – {formatDate(membership.endDate)} (
                {membership.durationDays} days)
              </div>
            </div>
          </div>
          <div className="text-xs font-bold text-foreground tabular-nums">
            ₹{membership.planPrice.toLocaleString("en-IN")}
          </div>
        </div>

        {/* Tab Controls (Preserved 2-tab structure) */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-muted/60 border border-border/60 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveTab("validity")}
            className={`py-2 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === "validity"
                ? "bg-card text-foreground shadow-xs border border-border/50"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Validity &amp; Freeze</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("plan")}
            className={`py-2 text-xs font-bold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
              activeTab === "plan"
                ? "bg-card text-foreground shadow-xs border border-border/50"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Upgrade / Change Plan</span>
          </button>
        </div>

        {/* Tab 1: Validity & Freeze */}
        {activeTab === "validity" && (
          <form id="manage-validity-form" onSubmit={handleSaveValidity} className="space-y-4">
            <div>
              <span className="block text-xs font-semibold text-foreground mb-1.5">
                Quick Freeze &amp; Validity Extension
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
                    className={`h-10 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center ${
                      freezeDays === item.days
                        ? "bg-primary/12 border-primary text-primary shadow-2xs"
                        : "bg-muted/35 border-border text-muted-foreground hover:bg-muted hover:text-foreground"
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
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Adjust Expiry Date <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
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
                  className="w-full h-11 pl-10 pr-4 bg-muted/40 border border-input rounded-xl text-sm font-semibold text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer tabular-nums"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="manage-validity-reason"
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Reason / Internal Note{" "}
                <span className="text-muted-foreground font-normal">(optional)</span>
              </label>
              <input
                id="manage-validity-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Travel freeze, medical leave, goodwill extension"
                className="w-full h-10 px-3.5 bg-muted/40 border border-input rounded-xl text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
              />
            </div>

            {isCancelling && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 space-y-2.5">
                <div className="text-xs font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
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
                  className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  {loading ? "Cancelling..." : "Confirm Cancellation"}
                </button>
              </div>
            )}
          </form>
        )}

        {/* Tab 2: Upgrade / Change Plan */}
        {activeTab === "plan" && (
          <form id="manage-plan-form" onSubmit={handleSaveChangePlan} className="space-y-4">
            <div>
              <label
                htmlFor="manage-new-plan"
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Select New Membership Plan <span className="text-rose-500">*</span>
              </label>
              <select
                id="manage-new-plan"
                value={selectedNewPlanId}
                onChange={(e) => setSelectedNewPlanId(e.target.value)}
                required
                className="w-full h-11 px-3.5 bg-muted/40 border border-input rounded-xl text-sm font-semibold text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id} className="bg-popover text-popover-foreground">
                    {p.name} — ₹{p.price.toLocaleString("en-IN")} ({p.durationDays} Days)
                  </option>
                ))}
              </select>
            </div>

            {selectedNewPlan && (
              <div className="p-3.5 rounded-xl bg-muted/25 border border-border space-y-2.5 text-xs">
                <div className="font-bold text-foreground flex items-center justify-between gap-2">
                  <span>Plan Switch Preview</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold border ${
                      priceDifference > 0
                        ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25"
                        : "bg-muted text-muted-foreground border-border"
                    }`}
                  >
                    {priceDifference > 0
                      ? `+₹${priceDifference.toLocaleString("en-IN")} Upgrade`
                      : priceDifference < 0
                      ? `₹${Math.abs(priceDifference).toLocaleString("en-IN")} Difference`
                      : "Same Price"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-muted-foreground block">New Plan Price</span>
                    <span className="font-bold text-foreground tabular-nums">
                      ₹{selectedNewPlan.price.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Calculated Expiry</span>
                    <span className="font-bold text-foreground tabular-nums">
                      {formatDate(projectedNewPlanEndDate)}
                    </span>
                  </div>
                </div>
                <div className="pt-2 border-t border-border/70 text-xs text-muted-foreground">
                  <strong>Financial Guardrail:</strong> Switching plans updates contract validity.
                  Any unpaid plan balance remains on the member&apos;s ledger for the financial
                  desk.
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="manage-plan-reason"
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Reason for Plan Change{" "}
                <span className="text-muted-foreground font-normal">(optional)</span>
              </label>
              <input
                id="manage-plan-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Member requested upgrade to Annual Pro"
                className="w-full h-10 px-3.5 bg-muted/40 border border-input rounded-xl text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
              />
            </div>
          </form>
        )}

        {/* Persistent Guardrails: Pending Dues & Renewal Operations */}
        <div className="pt-3 border-t border-border space-y-3">
          {typeof membership.totalDue === "number" && membership.totalDue > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400">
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
                className="shrink-0 flex items-center gap-1 px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                <span>Go to Follow-Ups &amp; Dues</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-muted/20 border border-border space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground">Renewal Operations</span>
              {membership.status === "active" && daysLeft > 7 && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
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
                <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer pt-1">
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
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-primary hover:opacity-95 text-primary-foreground text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer shrink-0"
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
