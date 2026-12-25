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
  Building2,
  Calendar,
  MapPin,
  Phone,
  Link2,
  Landmark,
  ChevronRight,
  ChevronLeft,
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
  id: PaymentStatusOption;
  label: string;
  description: string;
}[] = [
  { id: "full", label: "Fully paid", description: "Full payable collected now" },
  { id: "partial", label: "Partial payment", description: "Collect part now, record balance" },
  { id: "later", label: "Pay later", description: "Record total payable as pending dues" },
];

const PAYMENT_METHODS: {
  id: SupportedPaymentMethod;
  label: string;
  icon: typeof Banknote;
}[] = [
  { id: "cash", label: "Cash", icon: Banknote },
  { id: "upi", label: "UPI", icon: Smartphone },
  { id: "card", label: "Card", icon: CreditCard },
  { id: "bank_transfer", label: "Bank", icon: Landmark },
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

  const footerContent = registrationComplete ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {waShareUrl && (
        <a
          href={waShareUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] md:min-h-0 md:h-10 px-4 py-2 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-success-foreground text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <WhatsAppIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Share on WhatsApp</span>
        </a>
      )}
      <button
        type="button"
        onClick={closeImmediately}
        className="min-h-[44px] md:min-h-0 md:h-10 w-full sm:w-auto min-w-[130px] px-5 py-2 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold transition-colors cursor-pointer"
      >
        Done
      </button>
    </div>
  ) : (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5">
        {step === 1 ? (
          <button
            type="button"
            onClick={handleRequestClose}
            disabled={isSubmitting}
            className="min-h-[44px] md:min-h-0 md:h-10 px-4 py-2 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
        ) : (
          <button
            type="button"
            onClick={handleBack}
            disabled={isSubmitting}
            className="min-h-[44px] md:min-h-0 md:h-10 px-4 py-2 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-foreground text-sm font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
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
            className="min-h-[44px] md:min-h-0 md:h-10 px-3.5 py-2 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-foreground text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Assign later
          </button>
        )}

        <button
          type="submit"
          form="quick-enroll-form"
          disabled={isSubmitting}
          className="min-h-[44px] md:min-h-0 md:h-10 flex-1 px-5 py-2 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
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
        maxWidthClass="md:max-w-[600px]"
        showUnsavedConfirm={showUnsavedConfirm}
        onConfirmDiscard={closeImmediately}
        onCancelDiscard={() => setShowUnsavedConfirm(false)}
        footer={footerContent}
      >
        {registrationComplete ? (
          <div className="rounded-[11px] border border-success-border bg-success-bg p-5 text-center space-y-4">
            <div className="w-12 h-12 rounded-[12px] bg-card border border-success-border text-success-foreground flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-bold text-foreground">
                {enrolledName} has been added
              </h3>
              <p className="text-xs sm:text-sm text-text-secondary max-w-md mx-auto">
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
              <div className="max-w-lg mx-auto rounded-[10px] border border-border-strong bg-card p-2.5 flex items-center gap-2 text-left">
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
                  className="min-h-[44px] md:min-h-0 md:h-9 px-3 py-1.5 rounded-[8px] bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 hover:bg-primary-hover cursor-pointer"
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
          <div className="space-y-4">
            {/* 3-Step Registration Indicator */}
            <nav aria-label="Registration progress" className="grid grid-cols-3 gap-1.5">
              {(
                [
                  [1, "Member details"],
                  [2, "Membership"],
                  [3, "Payment"],
                ] as const
              ).map(([num, label]) => {
                const isActive = step === num;
                const isDone = step > num;
                return (
                  <div
                    key={num}
                    aria-current={isActive ? "step" : undefined}
                    className={`px-2 py-2 rounded-[10px] border text-center text-[11px] sm:text-xs font-semibold transition-colors ${
                      isActive
                        ? "bg-primary text-primary-foreground border-primary"
                        : isDone
                        ? "bg-accent text-accent-foreground border-border-strong"
                        : "bg-card-elevated text-muted-foreground border-border"
                    }`}
                  >
                    {num}. {label}
                  </div>
                );
              })}
            </nav>

            <form
              id="quick-enroll-form"
              onSubmit={handleFormSubmit}
              noValidate
              className="space-y-3.5"
            >
              {error && (
                <div
                  role="alert"
                  className="rounded-[10px] border border-destructive-border bg-destructive-bg px-3.5 py-2.5 text-xs font-medium text-destructive-foreground space-y-2"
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
                <div className="space-y-3.5">
                  {/* Optional Member Photo (Record-first upload after creation) */}
                  <div className="rounded-[11px] border border-border bg-card-elevated p-3">
                    <ImageUploadField
                      category="member_avatar"
                      label="Member photo (optional)"
                      helperText="JPEG, PNG, or WebP. Uploaded safely after member record is saved."
                      rounded="full"
                      captureMode="user"
                      onStagedFileChange={setStagedPhotoFile}
                    />
                  </div>

                  {/* Full Name */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="add-member-full-name"
                      className="block text-sm font-medium text-foreground"
                    >
                      Full name<span className="ml-0.5 text-destructive-foreground">*</span>
                    </label>
                    <input
                      id="add-member-full-name"
                      type="text"
                      required
                      maxLength={100}
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Enter full name"
                      className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                    />
                  </div>

                  {/* Phone Number */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="add-member-phone"
                      className="block text-sm font-medium text-foreground"
                    >
                      Phone number<span className="ml-0.5 text-destructive-foreground">*</span>
                    </label>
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
                      placeholder="10-digit mobile number"
                      prefixIcon={<Phone className="w-3.5 h-3.5 text-muted-foreground" />}
                    />
                  </div>

                  {/* WhatsApp Toggle & Optional Number */}
                  <div className="space-y-2">
                    <label className="min-h-[44px] md:min-h-0 md:h-9 inline-flex items-center gap-2.5 cursor-pointer select-none">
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
                        className="w-4 h-4 rounded border-input accent-primary cursor-pointer"
                      />
                      <WhatsAppIcon className="w-4 h-4 text-success-foreground shrink-0" aria-hidden="true" />
                      <span className="text-xs sm:text-sm font-medium text-foreground">
                        Same number for WhatsApp
                      </span>
                    </label>

                    {!sameAsPhone && (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="add-member-whatsapp"
                          className="block text-sm font-medium text-foreground"
                        >
                          WhatsApp number{" "}
                          <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                        </label>
                        <CountryPhoneInput
                          id="add-member-whatsapp"
                          countryCode={whatsappPreviewCode}
                          onCountryCodeChange={setWhatsappCode}
                          value={whatsappPreviewLocal}
                          onChange={setWhatsappLocal}
                          placeholder="Enter WhatsApp number"
                        />
                        {hasIndependentWhatsappMismatch && (
                          <p className="text-xs leading-snug text-warning-foreground">
                            Separate WhatsApp storage is pending a database update; WhatsApp
                            links currently use the primary Phone Number.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Conditional Branch selector (multi-branch only) */}
                  {branches.length > 1 && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="add-member-branch"
                        className="block text-sm font-medium text-foreground"
                      >
                        Branch
                      </label>
                      <div className="relative flex items-center">
                        <Building2 className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                        <select
                          id="add-member-branch"
                          value={effectiveBranchId}
                          onChange={(e) => setSelectedBranchId(e.target.value)}
                          className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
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

                  {/* Compact Additional Information Section */}
                  <details className="rounded-[11px] border border-border bg-card-elevated px-3.5 py-2.5">
                    <summary className="cursor-pointer text-sm font-semibold text-foreground select-none min-h-[44px] md:min-h-[34px] flex items-center justify-between">
                      <span>
                        Additional information{" "}
                        <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                      </span>
                    </summary>

                    <div className="pt-3 mt-2 border-t border-divider space-y-3.5">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        <div className="space-y-1.5 md:col-span-2">
                          <label
                            htmlFor="add-member-email"
                            className="block text-sm font-medium text-foreground"
                          >
                            Email address{" "}
                            <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                          </label>
                          <div className="relative flex items-center">
                            <Mail className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                            <input
                              id="add-member-email"
                              type="email"
                              value={email}
                              onChange={(e) => {
                                setEmail(e.target.value);
                                if (error) setError(null);
                              }}
                              placeholder="Enter email address"
                              className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="add-member-joining-date"
                            className="block text-sm font-medium text-foreground"
                          >
                            Joining date{" "}
                            <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                          </label>
                          <div className="relative flex items-center">
                            <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                            <input
                              id="add-member-joining-date"
                              type="date"
                              max={todayIST}
                              value={joiningDate}
                              onChange={(e) => {
                                setJoiningDate(e.target.value);
                                if (error) setError(null);
                              }}
                              className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="add-member-dob"
                              className="text-sm font-medium text-foreground"
                            >
                              Date of birth
                            </label>
                            {computedAge !== null && (
                              <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-accent text-accent-foreground border border-border tabular-nums">
                                Age {computedAge} yrs
                              </span>
                            )}
                          </div>
                          <input
                            id="add-member-dob"
                            type="date"
                            max={todayIST}
                            value={dateOfBirth}
                            onChange={(e) => {
                              setDateOfBirth(e.target.value);
                              if (error) setError(null);
                            }}
                            className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-sm font-medium text-foreground">
                          Gender{" "}
                          <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                        </span>
                        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Gender">
                          {MEMBER_GENDER_OPTIONS.map((opt) => {
                            const selected = gender === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                aria-pressed={selected}
                                onClick={() =>
                                  setGender((prev) => (prev === opt.value ? null : opt.value))
                                }
                                className={`min-h-[44px] md:min-h-0 md:h-10 px-2 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
                                  selected
                                    ? "bg-accent text-accent-foreground border-primary"
                                    : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-hover"
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="add-member-notes"
                          className="block text-sm font-medium text-foreground"
                        >
                          Medical / physical notes{" "}
                          <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                        </label>
                        <textarea
                          id="add-member-notes"
                          rows={2}
                          maxLength={500}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Allergies, injuries, training preferences..."
                          className="w-full px-3 py-2 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring resize-y transition-colors"
                        />
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-divider">
                        <label
                          htmlFor="add-member-address"
                          className="block text-sm font-medium text-foreground"
                        >
                          Address{" "}
                          <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                        </label>
                        <div className="relative flex items-center">
                          <MapPin className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                          <input
                            id="add-member-address"
                            type="text"
                            maxLength={300}
                            value={address}
                            onChange={(e) => setAddress(e.target.value)}
                            placeholder="Residential address or locality"
                            className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-sm font-medium text-foreground">
                          Emergency contact{" "}
                          <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                        </span>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          <input
                            id="add-member-emergency-name"
                            type="text"
                            maxLength={100}
                            value={emergencyContactName}
                            onChange={(e) => setEmergencyContactName(e.target.value)}
                            placeholder="Contact name"
                            aria-label="Emergency contact name"
                            className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                          />
                          <input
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
                            className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                          />
                        </div>
                      </div>
                    </div>
                  </details>
                </div>
              )}

              {/* STEP 2 — MEMBERSHIP */}
              {step === 2 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-divider">
                    <span className="text-sm font-semibold text-foreground">
                      Membership plan
                    </span>
                    <label className="min-h-[44px] md:min-h-0 inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={assignMembership && plans.length > 0}
                        disabled={plans.length === 0}
                        onChange={(e) => {
                          setAssignMembership(e.target.checked);
                          setError(null);
                        }}
                        className="w-4 h-4 rounded border-input accent-primary cursor-pointer disabled:cursor-not-allowed"
                      />
                      <span className="text-xs font-medium text-foreground">
                        Assign membership now
                      </span>
                    </label>
                  </div>

                  {plans.length === 0 ? (
                    <div className="rounded-[11px] border border-dashed border-border-strong bg-card-elevated p-4 text-xs sm:text-sm text-text-secondary">
                      No active plans configured yet. Click <strong>Add Member</strong>{" "}
                      below to save {fullName.trim() || "this member"} without a plan, and
                      assign one later.
                    </div>
                  ) : !assignMembership ? (
                    <div className="rounded-[11px] border border-dashed border-border-strong bg-card-elevated p-4 text-xs sm:text-sm text-text-secondary">
                      Member will be registered without a membership contract. You can
                      assign a plan anytime from their profile.
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <label
                          htmlFor="add-member-plan"
                          className="block text-sm font-medium text-foreground"
                        >
                          Select plan<span className="ml-0.5 text-destructive-foreground">*</span>
                        </label>
                        <select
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
                          className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring cursor-pointer transition-colors"
                        >
                          {plans.map((p) => (
                            <option key={p.id} value={p.id} className="bg-card text-foreground">
                              {p.name} — {formatCurrency(p.price)} ({getPlanDurationDays(p)} days)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="add-member-start-date"
                            className="block text-sm font-medium text-foreground"
                          >
                            Start date<span className="ml-0.5 text-destructive-foreground">*</span>
                          </label>
                          <input
                            id="add-member-start-date"
                            type="date"
                            value={startDate}
                            onChange={(e) => {
                              setStartDate(e.target.value);
                              setError(null);
                            }}
                            className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="add-member-discount"
                            className="block text-sm font-medium text-foreground"
                          >
                            Discount (₹){" "}
                            <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                          </label>
                          <input
                            id="add-member-discount"
                            type="number"
                            min="0"
                            step="0.01"
                            max={selectedPlan?.price ?? undefined}
                            value={discount}
                            onChange={(e) => {
                              setDiscount(e.target.value);
                              if (error) setError(null);
                            }}
                            placeholder="0"
                            className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal tabular-nums text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                          />
                        </div>
                      </div>

                      {selectedPlan && (
                        <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2 text-xs sm:text-sm">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Validity</span>
                            <span className="font-semibold text-foreground text-right tabular-nums">
                              {formatDisplayDate(startDate)} –{" "}
                              {formatDisplayDate(computedEndDate)} (
                              {getPlanDurationDays(selectedPlan)} days)
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Plan price</span>
                            <span className="font-semibold text-foreground tabular-nums">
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
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                            <span className="font-semibold text-foreground">Total payable</span>
                            <span className="text-base font-bold text-foreground tabular-nums">
                              {formatCurrency(netPayable)}
                            </span>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* STEP 3 — PAYMENT */}
              {step === 3 && assignMembership && selectedPlan && (
                <div className="space-y-3.5">
                  {/* Top Summary */}
                  <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-1.5 text-xs sm:text-sm">
                    <div className="font-semibold text-foreground">{fullName.trim()}</div>
                    <div className="text-xs text-muted-foreground">
                      {selectedPlan.name} · {formatDisplayDate(startDate)} –{" "}
                      {formatDisplayDate(computedEndDate)}
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-divider">
                      <span className="text-muted-foreground">Total payable</span>
                      <span className="text-base font-bold text-foreground tabular-nums">
                        {formatCurrency(netPayable)}
                      </span>
                    </div>
                  </div>

                  {netPayable === 0 ? (
                    <div className="rounded-[11px] border border-info-border bg-info-bg p-3 text-xs sm:text-sm text-info-foreground">
                      No payment required for this membership.
                    </div>
                  ) : (
                    <>
                      {/* Payment Status Selection */}
                      <fieldset className="space-y-1.5">
                        <legend className="text-sm font-medium text-foreground">
                          Payment status<span className="ml-0.5 text-destructive-foreground">*</span>
                        </legend>
                        <div className="grid gap-1.5">
                          {PAYMENT_STATUS_OPTIONS.map((opt) => {
                            const selected = paymentStatus === opt.id;
                            return (
                              <label
                                key={opt.id}
                                className={`min-h-[44px] px-3 py-2 rounded-[10px] border flex items-center gap-2.5 cursor-pointer transition-colors ${
                                  selected
                                    ? "bg-accent border-primary text-foreground"
                                    : "bg-card-elevated border-border text-foreground hover:bg-hover"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="enroll-payment-status"
                                  value={opt.id}
                                  checked={selected}
                                  onChange={() => {
                                    setPaymentStatus(opt.id);
                                    if (opt.id !== "partial") {
                                      setPartialAmount("");
                                    }
                                    setError(null);
                                  }}
                                  className="w-4 h-4 accent-primary shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-semibold">
                                    {opt.label}
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {opt.description}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>

                      {paymentStatus === "later" ? (
                        <div className="rounded-[11px] border border-warning-border bg-warning-bg p-3 text-xs sm:text-sm text-warning-foreground">
                          {formatCurrency(netPayable)} will be recorded as pending dues. No
                          payment received today.
                        </div>
                      ) : (
                        <>
                          {/* Payment Method */}
                          <fieldset className="space-y-1.5">
                            <legend className="text-sm font-medium text-foreground">
                              Payment method<span className="ml-0.5 text-destructive-foreground">*</span>
                            </legend>
                            <div className="grid grid-cols-4 gap-1.5">
                              {PAYMENT_METHODS.map((method) => {
                                const Icon = method.icon;
                                const isSelected = paymentMethod === method.id;
                                return (
                                  <button
                                    key={method.id}
                                    type="button"
                                    onClick={() => setPaymentMethod(method.id)}
                                    aria-pressed={isSelected}
                                    className={`min-h-[48px] flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-[10px] border text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                                      isSelected
                                        ? "border-primary bg-accent text-accent-foreground"
                                        : "border-border bg-card-elevated text-muted-foreground hover:text-foreground hover:bg-hover"
                                    }`}
                                  >
                                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    <span className="truncate max-w-full">{method.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </fieldset>

                          {paymentStatus === "partial" && (
                            <div className="space-y-1.5">
                              <label
                                htmlFor="add-member-amount-paid"
                                className="block text-sm font-medium text-foreground"
                              >
                                Amount received (₹)<span className="ml-0.5 text-destructive-foreground">*</span>
                              </label>
                              <input
                                id="add-member-amount-paid"
                                type="number"
                                min="0.01"
                                step="0.01"
                                max={netPayable}
                                required
                                value={partialAmount}
                                onChange={(e) => {
                                  setPartialAmount(e.target.value);
                                  if (error) setError(null);
                                }}
                                placeholder={`Enter amount less than ${formatCurrency(netPayable)}`}
                                className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal tabular-nums text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                              />
                            </div>
                          )}
                        </>
                      )}

                      {/* Live Payment Reconciliation Strip */}
                      <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2 text-xs sm:text-sm">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">Amount received</span>
                          <span className="font-bold text-success-foreground tabular-nums">
                            {formatCurrency(parsedPaid)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-divider">
                          <span className="font-semibold text-foreground">Balance due</span>
                          <span
                            className={`inline-flex items-center gap-1.5 font-bold tabular-nums ${
                              balanceDue === 0
                                ? "text-success-foreground"
                                : "text-warning-foreground"
                            }`}
                          >
                            {balanceDue === 0 ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            ) : (
                              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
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
