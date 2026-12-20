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
      maxWidthClass="md:max-w-[700px]"
      footer={
        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="h-10 sm:h-11 px-4 rounded-xl border border-border bg-card hover:bg-muted text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="assign-membership-form"
            disabled={loading || availablePlans.length === 0 || !selectedMember}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 h-10 sm:h-11 px-5 rounded-xl bg-primary hover:opacity-95 text-primary-foreground text-sm font-bold shadow-md shadow-primary/20 transition-all disabled:opacity-50 cursor-pointer"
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
      <form id="assign-membership-form" onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div
            role="alert"
            className="p-3 bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 rounded-xl text-xs font-semibold"
          >
            {error}
          </div>
        )}

        {/* Section 1: Member */}
        <section className="space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Member
          </h3>

          {selectedMember && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/35 border border-border">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-primary/15 text-primary border border-primary/25 flex items-center justify-center text-xs font-bold shrink-0">
                  {getInitials(selectedMember.fullName)}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-foreground truncate">
                    {selectedMember.fullName}
                  </div>
                  <div className="text-xs text-muted-foreground truncate">
                    {selectedMember.phone}
                    {selectedMember.branchName ? ` · ${selectedMember.branchName}` : ""}
                  </div>
                </div>
              </div>
              <span className="shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                Ready to Assign
              </span>
            </div>
          )}

          {(!initialMemberId || members.length > 1) && (
            <div className="space-y-2">
              {members.length > 5 && (
                <div className="relative">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
                  <input
                    type="text"
                    aria-label="Search member by name or phone"
                    placeholder="Search member by name or phone..."
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    className="w-full h-10 pl-9 pr-3 bg-muted/40 border border-input rounded-xl text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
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
                className="w-full h-11 px-3.5 bg-muted/40 border border-input rounded-xl text-sm font-semibold text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
              >
                {filteredMembers.length === 0 ? (
                  <option value="">No matching members</option>
                ) : (
                  filteredMembers.map((m) => (
                    <option key={m.id} value={m.id} className="bg-popover text-popover-foreground">
                      {m.fullName} ({m.phone}) {m.branchName ? `• ${m.branchName}` : ""}
                    </option>
                  ))
                )}
              </select>
            </div>
          )}
        </section>

        {/* Section 2: Membership Details */}
        <section className="space-y-3">
          <div className="border-b border-border/70 pb-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Membership Details
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
            <div>
              <label
                htmlFor="assign-plan-select"
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Membership Plan <span className="text-rose-500">*</span>
              </label>
              {availablePlans.length === 0 ? (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 rounded-xl text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>No active plans for this member&apos;s branch.</span>
                </div>
              ) : (
                <select
                  id="assign-plan-select"
                  value={effectivePlanId}
                  onChange={(e) => handleSelectPlan(e.target.value)}
                  required
                  className="w-full h-11 px-3.5 bg-muted/40 border border-input rounded-xl text-sm font-semibold text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
                >
                  {availablePlans.map((p) => (
                    <option key={p.id} value={p.id} className="bg-popover text-popover-foreground">
                      {p.name} — ₹{p.price.toLocaleString("en-IN")} ({p.durationDays} days)
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Selected Plan Details Card */}
            {currentPlan && (
              <div className="p-3 rounded-xl bg-muted/30 border border-border flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-primary/12 text-primary flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-foreground truncate">
                      {currentPlan.name}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {currentPlan.durationDays} days validity
                    </div>
                  </div>
                </div>
                <div className="text-sm font-bold text-primary tabular-nums shrink-0">
                  ₹{currentPlan.price.toLocaleString("en-IN")}
                </div>
              </div>
            )}
          </div>

          {/* Start Date & Read-only Auto-calculated Expiry Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="assign-start-date"
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Start Date <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3.5 pointer-events-none" />
                <input
                  id="assign-start-date"
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full h-11 pl-10 pr-3.5 bg-muted/40 border border-input rounded-xl text-sm font-semibold text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold text-foreground">Expiry Date</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                  <Lock className="w-3 h-3" />
                  <span>Auto-calculated</span>
                </span>
              </div>
              <div
                aria-readonly="true"
                className="w-full h-11 px-3.5 bg-muted/50 border border-border rounded-xl text-sm font-semibold text-foreground flex items-center gap-2 tabular-nums"
              >
                <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
                <span>{calculatedEndDate ? formatDate(calculatedEndDate) : "—"}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Payment Information */}
        <section className="space-y-3">
          <div className="border-b border-border/70 pb-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Payment Information
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-start">
            <div className="md:col-span-7 space-y-3">
              <div>
                <span className="block text-xs font-semibold text-foreground mb-1.5">
                  Payment Option <span className="text-rose-500">*</span>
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
                        className={`h-10 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-center ${
                          active
                            ? "bg-primary/12 border-primary text-primary shadow-2xs"
                            : "bg-muted/30 border-border text-muted-foreground hover:text-foreground hover:bg-muted/60"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="assign-amount-paid"
                    className="block text-xs font-semibold text-foreground mb-1.5"
                  >
                    Amount Collected (₹)
                  </label>
                  <div className="relative">
                    <IndianRupee className="w-4 h-4 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
                    <input
                      id="assign-amount-paid"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      value={amountPaidStr}
                      onChange={(e) => setAmountPaidOverride(e.target.value)}
                      placeholder={currentPlan ? String(currentPlan.price) : "0"}
                      className="w-full h-10 pl-9 pr-3 bg-muted/40 border border-input rounded-xl text-sm font-bold text-foreground tabular-nums focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="assign-payment-method"
                    className="block text-xs font-semibold text-foreground mb-1.5"
                  >
                    Payment Method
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
                    className="w-full h-10 px-3 bg-muted/40 border border-input rounded-xl text-sm font-semibold text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer"
                  >
                    <option value="upi" className="bg-popover text-popover-foreground">
                      UPI / GPay / PhonePe
                    </option>
                    <option value="cash" className="bg-popover text-popover-foreground">
                      Cash
                    </option>
                    <option value="card" className="bg-popover text-popover-foreground">
                      Card
                    </option>
                    <option value="bank_transfer" className="bg-popover text-popover-foreground">
                      Bank Transfer
                    </option>
                    <option value="cheque" className="bg-popover text-popover-foreground">
                      Cheque
                    </option>
                    <option value="other" className="bg-popover text-popover-foreground">
                      Other
                    </option>
                  </select>
                </div>
              </div>
            </div>

            {/* Payment Summary Card */}
            <div className="md:col-span-5 rounded-xl border border-border bg-muted/25 overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-border/70 flex items-center gap-2 text-xs font-bold text-foreground">
                <Receipt className="w-3.5 h-3.5 text-primary" />
                <span>Payment Summary</span>
              </div>
              <div className="p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Plan Price</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    ₹{planPrice.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Amount Paid</span>
                  <span className="font-semibold text-foreground tabular-nums">
                    ₹{numPaid.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className="mt-1 p-2.5 rounded-lg bg-primary/12 border border-primary/20 flex items-center justify-between">
                  <span className="font-bold text-primary">Balance Due</span>
                  <span className="font-bold text-primary tabular-nums">
                    ₹{balanceDue.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="assign-notes"
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Notes <span className="text-muted-foreground font-normal">(optional)</span>
            </label>
            <input
              id="assign-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Payment mode reference or enrollment note..."
              className="w-full h-10 px-3.5 bg-muted/40 border border-input rounded-xl text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
            />
          </div>
        </section>
      </form>
    </ResponsiveMemberDialog>
  );
}
