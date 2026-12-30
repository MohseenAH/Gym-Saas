"use client";

import { useState, useMemo, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { quickEnrollMemberAction } from "@/lib/actions/members";
import { formatCurrency, getTodayIST } from "@/lib/utils";
import {
  calculateAgeFromDOB,
  computeMembershipEndDate,
  formatCombinedPhone,
  formatDisplayDate,
  MEMBER_GENDER_OPTIONS,
  type MemberGender,
} from "@/lib/member-form-utils";
import {
  CountryPhoneInput,
  ResponsiveMemberDialog,
} from "@/components/members/member-form-primitives";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import {
  CurrencyInput,
  DateInput,
  FormField,
  NativeSelect,
  TextArea,
  TextInput,
} from "@/components/ui/form-field";
import {
  RadioTileGroup,
  SegmentedToggle,
  ToggleSwitch,
} from "@/components/ui/choice-group";
import { uploadStorageImage } from "@/lib/storage/client-upload";
import {
  UserPlus,
  Mail,
  CreditCard,
  Banknote,
  Smartphone,
  Clock,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  MapPin,
  Phone,
  Link2,
  Landmark,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Wallet,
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

type PaymentStatusOption = "full" | "partial" | "later";
type SupportedPaymentMethod = "cash" | "upi" | "card" | "bank_transfer";
type AddMemberStep = 1 | 2 | 3;

interface QuickEnrollModalProps {
  gymId: string;
  branchId: string;
  branches?: Branch[];
  plans: Plan[];
  triggerLabel?: string;
  triggerAriaLabel?: string;
  triggerClassName?: string;
  compactIconOnMobile?: boolean;
  controlledOpen?: boolean;
  onControlledClose?: () => void;
  hideTrigger?: boolean;
  onSuccess?: () => void;
}

const PAYMENT_STATUS_OPTIONS: {
  value: PaymentStatusOption;
  label: string;
  icon: typeof CheckCircle2;
}[] = [
  { value: "full", label: "Fully paid", icon: CheckCircle2 },
  { value: "partial", label: "Partial", icon: Wallet },
  { value: "later", label: "Pay later", icon: Clock },
];

const PAYMENT_METHODS: {
  value: SupportedPaymentMethod;
  label: string;
  icon: typeof Banknote;
}[] = [
  { value: "cash", label: "Cash", icon: Banknote },
  { value: "upi", label: "UPI", icon: Smartphone },
  { value: "card", label: "Card", icon: CreditCard },
  { value: "bank_transfer", label: "Bank", icon: Landmark },
];

export function QuickEnrollModal({
  gymId,
  branchId,
  branches = [],
  plans,
  triggerLabel = "Quick Enroll Member",
  triggerAriaLabel,
  triggerClassName,
  compactIconOnMobile = false,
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

  // Step state (1: Member details, 2: Membership, 3: Payment)
  const [step, setStep] = useState<AddMemberStep>(1);

  // Step 1 — Personal details & optional info
  const [fullName, setFullName] = useState("");
  const [phoneCode, setPhoneCode] = useState("+91");
  const [phoneLocal, setPhoneLocal] = useState("");
  const [sameAsPhone, setSameAsPhone] = useState(true);
  const [whatsappCode, setWhatsappCode] = useState("+91");
  const [whatsappLocal, setWhatsappLocal] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [joiningDate, setJoiningDate] = useState(() => getTodayIST());
  const [gender, setGender] = useState<MemberGender | null>(null);
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [address, setAddress] = useState("");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [selectedBranchId, setSelectedBranchId] = useState(defaultBranchId);

  // Step 2 — Membership
  const [assignMembership, setAssignMembership] = useState(plans.length > 0);
  const [selectedPlanId, setSelectedPlanId] = useState(plans[0]?.id || "");
  const [startDate, setStartDate] = useState(() => getTodayIST());
  const [discount, setDiscount] = useState("0");

  // Step 3 — Payment
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusOption>("full");
  const [paymentMethod, setPaymentMethod] = useState<SupportedPaymentMethod>("cash");
  const [partialAmount, setPartialAmount] = useState("");

  // Submission & confirmation state
  const [allowSharedPhone, setAllowSharedPhone] = useState(false);
  const [duplicatePhoneDetected, setDuplicatePhoneDetected] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const enrollIdemKeyRef = useRef<string | null>(null);
  const enrollIdemDraftRef = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [waShareUrl, setWaShareUrl] = useState<string | null>(null);
  const [enrolledName, setEnrolledName] = useState("");
  const [stagedPhotoFile, setStagedPhotoFile] = useState<File | null>(null);
  const [createdMemberId, setCreatedMemberId] = useState<string | null>(null);
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  const [retryingPhoto, setRetryingPhoto] = useState(false);
  const [enrolledWithoutPlan, setEnrolledWithoutPlan] = useState(false);
  const [extendedSyncWarning, setExtendedSyncWarning] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
  const [registrationComplete, setRegistrationComplete] = useState(false);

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
  const rawDiscountNum = discount.trim() === "" ? 0 : Number(discount);
  const isDiscountValid =
    Number.isFinite(rawDiscountNum) &&
    rawDiscountNum >= 0 &&
    rawDiscountNum <= planPrice;
  const parsedDiscount = isDiscountValid
    ? Math.round(rawDiscountNum * 100) / 100
    : 0;
  const netPayable = Math.max(0, Math.round((planPrice - parsedDiscount) * 100) / 100);

  const rawPartialNum = partialAmount.trim() === "" ? NaN : Number(partialAmount);
  const parsedPaid = useMemo(() => {
    if (!assignMembership || !selectedPlan || netPayable === 0) return 0;
    if (paymentStatus === "full") return netPayable;
    if (paymentStatus === "later") return 0;
    if (!Number.isFinite(rawPartialNum)) return 0;
    return Math.round(rawPartialNum * 100) / 100;
  }, [assignMembership, selectedPlan, netPayable, paymentStatus, rawPartialNum]);

  const balanceDue = Math.max(
    0,
    Math.round((netPayable - Math.min(netPayable, Math.max(0, parsedPaid))) * 100) / 100
  );

  const computedEndDate = useMemo(() => {
    if (!assignMembership || !selectedPlan) return "";
    return computeMembershipEndDate(startDate, getPlanDurationDays(selectedPlan));
  }, [assignMembership, selectedPlan, startDate]);

  const todayIST = useMemo(() => getTodayIST(), []);
  const computedAge = useMemo(
    () => calculateAgeFromDOB(dateOfBirth, todayIST),
    [dateOfBirth, todayIST]
  );

  const paymentStatusTileOptions = useMemo(
    () =>
      PAYMENT_STATUS_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        return {
          value: opt.value,
          label: opt.label,
          icon: <Icon className="w-3.5 h-3.5" />,
        };
      }),
    []
  );

  const paymentMethodTileOptions = useMemo(
    () =>
      PAYMENT_METHODS.map((method) => {
        const Icon = method.icon;
        return {
          value: method.value,
          label: method.label,
          icon: <Icon className="w-3.5 h-3.5" />,
        };
      }),
    []
  );

  const hasUnsavedInput = Boolean(
    !registrationComplete &&
      (fullName.trim() ||
        phoneLocal.trim() ||
        email.trim() ||
        notes.trim() ||
        gender ||
        dateOfBirth ||
        address.trim() ||
        emergencyContactName.trim() ||
        emergencyContactPhone.trim() ||
        (!sameAsPhone && whatsappLocal.trim()))
  );

  const resetForm = useCallback(() => {
    setStep(1);
    setFullName("");
    setPhoneCode("+91");
    setPhoneLocal("");
    setSameAsPhone(true);
    setWhatsappCode("+91");
    setWhatsappLocal("");
    setEmail("");
    setNotes("");
    setJoiningDate(getTodayIST());
    setGender(null);
    setDateOfBirth("");
    setAddress("");
    setEmergencyContactName("");
    setEmergencyContactPhone("");
    setSelectedBranchId(defaultBranchId);
    setAssignMembership(plans.length > 0);
    setSelectedPlanId(plans[0]?.id || "");
    setStartDate(getTodayIST());
    setDiscount("0");
    setPaymentStatus("full");
    setPaymentMethod("cash");
    setPartialAmount("");
    setAllowSharedPhone(false);
    setDuplicatePhoneDetected(false);
    enrollIdemKeyRef.current = null;
    enrollIdemDraftRef.current = null;
    submittingRef.current = false;
    setError(null);
    setInviteUrl(null);
    setWaShareUrl(null);
    setEnrolledName("");
    setStagedPhotoFile(null);
    setCreatedMemberId(null);
    setPhotoUploadError(null);
    setRetryingPhoto(false);
    setEnrolledWithoutPlan(false);
    setExtendedSyncWarning(null);
    setRegistrationComplete(false);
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

  const validateStep1 = (): string | null => {
    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      return "Full name must be at least 2 characters.";
    }
    const combinedPhone = formatCombinedPhone(phoneCode, phoneLocal);
    if (!phoneLocal.trim() || combinedPhone.replace(/\D/g, "").length < 10) {
      return "Please enter a valid 10-digit mobile number.";
    }
    if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) {
      return "Please enter a valid email address.";
    }
    if (joiningDate && joiningDate > todayIST) {
      return "Joining date cannot be in the future.";
    }
    if (dateOfBirth && dateOfBirth > todayIST) {
      return "Date of birth cannot be in the future.";
    }
    if (
      emergencyContactPhone.trim() &&
      emergencyContactPhone.replace(/\D/g, "").length < 10
    ) {
      return "Emergency contact phone must have at least 10 digits.";
    }
    if (!effectiveBranchId) {
      return "No valid branch selected for this member.";
    }
    return null;
  };

  const validateStep2 = (): string | null => {
    if (!assignMembership || plans.length === 0) return null;
    if (!selectedPlan) {
      return "Please select a membership plan or save without a membership.";
    }
    if (!startDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      return "Please select a valid start date.";
    }
    if (!Number.isFinite(rawDiscountNum) || rawDiscountNum < 0 || rawDiscountNum > planPrice) {
      return "Discount must be between ₹0 and the plan price.";
    }
    return null;
  };

  const validateStep3 = (): string | null => {
    if (!assignMembership || !selectedPlan || netPayable === 0) return null;
    if (paymentStatus === "partial") {
      if (
        !Number.isFinite(rawPartialNum) ||
        rawPartialNum <= 0 ||
        rawPartialNum >= netPayable
      ) {
        return "Partial payment must be greater than ₹0 and less than total payable.";
      }
    }
    return null;
  };

  const submitMember = async (skipMembership = false) => {
    if (submittingRef.current || isSubmitting) return;

    const s1Err = validateStep1();
    if (s1Err) {
      setStep(1);
      setError(s1Err);
      return;
    }

    const withMembership = !skipMembership && assignMembership && Boolean(selectedPlan);
    if (withMembership) {
      const s2Err = validateStep2();
      if (s2Err) {
        setStep(2);
        setError(s2Err);
        return;
      }
      const s3Err = validateStep3();
      if (s3Err) {
        setStep(3);
        setError(s3Err);
        return;
      }
    }

    const trimmedName = fullName.trim();
    const combinedPhone = formatCombinedPhone(phoneCode, phoneLocal);
    const resolvedEmail = email.trim();
    const resolvedNotes = notes.trim() || null;
    const resolvedPlanId = withMembership && selectedPlan ? selectedPlan.id : null;
    const resolvedStartDate = withMembership && selectedPlan ? startDate : undefined;
    const resolvedDiscount = withMembership && selectedPlan ? parsedDiscount : 0;
    const resolvedAmountPaid = withMembership && selectedPlan ? parsedPaid : undefined;
    const resolvedPaymentMethod =
      withMembership && paymentStatus !== "later" ? paymentMethod : "cash";

    const draftSignature = [
      gymId,
      effectiveBranchId,
      trimmedName,
      combinedPhone,
      resolvedEmail.toLowerCase(),
      resolvedNotes || "",
      resolvedPlanId || "",
      resolvedStartDate || "",
      resolvedDiscount,
      resolvedAmountPaid ?? 0,
      resolvedPaymentMethod,
      allowSharedPhone ? "1" : "0",
    ].join("|");

    if (!enrollIdemKeyRef.current || enrollIdemDraftRef.current !== draftSignature) {
      enrollIdemKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `enroll-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      enrollIdemDraftRef.current = draftSignature;
    }

    submittingRef.current = true;
    setError(null);
    setDuplicatePhoneDetected(false);
    setIsSubmitting(true);

    try {
      const result = await quickEnrollMemberAction({
        gymId,
        branchId: effectiveBranchId,
        fullName: trimmedName,
        phone: combinedPhone,
        email: resolvedEmail || undefined,
        notes: resolvedNotes,
        joiningDate: joiningDate || null,
        gender,
        dateOfBirth: dateOfBirth || null,
        address: address.trim() || null,
        emergencyContactName: emergencyContactName.trim() || null,
        emergencyContactPhone: emergencyContactPhone.trim() || null,
        allowSharedPhone,
        paymentIdempotencyKey: enrollIdemKeyRef.current,
        planId: resolvedPlanId,
        startDate: resolvedStartDate,
        discount: resolvedDiscount,
        amountPaid: resolvedAmountPaid,
        paymentMethod: resolvedPaymentMethod,
      });

      if (result.error || !result.success) {
        const msg = result.error || "Failed to add member. Please check details and try again.";
        const isDup =
          (result as { code?: string | null }).code === "DUPLICATE_PHONE" ||
          msg.toLowerCase().includes("already exists");
        if (isDup) {
          setDuplicatePhoneDetected(true);
        }
        setError(msg);
      } else {
        enrollIdemKeyRef.current = null;
        enrollIdemDraftRef.current = null;
        setDuplicatePhoneDetected(false);
        setEnrolledName(trimmedName);
        setEnrolledWithoutPlan(!withMembership);
        setExtendedSyncWarning(
          (result as { extendedFieldsPendingMigration?: boolean })
            .extendedFieldsPendingMigration
            ? "Member created, but Gender, DOB, Address, and Emergency Contact require the pending database migration."
            : null
        );
        setInviteUrl(result.inviteUrl || null);
        setWaShareUrl(result.waShareUrl || null);
        const newMemberId = (result as { memberId?: string | null }).memberId ?? null;
        setCreatedMemberId(newMemberId);

        if (stagedPhotoFile && newMemberId) {
          const uploadRes = await uploadStorageImage({
            file: stagedPhotoFile,
            category: "member_avatar",
            gymId,
            entityId: newMemberId,
            expectedPreviousPath: null,
          });
          if (!uploadRes.success) {
            setPhotoUploadError(
              uploadRes.error || "Optional member photo upload failed."
            );
          } else {
            setStagedPhotoFile(null);
            setPhotoUploadError(null);
          }
        }

        setRegistrationComplete(true);
        onSuccess?.();
        router.refresh();
      }
    } catch {
      setError("An unexpected error occurred while registering member.");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleNext = () => {
    if (isSubmitting) return;
    if (step === 1) {
      const err = validateStep1();
      if (err) {
        setError(err);
        return;
      }
      setError(null);
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!assignMembership || plans.length === 0) {
        void submitMember(true);
        return;
      }
      const err = validateStep2();
      if (err) {
        setError(err);
        return;
      }
      setError(null);
      setStep(3);
      return;
    }
    void submitMember(false);
  };

  const handleBack = () => {
    if (isSubmitting) return;
    setError(null);
    setStep((prev) => (prev === 3 ? 2 : 1));
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleNext();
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

  const halfPayable = useMemo(() => {
    if (netPayable < 2) return null;
    const raw = Math.round((netPayable / 2) * 100) / 100;
    return Number.isInteger(raw) ? String(raw) : raw.toFixed(2).replace(/\.?0+$/, "");
  }, [netPayable]);

  const footerContent = registrationComplete ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {waShareUrl && (
        <a
          href={waShareUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[42px] md:min-h-0 md:h-9 px-3.5 py-1.5 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-success-foreground text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <WhatsAppIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Share on WhatsApp</span>
        </a>
      )}
      <button
        type="button"
        onClick={closeImmediately}
        className="min-h-[42px] md:min-h-0 md:h-9 w-full sm:w-auto min-w-[120px] px-4 py-1.5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
      >
        Done
      </button>
    </div>
  ) : (
    <div className="flex items-center gap-2">
      {step === 1 ? (
        <button
          type="button"
          onClick={handleRequestClose}
          disabled={isSubmitting}
          className="min-h-[42px] md:min-h-0 md:h-9 px-3.5 py-1.5 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-foreground text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
        >
          Cancel
        </button>
      ) : (
        <button
          type="button"
          onClick={handleBack}
          disabled={isSubmitting}
          className="min-h-[42px] md:min-h-0 md:h-9 px-3.5 py-1.5 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-foreground text-xs sm:text-sm font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
        >
          <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Back</span>
        </button>
      )}

      {step === 2 && plans.length > 0 && assignMembership && (
        <button
          type="button"
          onClick={() => void submitMember(true)}
          disabled={isSubmitting}
          className="min-h-[42px] md:min-h-0 md:h-9 px-3 py-1.5 rounded-[10px] border border-border bg-card hover:bg-hover text-muted-foreground hover:text-foreground text-xs sm:text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          Assign later
        </button>
      )}

      <button
        type="submit"
        form="quick-enroll-form"
        disabled={isSubmitting}
        className="min-h-[42px] md:min-h-0 md:h-9 flex-1 px-4 py-1.5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
      >
        {step === 3 || (step === 2 && (!assignMembership || plans.length === 0)) ? (
          <>
            <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{isSubmitting ? "Adding Member..." : "Add Member"}</span>
          </>
        ) : (
          <>
            <span>Continue</span>
            <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </>
        )}
      </button>
    </div>
  );

  return (
    <>
      {!hideTrigger && (
        <button
          type="button"
          onClick={() => setInternalOpen(true)}
          aria-label={triggerAriaLabel || triggerLabel}
          title={triggerAriaLabel || triggerLabel}
          className={
            triggerClassName ||
            "px-4 py-2 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:opacity-95 transition-all cursor-pointer inline-flex items-center gap-1.5"
          }
        >
          <UserPlus
            className={
              compactIconOnMobile
                ? "w-5 h-5 md:w-4 md:h-4 shrink-0"
                : "w-4 h-4 shrink-0"
            }
            aria-hidden="true"
          />
          <span className={compactIconOnMobile ? "hidden md:inline" : undefined}>
            {triggerLabel}
          </span>
        </button>
      )}

      <ResponsiveMemberDialog
        isOpen={isOpen}
        onRequestClose={handleRequestClose}
        title={registrationComplete ? "Member Added" : "Add Member"}
        subtitle={
          registrationComplete
            ? "Registration completed."
            : `Step ${step} of 3`
        }
        icon={<UserPlus className="w-5 h-5" />}
        maxWidthClass="md:max-w-[560px]"
        showUnsavedConfirm={showUnsavedConfirm}
        onConfirmDiscard={closeImmediately}
        onCancelDiscard={() => setShowUnsavedConfirm(false)}
        footer={footerContent}
      >
        {registrationComplete ? (
          <div className="rounded-[11px] border border-success-border bg-success-bg p-4 text-center space-y-3.5">
            <div className="w-11 h-11 rounded-[12px] bg-card border border-success-border text-success-foreground flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm sm:text-base font-bold text-foreground">
                {enrolledName} has been added
              </h3>
              <p className="text-xs sm:text-[13px] text-text-secondary max-w-md mx-auto">
                {enrolledWithoutPlan
                  ? "Member profile saved without a membership plan. You can assign a plan anytime."
                  : "Member profile and membership details have been saved."}
              </p>
              {extendedSyncWarning && (
                <p className="text-xs text-warning-foreground max-w-md mx-auto pt-1">
                  {extendedSyncWarning}
                </p>
              )}
              {photoUploadError && (
                <div
                  role="alert"
                  className="max-w-md mx-auto mt-2 rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-foreground space-y-2 text-left"
                >
                  <p>
                    Member was saved successfully, but the optional photo could not be uploaded:{" "}
                    <span className="font-semibold">{photoUploadError}</span>
                  </p>
                  {createdMemberId && stagedPhotoFile && (
                    <button
                      type="button"
                      disabled={retryingPhoto}
                      onClick={async () => {
                        setRetryingPhoto(true);
                        const retryRes = await uploadStorageImage({
                          file: stagedPhotoFile,
                          category: "member_avatar",
                          gymId,
                          entityId: createdMemberId,
                          expectedPreviousPath: null,
                        });
                        setRetryingPhoto(false);
                        if (retryRes.success) {
                          setPhotoUploadError(null);
                          setStagedPhotoFile(null);
                          router.refresh();
                        } else {
                          setPhotoUploadError(
                            retryRes.error || "Photo upload failed again."
                          );
                        }
                      }}
                      className="px-3 py-1 rounded-md bg-primary text-primary-foreground font-semibold text-xs hover:bg-primary-hover disabled:opacity-50"
                    >
                      {retryingPhoto ? "Retrying photo..." : "Retry Photo Upload"}
                    </button>
                  )}
                </div>
              )}
            </div>
            {inviteUrl && (
              <div className="max-w-lg mx-auto rounded-[10px] border border-border-strong bg-card p-2 flex items-center gap-2 text-left">
                <Link2 className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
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
                  className="min-h-[38px] md:min-h-0 md:h-8 px-3 py-1 rounded-[8px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 hover:bg-primary-hover cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {/* Refined Single-Line 3-Step Indicator */}
            <nav
              aria-label="Registration progress"
              className="grid grid-cols-3 gap-1 p-1 rounded-[11px] border border-border bg-card-elevated/70"
            >
              {(
                [
                  [1, "Details", "Member details"],
                  [2, "Membership", "Membership"],
                  [3, "Payment", "Payment"],
                ] as const
              ).map(([num, shortLabel, fullLabel]) => {
                const isActive = step === num;
                const isDone = step > num;
                return (
                  <button
                    key={num}
                    type="button"
                    disabled={!isDone || isSubmitting}
                    onClick={() => {
                      if (isDone && !isSubmitting) {
                        setError(null);
                        setStep(num);
                      }
                    }}
                    aria-current={isActive ? "step" : undefined}
                    className={`h-8 px-2 rounded-[8px] border text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                      isActive
                        ? "bg-primary/14 border-primary/50 text-foreground"
                        : isDone
                        ? "bg-card border-border/80 text-foreground/85 hover:bg-hover cursor-pointer"
                        : "bg-transparent border-transparent text-muted-foreground cursor-default"
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full text-[10px] font-bold inline-flex items-center justify-center shrink-0 tabular-nums ${
                        isActive
                          ? "bg-primary text-primary-foreground"
                          : isDone
                          ? "bg-primary/20 text-primary"
                          : "bg-border/60 text-muted-foreground"
                      }`}
                    >
                      {isDone ? <Check className="w-2.5 h-2.5" aria-hidden="true" /> : num}
                    </span>
                    <span className="sm:hidden truncate">{shortLabel}</span>
                    <span className="hidden sm:inline truncate">{fullLabel}</span>
                  </button>
                );
              })}
            </nav>

            <form
              id="quick-enroll-form"
              onSubmit={handleFormSubmit}
              noValidate
              className="space-y-3"
            >
              {error && (
                <div
                  role="alert"
                  className="rounded-[10px] border border-destructive-border bg-destructive-bg px-3 py-2 text-xs font-medium text-destructive-foreground space-y-1.5"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                  {(duplicatePhoneDetected || allowSharedPhone) && (
                    <label className="flex items-center gap-2 pt-1 text-xs font-medium text-foreground cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={allowSharedPhone}
                        onChange={(e) => {
                          setAllowSharedPhone(e.target.checked);
                          if (e.target.checked) setError(null);
                        }}
                        className="w-4 h-4 rounded border-input accent-primary cursor-pointer"
                      />
                      <span>Allow shared family phone number for this member</span>
                    </label>
                  )}
                </div>
              )}

              {/* STEP 1 — MEMBER DETAILS */}
              {step === 1 && (
                <div className="space-y-2.5 sm:space-y-3">
                  {/* Compact Member Photo Strip */}
                  <div className="rounded-[11px] border border-border/80 bg-card-elevated/60 px-3 py-2 [&_img]:w-11 [&_img]:h-11 [&_button]:min-h-0 [&_button]:h-7 [&_button]:px-2.5 [&_button]:py-0.5 [&_button]:text-[11px]">
                    <ImageUploadField
                      category="member_avatar"
                      label="Member photo (optional)"
                      helperText="JPG, PNG or WebP · uploaded after save"
                      rounded="full"
                      captureMode="user"
                      onStagedFileChange={setStagedPhotoFile}
                    />
                  </div>

                  {/* Full Name */}
                  <FormField
                    label="Member's Full Name"
                    htmlFor="add-member-full-name"
                    required
                  >
                    <TextInput
                      id="add-member-full-name"
                      type="text"
                      required
                      maxLength={100}
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Enter member's full name"
                    />
                  </FormField>

                  {/* Phone Number */}
                  <FormField
                    label="Member's Phone Number"
                    htmlFor="add-member-phone"
                    required
                  >
                    <CountryPhoneInput
                      id="add-member-phone"
                      required
                      countryCode={phoneCode}
                      onCountryCodeChange={(code) => {
                        setPhoneCode(code);
                        setAllowSharedPhone(false);
                        setDuplicatePhoneDetected(false);
                      }}
                      value={phoneLocal}
                      onChange={(val) => {
                        setPhoneLocal(val);
                        setAllowSharedPhone(false);
                        setDuplicatePhoneDetected(false);
                        if (error) setError(null);
                      }}
                      placeholder="Enter 10-digit mobile number"
                      prefixIcon={<Phone className="w-3.5 h-3.5 text-muted-foreground" />}
                    />
                  </FormField>

                  {/* WhatsApp Toggle & Optional Separate Number */}
                  <div className="space-y-2">
                    <div className="rounded-[10px] border border-border/70 bg-card-elevated/40 px-3 py-2 flex items-center justify-between gap-2">
                      <ToggleSwitch
                        id="add-member-same-whatsapp"
                        checked={sameAsPhone}
                        onChange={(checked) => {
                          setSameAsPhone(checked);
                          if (!checked && !whatsappLocal) {
                            setWhatsappCode(phoneCode);
                            setWhatsappLocal(phoneLocal);
                          }
                        }}
                        icon={
                          <WhatsAppIcon
                            className="w-4 h-4 text-success-foreground"
                            aria-hidden="true"
                          />
                        }
                        label="Same number for WhatsApp"
                      />
                    </div>

                    {!sameAsPhone && (
                      <FormField
                        label="WhatsApp number"
                        htmlFor="add-member-whatsapp"
                        optional
                        helperText={
                          hasIndependentWhatsappMismatch ? (
                            <span className="text-warning-foreground">
                              Separate WhatsApp storage is pending a database update; WhatsApp
                              links currently use the primary Phone Number.
                            </span>
                          ) : undefined
                        }
                      >
                        <CountryPhoneInput
                          id="add-member-whatsapp"
                          countryCode={whatsappPreviewCode}
                          onCountryCodeChange={setWhatsappCode}
                          value={whatsappPreviewLocal}
                          onChange={setWhatsappLocal}
                          placeholder="Enter WhatsApp number"
                        />
                      </FormField>
                    )}
                  </div>

                  {/* Conditional Branch selector (multi-branch only) */}
                  {branches.length > 1 && (
                    <FormField label="Branch" htmlFor="add-member-branch">
                      <NativeSelect
                        id="add-member-branch"
                        value={effectiveBranchId}
                        onChange={(e) => setSelectedBranchId(e.target.value)}
                        aria-label="Branch"
                      >
                        {branches.map((b) => (
                          <option
                            key={b.id}
                            value={b.id}
                            className="bg-popover text-popover-foreground"
                          >
                            {b.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </FormField>
                  )}

                  {/* Collapsible Additional Information with crisp ChevronDown */}
                  <details className="group rounded-[11px] border border-border/80 bg-card-elevated/50 open:border-border transition-colors">
                    <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden px-3 py-2.5 min-h-[42px] md:min-h-[38px] flex items-center justify-between gap-2 select-none text-xs sm:text-[13px] font-semibold text-foreground">
                      <span className="truncate">
                        Additional information{" "}
                        <span className="text-[11px] font-normal text-muted-foreground">
                          (optional)
                        </span>
                      </span>
                      <ChevronDown
                        className="w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 group-open:rotate-180"
                        aria-hidden="true"
                      />
                    </summary>

                    <div className="px-3 pb-3 pt-2.5 border-t border-divider space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <FormField
                          label="Email address"
                          htmlFor="add-member-email"
                          optional
                          className="sm:col-span-2"
                        >
                          <TextInput
                            id="add-member-email"
                            type="email"
                            leftIcon={<Mail className="w-4 h-4" />}
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              if (error) setError(null);
                            }}
                            placeholder="Enter email address"
                          />
                        </FormField>

                        <FormField
                          label="Joining date"
                          htmlFor="add-member-joining-date"
                          optional
                        >
                          <DateInput
                            id="add-member-joining-date"
                            dateConstraint="past_or_today"
                            max={todayIST}
                            value={joiningDate}
                            onChange={(e) => {
                              setJoiningDate(e.target.value);
                              if (error) setError(null);
                            }}
                            aria-label="Joining date"
                          />
                        </FormField>

                        <FormField
                          label="Date of birth"
                          htmlFor="add-member-dob"
                          rightMeta={
                            computedAge !== null ? (
                              <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-foreground border border-primary/35 tabular-nums">
                                {computedAge} yrs
                              </span>
                            ) : undefined
                          }
                        >
                          <DateInput
                            id="add-member-dob"
                            dateConstraint="dob"
                            max={todayIST}
                            value={dateOfBirth}
                            onChange={(e) => {
                              setDateOfBirth(e.target.value);
                              if (error) setError(null);
                            }}
                            aria-label="Date of birth"
                          />
                        </FormField>
                      </div>

                      {/* Refined Nullable Gender Segmented Control */}
                      <FormField
                        label="Gender"
                        optional
                        rightMeta={
                          gender ? (
                            <button
                              type="button"
                              onClick={() => setGender(null)}
                              className="text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              Clear
                            </button>
                          ) : undefined
                        }
                      >
                        <SegmentedToggle
                          value={gender}
                          onChange={setGender}
                          options={MEMBER_GENDER_OPTIONS}
                          allowClear
                          ariaLabel="Gender"
                        />
                      </FormField>

                      <FormField
                        label="Medical / physical notes"
                        htmlFor="add-member-notes"
                        optional
                      >
                        <TextArea
                          id="add-member-notes"
                          rows={2}
                          maxLength={500}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Allergies, injuries, training preferences..."
                        />
                      </FormField>

                      <div className="pt-2 border-t border-divider space-y-3">
                        <FormField
                          label="Address"
                          htmlFor="add-member-address"
                          optional
                        >
                          <TextInput
                            id="add-member-address"
                            type="text"
                            maxLength={300}
                            leftIcon={<MapPin className="w-4 h-4" />}
                            value={address}
                            onChange={(e) => setAddress(e.target.value)}
                            placeholder="Residential address or locality"
                          />
                        </FormField>

                        <FormField label="Emergency contact" optional>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <TextInput
                              id="add-member-emergency-name"
                              type="text"
                              maxLength={100}
                              value={emergencyContactName}
                              onChange={(e) => setEmergencyContactName(e.target.value)}
                              placeholder="Contact name"
                              aria-label="Emergency contact name"
                            />
                            <TextInput
                              id="add-member-emergency-phone"
                              type="tel"
                              inputMode="tel"
                              maxLength={25}
                              value={emergencyContactPhone}
                              onChange={(e) => {
                                setEmergencyContactPhone(e.target.value);
                                if (error) setError(null);
                              }}
                              placeholder="Contact phone"
                              aria-label="Emergency contact phone"
                            />
                          </div>
                        </FormField>
                      </div>
                    </div>
                  </details>
                </div>
              )}

              {/* STEP 2 — MEMBERSHIP */}
              {step === 2 && (
                <div className="space-y-3">
                  <div className="rounded-[10px] border border-border/80 bg-card-elevated/50 px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-[13px] font-semibold text-foreground">
                      Membership plan
                    </span>
                    <ToggleSwitch
                      id="add-member-assign-now"
                      checked={assignMembership && plans.length > 0}
                      disabled={plans.length === 0}
                      onChange={(checked) => {
                        setAssignMembership(checked);
                        setError(null);
                      }}
                      label="Assign now"
                    />
                  </div>

                  {plans.length === 0 ? (
                    <div className="rounded-[11px] border border-dashed border-border-strong bg-card-elevated/60 p-3.5 text-xs sm:text-[13px] text-text-secondary">
                      No active plans configured yet. Click <strong>Add Member</strong>{" "}
                      below to save {fullName.trim() || "this member"} without a plan, and
                      assign one later.
                    </div>
                  ) : !assignMembership ? (
                    <div className="rounded-[11px] border border-dashed border-border-strong bg-card-elevated/60 p-3.5 text-xs sm:text-[13px] text-text-secondary">
                      Member will be registered without a membership contract. You can
                      assign a plan anytime from their profile.
                    </div>
                  ) : (
                    <>
                      <FormField label="Select plan" htmlFor="add-member-plan" required>
                        <NativeSelect
                          id="add-member-plan"
                          value={effectivePlanId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setSelectedPlanId(nextId);
                            const nextPlan = plans.find((p) => p.id === nextId);
                            if (nextPlan && Number(discount) > nextPlan.price) {
                              setDiscount(String(nextPlan.price));
                            }
                            setError(null);
                          }}
                          aria-label="Select plan"
                        >
                          <option
                            value=""
                            disabled
                            className="bg-popover text-popover-foreground"
                          >
                            Select membership plan
                          </option>
                          {plans.map((p) => (
                            <option
                              key={p.id}
                              value={p.id}
                              className="bg-popover text-popover-foreground"
                            >
                              {p.name} — {formatCurrency(p.price)} ({getPlanDurationDays(p)} days)
                            </option>
                          ))}
                        </NativeSelect>
                      </FormField>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <FormField label="Start date" htmlFor="add-member-start-date" required>
                          <DateInput
                            id="add-member-start-date"
                            dateConstraint="operational"
                            value={startDate}
                            onChange={(e) => {
                              setStartDate(e.target.value);
                              setError(null);
                            }}
                            required
                            aria-label="Start date"
                          />
                        </FormField>

                        <FormField
                          label="Discount (₹)"
                          htmlFor="add-member-discount"
                          optional
                        >
                          <CurrencyInput
                            id="add-member-discount"
                            min={0}
                            max={selectedPlan?.price ?? undefined}
                            minAmount={0}
                            maxAmount={selectedPlan?.price ?? undefined}
                            stepAmount={100}
                            value={discount}
                            onValueChange={(nextValue) => {
                              setDiscount(nextValue);
                              if (error) setError(null);
                            }}
                            placeholder="0"
                          />
                        </FormField>
                      </div>

                      {selectedPlan && (
                        <div className="rounded-[11px] border border-border/80 bg-card-elevated/60 px-3.5 py-2.5 space-y-1.5 text-xs sm:text-[13px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Validity</span>
                            <span className="font-medium text-foreground text-right tabular-nums">
                              {formatDisplayDate(startDate)} –{" "}
                              {formatDisplayDate(computedEndDate)} (
                              {getPlanDurationDays(selectedPlan)}d)
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Plan price</span>
                            <span className="font-medium text-foreground tabular-nums">
                              {formatCurrency(planPrice)}
                            </span>
                          </div>
                          {parsedDiscount > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-muted-foreground">Discount</span>
                              <span className="font-semibold text-success-foreground tabular-nums">
                                − {formatCurrency(parsedDiscount)}
                              </span>
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-divider">
                            <span className="font-semibold text-foreground">Total payable</span>
                            <span className="text-sm sm:text-base font-bold text-foreground tabular-nums">
                              {formatCurrency(netPayable)}
                            </span>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* STEP 3 — PAYMENT (Compact single-screen layout) */}
              {step === 3 && assignMembership && selectedPlan && (
                <div className="space-y-2">
                  {/* Compact Context & Payable Header Strip */}
                  <div className="rounded-[10px] border border-border/80 bg-card-elevated/60 px-3 py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs sm:text-[13px] font-semibold text-foreground truncate">
                        {fullName.trim()}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate tabular-nums">
                        {selectedPlan.name} · {formatDisplayDate(startDate)} –{" "}
                        {formatDisplayDate(computedEndDate)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[10px] uppercase tracking-wider font-medium text-muted-foreground leading-none">
                        Payable
                      </div>
                      <div className="text-sm sm:text-[15px] font-bold text-foreground tabular-nums leading-tight mt-0.5">
                        {formatCurrency(netPayable)}
                      </div>
                    </div>
                  </div>

                  {netPayable === 0 ? (
                    <div className="rounded-[10px] border border-info-border bg-info-bg px-3 py-2 text-xs sm:text-[13px] text-info-foreground">
                      No payment required for this membership.
                    </div>
                  ) : (
                    <>
                      {/* Single-Row Payment Status Tiles */}
                      <FormField label="Payment status" required>
                        <RadioTileGroup
                          name="enroll-payment-status"
                          value={paymentStatus}
                          onChange={(nextStatus) => {
                            setPaymentStatus(nextStatus);
                            if (nextStatus !== "partial") {
                              setPartialAmount("");
                            }
                            setError(null);
                          }}
                          options={paymentStatusTileOptions}
                          ariaLabel="Payment status"
                          columnsClass="grid-cols-3"
                        />
                      </FormField>

                      {paymentStatus === "later" ? (
                        <div className="rounded-[10px] border border-warning-border bg-warning-bg px-3 py-2 text-xs text-warning-foreground">
                          <span className="font-semibold tabular-nums">
                            {formatCurrency(netPayable)}
                          </span>{" "}
                          will be recorded as pending dues. No payment collected today.
                        </div>
                      ) : (
                        <>
                          {/* Single-Row Payment Method Tiles (unified style) */}
                          <FormField label="Payment method" required>
                            <RadioTileGroup
                              name="enroll-payment-method"
                              value={paymentMethod}
                              onChange={setPaymentMethod}
                              options={paymentMethodTileOptions}
                              ariaLabel="Payment method"
                              columnsClass="grid-cols-4"
                            />
                          </FormField>

                          {paymentStatus === "partial" && (
                            <FormField
                              label="Amount received (₹)"
                              htmlFor="add-member-amount-paid"
                              required
                              rightMeta={
                                halfPayable ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPartialAmount(halfPayable);
                                      if (error) setError(null);
                                    }}
                                    className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 border border-primary/35 text-foreground hover:bg-primary/18 transition-colors cursor-pointer tabular-nums"
                                  >
                                    50% ({formatCurrency(Number(halfPayable))})
                                  </button>
                                ) : undefined
                              }
                            >
                              <CurrencyInput
                                id="add-member-amount-paid"
                                min={0}
                                max={netPayable}
                                minAmount={0}
                                maxAmount={Math.max(
                                  0,
                                  (Math.round(netPayable * 100) - 1) / 100
                                )}
                                stepAmount={100}
                                required
                                value={partialAmount}
                                onValueChange={(nextValue) => {
                                  setPartialAmount(nextValue);
                                  if (error) setError(null);
                                }}
                                placeholder={`Less than ${formatCurrency(netPayable)}`}
                              />
                            </FormField>
                          )}
                        </>
                      )}

                      {/* Compact Side-by-Side Reconciliation Bar */}
                      <div className="grid grid-cols-2 divide-x divide-divider rounded-[10px] border border-border/80 bg-card-elevated/60">
                        <div className="px-3 py-1.5 flex items-center justify-between gap-2">
                          <span className="text-[11px] sm:text-xs text-muted-foreground">
                            Received
                          </span>
                          <span className="text-xs sm:text-sm font-bold text-success-foreground tabular-nums">
                            {formatCurrency(parsedPaid)}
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
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            {formatCurrency(balanceDue)}
                          </span>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </form>
          </div>
        )}
      </ResponsiveMemberDialog>
    </>
  );
}
