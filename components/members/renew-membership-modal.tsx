"use client";

import { useState, useMemo, useRef, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  RefreshCw,
  Loader2,
  CheckCircle2,
  IndianRupee,
  Calendar,
  Lock,
  Layers,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { renewMembershipAction } from "@/lib/actions/members";
import {
  getTodayIST,
  getISTDateString,
  calculateMembershipEndDate,
  formatDate,
} from "@/lib/utils";

export interface MembershipPlanOption {
  id: string;
  name: string;
  price: number;
  durationDays: number;
}

export interface RenewCurrentMembershipInfo {
  planName: string;
  startDate: string;
  endDate: string;
  status: string;
  daysRemaining?: number;
}

interface RenewMembershipModalProps {
  gymId: string;
  branchId: string;
  memberId: string;
  memberName: string;
  memberPhone?: string;
  memberCode?: string;
  currentPlanId?: string;
  currentMembership?: RenewCurrentMembershipInfo | null;
  plans: MembershipPlanOption[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (result: {
    membershipId: string;
    paymentId?: string | null;
    paymentDate: string | null;
    agreedFee: number;
    planName: string;
    startDate: string;
    endDate: string;
    amountPaid: number;
    paymentMethod: string;
  }) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function RenewMembershipModal({
  gymId,
  branchId,
  memberId,
  memberName,
  memberPhone,
  memberCode,
  currentPlanId,
  currentMembership,
  plans,
  isOpen,
  onClose,
  onSuccess,
}: RenewMembershipModalProps) {
  const router = useRouter();
  const todayIST = getTodayIST();

  const isPreviousPlanArchived = Boolean(
    currentPlanId && !plans.some((p) => p.id === currentPlanId)
  );
  const initialPlanId =
    currentPlanId && plans.some((p) => p.id === currentPlanId)
      ? currentPlanId
      : plans[0]?.id || "";
  const initialPlan = plans.find((p) => p.id === initialPlanId);

  const [selectedPlanId, setSelectedPlanId] = useState<string>(initialPlanId);
  const [editableStartDate, setEditableStartDate] = useState<string | null>(null);
  const [amountPaid, setAmountPaid] = useState<number>(initialPlan?.price || 0);
  const [paymentMethod, setPaymentMethod] = useState<
    "cash" | "upi" | "card" | "bank_transfer" | "cheque" | "other"
  >("upi");
  const [notes, setNotes] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const renewIdemKeyRef = useRef<string | null>(null);
  const renewIdemDraftRef = useRef<string | null>(null);

  const currentPlan = plans.find((p) => p.id === selectedPlanId);

  // Determine whether renewal stacks onto an active non-expired contract
  const isActiveStacking = Boolean(
    currentMembership &&
      currentMembership.status === "active" &&
      currentMembership.endDate >= todayIST
  );

  const effectiveStartDate = useMemo(() => {
    if (isActiveStacking && currentMembership?.endDate) {
      const nextDay = new Date(currentMembership.endDate + "T00:00:00+05:30");
      nextDay.setDate(nextDay.getDate() + 1);
      return getISTDateString(nextDay);
    }
    return editableStartDate || todayIST;
  }, [isActiveStacking, currentMembership, editableStartDate, todayIST]);

  const computedEndDate = useMemo(() => {
    if (!currentPlan || !effectiveStartDate) return "";
    return calculateMembershipEndDate(effectiveStartDate, currentPlan.durationDays);
  }, [currentPlan, effectiveStartDate]);

  function handlePlanChange(planId: string) {
    setSelectedPlanId(planId);
    const plan = plans.find((p) => p.id === planId);
    if (plan) {
      setAmountPaid(plan.price);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    setError(null);

    if (!selectedPlanId) {
      setError("Please select a membership plan");
      return;
    }

    const safeAmount = Math.max(0, Number(amountPaid) || 0);
    const trimmedNotes = notes.trim();
    // Automatic dates belong to the RPC. A retry may see a newly stacked
    // contract or a different IST date after the original response was lost.
    const startDate = isActiveStacking ? undefined : editableStartDate || undefined;
    const draftSignature = JSON.stringify([
      gymId, branchId, memberId, selectedPlanId, startDate, safeAmount, paymentMethod, trimmedNotes,
    ]);
    submittingRef.current = true;
    setLoading(true);

    try {
      // Keep the key across a modal remount or tab reload. Never store the form or notes.
      let storageKey: string | undefined;
      if (!renewIdemKeyRef.current || renewIdemDraftRef.current !== draftSignature) {
        renewIdemKeyRef.current = typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : Array.from(crypto.getRandomValues(new Uint8Array(16))).join("-");
        renewIdemDraftRef.current = draftSignature;
      }
      try {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(draftSignature));
        storageKey = "renew:" + Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, "0")
        ).join("");
        renewIdemKeyRef.current = sessionStorage.getItem(storageKey) || renewIdemKeyRef.current;
        sessionStorage.setItem(storageKey, renewIdemKeyRef.current);
      } catch {
        // In restricted browsers the in-memory key still covers retries in the open form.
        storageKey = undefined;
      }

      const res = await renewMembershipAction({
        gymId,
        branchId,
        memberId,
        planId: selectedPlanId,
        startDate,
        amountPaid: safeAmount,
        paymentMethod,
        notes: trimmedNotes || undefined,
        paymentIdempotencyKey: renewIdemKeyRef.current,
      });

      if (!res || !res.success) {
        setError(res?.error || "Failed to renew membership");
        return;
      }

      if (storageKey) {
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          // A confirmed renewal must not be reported as failed if storage becomes unavailable.
        }
      }
      renewIdemKeyRef.current = null;
      renewIdemDraftRef.current = null;
      onClose();

      try {
        onSuccess?.({
          membershipId: res.membershipId!,
          paymentId: res.paymentId,
          paymentDate: res.paymentDate,
          agreedFee: res.agreedFee,
          planName: res.planName!,
          startDate: res.startDate!,
          endDate: res.endDate!,
          amountPaid: safeAmount,
          paymentMethod,
        });
      } catch {
        console.warn("Post-renewal callback warning");
      }

      setTimeout(() => {
        startTransition(() => router.refresh());
      }, 200);
    } catch {
      setError("Failed to renew membership");
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  }

  return (
    <ResponsiveMemberDialog
      isOpen={isOpen}
      onRequestClose={() => {
        if (!loading) onClose();
      }}
      title="Renew Membership"
      subtitle={`Purchase another membership period for ${memberName}.`}
      icon={<RefreshCw className="w-5 h-5" />}
      maxWidthClass="md:max-w-[760px]"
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
            form="renew-membership-form"
            disabled={loading || plans.length === 0}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 md:h-10 px-5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>Renew Membership</span>
          </button>
        </div>
      }
    >
      <form id="renew-membership-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="p-3 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[10px] text-xs font-medium"
          >
            {error}
          </div>
        )}

        {isPreviousPlanArchived && (
          <div className="p-3 bg-warning-bg border border-warning-border text-warning-foreground rounded-[10px] text-xs font-semibold">
            The previous plan for this membership was archived or updated. Please select an active
            plan below.
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.9fr)] gap-5 items-start">
          {/* Left Column: Renewal & Payment Controls */}
          <div className="space-y-4 min-w-0">
            {/* Section 1: Renewal Details */}
            <section className="space-y-3.5">
              <div className="border-b border-divider pb-1.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Renewal details
                </h3>
              </div>

              <div>
                <label
                  htmlFor="renew-plan-select"
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Renewal plan<span className="ml-0.5 text-destructive-foreground">*</span>
                </label>
                <select
                  id="renew-plan-select"
                  value={selectedPlanId}
                  onChange={(e) => handlePlanChange(e.target.value)}
                  required
                  className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id} className="bg-card text-foreground">
                      {p.name} — ₹{p.price.toLocaleString("en-IN")} ({p.durationDays} days)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* New Start Date: Read-only if active stacking, editable if expired/no active */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="renew-start-date"
                      className="text-sm font-medium text-foreground"
                    >
                      New start date{!isActiveStacking && <span className="ml-0.5 text-destructive-foreground">*</span>}
                    </label>
                    {isActiveStacking && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                        <Lock className="w-3 h-3" />
                        <span>Auto-stacked</span>
                      </span>
                    )}
                  </div>

                  {isActiveStacking ? (
                    <div
                      aria-readonly="true"
                      className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-muted/60 border border-border rounded-[10px] text-sm font-semibold text-foreground flex items-center gap-2 tabular-nums"
                    >
                      <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
                      <span>{formatDate(effectiveStartDate)}</span>
                    </div>
                  ) : (
                    <div className="relative flex items-center">
                      <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                      <input
                        id="renew-start-date"
                        type="date"
                        required
                        min={
                          currentMembership && currentMembership.status === "active"
                            ? todayIST
                            : undefined
                        }
                        value={editableStartDate ?? todayIST}
                        onChange={(e) => setEditableStartDate(e.target.value)}
                        className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                      />
                    </div>
                  )}
                </div>

                {/* New Expiry Date: Always read-only */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-medium text-foreground">New expiry date</span>
                    <span className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground">
                      <Lock className="w-3 h-3" />
                      <span>Auto-calculated</span>
                    </span>
                  </div>
                  <div
                    aria-readonly="true"
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-muted/60 border border-border rounded-[10px] text-sm font-semibold text-foreground flex items-center gap-2 tabular-nums"
                  >
                    <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span>{computedEndDate ? formatDate(computedEndDate) : "—"}</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Payment Details */}
            <section className="space-y-3.5">
              <div className="border-b border-divider pb-1.5 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">
                  Payment details
                </h3>
                {currentPlan && (
                  <span className="text-xs font-bold text-foreground tabular-nums lg:hidden">
                    Total: ₹{currentPlan.price.toLocaleString("en-IN")}
                  </span>
                )}
              </div>

              {currentPlan && (
                <div>
                  <span className="block text-sm font-medium text-foreground mb-1.5">
                    Payment option
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setAmountPaid(currentPlan.price)}
                      className={`min-h-[44px] md:min-h-0 md:h-10 px-2 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer flex items-center justify-center ${
                        amountPaid >= currentPlan.price
                          ? "bg-success-bg border-success-border text-success-foreground"
                          : "bg-card-elevated border-border text-muted-foreground hover:text-foreground hover:bg-hover"
                      }`}
                    >
                      Full Payment
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const half = Math.round((currentPlan.price / 2) * 100) / 100;
                        setAmountPaid(half > 0 ? half : 500);
                      }}
                      className={`min-h-[44px] md:min-h-0 md:h-10 px-2 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer flex items-center justify-center ${
                        amountPaid > 0 && amountPaid < currentPlan.price
                          ? "bg-warning-bg border-warning-border text-warning-foreground"
                          : "bg-card-elevated border-border text-muted-foreground hover:text-foreground hover:bg-hover"
                      }`}
                    >
                      Partial
                    </button>
                    <button
                      type="button"
                      onClick={() => setAmountPaid(0)}
                      className={`min-h-[44px] md:min-h-0 md:h-10 px-2 rounded-[10px] text-xs font-semibold border transition-colors cursor-pointer flex items-center justify-center ${
                        amountPaid === 0
                          ? "bg-accent border-primary text-accent-foreground"
                          : "bg-card-elevated border-border text-muted-foreground hover:text-foreground hover:bg-hover"
                      }`}
                    >
                      Pay Later
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="renew-amount-paid"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Amount collected (₹)
                  </label>
                  <div className="relative flex items-center">
                    <IndianRupee className="w-4 h-4 absolute left-3 text-muted-foreground pointer-events-none" />
                    <input
                      id="renew-amount-paid"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(Number(e.target.value))}
                      className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-bold text-foreground tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="renew-payment-method"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Payment method
                  </label>
                  <select
                    id="renew-payment-method"
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(
                        e.target.value as
                          | "cash"
                          | "upi"
                          | "card"
                          | "bank_transfer"
                          | "cheque"
                          | "other"
                      )
                    }
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                  >
                    <option value="upi" className="bg-card text-foreground">
                      UPI / GPay / PhonePe
                    </option>
                    <option value="cash" className="bg-card text-foreground">
                      Cash
                    </option>
                    <option value="card" className="bg-card text-foreground">
                      Card
                    </option>
                    <option value="bank_transfer" className="bg-card text-foreground">
                      Bank Transfer
                    </option>
                    <option value="cheque" className="bg-card text-foreground">
                      Cheque
                    </option>
                    <option value="other" className="bg-card text-foreground">
                      Other
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="renew-notes"
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Notes{" "}
                  <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                </label>
                <input
                  id="renew-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Festival offer, renewed for 3 months"
                  className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                />
              </div>
            </section>
          </div>

          {/* Right Column: Sticky Member + Live Contract & Balance Reconciliation */}
          <aside className="space-y-3.5 lg:sticky lg:top-0 lg:border-l lg:border-divider lg:pl-5 min-w-0">
            {/* Member & Current Contract Card */}
            <div className="p-3.5 rounded-[11px] bg-card-elevated border border-border space-y-3">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-accent text-accent-foreground border border-border flex items-center justify-center text-xs font-bold shrink-0">
                    {getInitials(memberName)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-foreground truncate">{memberName}</div>
                    {memberCode && (
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded-[6px] bg-muted text-[10.5px] font-semibold text-muted-foreground border border-border">
                        {memberCode}
                      </span>
                    )}
                    {memberPhone && (
                      <div className="text-xs text-muted-foreground truncate mt-0.5">{memberPhone}</div>
                    )}
                  </div>
                </div>
                {currentMembership && (
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                      currentMembership.status === "expired"
                        ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                        : "bg-success-bg text-success-foreground border-success-border"
                    }`}
                  >
                    {currentMembership.status === "expired" ? "Expired" : "Active"}
                  </span>
                )}
              </div>

              {currentMembership && (
                <div className="pt-2.5 border-t border-divider space-y-1.5 text-xs">
                  <div className="text-sm font-semibold text-foreground">
                    Current contract
                  </div>
                  <div className="flex items-center gap-2 min-w-0">
                    <Layers className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span className="font-semibold text-foreground truncate">
                      {currentMembership.planName}
                    </span>
                  </div>
                  <div className="text-muted-foreground tabular-nums">
                    Valid Till:{" "}
                    <span className="font-semibold text-foreground">
                      {formatDate(currentMembership.endDate)}
                    </span>
                    {typeof currentMembership.daysRemaining === "number" &&
                      currentMembership.status === "active" &&
                      currentMembership.daysRemaining >= 0 && (
                        <span className="ml-1.5 text-primary font-semibold">
                          ({currentMembership.daysRemaining}d left)
                        </span>
                      )}
                  </div>
                </div>
              )}
            </div>

            {/* Live Renewal & Balance Reconciliation Card */}
            {currentPlan && (
              <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2 text-xs sm:text-sm">
                <div className="text-sm font-semibold text-foreground pb-1 border-b border-divider">
                  Renewal summary
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Plan</span>
                  <span className="font-semibold text-foreground text-right truncate max-w-[160px]">
                    {currentPlan.name}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Duration</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {currentPlan.durationDays} days
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Validity</span>
                  <span className="font-semibold text-foreground text-right tabular-nums text-xs">
                    {formatDate(effectiveStartDate)} – {computedEndDate ? formatDate(computedEndDate) : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                  <span className="text-muted-foreground">Plan price</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    ₹{currentPlan.price.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Collected now</span>
                  <span className="font-bold text-success-foreground tabular-nums">
                    ₹{Math.max(0, Number(amountPaid) || 0).toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                  <span className="font-semibold text-foreground">Balance due</span>
                  <span
                    className={`text-base font-bold tabular-nums ${
                      amountPaid >= currentPlan.price
                        ? "text-success-foreground"
                        : "text-warning-foreground"
                    }`}
                  >
                    ₹{Math.max(0, currentPlan.price - (Number(amountPaid) || 0)).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            )}

            {/* Payment Status Callout */}
            {currentPlan && amountPaid >= currentPlan.price ? (
              <div className="text-xs font-semibold text-success-foreground bg-success-bg border border-success-border rounded-[11px] p-3 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Full renewal payment received. Balance due: ₹0.</span>
              </div>
            ) : currentPlan && amountPaid > 0 && amountPaid < currentPlan.price ? (
              <div className="text-xs font-semibold text-warning-foreground bg-warning-bg border border-warning-border rounded-[11px] p-3 flex items-start gap-2">
                <IndianRupee className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Partial payment: Remaining dues ₹
                  {(currentPlan.price - amountPaid).toLocaleString("en-IN")}.
                </span>
              </div>
            ) : currentPlan && amountPaid === 0 ? (
              <div className="text-xs font-semibold text-accent-foreground bg-accent border border-primary/25 rounded-[11px] p-3 flex items-start gap-2">
                <IndianRupee className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Pay Later: Renewal active immediately. Full fee of ₹
                  {currentPlan.price.toLocaleString("en-IN")} tracked as pending dues.
                </span>
              </div>
            ) : null}
          </aside>
        </div>
      </form>
    </ResponsiveMemberDialog>
  );
}
