"use client";

import { useState, useMemo, startTransition } from "react";
import { useRouter } from "next/navigation";
import { createStaffInvitationAction } from "@/lib/actions/invitations";
import { StaffRole, canAssignRole } from "@/lib/auth/roles";
import { normalizeIndianPhone } from "@/lib/utils";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import {
  Copy,
  Check,
  Phone,
  ShieldCheck,
  Loader2,
  Link2,
  Building2,
  CheckCircle2,
  AlertCircle,
  UserPlus,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";

interface Branch {
  id: string;
  name: string;
}

interface ModalProps {
  gymId: string;
  branches: Branch[];
  currentUserRole?: StaffRole;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

type InvitableStaffRole = Exclude<StaffRole, "owner">;

const ROLE_OPTIONS: readonly { value: InvitableStaffRole; label: string }[] = [
  { value: "trainer", label: "Trainer" },
  { value: "staff", label: "Front Desk Staff" },
  { value: "manager", label: "Manager" },
  { value: "partner", label: "Partner" },
];

function InviteStaffModalInner({
  gymId,
  branches,
  currentUserRole = "owner",
  isOpen,
  onClose,
  onSuccess,
}: ModalProps) {
  const router = useRouter();

  const assignableRoles = useMemo(
    () =>
      ROLE_OPTIONS.filter((opt) =>
        canAssignRole(currentUserRole, opt.value)
      ),
    [currentUserRole]
  );

  const defaultRole: InvitableStaffRole =
    assignableRoles.find((r) => r.value === "staff")?.value ||
    assignableRoles[0]?.value ||
    "staff";

  const [role, setRole] = useState<InvitableStaffRole>(defaultRole);
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [sameAsPhone, setSameAsPhone] = useState(true);
  const [selectedBranches, setSelectedBranches] = useState<string[]>(
    branches.map((b) => b.id)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    phone?: string;
    whatsapp?: string;
    branches?: string;
  }>({});
  const [copied, setCopied] = useState(false);
  const [generatedLinks, setGeneratedLinks] = useState<{
    inviteUrl: string;
    whatsappUrl: string;
    messageText: string;
  } | null>(null);

  const effectiveWhatsapp = sameAsPhone ? phone : whatsapp;

  function handleSameAsPhoneChange(checked: boolean) {
    setSameAsPhone(checked);
    if (checked) {
      setWhatsapp(phone);
      setFieldErrors((prev) => ({ ...prev, whatsapp: undefined }));
    }
  }

  function handlePhoneChange(val: string) {
    setPhone(val);
    if (sameAsPhone) {
      setWhatsapp(val);
    }
    if (fieldErrors.phone) {
      setFieldErrors((prev) => ({ ...prev, phone: undefined }));
    }
  }

  function handleToggleBranch(branchId: string) {
    setSelectedBranches((prev) =>
      prev.includes(branchId)
        ? prev.filter((id) => id !== branchId)
        : [...prev, branchId]
    );
    if (fieldErrors.branches) {
      setFieldErrors((prev) => ({ ...prev, branches: undefined }));
    }
  }

  function handleDone() {
    if (loading) return;
    const hadResult = Boolean(generatedLinks);
    onClose();
    if (hadResult) {
      startTransition(() => router.refresh());
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;

    setError(null);
    const nextErrors: {
      phone?: string;
      whatsapp?: string;
      branches?: string;
    } = {};

    const phoneResult = normalizeIndianPhone(phone);
    if (!phoneResult.isValid) {
      nextErrors.phone =
        phoneResult.error || "Please enter a valid 10-digit mobile number.";
    }

    let sharePhone = phoneResult.isValid ? `91${phoneResult.phone}` : "";
    if (!sameAsPhone && whatsapp.trim()) {
      const waResult = normalizeIndianPhone(whatsapp);
      if (!waResult.isValid) {
        nextErrors.whatsapp =
          waResult.error || "Please enter a valid 10-digit WhatsApp number.";
      } else {
        sharePhone = `91${waResult.phone}`;
      }
    }

    if (branches.length > 1 && selectedBranches.length === 0) {
      nextErrors.branches = "Select at least one branch.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setLoading(true);

    try {
      const result = await createStaffInvitationAction({
        gymId,
        email: email.trim(),
        phone: `91${phoneResult.phone}`,
        role,
        branchIds:
          branches.length === 1 ? [branches[0].id] : selectedBranches,
      });

      if (!result || !result.success || !result.links) {
        setError(result?.error || "Failed to generate invitation");
        setLoading(false);
        return;
      }

      // If an independent WhatsApp destination was entered for sharing only, target that destination
      const waUrl =
        !sameAsPhone && sharePhone
          ? `https://wa.me/${sharePhone}?text=${encodeURIComponent(
              result.links.messageText
            )}`
          : result.links.whatsappUrl;

      setLoading(false);
      setGeneratedLinks({
        inviteUrl: result.links.inviteUrl,
        whatsappUrl: waUrl,
        messageText: result.links.messageText,
      });

      try {
        onSuccess?.();
      } catch (err) {
        console.error("Post-invite callback warning:", err);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "An unexpected error occurred";
      setError(message);
      setLoading(false);
    }
  }

  async function handleCopy() {
    if (!generatedLinks) return;
    try {
      await navigator.clipboard.writeText(generatedLinks.inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Unable to copy link. Please copy it manually.");
    }
  }

  const formId = "invite-staff-form";

  return (
    <ResponsiveMemberDialog
      isOpen={isOpen}
      onRequestClose={handleDone}
      title="Invite Staff"
      subtitle={
        generatedLinks
          ? "Share this secure link with your team member."
          : "Generate an invitation link to add a new staff member."
      }
      icon={<UserPlus className="w-5 h-5" />}
      maxWidthClass="md:max-w-[480px]"
      footer={
        generatedLinks ? (
          <button
            type="button"
            onClick={handleDone}
            className="w-full h-11 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold text-foreground transition-colors cursor-pointer"
          >
            Done
          </button>
        ) : (
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={handleDone}
              className="h-11 px-4 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              disabled={loading || assignableRoles.length === 0}
              className="h-11 w-full sm:w-auto px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm shadow-xs transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating Link...</span>
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4" />
                  <span>Generate Invitation Link</span>
                </>
              )}
            </button>
          </div>
        )
      }
    >
      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs sm:text-sm font-medium flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!generatedLinks ? (
        /* 09-D: Simplified Invite Staff Form */
        <form id={formId} onSubmit={handleGenerate} className="space-y-3.5">
          <label className="block text-xs font-semibold text-foreground">
            Staff sign-in email
            <input id="invite-staff-email" type="email" required value={email}
              onChange={event => setEmail(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2" />
          </label>
          {/* Phone Number (Mandatory) */}
          <div className="min-w-0">
            <label
              htmlFor="invite-staff-phone"
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Phone Number <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="invite-staff-phone"
                type="tel"
                inputMode="tel"
                required
                value={phone}
                onChange={(e) => handlePhoneChange(e.target.value)}
                placeholder="+91 98765 43210"
                aria-invalid={Boolean(fieldErrors.phone)}
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground text-sm font-medium focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
              />
            </div>
            {fieldErrors.phone && (
              <p className="mt-1 text-xs font-medium text-destructive">
                {fieldErrors.phone}
              </p>
            )}
          </div>

          {/* WhatsApp Number + "Same as phone" Checkbox */}
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="invite-staff-whatsapp"
                className="block text-xs font-semibold text-foreground"
              >
                WhatsApp Number
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sameAsPhone}
                  onChange={(e) => handleSameAsPhoneChange(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                />
                <span>Same as phone</span>
              </label>
            </div>
            <div className="relative">
              <WhatsAppIcon className="w-4 h-4 text-success-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="invite-staff-whatsapp"
                type="tel"
                inputMode="tel"
                readOnly={sameAsPhone}
                value={effectiveWhatsapp}
                onChange={(e) => {
                  setWhatsapp(e.target.value);
                  if (fieldErrors.whatsapp) {
                    setFieldErrors((prev) => ({ ...prev, whatsapp: undefined }));
                  }
                }}
                aria-readonly={sameAsPhone}
                aria-invalid={Boolean(fieldErrors.whatsapp)}
                placeholder={
                  sameAsPhone
                    ? "Will use the same number as phone"
                    : "+91 98765 43210"
                }
                className={`w-full h-11 pl-10 pr-3.5 rounded-xl border border-border text-sm font-medium focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all placeholder:text-muted-foreground ${
                  sameAsPhone
                    ? "bg-muted/50 text-muted-foreground cursor-not-allowed"
                    : "bg-background text-foreground"
                }`}
              />
            </div>
            {fieldErrors.whatsapp ? (
              <p className="mt-1 text-xs font-medium text-destructive">
                {fieldErrors.whatsapp}
              </p>
            ) : !sameAsPhone ? (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Used for sharing this invitation link via WhatsApp.
              </p>
            ) : null}
          </div>

          {/* Role Assignment */}
          <div className="min-w-0">
            <label
              htmlFor="invite-staff-role"
              className="block text-xs font-semibold text-foreground mb-1.5"
            >
              Role Assignment <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <ShieldCheck className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id="invite-staff-role"
                value={role}
                onChange={(e) => setRole(e.target.value as InvitableStaffRole)}
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-border bg-background text-foreground text-sm font-medium focus:outline-hidden focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all cursor-pointer"
              >
                {assignableRoles.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Branch Assignment (Authorized Branches) */}
          {branches.length > 1 && (
            <div className="min-w-0">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold text-foreground inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
                  Branch Assignment <span className="text-destructive">*</span>
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {selectedBranches.length} selected
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto border border-border rounded-xl p-2.5 bg-muted/20">
                {branches.map((b) => {
                  const checked = selectedBranches.includes(b.id);
                  return (
                    <label
                      key={b.id}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                        checked
                          ? "bg-primary/10 text-foreground"
                          : "text-muted-foreground hover:bg-muted/50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleBranch(b.id)}
                        className="h-4 w-4 rounded border-border accent-primary cursor-pointer shrink-0"
                      />
                      <span className="truncate">{b.name}</span>
                    </label>
                  );
                })}
              </div>
              {fieldErrors.branches && (
                <p className="mt-1 text-xs font-medium text-destructive">
                  {fieldErrors.branches}
                </p>
              )}
            </div>
          )}
        </form>
      ) : (
        /* 09-E: Invitation Link Generated Success State */
        <div className="py-3 text-center space-y-4">
          <div className="mx-auto w-14 h-14 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center">
            <CheckCircle2 className="w-7 h-7" />
          </div>

          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-foreground">
              Invitation Link Generated!
            </h3>
            <p className="text-xs sm:text-sm text-muted-foreground">
              The staff invitation link is ready to share.
            </p>
          </div>

          {/* Link Box (truncated visually, copies complete URL) */}
          <div className="flex items-center gap-2 p-2.5 rounded-xl border border-border bg-muted/40 text-left">
            <Link2 className="w-4 h-4 text-muted-foreground shrink-0 ml-1" />
            <span className="flex-1 min-w-0 text-xs font-mono text-foreground truncate select-all">
              {generatedLinks.inviteUrl}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy invitation URL"
              className="w-9 h-9 rounded-lg bg-card border border-border hover:bg-muted text-foreground flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              {copied ? (
                <Check className="w-4 h-4 text-emerald-500" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Primary Share Actions (No Gmail button) */}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={handleCopy}
              className="w-full h-11 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm shadow-xs flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Link Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copy Link</span>
                </>
              )}
            </button>

            <a
              href={generatedLinks.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-11 flex items-center justify-center gap-2 px-4 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white font-bold text-sm shadow-xs transition-colors"
            >
              <WhatsAppIcon className="w-4 h-4 shrink-0" />
              <span>Send via WhatsApp</span>
            </a>
          </div>
        </div>
      )}
    </ResponsiveMemberDialog>
  );
}

export function InviteStaffModal(props: ModalProps) {
  if (!props.isOpen) return null;
  return <InviteStaffModalInner key="invite-staff-open" {...props} />;
}
