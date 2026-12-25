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
  Mail,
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

const ROLE_OPTIONS: readonly {
  value: InvitableStaffRole;
  label: string;
  description: string;
}[] = [
  { value: "trainer", label: "Trainer", description: "Training & coaching" },
  { value: "staff", label: "Front Desk Staff", description: "Front desk operations" },
  { value: "manager", label: "Manager", description: "Operations & team lead" },
  { value: "partner", label: "Partner", description: "Workspace partner access" },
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
      } catch {
        console.warn("Post-invite callback warning");
      }
    } catch {
      setError("Unable to create invitation. Check the invitation list before retrying.");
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

  const selectedRoleOption =
    ROLE_OPTIONS.find((opt) => opt.value === role) || ROLE_OPTIONS[0];
  const selectedBranchNames = useMemo(
    () =>
      branches
        .filter((b) => selectedBranches.includes(b.id))
        .map((b) => b.name),
    [branches, selectedBranches]
  );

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
      maxWidthClass="md:max-w-[780px]"
      footer={
        generatedLinks ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleDone}
              className="w-full sm:w-auto min-h-[44px] md:min-h-0 md:h-10 px-5 py-2 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={handleDone}
              className="min-h-[44px] md:min-h-0 md:h-10 px-4 py-2 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              disabled={loading || assignableRoles.length === 0}
              className="min-h-[44px] md:min-h-0 md:h-10 w-full sm:w-auto px-5 py-2 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-sm shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] cursor-pointer"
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
          className="p-3 rounded-[11px] bg-destructive-bg border border-destructive-border text-destructive-foreground text-xs sm:text-sm font-medium flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {!generatedLinks ? (
        /* Desktop 2-column Invite Staff Form */
        <form
          id={formId}
          onSubmit={handleGenerate}
          className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(260px,0.9fr)] gap-5 items-start"
        >
          {/* Left Column — Contact Details & Role Selection */}
          <div className="min-w-0 space-y-4">
            {/* Staff sign-in email (Full Width) */}
            <div className="min-w-0 space-y-1.5">
              <label
                htmlFor="invite-staff-email"
                className="block text-sm font-medium text-foreground"
              >
                Staff sign-in email{" "}
                <span className="ml-0.5 text-destructive-foreground">*</span>
              </label>
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                <input
                  id="invite-staff-email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="name@yourgym.com"
                  className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                />
              </div>
            </div>

            {/* Phone + WhatsApp */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-start">
              {/* Phone Number (Mandatory) */}
              <div className="min-w-0 space-y-1.5">
                <label
                  htmlFor="invite-staff-phone"
                  className="block text-sm font-medium text-foreground"
                >
                  Phone number{" "}
                  <span className="ml-0.5 text-destructive-foreground">*</span>
                </label>
                <div className="relative flex items-center">
                  <Phone className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
                  <input
                    id="invite-staff-phone"
                    type="tel"
                    inputMode="tel"
                    required
                    value={phone}
                    onChange={(e) => handlePhoneChange(e.target.value)}
                    placeholder="+91 98765 43210"
                    aria-invalid={Boolean(fieldErrors.phone)}
                    className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                  />
                </div>
                {fieldErrors.phone && (
                  <p className="text-xs font-medium text-destructive-foreground">
                    {fieldErrors.phone}
                  </p>
                )}
              </div>

              {/* WhatsApp Number + "Same as phone" Checkbox */}
              <div className="min-w-0 space-y-1.5">
                <label
                  htmlFor="invite-staff-whatsapp"
                  className="block text-sm font-medium text-foreground"
                >
                  WhatsApp number
                </label>
                <div className="relative flex items-center">
                  <WhatsAppIcon className="w-4 h-4 text-success-foreground absolute left-3 pointer-events-none" />
                  <input
                    id="invite-staff-whatsapp"
                    type="tel"
                    inputMode="tel"
                    readOnly={sameAsPhone}
                    value={effectiveWhatsapp}
                    onChange={(e) => {
                      setWhatsapp(e.target.value);
                      if (fieldErrors.whatsapp) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          whatsapp: undefined,
                        }));
                      }
                    }}
                    aria-readonly={sameAsPhone}
                    aria-invalid={Boolean(fieldErrors.whatsapp)}
                    placeholder={
                      sameAsPhone ? "Same number as phone" : "+91 98765 43210"
                    }
                    className={`w-full min-h-[44px] md:min-h-0 md:h-10 pl-9 pr-3 rounded-[10px] border text-base md:text-sm font-normal transition-colors placeholder:font-normal placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring ${
                      sameAsPhone
                        ? "bg-disabled-bg border-border text-disabled-text cursor-not-allowed"
                        : "bg-input-bg border-input text-foreground"
                    }`}
                  />
                </div>
                <label className="min-h-[44px] md:min-h-0 md:h-8 inline-flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sameAsPhone}
                    onChange={(e) => handleSameAsPhoneChange(e.target.checked)}
                    className="h-4 w-4 rounded border-input accent-primary cursor-pointer"
                  />
                  <span>Same as phone</span>
                </label>
                {fieldErrors.whatsapp ? (
                  <p className="text-xs font-medium text-destructive-foreground">
                    {fieldErrors.whatsapp}
                  </p>
                ) : !sameAsPhone ? (
                  <p className="text-xs leading-snug text-muted-foreground">
                    Used for sharing this invitation link via WhatsApp.
                  </p>
                ) : null}
              </div>
            </div>

            {/* Role Assignment — Tactile Radio Option Cards */}
            <fieldset className="min-w-0 space-y-1.5">
              <legend className="block text-sm font-medium text-foreground">
                Role assignment{" "}
                <span className="ml-0.5 text-destructive-foreground">*</span>
              </legend>
              {assignableRoles.length === 0 ? (
                <div className="rounded-[10px] border border-border bg-card-elevated px-3 py-2.5 text-xs text-muted-foreground">
                  Your current role cannot assign staff invitations.
                </div>
              ) : (
                <div
                  className={
                    assignableRoles.length === 1
                      ? "grid grid-cols-1 gap-1.5"
                      : "grid grid-cols-1 sm:grid-cols-2 gap-1.5"
                  }
                >
                  {assignableRoles.map((opt) => {
                    const selected = role === opt.value;
                    return (
                      <label
                        key={opt.value}
                        className={`min-h-[44px] px-3 py-2 rounded-[10px] border flex items-center gap-2.5 cursor-pointer transition-colors ${
                          selected
                            ? "bg-accent border-primary text-foreground"
                            : "bg-card-elevated border-border text-foreground hover:bg-hover"
                        }`}
                      >
                        <input
                          type="radio"
                          name="invite-staff-role"
                          value={opt.value}
                          checked={selected}
                          onChange={() => setRole(opt.value)}
                          className="w-4 h-4 accent-primary shrink-0 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-semibold leading-tight truncate">
                            {opt.label}
                          </div>
                          <div className="text-xs leading-snug text-muted-foreground truncate">
                            {opt.description}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>
          </div>

          {/* Right Column — Invite Preview / Access & Branches Card */}
          <aside className="min-w-0 rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground inline-flex items-center gap-1.5 min-w-0">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">Invite preview</span>
              </span>
              {assignableRoles.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-accent text-accent-foreground border border-primary/30 text-[11px] font-semibold shrink-0">
                  {selectedRoleOption.label}
                </span>
              )}
            </div>

            <div className="space-y-2 text-xs sm:text-sm">
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">Email</div>
                <div
                  className={`font-semibold truncate ${
                    email.trim() ? "text-foreground" : "text-muted-foreground"
                  }`}
                >
                  {email.trim() || "Not entered yet"}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">
                    Phone{sameAsPhone ? " & WhatsApp" : ""}
                  </div>
                  <div
                    className={`font-medium tabular-nums truncate ${
                      phone.trim() ? "text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    {phone.trim() || "Not entered yet"}
                  </div>
                </div>
                {!sameAsPhone && (
                  <div className="min-w-0">
                    <div className="text-xs text-muted-foreground">
                      WhatsApp
                    </div>
                    <div
                      className={`font-medium tabular-nums truncate ${
                        whatsapp.trim()
                          ? "text-foreground"
                          : "text-muted-foreground"
                      }`}
                    >
                      {whatsapp.trim() || "Not entered yet"}
                    </div>
                  </div>
                )}
              </div>
              {assignableRoles.length > 0 && (
                <div className="pt-1 text-xs leading-snug text-muted-foreground">
                  Access level:{" "}
                  <span className="font-semibold text-foreground">
                    {selectedRoleOption.label}
                  </span>{" "}
                  — {selectedRoleOption.description}.
                </div>
              )}
            </div>

            <hr className="border-divider" />

            {/* Branch Assignment (Authorized Branches) */}
            {branches.length > 1 ? (
              <div className="min-w-0 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground inline-flex items-center gap-1.5 min-w-0">
                    <Building2 className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">
                      Branch assignment{" "}
                      <span className="ml-0.5 text-destructive-foreground">*</span>
                    </span>
                  </span>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums shrink-0">
                    {selectedBranches.length} selected
                  </span>
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto overscroll-contain pr-0.5 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent]">
                  {branches.map((b) => {
                    const checked = selectedBranches.includes(b.id);
                    return (
                      <label
                        key={b.id}
                        className={`flex items-center gap-2.5 min-h-[44px] md:min-h-[38px] px-2.5 py-1.5 rounded-[10px] border text-xs md:text-sm font-medium cursor-pointer transition-colors ${
                          checked
                            ? "bg-accent text-foreground border-primary/40"
                            : "bg-card border-border text-muted-foreground hover:bg-hover hover:text-foreground"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleBranch(b.id)}
                          className="h-4 w-4 rounded border-input accent-primary cursor-pointer shrink-0"
                        />
                        <span className="truncate">{b.name}</span>
                      </label>
                    );
                  })}
                </div>
                {fieldErrors.branches && (
                  <p className="text-xs font-medium text-destructive-foreground">
                    {fieldErrors.branches}
                  </p>
                )}
              </div>
            ) : branches.length === 1 ? (
              <div className="space-y-1">
                <div className="text-sm font-semibold text-foreground inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                  <span>Assigned branch</span>
                </div>
                <div className="rounded-[10px] border border-border bg-card px-2.5 py-2 text-xs sm:text-sm font-semibold text-foreground truncate">
                  {selectedBranchNames[0] || branches[0].name}
                </div>
              </div>
            ) : (
              <div className="text-xs leading-snug text-muted-foreground">
                No branches configured for this workspace yet.
              </div>
            )}

            <p className="pt-2 border-t border-divider text-xs leading-snug text-muted-foreground">
              A secure invitation link will be generated to share with this team member.
            </p>
          </aside>
        </form>
      ) : (
        /* 09-E: Invitation Link Generated Success State */
        <div className="py-2 text-center space-y-4 max-w-md mx-auto">
          <div className="mx-auto w-14 h-14 rounded-full bg-success-bg text-success-foreground border border-success-border flex items-center justify-center">
            <CheckCircle2 className="w-7 h-7" />
          </div>

          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">
              Invitation Link Generated!
            </h3>
            <p className="text-sm font-normal text-muted-foreground">
              The staff invitation link is ready to share.
            </p>
          </div>

          {/* Link Box (truncated visually, copies complete URL) */}
          <div className="flex items-center gap-2 p-2 pl-3 rounded-[11px] border border-border bg-card-elevated text-left">
            <Link2 className="w-4 h-4 text-muted-foreground shrink-0" />
            <span className="flex-1 min-w-0 text-xs font-mono text-foreground truncate select-all">
              {generatedLinks.inviteUrl}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy invitation URL"
              className="w-10 h-10 md:w-9 md:h-9 rounded-[8px] bg-card border border-border hover:bg-hover text-foreground flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              {copied ? (
                <Check className="w-4 h-4 text-success" />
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
              className="w-full min-h-[44px] md:min-h-0 md:h-10 px-5 py-2 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-sm shadow-xs flex items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer"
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
              className="w-full min-h-[44px] md:min-h-0 md:h-10 flex items-center justify-center gap-2 px-4 py-2 rounded-[10px] bg-[#15803D] hover:bg-[#166534] text-white font-semibold text-sm shadow-xs transition-colors"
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
