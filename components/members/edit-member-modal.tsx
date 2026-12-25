"use client";

import { useState, useMemo, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { updateMemberAction } from "@/lib/actions/members";
import { getTodayIST } from "@/lib/utils";
import {
  calculateAgeFromDOB,
  formatCombinedPhone,
  formatDisplayDate,
  getInitials,
  getMemberAccountStatusMeta,
  MEMBER_GENDER_OPTIONS,
  splitPhoneNumber,
  type MemberAccountStatus,
  type MemberGender,
} from "@/lib/member-form-utils";
import {
  removeMemberAvatarByPath,
  uploadMemberAvatar,
} from "@/lib/members/avatar-storage";
import {
  CountryPhoneInput,
  ResponsiveMemberDialog,
} from "@/components/members/member-form-primitives";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import {
  UserCog,
  User,
  Phone,
  Mail,
  Building2,
  Calendar,
  Info,
  Activity,
  Check,
  AlertCircle,
  Camera,
  Loader2,
  MapPin,
  Trash2,
} from "lucide-react";

interface Branch {
  id: string;
  name: string;
}

export interface EditableMemberData {
  id: string;
  fullName: string;
  phone: string;
  email?: string | null;
  avatarUrl?: string | null;
  branchId: string;
  status: MemberAccountStatus;
  notes?: string | null;
  createdAt?: string | null;
  joiningDate?: string | null;
  importedAt?: string | null;
  gender?: MemberGender | null;
  dateOfBirth?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  extendedProfileSupported?: boolean;
}

interface EditMemberModalProps {
  gymId: string;
  member: EditableMemberData;
  branches: Branch[];
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

const ACCOUNT_STATUS_OPTIONS: {
  id: MemberAccountStatus;
  label: string;
  activeClass: string;
  dotClass: string;
}[] = [
  {
    id: "active",
    label: "Active",
    activeClass: "border-success-border bg-success-bg text-success-foreground",
    dotClass: "bg-success",
  },
  {
    id: "inactive",
    label: "Inactive",
    activeClass: "border-warning-border bg-warning-bg text-warning-foreground",
    dotClass: "bg-warning",
  },
  {
    id: "suspended",
    label: "Suspended",
    activeClass:
      "border-destructive-border bg-destructive-bg text-destructive-foreground",
    dotClass: "bg-destructive",
  },
];

type EditTab = "personal" | "additional";

function EditMemberForm({
  gymId,
  member,
  branches,
  onClose,
  onSuccess,
}: Omit<EditMemberModalProps, "isOpen">) {
  const router = useRouter();
  const initialPhone = useMemo(() => splitPhoneNumber(member.phone), [member.phone]);
  const todayIST = useMemo(() => getTodayIST(), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<EditTab>("personal");
  const [fullName, setFullName] = useState(member.fullName);
  const [phoneCode, setPhoneCode] = useState(initialPhone.countryCode);
  const [phoneLocal, setPhoneLocal] = useState(initialPhone.localNumber);
  const [sameAsPhone, setSameAsPhone] = useState(true);
  const [whatsappCode, setWhatsappCode] = useState(initialPhone.countryCode);
  const [whatsappLocal, setWhatsappLocal] = useState(initialPhone.localNumber);
  const [email, setEmail] = useState(member.email || "");
  const [branchId, setBranchId] = useState(member.branchId || branches[0]?.id || "");
  const [status, setStatus] = useState<MemberAccountStatus>(member.status);
  const [notes, setNotes] = useState(member.notes || "");
  const [joiningDate, setJoiningDate] = useState(member.joiningDate || "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(member.avatarUrl ?? null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [gender, setGender] = useState<MemberGender | null>(member.gender ?? null);
  const [dateOfBirth, setDateOfBirth] = useState(member.dateOfBirth || "");
  const [address, setAddress] = useState(member.address || "");
  const [emergencyContactName, setEmergencyContactName] = useState(
    member.emergencyContactName || ""
  );
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(
    member.emergencyContactPhone || ""
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  const combinedPhone = formatCombinedPhone(phoneCode, phoneLocal);
  const initialCombinedPhone = formatCombinedPhone(
    initialPhone.countryCode,
    initialPhone.localNumber
  );

  const isDirty = useMemo(() => {
    return (
      fullName.trim() !== member.fullName.trim() ||
      combinedPhone !== initialCombinedPhone ||
      email.trim() !== (member.email || "").trim() ||
      branchId !== (member.branchId || branches[0]?.id || "") ||
      status !== member.status ||
      notes.trim() !== (member.notes || "").trim() ||
      joiningDate !== (member.joiningDate || "") ||
      (avatarUrl ?? null) !== (member.avatarUrl ?? null) ||
      (gender ?? null) !== (member.gender ?? null) ||
      dateOfBirth !== (member.dateOfBirth || "") ||
      address.trim() !== (member.address || "").trim() ||
      emergencyContactName.trim() !== (member.emergencyContactName || "").trim() ||
      emergencyContactPhone.trim() !== (member.emergencyContactPhone || "").trim()
    );
  }, [
    fullName,
    member.fullName,
    combinedPhone,
    initialCombinedPhone,
    email,
    member.email,
    branchId,
    member.branchId,
    branches,
    status,
    member.status,
    notes,
    member.notes,
    joiningDate,
    member.joiningDate,
    avatarUrl,
    member.avatarUrl,
    gender,
    member.gender,
    dateOfBirth,
    member.dateOfBirth,
    address,
    member.address,
    emergencyContactName,
    member.emergencyContactName,
    emergencyContactPhone,
    member.emergencyContactPhone,
  ]);

  const computedAge = useMemo(
    () => calculateAgeFromDOB(dateOfBirth, todayIST),
    [dateOfBirth, todayIST]
  );

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || avatarUploading) return;

    setAvatarError(null);
    setAvatarUploading(true);
    const res = await uploadMemberAvatar({
      gymId,
      memberId: member.id,
      file,
    });
    setAvatarUploading(false);

    if (!res.success) {
      setAvatarError(res.error || "Failed to upload member photo.");
      return;
    }

    setAvatarUrl(res.avatarUrl || null);
    onSuccess?.();
    router.refresh();
  };

  const handleRemovePhoto = async () => {
    if (avatarUploading) return;
    setAvatarError(null);
    setAvatarUploading(true);
    const res = await removeMemberAvatarByPath({
      gymId,
      memberId: member.id,
    });
    setAvatarUploading(false);

    if (!res.success) {
      setAvatarError(res.error || "Failed to remove member photo.");
      return;
    }

    setAvatarUrl(null);
    onSuccess?.();
    router.refresh();
  };

  const handleRequestClose = useCallback(() => {
    if (isSubmitting || avatarUploading) return;
    if (isDirty && !showUnsavedConfirm) {
      setShowUnsavedConfirm(true);
      return;
    }
    onClose();
  }, [avatarUploading, isDirty, isSubmitting, onClose, showUnsavedConfirm]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || avatarUploading || !isDirty) return;

    if (fullName.trim().length < 2) {
      setActiveTab("personal");
      setError("Full name must be at least 2 characters.");
      return;
    }
    if (!phoneLocal.trim() || combinedPhone.replace(/\D/g, "").length < 10) {
      setActiveTab("personal");
      setError("Please enter a valid 10-digit phone number.");
      return;
    }
    if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) {
      setActiveTab("personal");
      setError("Please enter a valid email address.");
      return;
    }
    if (joiningDate && joiningDate > todayIST) {
      setActiveTab("personal");
      setError("Joining date cannot be in the future.");
      return;
    }
    if (dateOfBirth && dateOfBirth > todayIST) {
      setActiveTab("additional");
      setError("Date of birth cannot be in the future.");
      return;
    }
    if (
      emergencyContactPhone.trim() &&
      emergencyContactPhone.replace(/\D/g, "").length < 10
    ) {
      setActiveTab("additional");
      setError("Emergency contact phone must have at least 10 digits.");
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const extendedPayload =
        member.extendedProfileSupported === false &&
        !gender &&
        !dateOfBirth &&
        !address.trim() &&
        !emergencyContactName.trim() &&
        !emergencyContactPhone.trim()
          ? {}
          : {
              gender: gender ?? null,
              dateOfBirth: dateOfBirth || null,
              address: address.trim() || null,
              emergencyContactName: emergencyContactName.trim() || null,
              emergencyContactPhone: emergencyContactPhone.trim() || null,
            };

      const result = await updateMemberAction({
        gymId,
        memberId: member.id,
        fullName: fullName.trim(),
        phone: combinedPhone,
        email: email.trim() || undefined,
        branchId,
        status,
        notes:
          member.notes === undefined && !notes.trim()
            ? undefined
            : notes.trim() || null,
        joiningDate:
          member.joiningDate === undefined && !joiningDate
            ? undefined
            : joiningDate || null,
        ...extendedPayload,
      });

      if (result.error || !result.success) {
        setError(result.error || "Failed to update member details.");
      } else {
        onSuccess?.();
        router.refresh();
        onClose();
      }
    } catch {
      setError("Failed to update member details. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const statusMeta = getMemberAccountStatusMeta(status);
  const whatsappPreviewCode = sameAsPhone ? phoneCode : whatsappCode;
  const whatsappPreviewLocal = sameAsPhone ? phoneLocal : whatsappLocal;
  const hasIndependentWhatsappMismatch =
    !sameAsPhone &&
    Boolean(whatsappLocal.trim()) &&
    formatCombinedPhone(whatsappCode, whatsappLocal) !== combinedPhone;

  const badgeToneClass =
    status === "active"
      ? "bg-success-bg text-success-foreground border-success-border"
      : status === "suspended"
      ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
      : "bg-warning-bg text-warning-foreground border-warning-border";

  const footerContent = (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center text-xs text-muted-foreground">
        <span role="status">
          {isDirty ? "Unsaved changes" : "No unsaved changes"}
        </span>
      </div>
      <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5">
        <button
          type="button"
          onClick={handleRequestClose}
          disabled={isSubmitting}
          className="min-h-[44px] md:min-h-0 md:h-10 w-full sm:w-auto px-4 py-2 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          form="edit-member-form"
          disabled={isSubmitting || !isDirty}
          className="min-h-[44px] md:min-h-0 md:h-10 w-full sm:w-auto px-5 py-2 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{isSubmitting ? "Saving..." : "Save Changes"}</span>
        </button>
      </div>
    </div>
  );

  return (
    <ResponsiveMemberDialog
      isOpen={true}
      onRequestClose={handleRequestClose}
      title="Edit Member"
      subtitle="Update member information"
      icon={<UserCog className="w-5 h-5" />}
      maxWidthClass="md:max-w-[840px]"
      showUnsavedConfirm={showUnsavedConfirm}
      onConfirmDiscard={onClose}
      onCancelDiscard={() => setShowUnsavedConfirm(false)}
      footer={footerContent}
    >
      <form
        id="edit-member-form"
        onSubmit={handleSubmit}
        noValidate
        className="space-y-3.5"
      >
        {error && (
          <div
            role="alert"
            className="rounded-[10px] border border-destructive-border bg-destructive-bg px-3.5 py-2.5 text-xs font-medium text-destructive-foreground flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Member Identity & Photo Summary Bar (no visible internal ID) */}
        <div className="rounded-[11px] border border-border bg-card-elevated px-3.5 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt={fullName.trim() || member.fullName}
                  className="w-11 h-11 rounded-full object-cover border border-border shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-accent text-accent-foreground border border-border font-bold text-sm flex items-center justify-center shrink-0">
                  {getInitials(fullName || member.fullName)}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-bold text-foreground [overflow-wrap:anywhere] leading-tight">
                  {fullName.trim() || member.fullName}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {joiningDate
                    ? `Joined ${formatDisplayDate(joiningDate)}`
                    : member.importedAt
                      ? "Joined date not recorded"
                      : member.createdAt
                        ? `Joined ${formatDisplayDate(member.createdAt)}`
                        : "Profile record"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoChange}
                className="sr-only"
                aria-label="Upload member profile photo"
              />
              <button
                type="button"
                disabled={avatarUploading || isSubmitting}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] md:min-h-0 md:h-8 px-2.5 py-1 rounded-[8px] border border-border bg-card hover:bg-hover text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {avatarUploading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
                <span>{avatarUrl ? "Change photo" : "Add photo"}</span>
              </button>
              {avatarUrl && (
                <button
                  type="button"
                  disabled={avatarUploading || isSubmitting}
                  onClick={handleRemovePhoto}
                  aria-label="Remove profile photo"
                  className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 px-2 py-1 rounded-[8px] border border-border bg-card hover:bg-hover text-xs font-semibold text-destructive-foreground inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-xs font-semibold border shrink-0 ${badgeToneClass}`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`}
                  aria-hidden="true"
                />
                {statusMeta.label}
              </span>
            </div>
          </div>

          {avatarError && (
            <div
              role="alert"
              className="rounded-[8px] border border-warning-border bg-warning-bg px-2.5 py-1.5 text-xs text-warning-foreground font-medium"
            >
              {avatarError}
            </div>
          )}
        </div>

        {/* Mobile Tab Switcher (hidden on desktop where both columns show side-by-side) */}
        <div
          role="tablist"
          aria-label="Edit member sections"
          className="grid grid-cols-2 gap-1.5 md:hidden"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "personal"}
            aria-controls="edit-panel-personal"
            onClick={() => setActiveTab("personal")}
            className={`min-h-[44px] px-3 py-2 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === "personal"
                ? "bg-accent text-accent-foreground border-primary"
                : "bg-card-elevated text-muted-foreground border-border hover:bg-hover"
            }`}
          >
            Personal details
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "additional"}
            aria-controls="edit-panel-additional"
            onClick={() => setActiveTab("additional")}
            className={`min-h-[44px] px-3 py-2 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === "additional"
                ? "bg-accent text-accent-foreground border-primary"
                : "bg-card-elevated text-muted-foreground border-border hover:bg-hover"
            }`}
          >
            Additional info
          </button>
        </div>

        {/* Mobile Tabbed / Desktop Two-Column Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-5 items-start">
          {/* Left Column: Personal Details + Account Status */}
          <section
            id="edit-panel-personal"
            className={
              activeTab === "personal"
                ? "space-y-3.5 min-w-0"
                : "hidden md:block space-y-3.5 min-w-0"
            }
          >
            <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-3.5">
              <div className="flex items-center gap-2 pb-1.5 border-b border-divider">
                <User className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-foreground">Personal details</h3>
              </div>

            {/* Full Name */}
            <div className="space-y-1.5">
              <label
                htmlFor="edit-member-full-name"
                className="block text-sm font-medium text-foreground"
              >
                Full name<span className="ml-0.5 text-destructive-foreground">*</span>
              </label>
              <input
                id="edit-member-full-name"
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
                htmlFor="edit-member-phone"
                className="block text-sm font-medium text-foreground"
              >
                Phone number<span className="ml-0.5 text-destructive-foreground">*</span>
              </label>
              <CountryPhoneInput
                id="edit-member-phone"
                required
                countryCode={phoneCode}
                onCountryCodeChange={setPhoneCode}
                value={phoneLocal}
                onChange={(val) => {
                  setPhoneLocal(val);
                  if (error) setError(null);
                }}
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
                    htmlFor="edit-member-whatsapp"
                    className="block text-sm font-medium text-foreground"
                  >
                    WhatsApp number{" "}
                    <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <CountryPhoneInput
                    id="edit-member-whatsapp"
                    countryCode={whatsappPreviewCode}
                    onCountryCodeChange={setWhatsappCode}
                    value={whatsappPreviewLocal}
                    onChange={setWhatsappLocal}
                  />
                  {hasIndependentWhatsappMismatch && (
                    <p className="text-xs leading-snug text-warning-foreground">
                      Separate WhatsApp persistence awaits a DB schema update; links
                      currently use Phone Number.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Email */}
            <div className="space-y-1.5">
              <label
                htmlFor="edit-member-email"
                className="block text-sm font-medium text-foreground"
              >
                Email address{" "}
                <span className="text-xs font-normal text-muted-foreground">(optional)</span>
              </label>
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                <input
                  id="edit-member-email"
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

            {/* Branch selector (only when multiple branches exist) */}
            {branches.length > 1 && (
              <div className="space-y-1.5">
                <label
                  htmlFor="edit-member-branch"
                  className="block text-sm font-medium text-foreground"
                >
                  Branch
                </label>
                <div className="relative flex items-center">
                  <Building2 className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                  <select
                    id="edit-member-branch"
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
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

            {/* Joining Date */}
            <div className="space-y-1.5">
              <label
                htmlFor="edit-member-joining-date"
                className="block text-sm font-medium text-foreground"
              >
                Joining date{" "}
                <span className="text-xs font-normal text-muted-foreground">(optional)</span>
              </label>
              <div className="relative flex items-center">
                <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                <input
                  id="edit-member-joining-date"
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

            {/* Account Status */}
            <div className="space-y-2 pt-2 border-t border-divider">
              <div className="flex items-center gap-2">
                <Activity className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                <span className="text-sm font-semibold text-foreground">
                  Member account status
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label="Member Account Status"
                className="grid grid-cols-3 gap-1.5"
              >
                {ACCOUNT_STATUS_OPTIONS.map((opt) => {
                  const selected = status === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setStatus(opt.id)}
                      className={`min-h-[44px] md:min-h-0 md:h-10 flex items-center justify-center gap-1.5 px-2 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? opt.activeClass
                          : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-hover"
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          selected ? opt.dotClass : "bg-muted-foreground/40"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-[10px] bg-card border border-border px-3 py-2 flex items-start gap-2 text-xs text-muted-foreground">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Updating profile or account status never alters existing memberships or
                  payment records.
                </span>
              </div>
            </div>
            </div>
          </section>

          {/* Right Column: Additional Information & Notes */}
          <section
            id="edit-panel-additional"
            className={
              activeTab === "additional"
                ? "space-y-3.5 min-w-0 md:border-l md:border-divider md:pl-5"
                : "hidden md:block space-y-3.5 min-w-0 md:border-l md:border-divider md:pl-5"
            }
          >
            <div className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-3.5">
              <div className="flex items-center gap-2 pb-1.5 border-b border-divider">
                <Info className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-foreground">Additional information</h3>
              </div>

            {/* Medical / Physical Notes backed by public.members.notes */}
            <div className="space-y-1.5">
              <label
                htmlFor="edit-member-notes"
                className="block text-sm font-medium text-foreground"
              >
                Medical / physical notes{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  (saved to member profile)
                </span>
              </label>
              <textarea
                id="edit-member-notes"
                rows={3}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Injuries, allergies, morning batch preference..."
                className="w-full px-3 py-2 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring resize-y transition-colors"
              />
            </div>

            {/* Optional Member Profile Details */}
            <div className="space-y-3.5 pt-2 border-t border-divider">
              {member.extendedProfileSupported === false && (
                <div className="rounded-[10px] border border-info-border bg-info-bg px-3 py-2 text-xs text-info-foreground">
                  Gender, Date of Birth, Address, and Emergency Contact require the
                  pending database migration before they can be persisted.
                </div>
              )}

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
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="edit-member-dob"
                    className="text-sm font-medium text-foreground"
                  >
                    Date of birth{" "}
                    <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                  </label>
                  {computedAge !== null && (
                    <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-accent text-accent-foreground border border-border tabular-nums">
                      Age {computedAge} yrs
                    </span>
                  )}
                </div>
                <div className="relative flex items-center">
                  <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                  <input
                    id="edit-member-dob"
                    type="date"
                    max={todayIST}
                    value={dateOfBirth}
                    onChange={(e) => {
                      setDateOfBirth(e.target.value);
                      if (error) setError(null);
                    }}
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="edit-member-address"
                  className="block text-sm font-medium text-foreground"
                >
                  Address{" "}
                  <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5 pointer-events-none" aria-hidden="true" />
                  <textarea
                    id="edit-member-address"
                    rows={2}
                    maxLength={300}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Residential address or locality"
                    className="w-full pl-9 pr-3 py-2 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring resize-y transition-colors"
                  />
                </div>
              </div>

              <div className="rounded-[10px] border border-border bg-card p-3 space-y-2">
                <span className="block text-sm font-medium text-foreground">
                  Emergency contact{" "}
                  <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-2.5">
                  <input
                    id="edit-member-emergency-name"
                    type="text"
                    maxLength={100}
                    value={emergencyContactName}
                    onChange={(e) => setEmergencyContactName(e.target.value)}
                    placeholder="Contact name"
                    aria-label="Emergency contact name"
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                  />
                  <input
                    id="edit-member-emergency-phone"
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
            </div>
          </section>
        </div>
      </form>
    </ResponsiveMemberDialog>
  );
}

export function EditMemberModal(props: EditMemberModalProps) {
  if (!props.isOpen) return null;
  return <EditMemberForm key={`${props.member.id}-${props.isOpen}`} {...props} />;
}
