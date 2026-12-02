"use client";

import { useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { quickEnrollMemberAction } from "@/lib/actions/members";
import { formatCurrency, getTodayIST } from "@/lib/utils";
import {
  computeMembershipEndDate,
  formatCombinedPhone,
  formatDisplayDate,
} from "@/lib/member-form-utils";
import {
  CountryPhoneInput,
  ResponsiveMemberDialog,
} from "@/components/members/member-form-primitives";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import {
  UserPlus,
  User,
  Mail,
  Calendar,
  CreditCard,
  Banknote,
  Smartphone,
  Clock,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Building2,
  Phone,
  Link2,
} from "lucide-react";

interface Plan {
  id: string;
  name: string;
  price: number;
  duration_days?: number;
  durationDays?: number;
}

function getPlanDurationDays(plan: Plan | null | undefined): number {
  if (!plan) return 30;
  return plan.duration_days ?? plan.durationDays ?? 30;
}

interface Branch {
  id: string;
  name: string;
}

type PaymentMode = "cash" | "upi" | "card" | "pay_later";

interface QuickEnrollModalProps {
  gymId: string;
  branchId: string;
  branches?: Branch[];
  plans: Plan[];
  triggerLabel?: string;
  triggerClassName?: string;
  controlledOpen?: boolean;
  onControlledClose?: () => void;
  hideTrigger?: boolean;
  onSuccess?: () => void;
}

const PAYMENT_TILES: {
  id: PaymentMode;
  label: string;
  icon: typeof Banknote;
}[] = [
  { id: "cash", label: "Cash", icon: Banknote },
  { id: "upi", label: "UPI", icon: Smartphone },
  { id: "card", label: "Card", icon: CreditCard },
  { id: "pay_later", label: "Pay Later", icon: Clock },
];

export function QuickEnrollModal({
  gymId,
  branchId,
  branches = [],
  plans,
  triggerLabel = "Quick Enroll Member",
  triggerClassName,
  controlledOpen,
  onControlledClose,
  hideTrigger = false,
  onSuccess,
}: QuickEnrollModalProps) {
  const router = useRouter();
  const [internalOpen, setInternalOpen] = useState(false);

  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;

  const defaultBranchId = useMemo(() => {
    if (branchId && branchId !== "all") return branchId;
    return branches[0]?.id ?? "";
  }, [branchId, branches]);

  // Personal info state
  const [fullName, setFullName] = useState("");
  const [phoneCode, setPhoneCode] = useState("+91");
  const [phoneLocal, setPhoneLocal] = useState("");
  const [sameAsPhone, setSameAsPhone] = useState(true);
  const [whatsappCode, setWhatsappCode] = useState("+91");
  const [whatsappLocal, setWhatsappLocal] = useState("");
  const [email, setEmail] = useState("");
  const [selectedBranchId, setSelectedBranchId] = useState(defaultBranchId);

  // Membership & payment state
  const [assignMembership, setAssignMembership] = useState(plans.length > 0);
  const [selectedPlanId, setSelectedPlanId] = useState(plans[0]?.id || "");
  const [startDate, setStartDate] = useState(() => getTodayIST());
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("cash");
  const [discount, setDiscount] = useState("0");
  const [amountPaid, setAmountPaid] = useState(() =>
    plans[0]?.price !== undefined ? String(plans[0].price) : ""
  );

  // Submission & confirmation state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [enrolledName, setEnrolledName] = useState("");
  const [copied, setCopied] = useState(false);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  const effectiveBranchId = useMemo(() => {
    if (selectedBranchId && branches.some((b) => b.id === selectedBranchId)) {
      return selectedBranchId;
    }
    return defaultBranchId;
  }, [selectedBranchId, branches, defaultBranchId]);

  const effectivePlanId = useMemo(() => {
    if (selectedPlanId && plans.some((p) => p.id === selectedPlanId)) {
      return selectedPlanId;
    }
    return plans[0]?.id || "";
  }, [selectedPlanId, plans]);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === effectivePlanId) || null,
    [plans, effectivePlanId]
  );

  const planPrice = selectedPlan?.price ?? 0;
  const parsedDiscount = Math.max(0, Math.min(planPrice, Number(discount) || 0));
  const netPayable = Math.max(0, planPrice - parsedDiscount);
  const parsedPaid =
    paymentMode === "pay_later"
      ? 0
      : Math.max(0, Math.min(netPayable, Number(amountPaid) || 0));
  const balanceDue = Math.max(0, netPayable - parsedPaid);

  const computedEndDate = useMemo(() => {
    if (!assignMembership || !selectedPlan) return "";
    return computeMembershipEndDate(startDate, getPlanDurationDays(selectedPlan));
  }, [assignMembership, selectedPlan, startDate]);

  const hasUnsavedInput = Boolean(
    !inviteUrl &&
      (fullName.trim() || phoneLocal.trim() || email.trim() || (!sameAsPhone && whatsappLocal.trim()))
  );

  const resetForm = useCallback(() => {
    setFullName("");
    setPhoneCode("+91");
    setPhoneLocal("");
    setSameAsPhone(true);
    setWhatsappCode("+91");
    setWhatsappLocal("");
    setEmail("");
    setSelectedBranchId(defaultBranchId);
    setAssignMembership(plans.length > 0);
    setSelectedPlanId(plans[0]?.id || "");
    setStartDate(getTodayIST());
    setPaymentMode("cash");
    setDiscount("0");
    setAmountPaid(plans[0]?.price !== undefined ? String(plans[0].price) : "");
    setError(null);
    setInviteUrl(null);
    setEnrolledName("");
    setCopied(false);
    setShowUnsavedConfirm(false);
  }, [defaultBranchId, plans]);

  const closeImmediately = useCallback(() => {
    resetForm();
    if (isControlled) {
      onControlledClose?.();
    } else {
      setInternalOpen(false);
    }
  }, [isControlled, onControlledClose, resetForm]);

  const handleRequestClose = useCallback(() => {
    if (isSubmitting) return;
    if (hasUnsavedInput && !showUnsavedConfirm) {
      setShowUnsavedConfirm(true);
      return;
    }
    closeImmediately();
  }, [closeImmediately, hasUnsavedInput, isSubmitting, showUnsavedConfirm]);

  const handlePlanChange = (newPlanId: string) => {
    setSelectedPlanId(newPlanId);
    const plan = plans.find((p) => p.id === newPlanId);
    if (plan) {
      const nextDiscount = Math.min(plan.price, Math.max(0, Number(discount) || 0));
      const nextNet = Math.max(0, plan.price - nextDiscount);
      if (Number(discount) > plan.price) {
        setDiscount(String(nextDiscount));
      }
      setAmountPaid(paymentMode === "pay_later" ? "0" : String(nextNet));
    }
  };

  const handleDiscountChange = (val: string) => {
    setDiscount(val);
    const numericDiscount = Math.max(0, Math.min(planPrice, Number(val) || 0));
    const nextNet = Math.max(0, planPrice - numericDiscount);
    if (paymentMode !== "pay_later") {
      setAmountPaid(String(nextNet));
    }
  };

  const handlePaymentModeChange = (mode: PaymentMode) => {
    const prevMode = paymentMode;
    setPaymentMode(mode);
    if (mode === "pay_later") {
      setAmountPaid("0");
    } else if (prevMode === "pay_later") {
      setAmountPaid(String(netPayable));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const trimmedName = fullName.trim();
    const combinedPhone = formatCombinedPhone(phoneCode, phoneLocal);
    if (!trimmedName) {
      setError("Full name is required.");
      return;
    }
    if (!phoneLocal.trim() || combinedPhone.replace(/\D/g, "").length < 6) {
      setError("Please enter a valid mobile number.");
      return;
    }
    if (!effectiveBranchId) {
      setError("No valid branch selected for this member.");
      return;
    }
    if (assignMembership && plans.length > 0 && !effectivePlanId) {
      setError("Please select a membership plan or uncheck Assign membership now.");
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const result = await quickEnrollMemberAction({
        gymId,
        branchId: effectiveBranchId,
        fullName: trimmedName,
        phone: combinedPhone,
        email: email.trim() || undefined,
        notes: null,
        planId: assignMembership && selectedPlan ? selectedPlan.id : null,
        startDate: assignMembership && selectedPlan ? startDate : undefined,
        discount: assignMembership && selectedPlan ? parsedDiscount : 0,
        amountPaid: assignMembership && selectedPlan ? parsedPaid : undefined,
        paymentMethod: paymentMode === "pay_later" ? "cash" : paymentMode,
      });

      if (result.error) {
        setError(result.error);
      } else if (result.success) {
        setEnrolledName(trimmedName);
        setInviteUrl(result.inviteUrl || null);
        onSuccess?.();
        router.refresh();
      }
    } catch {
      setError("An unexpected error occurred while registering member.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be blocked in restricted browser contexts
    }
  };

  const whatsappPreviewCode = sameAsPhone ? phoneCode : whatsappCode;
  const whatsappPreviewLocal = sameAsPhone ? phoneLocal : whatsappLocal;
  const hasIndependentWhatsappMismatch =
    !sameAsPhone &&
    Boolean(whatsappLocal.trim()) &&
    formatCombinedPhone(whatsappCode, whatsappLocal) !==
      formatCombinedPhone(phoneCode, phoneLocal);

  const footerContent = inviteUrl ? (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={closeImmediately}
        className="w-full md:w-auto min-w-[140px] px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold transition-colors cursor-pointer"
      >
        Done
      </button>
    </div>
  ) : (
    <div className="grid grid-cols-2 md:grid-cols-2 gap-2.5 md:gap-3">
      <button
        type="button"
        onClick={handleRequestClose}
        disabled={isSubmitting}
        className="w-full px-4 py-2.5 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
      >
        Cancel
      </button>
      <button
        type="submit"
        form="quick-enroll-form"
        disabled={isSubmitting}
        className="w-full px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-[0.99] text-white text-sm font-bold shadow-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
      >
        <UserPlus className="w-4 h-4 shrink-0" />
        <span>{isSubmitting ? "Adding Member..." : "Add Member"}</span>
      </button>
    </div>
  );

  return (
    <>
      {!hideTrigger && (
        <button
          type="button"
          onClick={() => setInternalOpen(true)}
          className={
            triggerClassName ||
            "px-4 py-2 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:opacity-95 transition-all cursor-pointer inline-flex items-center gap-1.5"
          }
        >
          <UserPlus className="w-4 h-4 shrink-0" />
          <span>{triggerLabel}</span>
        </button>
      )}

      <ResponsiveMemberDialog
        isOpen={isOpen}
        onRequestClose={handleRequestClose}
        title={inviteUrl ? "Member Added" : "Add Member"}
        subtitle={
          inviteUrl
            ? "Registration completed successfully."
            : "Register a new gym member."
        }
        icon={<UserPlus className="w-5 h-5" />}
        maxWidthClass="md:max-w-[820px]"
        showUnsavedConfirm={showUnsavedConfirm}
        onConfirmDiscard={closeImmediately}
        onCancelDiscard={() => setShowUnsavedConfirm(false)}
        footer={footerContent}
      >
        {inviteUrl ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.07] p-5 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-600 [.dark_&]:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-foreground">
                {enrolledName} has been added
              </h3>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto">
                Share this portal invite link with {enrolledName} so they can access
                their membership status and self check-in pass.
              </p>
            </div>
            <div className="max-w-lg mx-auto rounded-xl border border-border bg-card p-3 flex items-center gap-2 text-left">
              <Link2 className="w-4 h-4 text-muted-foreground shrink-0" />
              <input
                type="text"
                readOnly
                value={inviteUrl}
                aria-label="Member portal invite link"
                className="flex-1 min-w-0 bg-transparent text-xs font-mono text-foreground focus:outline-none truncate"
              />
              <button
                type="button"
                onClick={handleCopyInvite}
                className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 hover:opacity-95 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
          </div>
        ) : (
          <form id="quick-enroll-form" onSubmit={handleSubmit} className="space-y-3.5">
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs sm:text-sm text-destructive flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Desktop 2-Column / Mobile 1-Column Form Body */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-start">
              {/* Left Card: Personal Information */}
              <section className="md:col-span-6 rounded-xl border border-border/80 bg-card/80 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 pb-1.5 border-b border-border/50">
                  <span className="w-6 h-6 rounded-lg bg-orange-500/12 text-orange-600 [.dark_&]:text-orange-400 flex items-center justify-center shrink-0">
                    <User className="w-3.5 h-3.5" />
                  </span>
                  <h3 className="text-sm font-bold text-foreground">Personal Information</h3>
                </div>

                {/* Full Name */}
                <div className="space-y-1">
                  <label
                    htmlFor="add-member-full-name"
                    className="block text-xs font-semibold text-foreground"
                  >
                    Full Name <span className="text-destructive">*</span>
                  </label>
                  <input
                    id="add-member-full-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter full name"
                    className="w-full px-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                {/* Phone Number */}
                <div className="space-y-1">
                  <label
                    htmlFor="add-member-phone"
                    className="block text-xs font-semibold text-foreground"
                  >
                    Phone Number <span className="text-destructive">*</span>
                  </label>
                  <CountryPhoneInput
                    id="add-member-phone"
                    required
                    countryCode={phoneCode}
                    onCountryCodeChange={setPhoneCode}
                    value={phoneLocal}
                    onChange={setPhoneLocal}
                    placeholder="Enter mobile number"
                    prefixIcon={<Phone className="w-3.5 h-3.5 text-primary/80" />}
                  />
                </div>

                {/* WhatsApp Number */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="add-member-whatsapp"
                    className="flex items-center gap-1.5 text-xs font-semibold text-foreground"
                  >
                    <WhatsAppIcon className="w-3.5 h-3.5 text-[#25D366]" />
                    <span>WhatsApp Number</span>
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <CountryPhoneInput
                    id="add-member-whatsapp"
                    countryCode={whatsappPreviewCode}
                    onCountryCodeChange={setWhatsappCode}
                    value={whatsappPreviewLocal}
                    onChange={setWhatsappLocal}
                    readOnly={sameAsPhone}
                    placeholder="Enter WhatsApp number"
                  />
                  <label className="inline-flex items-center gap-2 pt-0.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sameAsPhone}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSameAsPhone(checked);
                        if (!checked && !whatsappLocal) {
                          setWhatsappCode(phoneCode);
                          setWhatsappLocal(phoneLocal);
                        }
                      }}
                      className="w-4 h-4 rounded border-input accent-orange-500 cursor-pointer"
                    />
                    <span className="text-xs font-medium text-foreground">
                      Same as phone number
                    </span>
                  </label>
                  {hasIndependentWhatsappMismatch && (
                    <p className="text-[11px] leading-snug text-amber-600 [.dark_&]:text-amber-400">
                      Separate WhatsApp storage is pending a database update; WhatsApp
                      links currently use the primary Phone Number.
                    </p>
                  )}
                </div>

                {/* Email Address */}
                <div className="space-y-1">
                  <label
                    htmlFor="add-member-email"
                    className="block text-xs font-semibold text-foreground"
                  >
                    Email Address{" "}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <div className="relative flex items-center">
                    <Mail className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                    <input
                      id="add-member-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter email address"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>

                {/* Branch selector (only when multiple branches exist) */}
                {branches.length > 1 && (
                  <div className="space-y-1">
                    <label
                      htmlFor="add-member-branch"
                      className="block text-xs font-semibold text-foreground"
                    >
                      Branch
                    </label>
                    <div className="relative flex items-center">
                      <Building2 className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                      <select
                        id="add-member-branch"
                        value={effectiveBranchId}
                        onChange={(e) => setSelectedBranchId(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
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
              </section>

              {/* Right Column: Membership + Payment */}
              <div className="md:col-span-6 space-y-3">
                {/* Membership Card */}
                <section className="rounded-xl border border-border/80 bg-card/80 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-border/50">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-orange-500/12 text-orange-600 [.dark_&]:text-orange-400 flex items-center justify-center shrink-0">
                        <Calendar className="w-3.5 h-3.5" />
                      </span>
                      <h3 className="text-sm font-bold text-foreground">Membership</h3>
                    </div>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none shrink-0">
                      <input
                        type="checkbox"
                        checked={assignMembership && plans.length > 0}
                        disabled={plans.length === 0}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setAssignMembership(checked);
                          if (checked && selectedPlan) {
                            setAmountPaid(
                              paymentMode === "pay_later" ? "0" : String(netPayable)
                            );
                          }
                        }}
                        className="w-4 h-4 rounded border-input accent-orange-500 cursor-pointer disabled:cursor-not-allowed"
                      />
                      <span className="text-xs font-medium text-foreground whitespace-nowrap">
                        Assign membership now
                      </span>
                    </label>
                  </div>

                  {plans.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                      No active plans configured yet. You can register this member now and
                      assign a plan once plans are created.
                    </div>
                  ) : !assignMembership ? (
                    <div className="rounded-xl border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                      Member will be saved without a membership contract. You can assign one
                      anytime from their profile.
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1">
                        <label
                          htmlFor="add-member-plan"
                          className="block text-xs font-semibold text-foreground"
                        >
                          Membership Plan <span className="text-destructive">*</span>
                        </label>
                        <select
                          id="add-member-plan"
                          value={effectivePlanId}
                          onChange={(e) => handlePlanChange(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
                        >
                          {plans.map((p) => (
                            <option key={p.id} value={p.id} className="bg-card text-foreground">
                              {p.name} — {formatCurrency(p.price)} ({getPlanDurationDays(p)}d)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="add-member-start-date"
                          className="block text-xs font-semibold text-foreground"
                        >
                          Start Date
                        </label>
                        <input
                          id="add-member-start-date"
                          type="date"
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                        {selectedPlan && computedEndDate && (
                          <p className="text-[11px] text-muted-foreground pt-0.5">
                            Valid until{" "}
                            <span className="font-semibold text-foreground">
                              {formatDisplayDate(computedEndDate)}
                            </span>{" "}
                            ({getPlanDurationDays(selectedPlan)} days)
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </section>

                {/* Payment Card */}
                {assignMembership && selectedPlan && (
                  <section className="rounded-xl border border-border/80 bg-card/80 p-3.5 space-y-2.5">
                    <div className="flex items-center gap-2 pb-1.5 border-b border-border/50">
                      <span className="w-6 h-6 rounded-lg bg-orange-500/12 text-orange-600 [.dark_&]:text-orange-400 flex items-center justify-center shrink-0">
                        <CreditCard className="w-3.5 h-3.5" />
                      </span>
                      <h3 className="text-sm font-bold text-foreground">Payment</h3>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-xs font-semibold text-foreground">
                        Payment Method
                      </span>
                      <div className="grid grid-cols-4 gap-2">
                        {PAYMENT_TILES.map((tile) => {
                          const Icon = tile.icon;
                          const isSelected = paymentMode === tile.id;
                          return (
                            <button
                              key={tile.id}
                              type="button"
                              onClick={() => handlePaymentModeChange(tile.id)}
                              aria-pressed={isSelected}
                              className={`flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl border text-[11px] sm:text-xs font-semibold transition-all cursor-pointer ${
                                isSelected
                                  ? "border-orange-500 bg-orange-500/10 text-orange-600 [.dark_&]:text-orange-400 shadow-xs"
                                  : "border-border bg-background/70 text-muted-foreground hover:text-foreground hover:bg-muted/50"
                              }`}
                            >
                              <Icon className="w-4 h-4 shrink-0" />
                              <span className="truncate max-w-full">{tile.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="add-member-discount"
                          className="block text-xs font-semibold text-foreground"
                        >
                          Discount (₹)
                        </label>
                        <input
                          id="add-member-discount"
                          type="number"
                          min="0"
                          max={selectedPlan.price}
                          value={discount}
                          onChange={(e) => handleDiscountChange(e.target.value)}
                          placeholder="0"
                          className="w-full px-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="add-member-amount-paid"
                          className="block text-xs font-semibold text-foreground"
                        >
                          Amount Paid (₹)
                        </label>
                        <input
                          id="add-member-amount-paid"
                          type="number"
                          min="0"
                          max={netPayable}
                          disabled={paymentMode === "pay_later"}
                          value={paymentMode === "pay_later" ? "0" : amountPaid}
                          onChange={(e) => setAmountPaid(e.target.value)}
                          placeholder={String(netPayable)}
                          className="w-full px-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60 disabled:cursor-not-allowed"
                        />
                      </div>
                    </div>
                  </section>
                )}
              </div>
            </div>

            {/* Bottom Full-Width Payment Summary Strip */}
            {assignMembership && selectedPlan && (
              <section
                aria-label="Payment Summary"
                className="rounded-xl border border-orange-500/25 bg-orange-500/[0.04] [.dark_&]:bg-orange-500/[0.07] p-3.5 space-y-2.5"
              >
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-orange-500/15 text-orange-600 [.dark_&]:text-orange-400 flex items-center justify-center shrink-0">
                    <Calendar className="w-3.5 h-3.5" />
                  </span>
                  <h3 className="text-sm font-bold text-foreground">Payment Summary</h3>
                </div>

                {/* Desktop 5-Column Strip */}
                <div className="hidden md:grid md:grid-cols-[1fr_1fr_1fr_1fr_1.85fr] gap-3 items-center">
                  <div className="min-w-0">
                    <p className="text-[11px] text-muted-foreground font-medium">Plan Price</p>
                    <p className="text-sm font-bold text-foreground tabular-nums mt-0.5">
                      {formatCurrency(planPrice)}
                    </p>
                  </div>
                  <div className="min-w-0 border-l border-border/60 pl-3">
                    <p className="text-[11px] text-muted-foreground font-medium">Discount</p>
                    <p className="text-sm font-bold text-emerald-600 [.dark_&]:text-emerald-400 tabular-nums mt-0.5">
                      − {formatCurrency(parsedDiscount)}
                    </p>
                  </div>
                  <div className="min-w-0 border-l border-border/60 pl-3">
                    <p className="text-[11px] text-muted-foreground font-medium">Net Payable</p>
                    <p className="text-sm font-bold text-foreground tabular-nums mt-0.5">
                      {formatCurrency(netPayable)}
                    </p>
                  </div>
                  <div className="min-w-0 border-l border-border/60 pl-3">
                    <p className="text-[11px] text-muted-foreground font-medium">Amount Paid</p>
                    <p className="text-sm font-bold text-emerald-600 [.dark_&]:text-emerald-400 tabular-nums mt-0.5">
                      {formatCurrency(parsedPaid)}
                    </p>
                  </div>
                  <div
                    className={`rounded-xl border px-3 py-2 flex items-center gap-2.5 min-w-0 ${
                      balanceDue === 0
                        ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 [.dark_&]:text-emerald-300"
                        : "border-amber-500/40 bg-amber-500/12 text-amber-700 [.dark_&]:text-amber-300"
                    }`}
                  >
                    {balanceDue === 0 ? (
                      <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600 [.dark_&]:text-emerald-400" />
                    ) : (
                      <Clock className="w-5 h-5 shrink-0 text-amber-600 [.dark_&]:text-amber-400" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold">Balance Due</span>
                        <span className="text-sm font-extrabold tabular-nums">
                          {formatCurrency(balanceDue)}
                        </span>
                      </div>
                      <p className="text-[11px] opacity-90 leading-tight mt-0.5">
                        {balanceDue === 0
                          ? "Fully paid · No dues"
                          : paymentMode === "pay_later"
                          ? "Pay later · Dues recorded"
                          : "Partial · Dues recorded"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Mobile Compact Vertical Summary */}
                <div className="md:hidden space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Plan Price</span>
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatCurrency(planPrice)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Discount</span>
                    <span className="font-semibold text-emerald-600 [.dark_&]:text-emerald-400 tabular-nums">
                      − {formatCurrency(parsedDiscount)}
                    </span>
                  </div>
                  <div className="border-t border-border/60 my-1" />
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">Net Payable</span>
                    <span className="font-bold text-foreground tabular-nums">
                      {formatCurrency(netPayable)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Amount Paid</span>
                    <span className="font-bold text-emerald-600 [.dark_&]:text-emerald-400 tabular-nums">
                      {formatCurrency(parsedPaid)}
                    </span>
                  </div>
                  <div
                    className={`mt-2 rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
                      balanceDue === 0
                        ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 [.dark_&]:text-emerald-300"
                        : "border-amber-500/40 bg-amber-500/12 text-amber-700 [.dark_&]:text-amber-300"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {balanceDue === 0 ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <Clock className="w-4 h-4 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold leading-tight">Balance Due</p>
                        <p className="text-[10px] opacity-90 truncate">
                          {balanceDue === 0
                            ? "Fully paid · No outstanding balance"
                            : "Pending dues will be recorded"}
                        </p>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold tabular-nums shrink-0">
                      {formatCurrency(balanceDue)}
                    </span>
                  </div>
                </div>
              </section>
            )}
          </form>
        )}
      </ResponsiveMemberDialog>
    </>
  );
}
