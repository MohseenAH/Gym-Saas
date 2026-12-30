"use client";

import { useState, useMemo, useRef, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  UserPlus,
  Loader2,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Search,
  Wallet,
  Clock,
  Banknote,
  Smartphone,
  CreditCard,
  Landmark,
  FileSpreadsheet,
  MoreHorizontal,
  Check,
  X,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import {
  CurrencyInput,
  DateInput,
  FormField,
  NativeSelect,
  TextInput,
} from "@/components/ui/form-field";
import { RadioChipGroup, RadioTileGroup } from "@/components/ui/choice-group";
import { assignMembershipAction } from "@/lib/actions/memberships";
import { assignMembershipSchema } from "@/lib/validations/memberships";
import {
  getTodayIST,
  calculateMembershipEndDate,
  formatDate,
} from "@/lib/utils";

export interface AssignableMember {
  id: string;
  fullName: string;
  phone: string;
  branchId: string;
  branchName?: string;
}

export interface MemberLifecycleContractRef {
  memberId: string;
  status: "active" | "expired" | "frozen" | "cancelled";
  isUpcoming?: boolean;
  isExpiringSoon?: boolean;
}

export interface MemberAssignmentEligibility {
  eligible: boolean;
  reason?:
    | "active"
    | "expiring_soon"
    | "upcoming"
    | "frozen"
    | "expired";
  message?: string;
}

const INELIGIBLE_PRIORITY: Record<
  NonNullable<MemberAssignmentEligibility["reason"]>,
  number
> = {
  active: 5,
  expiring_soon: 4,
  upcoming: 3,
  frozen: 2,
  expired: 1,
};

/**
 * Computes authoritative membership assignment eligibility per member.
 * - Excludes members with any `active`, `expiring_soon`, `upcoming`, `frozen`,
 *   or `expired` contract (`expired` members are handled via Renew Membership).
 * - Includes members with zero contracts or ONLY `cancelled` historical contracts.
 */
export function buildMemberAssignmentEligibilityMap(
  contracts: ReadonlyArray<MemberLifecycleContractRef>
): Record<string, MemberAssignmentEligibility> {
  const map: Record<string, MemberAssignmentEligibility> = {};

  const setReason = (
    memberId: string,
    reason: NonNullable<MemberAssignmentEligibility["reason"]>,
    message: string
  ) => {
    const existing = map[memberId];
    if (
      !existing ||
      !existing.reason ||
      INELIGIBLE_PRIORITY[reason] > INELIGIBLE_PRIORITY[existing.reason]
    ) {
      map[memberId] = { eligible: false, reason, message };
    }
  };

  for (const c of contracts) {
    if (c.status === "cancelled") continue;
    if (c.status === "active" && c.isUpcoming) {
      setReason(
        c.memberId,
        "upcoming",
        "This member already has an upcoming membership scheduled — manage it from the Memberships list."
      );
    } else if (c.status === "active" && c.isExpiringSoon) {
      setReason(
        c.memberId,
        "expiring_soon",
        "This member has an active membership expiring soon — use Renew Membership instead."
      );
    } else if (c.status === "active") {
      setReason(
        c.memberId,
        "active",
        "This member already has an active membership — manage or renew it instead."
      );
    } else if (c.status === "frozen") {
      setReason(
        c.memberId,
        "frozen",
        "This member has a frozen membership — manage it from the Memberships list."
      );
    } else if (c.status === "expired") {
      setReason(
        c.memberId,
        "expired",
        "This member's previous plan has expired — use Renew Membership instead."
      );
    }
  }

  return map;
}

export function getMemberAssignmentEligibility(
  memberId: string,
  eligibilityByMemberId?: Record<string, MemberAssignmentEligibility>
): MemberAssignmentEligibility {
  if (!eligibilityByMemberId) return { eligible: true };
  return eligibilityByMemberId[memberId] || { eligible: true };
}

export interface AssignablePlan {
  id: string;
  name: string;
  price: number;
  durationDays: number;
  branchId: string;
  isActive: boolean;
}

type PaymentMethodValue =
  | "cash"
  | "upi"
  | "card"
  | "bank_transfer"
  | "cheque"
  | "other";

type PaymentPreset = "full" | "partial" | "later";

interface AssignMembershipModalProps {
  gymId: string;
  members: AssignableMember[];
  plans: AssignablePlan[];
  initialMemberId?: string;
  eligibilityByMemberId?: Record<string, MemberAssignmentEligibility>;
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

const PAYMENT_PRESET_OPTIONS: {
  value: PaymentPreset;
  label: string;
  icon: typeof CheckCircle2;
}[] = [
  { value: "full", label: "Fully paid", icon: CheckCircle2 },
  { value: "partial", label: "Partial", icon: Wallet },
  { value: "later", label: "Pay later", icon: Clock },
];

const PAYMENT_METHOD_OPTIONS: {
  value: PaymentMethodValue;
  label: string;
  icon: typeof Banknote;
}[] = [
  { value: "upi", label: "UPI", icon: Smartphone },
  { value: "cash", label: "Cash", icon: Banknote },
  { value: "card", label: "Card", icon: CreditCard },
  { value: "bank_transfer", label: "Bank", icon: Landmark },
  { value: "cheque", label: "Cheque", icon: FileSpreadsheet },
  { value: "other", label: "Other", icon: MoreHorizontal },
];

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
  eligibilityByMemberId,
  isOpen,
  onClose,
  onSuccess,
}: AssignMembershipModalProps) {
  const router = useRouter();
  const todayIST = useMemo(() => getTodayIST(), []);

  const eligibleMembers = useMemo(
    () =>
      members.filter(
        (m) => getMemberAssignmentEligibility(m.id, eligibilityByMemberId).eligible
      ),
    [members, eligibilityByMemberId]
  );

  const preselectedMember = useMemo(
    () =>
      initialMemberId
        ? members.find((m) => m.id === initialMemberId) || null
        : null,
    [initialMemberId, members]
  );

  const preselectedEligibility = useMemo(
    () =>
      initialMemberId
        ? getMemberAssignmentEligibility(initialMemberId, eligibilityByMemberId)
        : { eligible: true },
    [initialMemberId, eligibilityByMemberId]
  );

  const isPreselectedIneligible = Boolean(
    initialMemberId && !preselectedEligibility.eligible
  );

  const [selectedMemberId, setSelectedMemberId] = useState<string>(() => {
    if (initialMemberId) return initialMemberId;
    return eligibleMembers[0]?.id || "";
  });
  const [memberSearch, setMemberSearch] = useState("");
  const [memberPickerOpen, setMemberPickerOpen] = useState(
    !initialMemberId && eligibleMembers.length > 1
  );
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [startDate, setStartDate] = useState<string>(() => getTodayIST());
  const [amountPaidOverride, setAmountPaidOverride] = useState<string | null>(
    null
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodValue>("upi");
  const [notes, setNotes] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const assignIdemKeyRef = useRef<string | null>(null);
  const assignIdemDraftRef = useRef<string | null>(null);

  const canSwitchMember = !initialMemberId && eligibleMembers.length > 1;

  const filteredMembers = useMemo(() => {
    if (!memberSearch.trim()) return eligibleMembers;
    const term = memberSearch.toLowerCase().trim();
    return eligibleMembers.filter(
      (m) => m.fullName.toLowerCase().includes(term) || m.phone.includes(term)
    );
  }, [eligibleMembers, memberSearch]);

  const selectedMember = isPreselectedIneligible
    ? preselectedMember
    : eligibleMembers.find((m) => m.id === selectedMemberId) || null;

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
  const derivedPaymentMode: PaymentPreset =
    numPaid === 0 ? "later" : numPaid >= planPrice ? "full" : "partial";

  const calculatedEndDate =
    currentPlan && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
      ? calculateMembershipEndDate(startDate, currentPlan.durationDays)
      : "";

  const isHistoricalExpired = calculatedEndDate
    ? calculatedEndDate < todayIST
    : false;

  const halfPriceStr = (() => {
    if (planPrice < 2) return null;
    const raw = Math.round((planPrice / 2) * 100) / 100;
    return Number.isInteger(raw)
      ? String(raw)
      : raw.toFixed(2).replace(/\.?0+$/, "");
  })();

  const paymentPresetOptions = useMemo(
    () =>
      PAYMENT_PRESET_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        return {
          value: opt.value,
          label: opt.label,
          icon: <Icon className="w-3.5 h-3.5" />,
        };
      }),
    []
  );

  const paymentMethodOptions = useMemo(
    () =>
      PAYMENT_METHOD_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        return {
          value: opt.value,
          label: opt.label,
          icon: <Icon className="w-3.5 h-3.5" />,
        };
      }),
    []
  );

  function handleSelectMember(memberId: string) {
    setSelectedMemberId(memberId);
    setSelectedPlanId("");
    setAmountPaidOverride(null);
    setMemberSearch("");
    setMemberPickerOpen(false);
    if (error) setError(null);
  }

  function handleSelectPlan(planId: string) {
    setSelectedPlanId(planId);
    const plan = availablePlans.find((p) => p.id === planId);
    if (plan) {
      setAmountPaidOverride(String(plan.price));
    }
    if (error) setError(null);
  }

  function handleSelectPaymentPreset(preset: PaymentPreset) {
    if (!currentPlan) return;
    if (preset === "full") {
      setAmountPaidOverride(String(currentPlan.price));
    } else if (preset === "partial") {
      const half = Math.round((currentPlan.price / 2) * 100) / 100;
      setAmountPaidOverride(String(half > 0 ? half : 0));
    } else {
      setAmountPaidOverride("0");
    }
    if (error) setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    setError(null);

    if (isPreselectedIneligible) {
      setError(
        preselectedEligibility.message ||
          "This member is not eligible for a new membership assignment."
      );
      return;
    }
    if (!selectedMember) {
      setError("Please select a member to assign the membership to");
      return;
    }
    const selectedEligibility = getMemberAssignmentEligibility(
      selectedMember.id,
      eligibilityByMemberId
    );
    if (!selectedEligibility.eligible) {
      setError(
        selectedEligibility.message ||
          "This member is not eligible for a new membership assignment."
      );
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
      setError(
        parsed.error.issues[0]?.message || "Invalid membership assignment data"
      );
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
      subtitle="Assign a plan and record payment in one step."
      icon={<UserPlus className="w-5 h-5" />}
      maxWidthClass="md:max-w-[540px]"
      footer={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="min-h-[42px] md:min-h-0 md:h-9 px-4 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-xs sm:text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="assign-membership-form"
            disabled={
              loading ||
              availablePlans.length === 0 ||
              !selectedMember ||
              isPreselectedIneligible
            }
            className="flex-1 flex items-center justify-center gap-1.5 min-h-[42px] md:min-h-0 md:h-9 px-4 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{loading ? "Assigning..." : "Assign Membership"}</span>
          </button>
        </div>
      }
    >
      <form
        id="assign-membership-form"
        onSubmit={handleSubmit}
        noValidate
        className="space-y-2.5 sm:space-y-3"
      >
        {error && (
          <div
            role="alert"
            className="px-3 py-2 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[10px] text-xs font-medium"
          >
            {error}
          </div>
        )}

        {isPreselectedIneligible && (
          <div
            role="alert"
            className="px-3 py-2.5 bg-warning-bg border border-warning-border text-warning-foreground rounded-[10px] text-xs font-medium flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {preselectedEligibility.message ||
                "This member is not eligible for a new membership assignment."}
            </span>
          </div>
        )}

        {/* 1. Member Selection (Compact Card + Inline Search Picker) */}
        <FormField
          label="Member"
          required
          rightMeta={
            canSwitchMember && selectedMember ? (
              <button
                type="button"
                onClick={() => setMemberPickerOpen((prev) => !prev)}
                className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
              >
                {memberPickerOpen ? "Done" : "Change"}
              </button>
            ) : undefined
          }
        >
          {selectedMember && !memberPickerOpen ? (
            <div className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-[10px] bg-card-elevated/60 border border-border/80">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-primary/12 text-foreground border border-primary/35 flex items-center justify-center text-[11px] font-bold shrink-0">
                  {getInitials(selectedMember.fullName)}
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-[13px] font-semibold text-foreground truncate">
                    {selectedMember.fullName}
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate tabular-nums">
                    {selectedMember.phone}
                    {selectedMember.branchName
                      ? ` · ${selectedMember.branchName}`
                      : ""}
                  </div>
                </div>
              </div>
              {currentPlan && (
                <div className="text-right shrink-0">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground leading-none">
                    Plan
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-foreground tabular-nums mt-0.5">
                    ₹{planPrice.toLocaleString("en-IN")}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="relative flex items-center">
                <Search
                  className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  role="combobox"
                  aria-expanded={true}
                  aria-controls="assign-member-listbox"
                  aria-label="Search member by name or phone"
                  placeholder="Search member by name or phone..."
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (filteredMembers.length === 1) {
                        handleSelectMember(filteredMembers[0].id);
                      }
                    } else if (e.key === "Escape" && selectedMember) {
                      e.preventDefault();
                      e.stopPropagation();
                      setMemberPickerOpen(false);
                    }
                  }}
                  className="w-full min-h-[42px] md:min-h-0 md:h-9 pl-9 pr-8 bg-input-bg border border-input rounded-[10px] text-base md:text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                />
                {memberSearch && (
                  <button
                    type="button"
                    onClick={() => setMemberSearch("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div
                id="assign-member-listbox"
                role="listbox"
                aria-label="Members"
                className="max-h-36 overflow-y-auto rounded-[10px] border border-border/80 bg-card divide-y divide-divider"
              >
                {eligibleMembers.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-muted-foreground text-center">
                    No eligible members available for assignment.
                  </div>
                ) : filteredMembers.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-muted-foreground text-center">
                    No matching members found.
                  </div>
                ) : (
                  filteredMembers.map((m) => {
                    const isSelected = m.id === selectedMemberId;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => handleSelectMember(m.id)}
                        className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-primary/10 text-foreground"
                            : "hover:bg-hover text-foreground"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs sm:text-[13px] font-semibold truncate">
                            {m.fullName}
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate tabular-nums">
                            {m.phone}
                            {m.branchName ? ` · ${m.branchName}` : ""}
                          </div>
                        </div>
                        {isSelected && (
                          <Check
                            className="w-3.5 h-3.5 text-primary shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </FormField>

        {/* 2. Membership Plan */}
        <FormField
          label="Membership plan"
          htmlFor="assign-plan-select"
          required
        >
          {availablePlans.length === 0 ? (
            <div className="px-3 py-2.5 bg-warning-bg border border-warning-border text-warning-foreground rounded-[10px] text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>No active plans for this member&apos;s branch.</span>
            </div>
          ) : (
            <NativeSelect
              id="assign-plan-select"
              value={effectivePlanId}
              onChange={(e) => handleSelectPlan(e.target.value)}
              required
              aria-label="Membership plan"
            >
              {availablePlans.map((p) => (
                <option
                  key={p.id}
                  value={p.id}
                  className="bg-popover text-popover-foreground"
                >
                  {p.name} — ₹{p.price.toLocaleString("en-IN")} ({p.durationDays}d)
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>

        {/* 3. Start Date & Auto-calculated Expiry Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
          <FormField
            label="Start date"
            htmlFor="assign-start-date"
            required
            rightMeta={
              startDate !== todayIST ? (
                <button
                  type="button"
                  onClick={() => setStartDate(todayIST)}
                  className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                >
                  Today
                </button>
              ) : undefined
            }
          >
            <DateInput
              id="assign-start-date"
              dateConstraint="operational"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="Start date"
            />
          </FormField>

          <FormField
            label="Expiry date"
            rightMeta={
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>Auto</span>
              </span>
            }
          >
            <div
              aria-readonly="true"
              className="w-full h-11 md:h-10 px-3 bg-card-elevated/60 border border-border/80 rounded-[10px] text-xs sm:text-sm font-semibold text-foreground flex items-center justify-between gap-2 tabular-nums"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Calendar
                  className="w-3.5 h-3.5 text-muted-foreground shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {calculatedEndDate ? formatDate(calculatedEndDate) : "—"}
                </span>
              </span>
              {calculatedEndDate && (
                <span
                  className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    isHistoricalExpired
                      ? "bg-warning-bg text-warning-foreground border-warning-border"
                      : "bg-success-bg text-success-foreground border-success-border"
                  }`}
                >
                  {isHistoricalExpired ? "Expired" : "Active"}
                </span>
              )}
            </div>
          </FormField>
        </div>

        {/* 4. Payment Option (Single-Row Compact Tiles) */}
        <FormField label="Payment status" required>
          <RadioTileGroup
            name="assign-payment-preset"
            value={derivedPaymentMode}
            onChange={handleSelectPaymentPreset}
            options={paymentPresetOptions}
            ariaLabel="Payment status"
            columnsClass="grid-cols-3"
          />
        </FormField>

        {/* 5. Amount Collected & Payment Method (hidden on Pay Later) */}
        {derivedPaymentMode === "later" ? (
          <div className="rounded-[10px] border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-foreground">
            <span className="font-semibold tabular-nums">
              ₹{planPrice.toLocaleString("en-IN")}
            </span>{" "}
            will be recorded as pending dues. No payment collected today.
          </div>
        ) : (
          <>
            <FormField
              label="Amount collected (₹)"
              htmlFor="assign-amount-paid"
              rightMeta={
                halfPriceStr ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAmountPaidOverride(halfPriceStr);
                      if (error) setError(null);
                    }}
                    className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 border border-primary/35 text-foreground hover:bg-primary/18 transition-colors cursor-pointer tabular-nums"
                  >
                    50% (₹{Number(halfPriceStr).toLocaleString("en-IN")})
                  </button>
                ) : undefined
              }
            >
              <CurrencyInput
                id="assign-amount-paid"
                min={0}
                max={planPrice || undefined}
                minAmount={0}
                maxAmount={
                  derivedPaymentMode === "partial" && planPrice > 0
                    ? Math.max(0, (Math.round(planPrice * 100) - 1) / 100)
                    : planPrice > 0
                    ? planPrice
                    : undefined
                }
                stepAmount={100}
                value={amountPaidStr}
                onValueChange={(nextValue) => {
                  setAmountPaidOverride(nextValue);
                  if (error) setError(null);
                }}
                placeholder={currentPlan ? String(currentPlan.price) : "0"}
              />
            </FormField>

            <FormField label="Payment method" required>
              <RadioChipGroup
                name="assign-payment-method"
                value={paymentMethod}
                onChange={setPaymentMethod}
                options={paymentMethodOptions}
                ariaLabel="Payment method"
                columnsClass="grid-cols-3"
              />
            </FormField>
          </>
        )}

        {/* 6. Optional Notes */}
        <FormField label="Notes" htmlFor="assign-notes" optional>
          <TextInput
            id="assign-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., Payment reference or enrollment note"
          />
        </FormField>

        {/* 7. Compact Reconciliation Bar */}
        {currentPlan && (
          <div className="grid grid-cols-2 divide-x divide-divider rounded-[10px] border border-border/80 bg-card-elevated/60">
            <div className="px-3 py-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs text-muted-foreground">
                Paid
              </span>
              <span className="text-xs sm:text-sm font-bold text-success-foreground tabular-nums">
                ₹{numPaid.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="px-3 py-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-medium text-foreground">
                Balance due
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs sm:text-sm font-bold tabular-nums ${
                  balanceDue === 0
                    ? "text-success-foreground"
                    : "text-warning-foreground"
                }`}
              >
                {balanceDue === 0 ? (
                  <CheckCircle2
                    className="w-3.5 h-3.5 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                ₹{balanceDue.toLocaleString("en-IN")}
              </span>
            </div>
          </div>
        )}
      </form>
    </ResponsiveMemberDialog>
  );
}
