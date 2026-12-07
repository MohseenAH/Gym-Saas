"use client";

import { useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { updateMemberAction } from "@/lib/actions/members";
import {
  formatCombinedPhone,
  formatDisplayDate,
  getInitials,
  getMemberAccountStatusMeta,
  splitPhoneNumber,
  type MemberAccountStatus,
} from "@/lib/member-form-utils";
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
  branchId: string;
  status: MemberAccountStatus;
  notes?: string | null;
  createdAt?: string | null;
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
      notes.trim() !== (member.notes || "").trim()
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
  ]);

  const handleRequestClose = useCallback(() => {
    if (isSubmitting) return;
    if (isDirty && !showUnsavedConfirm) {
      setShowUnsavedConfirm(true);
      return;
    }
    onClose();
  }, [isDirty, isSubmitting, onClose, showUnsavedConfirm]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !isDirty) return;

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

    setError(null);
    setIsSubmitting(true);

    try {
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
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span role="status">
          {isDirty ? "Unsaved changes" : "No unsaved changes"}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={handleRequestClose}
          disabled={isSubmitting}
          className="min-h-[44px] w-full px-4 py-2 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          form="edit-member-form"
          disabled={isSubmitting || !isDirty}
          className="min-h-[44px] w-full px-5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
            className="rounded-lg border border-destructive-border bg-destructive-bg px-3.5 py-2.5 text-xs sm:text-sm text-destructive-foreground flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Member Identity Summary Bar (no visible internal ID) */}
        <div className="rounded-lg border border-border bg-card-elevated px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-accent text-accent-foreground border border-border font-bold text-sm flex items-center justify-center shrink-0">
              {getInitials(fullName || member.fullName)}
            </div>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold text-foreground [overflow-wrap:anywhere] leading-tight">
                {fullName.trim() || member.fullName}
              </p>
              {member.createdAt && (
                <p className="text-[11px] sm:text-xs text-muted-foreground mt-0.5">
                  Joined {formatDisplayDate(member.createdAt)}
                </p>
              )}
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border shrink-0 ${badgeToneClass}`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`}
              aria-hidden="true"
            />
            {statusMeta.label}
          </span>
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
            className={`min-h-[42px] px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === "personal"
                ? "bg-accent text-accent-foreground border-primary"
                : "bg-card text-muted-foreground border-border hover:bg-hover"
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
            className={`min-h-[42px] px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === "additional"
                ? "bg-accent text-accent-foreground border-primary"
                : "bg-card text-muted-foreground border-border hover:bg-hover"
            }`}
          >
            Additional info
          </button>
        </div>

        {/* Mobile Tabbed / Desktop Two-Column Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 items-start">
          {/* Left Column: Personal Details + Account Status */}
          <section
            id="edit-panel-personal"
            className={
              activeTab === "personal"
                ? "space-y-3 min-w-0"
                : "hidden md:block space-y-3 min-w-0"
            }
          >
            <div className="flex items-center gap-2 pb-1.5 border-b border-divider">
              <User className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-bold text-foreground">Personal details</h3>
            </div>

            {/* Full Name */}
            <div className="space-y-1">
              <label
                htmlFor="edit-member-full-name"
                className="block text-xs font-semibold text-foreground"
              >
                Full Name <span className="text-destructive-foreground">*</span>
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
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-input bg-input-bg text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            {/* Phone Number */}
            <div className="space-y-1">
              <label
                htmlFor="edit-member-phone"
                className="block text-xs font-semibold text-foreground"
              >
                Phone Number <span className="text-destructive-foreground">*</span>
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
            <div className="space-y-1.5">
              <label className="min-h-[40px] inline-flex items-center gap-2.5 cursor-pointer select-none">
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
                <div className="space-y-1">
                  <label
                    htmlFor="edit-member-whatsapp"
                    className="block text-xs font-semibold text-foreground"
                  >
                    WhatsApp Number{" "}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <CountryPhoneInput
                    id="edit-member-whatsapp"
                    countryCode={whatsappPreviewCode}
                    onCountryCodeChange={setWhatsappCode}
                    value={whatsappPreviewLocal}
                    onChange={setWhatsappLocal}
                  />
                  {hasIndependentWhatsappMismatch && (
                    <p className="text-[11px] leading-snug text-warning-foreground">
                      Separate WhatsApp persistence awaits a DB schema update; links
                      currently use Phone Number.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Email */}
            <div className="space-y-1">
              <label
                htmlFor="edit-member-email"
                className="block text-xs font-semibold text-foreground"
              >
                Email Address{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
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
                  className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-input bg-input-bg text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>

            {/* Branch selector (only when multiple branches exist) */}
            {branches.length > 1 && (
              <div className="space-y-1">
                <label
                  htmlFor="edit-member-branch"
                  className="block text-xs font-semibold text-foreground"
                >
                  Branch
                </label>
                <div className="relative flex items-center">
                  <Building2 className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                  <select
                    id="edit-member-branch"
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-input bg-input-bg text-base sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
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

            {/* Account Status */}
            <div className="space-y-2 pt-2 border-t border-divider">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold text-foreground">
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
                      className={`min-h-[42px] flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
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

              <div className="rounded-lg bg-muted border border-border px-3 py-2 flex items-start gap-2 text-[11px] sm:text-xs text-muted-foreground">
                <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Updating profile or account status never alters existing memberships or
                  payment records.
                </span>
              </div>
            </div>
          </section>

          {/* Right Column: Additional Information & Notes */}
          <section
            id="edit-panel-additional"
            className={
              activeTab === "additional"
                ? "space-y-3 min-w-0 md:border-l md:border-divider md:pl-6"
                : "hidden md:block space-y-3 min-w-0 md:border-l md:border-divider md:pl-6"
            }
          >
            <div className="flex items-center gap-2 pb-1.5 border-b border-divider">
              <Info className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-bold text-foreground">Additional information</h3>
            </div>

            {/* Medical / Physical Notes backed by public.members.notes */}
            <div className="space-y-1">
              <label
                htmlFor="edit-member-notes"
                className="block text-xs font-semibold text-foreground"
              >
                Medical / Physical Notes{" "}
                <span className="font-normal text-muted-foreground">
                  (Saved to member profile)
                </span>
              </label>
              <textarea
                id="edit-member-notes"
                rows={3}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Injuries, allergies, morning batch preference..."
                className="w-full px-3 py-2 rounded-lg border border-input bg-input-bg text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y"
              />
            </div>

            {/* Pending DB Schema Fields preserved transparently */}
            <div className="space-y-2.5 pt-2 border-t border-divider">
              <div className="space-y-1 opacity-70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Gender <span className="font-normal text-muted-foreground">(optional)</span>
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                    DB sync pending
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {["Male", "Female", "Other"].map((g) => (
                    <button
                      key={g}
                      type="button"
                      disabled
                      title="Gender storage requires a pending database schema update"
                      className="min-h-[40px] px-2 rounded-lg border border-border bg-disabled-bg text-xs font-medium text-disabled-text cursor-not-allowed"
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1 opacity-70">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="edit-member-dob"
                    className="text-xs font-semibold text-foreground"
                  >
                    Date of Birth{" "}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                    DB sync pending
                  </span>
                </div>
                <div className="relative flex items-center">
                  <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" aria-hidden="true" />
                  <input
                    id="edit-member-dob"
                    type="text"
                    disabled
                    value=""
                    placeholder="Not yet supported in DB"
                    title="Date of birth storage requires a pending database schema update"
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-lg border border-input bg-disabled-bg text-base sm:text-sm text-disabled-text cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-dashed border-border bg-muted p-3 space-y-2 opacity-75">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Emergency Contact
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                    DB sync pending
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    disabled
                    placeholder="Contact name (pending schema)"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-input bg-disabled-bg text-xs text-disabled-text cursor-not-allowed"
                  />
                  <input
                    type="tel"
                    disabled
                    placeholder="Contact phone (pending schema)"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-input bg-disabled-bg text-xs text-disabled-text cursor-not-allowed"
                  />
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
