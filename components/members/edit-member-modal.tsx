"use client";

import { useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { updateMemberAction } from "@/lib/actions/members";
import {
  formatCombinedPhone,
  formatDisplayDate,
  formatMemberCode,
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
  ChevronDown,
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
    activeClass:
      "border-emerald-500/50 bg-emerald-500/12 text-emerald-700 [.dark_&]:text-emerald-300",
    dotClass: "bg-emerald-500",
  },
  {
    id: "inactive",
    label: "Inactive",
    activeClass:
      "border-amber-500/50 bg-amber-500/12 text-amber-700 [.dark_&]:text-amber-300",
    dotClass: "bg-amber-500",
  },
  {
    id: "suspended",
    label: "Suspended",
    activeClass:
      "border-rose-500/50 bg-rose-500/12 text-rose-700 [.dark_&]:text-rose-300",
    dotClass: "bg-rose-500",
  },
];

function EditMemberForm({
  gymId,
  member,
  branches,
  onClose,
  onSuccess,
}: Omit<EditMemberModalProps, "isOpen">) {
  const router = useRouter();
  const initialPhone = useMemo(() => splitPhoneNumber(member.phone), [member.phone]);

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

  const [showAdditional, setShowAdditional] = useState(false);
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

    if (!fullName.trim()) {
      setError("Full name is required.");
      return;
    }
    if (!phoneLocal.trim() || combinedPhone.replace(/\D/g, "").length < 6) {
      setError("Please enter a valid phone number.");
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

      if (result.error) {
        setError(result.error);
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

  const footerContent = (
    <div className="grid grid-cols-2 gap-2.5 md:gap-3">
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
        form="edit-member-form"
        disabled={isSubmitting || !isDirty}
        className="w-full px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-[0.99] text-white text-sm font-bold shadow-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Check className="w-4 h-4 shrink-0" />
        <span>{isSubmitting ? "Saving..." : "Save Changes"}</span>
      </button>
    </div>
  );

  return (
    <ResponsiveMemberDialog
      isOpen={true}
      onRequestClose={handleRequestClose}
      title="Edit Member"
      subtitle="Update member information."
      icon={<UserCog className="w-5 h-5" />}
      maxWidthClass="md:max-w-[780px]"
      showUnsavedConfirm={showUnsavedConfirm}
      onConfirmDiscard={onClose}
      onCancelDiscard={() => setShowUnsavedConfirm(false)}
      footer={footerContent}
    >
      <form id="edit-member-form" onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs sm:text-sm text-destructive flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Compact Member Identity Summary Bar */}
        <div className="rounded-xl border border-border/80 bg-muted/35 px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-slate-200 [.dark_&]:bg-slate-800 text-slate-700 [.dark_&]:text-slate-200 font-bold text-sm flex items-center justify-center shrink-0 border border-border/60">
              {getInitials(fullName || member.fullName)}
            </div>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold text-foreground truncate leading-tight">
                {fullName.trim() || member.fullName}
              </p>
              <p className="text-[11px] sm:text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                <span>
                  ID: <span className="font-mono font-medium">{formatMemberCode(member.id)}</span>
                </span>
                {member.createdAt && (
                  <>
                    <span className="opacity-40">•</span>
                    <span className="whitespace-nowrap">
                      Joined: {formatDisplayDate(member.createdAt)}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border shrink-0 ${statusMeta.badgeClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
            {statusMeta.label}
          </span>
        </div>

        {/* Personal Information Card */}
        <section className="rounded-xl border border-border/80 bg-card/80 p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center gap-2 pb-1.5 border-b border-border/50">
            <span className="w-6 h-6 rounded-lg bg-orange-500/12 text-orange-600 [.dark_&]:text-orange-400 flex items-center justify-center shrink-0">
              <User className="w-3.5 h-3.5" />
            </span>
            <h3 className="text-sm font-bold text-foreground">Personal Information</h3>
          </div>

          {/* Full Name */}
          <div className="space-y-1">
            <label
              htmlFor="edit-member-full-name"
              className="block text-xs font-semibold text-foreground"
            >
              Full Name <span className="text-destructive">*</span>
            </label>
            <div className="relative flex items-center">
              <User className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
              <input
                id="edit-member-full-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter full name"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          {/* Phone + WhatsApp 2-Col */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="edit-member-phone"
                className="block text-xs font-semibold text-foreground"
              >
                Phone Number <span className="text-destructive">*</span>
              </label>
              <CountryPhoneInput
                id="edit-member-phone"
                required
                countryCode={phoneCode}
                onCountryCodeChange={setPhoneCode}
                value={phoneLocal}
                onChange={setPhoneLocal}
                prefixIcon={<Phone className="w-3.5 h-3.5 text-primary/80" />}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-member-whatsapp"
                className="flex items-center gap-1.5 text-xs font-semibold text-foreground"
              >
                <WhatsAppIcon className="w-3.5 h-3.5 text-[#25D366]" />
                <span>WhatsApp Number</span>
                <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <CountryPhoneInput
                id="edit-member-whatsapp"
                countryCode={whatsappPreviewCode}
                onCountryCodeChange={setWhatsappCode}
                value={whatsappPreviewLocal}
                onChange={setWhatsappLocal}
                readOnly={sameAsPhone}
              />
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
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
                  Separate WhatsApp persistence awaits a DB schema update; links
                  currently use Phone Number.
                </p>
              )}
            </div>
          </div>

          {/* Email + Branch 2-Col */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="edit-member-email"
                className="block text-xs font-semibold text-foreground"
              >
                Email Address{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                <input
                  id="edit-member-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter email address"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="edit-member-branch"
                className="block text-xs font-semibold text-foreground"
              >
                Branch
              </label>
              <div className="relative flex items-center">
                <Building2 className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                <select
                  id="edit-member-branch"
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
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
          </div>

          {/* Gender + Date of Birth (Honestly marked Pending DB Schema) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 border-t border-border/40">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Gender <span className="font-normal text-muted-foreground">(optional)</span>
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                  DB sync pending
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 opacity-60">
                {["Male", "Female", "Other"].map((g) => (
                  <button
                    key={g}
                    type="button"
                    disabled
                    title="Gender storage requires a pending database schema update"
                    className="py-2 px-2 rounded-xl border border-border bg-muted/40 text-xs font-medium text-muted-foreground cursor-not-allowed"
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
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
              <div className="relative flex items-center opacity-60">
                <Calendar className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                <input
                  id="edit-member-dob"
                  type="text"
                  disabled
                  value=""
                  placeholder="Not yet supported in DB"
                  title="Date of birth storage requires a pending database schema update"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-input bg-muted/40 text-base sm:text-sm text-muted-foreground cursor-not-allowed"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Collapsible Additional Information (Collapsed by Default) */}
        <section className="rounded-xl border border-border/80 bg-card/80 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdditional((prev) => !prev)}
            aria-expanded={showAdditional}
            className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-muted text-foreground/80 border border-border flex items-center justify-center shrink-0">
                <Info className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-foreground">Additional Information</p>
                <p className="text-xs text-muted-foreground truncate">
                  Emergency contact and medical notes
                </p>
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 ${
                showAdditional ? "rotate-180" : ""
              }`}
            />
          </button>

          {showAdditional && (
            <div className="px-3.5 sm:px-4 pb-4 pt-2 border-t border-border/60 space-y-3">
              {/* Emergency Contact (Honest Pending DB Schema indicator) */}
              <div className="rounded-xl border border-dashed border-border bg-muted/25 p-3 space-y-2 opacity-75">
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
                    className="w-full px-3 py-2 rounded-xl border border-input bg-muted/40 text-xs text-muted-foreground cursor-not-allowed"
                  />
                  <input
                    type="tel"
                    disabled
                    placeholder="Contact phone (pending schema)"
                    className="w-full px-3 py-2 rounded-xl border border-input bg-muted/40 text-xs text-muted-foreground cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Real Medical / Physical Notes backed by public.members.notes */}
              <div className="space-y-1">
                <label
                  htmlFor="edit-member-notes"
                  className="block text-xs font-semibold text-foreground"
                >
                  Medical / Physical Notes{" "}
                  <span className="font-normal text-muted-foreground">(Saved to member profile)</span>
                </label>
                <textarea
                  id="edit-member-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="E.g., Knee injury — avoid heavy squats, morning batch preference..."
                  className="w-full px-3 py-2 rounded-xl border border-input bg-background/90 text-base sm:text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring resize-y"
                />
              </div>
            </div>
          )}
        </section>

        {/* Member Account Status Card */}
        <section className="rounded-xl border border-border/80 bg-card/80 p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-orange-500/12 text-orange-600 [.dark_&]:text-orange-400 flex items-center justify-center shrink-0">
              <Activity className="w-3.5 h-3.5" />
            </span>
            <h3 className="text-sm font-bold text-foreground">Member Account Status</h3>
          </div>

          <div
            role="radiogroup"
            aria-label="Member Account Status"
            className="grid grid-cols-3 gap-2"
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
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                    selected
                      ? opt.activeClass
                      : "border-border bg-background/70 text-muted-foreground hover:text-foreground hover:bg-muted/40"
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                      selected ? "border-current" : "border-muted-foreground/50"
                    }`}
                  >
                    {selected && <span className={`w-2 h-2 rounded-full ${opt.dotClass}`} />}
                  </span>
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-muted/40 border border-border/60 px-3 py-2 flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-muted-foreground" />
            <span>
              Changing account status controls portal & check-in account access.
              Existing membership validity and payment records remain unchanged.
            </span>
          </div>
        </section>
      </form>
    </ResponsiveMemberDialog>
  );
}

export function EditMemberModal(props: EditMemberModalProps) {
  if (!props.isOpen) return null;
  return <EditMemberForm key={`${props.member.id}-${props.isOpen}`} {...props} />;
}
