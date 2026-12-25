"use client";

import { useState, useMemo, useRef, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  UserPlus,
  Loader2,
  IndianRupee,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Receipt,
  Search,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { assignMembershipAction } from "@/lib/actions/memberships";
import { assignMembershipSchema } from "@/lib/validations/memberships";
import { getTodayIST, calculateMembershipEndDate, formatDate } from "@/lib/utils";

export interface AssignableMember {
  id: string;
  fullName: string;
  phone: string;
  branchId: string;
  branchName?: string;
}

export interface AssignablePlan {
  id: string;
  name: string;
  price: number;
  durationDays: number;
  branchId: string;
  isActive: boolean;
}

interface AssignMembershipModalProps {
  gymId: string;
  members: AssignableMember[];
  plans: AssignablePlan[];
  initialMemberId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (result: {
    memberName: string;
    planName: string;
    amountPaid: number;
    startDate: string;
    endDate: string;
  }) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function createAssignIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `assign-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function AssignMembershipModal({
  gymId,
  members,
  plans,
  initialMemberId,
  isOpen,
  onClose,
  onSuccess,
}: AssignMembershipModalProps) {
  const router = useRouter();
  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    initialMemberId || members[0]?.id || ""
  );
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [startDate, setStartDate] = useState<string>(getTodayIST());
  const [amountPaidOverride, setAmountPaidOverride] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<
    "cash" | "upi" | "card" | "bank_transfer" | "cheque" | "other"
  >("upi");
  const [notes, setNotes] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const assignIdemKeyRef = useRef<string | null>(null);
  const assignIdemDraftRef = useRef<string | null>(null);

  const filteredMembers = useMemo(() => {
    if (!memberSearch.trim()) return members;
    const term = memberSearch.toLowerCase().trim();
    return members.filter(
      (m) => m.fullName.toLowerCase().includes(term) || m.phone.includes(term)
    );
  }, [members, memberSearch]);

  const selectedMember = members.find((m) => m.id === selectedMemberId);

  const availablePlans = useMemo(() => {
    return plans.filter((p) => {
      if (!p.isActive) return false;
      if (selectedMember && p.branchId !== selectedMember.branchId) {
        return false;
      }
      return true;
    });
  }, [plans, selectedMember]);

  const effectivePlanId =
    selectedPlanId && availablePlans.some((p) => p.id === selectedPlanId)
      ? selectedPlanId
      : availablePlans[0]?.id || "";
  const currentPlan = availablePlans.find((p) => p.id === effectivePlanId);

  const amountPaidStr =
    amountPaidOverride !== null
      ? amountPaidOverride
      : currentPlan
      ? String(currentPlan.price)
      : "0";

  const numPaid = Math.max(0, parseFloat(amountPaidStr) || 0);
  const planPrice = currentPlan?.price ?? 0;
  const balanceDue = Math.max(0, Math.round((planPrice - numPaid) * 100) / 100);

  // Derived payment status (never independently editable)
  const derivedPaymentMode: "full" | "partial" | "later" =
    numPaid === 0 ? "later" : numPaid >= planPrice ? "full" : "partial";

  const calculatedEndDate =
    currentPlan && startDate
      ? calculateMembershipEndDate(startDate, currentPlan.durationDays)
      : "";

  function handleSelectPlan(planId: string) {
    setSelectedPlanId(planId);
    const plan = availablePlans.find((p) => p.id === planId);
    if (plan) {
      setAmountPaidOverride(String(plan.price));
    }
  }

  function handleSelectPaymentPreset(preset: "full" | "partial" | "later") {
    if (!currentPlan) return;
    if (preset === "full") {
      setAmountPaidOverride(String(currentPlan.price));
    } else if (preset === "partial") {
      const half = Math.round((currentPlan.price / 2) * 100) / 100;
      setAmountPaidOverride(String(half > 0 ? half : 0));
    } else {
      setAmountPaidOverride("0");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    setError(null);

    if (!selectedMember) {
      setError("Please select a member to assign the membership to");
      return;
    }
    if (!currentPlan) {
      setError("Please select an active membership plan");
      return;
    }

    const parsedAmount = parseFloat(amountPaidStr);
    const safeAmount = isNaN(parsedAmount) ? 0 : parsedAmount;
    if (safeAmount < 0) {
      setError("Amount paid cannot be negative");
      return;
    }

    const trimmedNotes = notes.trim();
    const draftSignature = `${selectedMember.id}|${currentPlan.id}|${startDate}|${safeAmount}|${paymentMethod}|${trimmedNotes}`;
    if (!assignIdemKeyRef.current || assignIdemDraftRef.current !== draftSignature) {
      assignIdemKeyRef.current = createAssignIdempotencyKey();
      assignIdemDraftRef.current = draftSignature;
    }

    const parsed = assignMembershipSchema.safeParse({
      gymId,
      branchId: selectedMember.branchId,
      memberId: selectedMember.id,
      planId: currentPlan.id,
      startDate,
      amountPaid: safeAmount,
      paymentMethod,
      notes: trimmedNotes || undefined,
      paymentIdempotencyKey: assignIdemKeyRef.current,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Invalid membership assignment data");
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    try {
      const res = await assignMembershipAction(parsed.data);
      if (!res || !res.success) {
        setError(res?.error || "Failed to assign membership");
        return;
      }

      assignIdemKeyRef.current = null;
      assignIdemDraftRef.current = null;
      onClose();
      try {
        onSuccess?.({
          memberName: selectedMember.fullName,
          planName: currentPlan.name,
          amountPaid: safeAmount,
          startDate: res.startDate!,
          endDate: res.endDate!,
        });
      } catch {
        console.warn("Post-assign callback warning");
      }

      setTimeout(() => {
        startTransition(() => router.refresh());
      }, 200);
    } catch {
      setError("Failed to assign membership");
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
      title="Assign Membership"
      subtitle="Give a membership plan to a member."
      icon={<UserPlus className="w-5 h-5" />}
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
            form="assign-membership-form"
            disabled={loading || availablePlans.length === 0 || !selectedMember}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 md:h-10 px-5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>Assign Membership</span>
          </button>
        </div>
      }
    >
      <form id="assign-membership-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="p-3 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[10px] text-xs font-medium"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.9fr)] gap-5 items-start">
          {/* Left Column: Member, Plan & Payment Controls */}
          <div className="space-y-4 min-w-0">
            {/* Section 1: Member */}
            <section className="space-y-2.5">
              <div className="border-b border-divider pb-1.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Member
                </h3>
              </div>

              {(!initialMemberId || members.length > 1) ? (
                <div className="space-y-2">
                  {members.length > 5 && (
                    <div className="relative flex items-center">
                      <Search className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                      <input
                        type="text"
                        aria-label="Search member by name or phone"
                        placeholder="Search member by name or phone..."
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                      />
                    </div>
                  )}
                  <select
                    aria-label="Select member"
                    value={selectedMemberId}
                    onChange={(e) => {
                      setSelectedMemberId(e.target.value);
                      setSelectedPlanId("");
                      setAmountPaidOverride(null);
                    }}
                    required
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                  >
                    {filteredMembers.length === 0 ? (
                      <option value="" className="bg-card text-foreground">No matching members</option>
                    ) : (
                      filteredMembers.map((m) => (
                        <option key={m.id} value={m.id} className="bg-card text-foreground">
                          {m.fullName} ({m.phone}) {m.branchName ? `• ${m.branchName}` : ""}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              ) : selectedMember ? (
                <div className="flex items-center justify-between gap-3 p-3 rounded-[11px] bg-card-elevated border border-border">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-accent text-accent-foreground border border-border flex items-center justify-center text-xs font-bold shrink-0">
                      {getInitials(selectedMember.fullName)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground truncate">
                        {selectedMember.fullName}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {selectedMember.phone}
                        {selectedMember.branchName ? ` · ${selectedMember.branchName}` : ""}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>

            {/* Section 2: Membership Details */}
            <section className="space-y-3.5">
              <div className="border-b border-divider pb-1.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Membership details
                </h3>
              </div>

              <div>
                <label
                  htmlFor="assign-plan-select"
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Membership plan<span className="ml-0.5 text-destructive-foreground">*</span>
                </label>
                {availablePlans.length === 0 ? (
                  <div className="p-3 bg-warning-bg border border-warning-border text-warning-foreground rounded-[10px] text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>No active plans for this member&apos;s branch.</span>
                  </div>
                ) : (
                  <select
                    id="assign-plan-select"
                    value={effectivePlanId}
                    onChange={(e) => handleSelectPlan(e.target.value)}
                    required
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                  >
                    {availablePlans.map((p) => (
                      <option key={p.id} value={p.id} className="bg-card text-foreground">
                        {p.name} — ₹{p.price.toLocaleString("en-IN")} ({p.durationDays} days)
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Start Date & Read-only Auto-calculated Expiry Date */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="assign-start-date"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Start date<span className="ml-0.5 text-destructive-foreground">*</span>
                  </label>
                  <div className="relative flex items-center">
                    <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                    <input
                      id="assign-start-date"
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-medium text-foreground">Expiry date</span>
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
                    <span>{calculatedEndDate ? formatDate(calculatedEndDate) : "—"}</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 3: Payment Information */}
            <section className="space-y-3.5">
              <div className="border-b border-divider pb-1.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Payment information
                </h3>
              </div>

              <div className="space-y-3.5">
                <div>
                  <span className="block text-sm font-medium text-foreground mb-1.5">
                    Payment option<span className="ml-0.5 text-destructive-foreground">*</span>
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "full" as const, label: "Full Payment" },
                      { id: "partial" as const, label: "Partial" },
                      { id: "later" as const, label: "Pay Later" },
                    ].map((opt) => {
                      const active = derivedPaymentMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectPaymentPreset(opt.id)}
                          className={`min-h-[44px] md:min-h-0 md:h-10 px-2.5 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center ${
                            active
                              ? "bg-accent border-primary text-accent-foreground"
                              : "bg-card-elevated border-border text-muted-foreground hover:text-foreground hover:bg-hover"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="assign-amount-paid"
                      className="block text-sm font-medium text-foreground mb-1.5"
                    >
                      Amount collected (₹)
                    </label>
                    <div className="relative flex items-center">
                      <IndianRupee className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                      <input
                        id="assign-amount-paid"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="any"
                        value={amountPaidStr}
                        onChange={(e) => setAmountPaidOverride(e.target.value)}
                        placeholder={currentPlan ? String(currentPlan.price) : "0"}
                        className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-bold text-foreground tabular-nums placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="assign-payment-method"
                      className="block text-sm font-medium text-foreground mb-1.5"
                    >
                      Payment method
                    </label>
                    <select
                      id="assign-payment-method"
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
              </div>

              <div>
                <label
                  htmlFor="assign-notes"
                  className="block text-sm font-medium text-foreground mb-1.5"
                >
                  Notes{" "}
                  <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                </label>
                <input
                  id="assign-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Payment mode reference or enrollment note..."
                  className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                />
              </div>
            </section>
          </div>

          {/* Right Column: Sticky Validity & Payment Reconciliation Card */}
          <aside className="space-y-3.5 lg:sticky lg:top-0 lg:border-l lg:border-divider lg:pl-5 min-w-0">
            {selectedMember && (
              <div className="p-3.5 rounded-[11px] bg-card-elevated border border-border space-y-2.5">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-accent text-accent-foreground border border-border flex items-center justify-center text-xs font-bold shrink-0">
                      {getInitials(selectedMember.fullName)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-foreground truncate">
                        {selectedMember.fullName}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {selectedMember.phone}
                        {selectedMember.branchName ? ` · ${selectedMember.branchName}` : ""}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="pt-2 border-t border-divider flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Status
                  </span>
                  <span className="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-success-bg text-success-foreground border border-success-border">
                    Ready to Assign
                  </span>
                </div>
              </div>
            )}

            {/* Validity & Plan Preview Card */}
            {currentPlan && (
              <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2 text-xs sm:text-sm">
                <div className="flex items-center gap-2 pb-1.5 border-b border-divider text-sm font-semibold text-foreground">
                  <Calendar className="w-3.5 h-3.5 text-primary" />
                  <span>Validity preview</span>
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
                  <span className="text-muted-foreground">Period</span>
                  <span className="font-semibold text-foreground text-right tabular-nums text-xs">
                    {startDate ? formatDate(startDate) : "—"} –{" "}
                    {calculatedEndDate ? formatDate(calculatedEndDate) : "—"}
                  </span>
                </div>
              </div>
            )}

            {/* Payment Summary Callout Card */}
            <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-divider">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Receipt className="w-3.5 h-3.5 text-primary" />
                  <span>Payment summary</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                    derivedPaymentMode === "full"
                      ? "bg-success-bg text-success-foreground border-success-border"
                      : derivedPaymentMode === "partial"
                      ? "bg-warning-bg text-warning-foreground border-warning-border"
                      : "bg-accent text-accent-foreground border-primary/25"
                  }`}
                >
                  {derivedPaymentMode === "full"
                    ? "Full"
                    : derivedPaymentMode === "partial"
                    ? "Partial"
                    : "Pay Later"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Plan Price</span>
                <span className="font-semibold text-foreground tabular-nums">
                  ₹{planPrice.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Amount Paid</span>
                <span className="font-bold text-success-foreground tabular-nums">
                  ₹{numPaid.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                <span className="font-semibold text-foreground">Balance Due</span>
                <span
                  className={`text-base font-bold tabular-nums ${
                    balanceDue === 0 ? "text-success-foreground" : "text-warning-foreground"
                  }`}
                >
                  ₹{balanceDue.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          </aside>
        </div>
      </form>
    </ResponsiveMemberDialog>
  );
}
