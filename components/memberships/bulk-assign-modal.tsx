"use client";

import { useState, useMemo, useEffect, useRef, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Users,
  X,
  Loader2,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  IndianRupee,
  ShieldCheck,
  Building2,
} from "lucide-react";
import { bulkAssignMembershipsAction, SkippedBulkMember } from "@/lib/actions/memberships";
import { getTodayIST, calculateMembershipEndDate, formatDate } from "@/lib/utils";

export interface AssignableUnassignedMember {
  id: string;
  fullName: string;
  phone: string;
  branchId: string;
  branchName: string;
  createdAt?: string;
}

export interface PlanOptionItem {
  id: string;
  name: string;
  price: number;
  durationDays: number;
  branchId: string;
  isActive: boolean;
}

interface BulkAssignModalProps {
  gymId: string;
  selectedMembers: AssignableUnassignedMember[];
  plans: PlanOptionItem[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function BulkAssignModal(props: BulkAssignModalProps) {
  if (!props.isOpen) return null;
  return <BulkAssignModalInner {...props} />;
}

function BulkAssignModalInner({
  gymId,
  selectedMembers,
  plans,
  onClose,
  onSuccess,
}: BulkAssignModalProps) {
  // 1. All React Hooks declared strictly at the top of the component
  const router = useRouter();
  const dialogRef = useRef<HTMLDivElement>(null);
  const handleCloseRef = useRef<() => void>(() => {});
  const loadingRef = useRef<boolean>(false);
  const [startDate, setStartDate] = useState<string>(() => getTodayIST());
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [skippedList, setSkippedList] = useState<SkippedBulkMember[]>([]);
  const [assignedCount, setAssignedCount] = useState<number | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");

  // Branch consistency check
  const firstBranchId = selectedMembers[0]?.branchId || "";
  const firstBranchName = selectedMembers[0]?.branchName || "Main Branch";

  const hasBranchMismatch = useMemo(() => {
    return selectedMembers.some((m) => m.branchId !== firstBranchId);
  }, [selectedMembers, firstBranchId]);

  // Filter plans strictly for this branch and active only
  const availablePlans = useMemo(() => {
    return plans.filter(
      (p) => p.isActive && (!p.branchId || p.branchId === firstBranchId)
    );
  }, [plans, firstBranchId]);

  // Derive active plan selection without triggering synchronous effects
  const effectivePlanId = useMemo(() => {
    if (selectedPlanId && availablePlans.some((p) => p.id === selectedPlanId)) {
      return selectedPlanId;
    }
    return availablePlans[0]?.id || "";
  }, [availablePlans, selectedPlanId]);

  // Selected plan calculation
  const selectedPlan = useMemo(() => {
    return availablePlans.find((p) => p.id === effectivePlanId) || null;
  }, [availablePlans, effectivePlanId]);

  // Compute live expiry preview
  const todayIST = getTodayIST();
  const calculatedEndDate = useMemo(() => {
    return selectedPlan
      ? calculateMembershipEndDate(startDate, selectedPlan.durationDays)
      : "";
  }, [selectedPlan, startDate]);

  const isHistoricalExpired = calculatedEndDate ? calculatedEndDate < todayIST : false;

  function handleClose() {
    const shouldRefresh = assignedCount !== null && assignedCount > 0;
    setError(null);
    setSkippedList([]);
    setAssignedCount(null);
    onClose();
    if (shouldRefresh) {
      setTimeout(() => {
        startTransition(() => {
          router.refresh();
        });
      }, 150);
    }
  }

  useEffect(() => {
    handleCloseRef.current = handleClose;
    loadingRef.current = loading;
  });

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    if (dialogRef.current && !dialogRef.current.contains(document.activeElement)) {
      dialogRef.current.focus({ preventScroll: true });
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!loadingRef.current) {
          handleCloseRef.current();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  async function handleAssign() {
    if (!effectivePlanId || !selectedPlan) {
      setError("Please select a valid membership plan");
      return;
    }

    if (hasBranchMismatch) {
      setError("Selected members belong to multiple branches. Please filter by one branch to assign plans.");
      return;
    }

    if (selectedMembers.length === 0) {
      setError("No members selected for assignment");
      return;
    }

    setLoading(true);
    setError(null);
    setSkippedList([]);

    let res;
    try {
      res = await bulkAssignMembershipsAction({
        gymId,
        branchId: firstBranchId,
        memberIds: selectedMembers.map((m) => m.id),
        planId: effectivePlanId,
        startDate,
      });
    } catch {
      setError("Failed to assign membership contracts");
      setLoading(false);
      return;
    }

    if (!res || !res.success) {
      setError(res?.error || "Failed to assign membership contracts");
      setLoading(false);
      return;
    }

    setLoading(false);
    setAssignedCount(res.assignedCount);
    setSkippedList(res.skippedMembers || []);
    if (res.assignedCount > 0) {
      try {
        onSuccess();
      } catch {
        console.warn("Post-assignment callback warning");
      }
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-assign-title"
      className="fixed inset-0 z-[80] flex items-end md:items-center justify-center p-0 md:p-5 bg-black/60 backdrop-blur-[2px] animate-in fade-in duration-150 motion-reduce:animate-none"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative w-full max-h-[90dvh] md:max-h-[calc(100dvh-40px)] md:max-w-[92vw] lg:max-w-[680px] bg-card text-foreground border-t border-border md:border md:border-border/90 rounded-t-[20px] md:rounded-[14px] shadow-[var(--shadow-popover)] flex flex-col overflow-hidden focus:outline-none animate-in slide-in-from-bottom-4 md:slide-in-from-bottom-0 md:zoom-in-[0.98] duration-150 motion-reduce:animate-none"
      >
        {/* Mobile bottom-sheet handle indicator */}
        <div
          aria-hidden="true"
          className="md:hidden w-9 h-1 rounded-full bg-border-strong/70 mx-auto mt-2 mb-0.5 shrink-0"
        />

        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-5 md:py-3.5 lg:px-6 lg:py-4 border-b border-border/80 bg-card shrink-0">
          <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-[10px] bg-accent text-accent-foreground border border-border/80 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4 md:w-5 md:h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3
                id="bulk-assign-title"
                className="text-base sm:text-lg font-semibold tracking-tight text-foreground truncate"
              >
                Bulk Assign Membership Plan
              </h3>
              <p className="text-sm font-normal text-muted-foreground truncate mt-0.5">
                Assign contracts to {selectedMembers.length} selected member(s)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            className="min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] md:h-[34px] md:w-[34px] -mr-1.5 md:-mr-1 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 md:px-5 md:py-4 lg:px-6 lg:py-5 space-y-3.5 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border-strong/80 hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/50">
          {/* Completion Feedback */}
          {assignedCount !== null ? (
            <div className="space-y-3.5">
              <div className="p-4 rounded-[11px] bg-success-bg border border-success-border text-success-foreground">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>Assignment Complete</span>
                </div>
                <p className="text-xs mt-1 text-foreground">
                  Successfully assigned <strong>{assignedCount}</strong> membership contract(s) on{" "}
                  <strong>{selectedPlan?.name}</strong>.
                </p>
              </div>

              {skippedList.length > 0 && (
                <div className="p-3.5 rounded-[11px] bg-warning-bg border border-warning-border text-warning-foreground text-xs">
                  <div className="font-semibold flex items-center gap-1.5 mb-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{skippedList.length} member(s) were skipped:</span>
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1.5 pr-1">
                    {skippedList.map((s) => (
                      <div
                        key={s.memberId}
                        className="flex flex-col sm:flex-row sm:justify-between text-xs border-b border-warning-border/40 pb-1"
                      >
                        <span className="font-semibold text-foreground">{s.fullName}</span>
                        <span className="text-warning-foreground">{s.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              {error && (
                <div
                  role="alert"
                  className="p-3 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[10px] text-xs font-medium"
                >
                  {error}
                </div>
              )}

              {hasBranchMismatch ? (
                <div className="p-3.5 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[11px] text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    The selected members belong to multiple branches. Please filter by a single branch to bulk assign plans.
                  </span>
                </div>
              ) : availablePlans.length === 0 ? (
                <div className="p-3.5 bg-warning-bg border border-warning-border text-warning-foreground rounded-[11px] text-xs">
                  No active membership plans found for branch <strong>{firstBranchName}</strong>. Please create an active plan in the Plans tab first.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(250px,0.9fr)] gap-5 items-start">
                  {/* Left Column: Plan & Start Date Controls */}
                  <div className="space-y-4 min-w-0">
                    {/* Branch Context Tag */}
                    <div className="flex items-center gap-2 px-3 py-2 bg-card-elevated rounded-[10px] border border-border text-xs">
                      <Building2 className="w-4 h-4 text-primary shrink-0" />
                      <span className="text-muted-foreground">Branch Context:</span>
                      <span className="font-semibold text-foreground">{firstBranchName}</span>
                    </div>

                    {/* Plan Selector */}
                    <div>
                      <label
                        htmlFor="bulk-assign-plan"
                        className="block text-sm font-medium text-foreground mb-1.5"
                      >
                        Select membership plan<span className="ml-0.5 text-destructive-foreground">*</span>
                      </label>
                      <select
                        id="bulk-assign-plan"
                        value={effectivePlanId}
                        onChange={(e) => setSelectedPlanId(e.target.value)}
                        className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                      >
                        {availablePlans.map((p) => (
                          <option key={p.id} value={p.id} className="bg-card text-foreground">
                            {p.name} — ₹{p.price.toLocaleString("en-IN")} ({p.durationDays} Days)
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Start Date */}
                    <div>
                      <label
                        htmlFor="bulk-assign-start-date"
                        className="block text-sm font-medium text-foreground mb-1.5"
                      >
                        Contract start date<span className="ml-0.5 text-destructive-foreground">*</span>
                      </label>
                      <div className="relative flex items-center">
                        <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                        <input
                          id="bulk-assign-start-date"
                          type="date"
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          required
                          className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 bg-input-bg border border-input rounded-[10px] text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                        />
                      </div>
                      <span className="text-xs text-muted-foreground mt-1 block">
                        Supports past dates for gym migration history or future dates.
                      </span>
                    </div>
                  </div>

                  {/* Right Column: Live Expiry & Contract Preview Box */}
                  <aside className="space-y-3 lg:sticky lg:top-0 lg:border-l lg:border-divider lg:pl-5 min-w-0">
                    {selectedPlan && (
                      <div className="p-3.5 rounded-[11px] bg-card-elevated border border-border space-y-2 text-xs sm:text-sm">
                        <div className="text-sm font-semibold text-foreground flex items-center justify-between gap-2 pb-1.5 border-b border-divider">
                          <span>Contract preview</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${
                              isHistoricalExpired
                                ? "bg-warning-bg text-warning-foreground border-warning-border"
                                : "bg-success-bg text-success-foreground border-success-border"
                            }`}
                          >
                            {isHistoricalExpired ? "Historical / Expired" : "Active Contract"}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">Target Members</span>
                          <span className="font-semibold text-foreground tabular-nums">
                            {selectedMembers.length} members
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">Plan Duration</span>
                          <span className="font-semibold text-foreground tabular-nums">
                            {selectedPlan.durationDays} Days
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">Plan Price</span>
                          <span className="font-semibold text-foreground tabular-nums">
                            ₹{selectedPlan.price.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">Calculated End Date</span>
                          <span className="font-semibold text-foreground tabular-nums">
                            {formatDate(calculatedEndDate)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                          <span className="font-semibold text-foreground">Total Dues Created</span>
                          <span className="text-base font-bold text-foreground tabular-nums">
                            ₹{(selectedPlan.price * selectedMembers.length).toLocaleString("en-IN")}
                          </span>
                        </div>

                        {/* Financial Invariant Notice */}
                        <div className="pt-2 border-t border-divider flex items-start gap-2 text-xs text-muted-foreground leading-relaxed">
                          <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                          <span>
                            Creates individual membership contracts with pending dues equal to plan price (₹
                            {selectedPlan.price.toLocaleString("en-IN")}). <strong>No payment records will be created.</strong>
                          </span>
                        </div>
                      </div>
                    )}
                  </aside>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tinted Footer */}
        {(assignedCount !== null || (!hasBranchMismatch && availablePlans.length > 0)) && (
          <div className="shrink-0 border-t border-border/80 bg-muted/35 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5 md:py-3 lg:px-6 lg:py-4 flex flex-wrap items-center justify-end gap-2.5">
            {assignedCount !== null ? (
              <button
                type="button"
                onClick={handleClose}
                className="min-h-[44px] md:min-h-0 md:h-10 w-full sm:w-auto px-5 bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-sm rounded-[10px] transition-colors cursor-pointer"
              >
                Done
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={loading}
                  className="min-h-[44px] md:min-h-0 md:h-10 px-4 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAssign}
                  disabled={loading || !selectedPlan || hasBranchMismatch}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-2 min-h-[44px] md:min-h-0 md:h-10 px-5 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold rounded-[10px] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
                  <span>Assign to {selectedMembers.length} Member(s)</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
