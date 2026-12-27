"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { APP_TIMEZONE_FULL_LABEL } from "@/lib/config/timezone";
import { NOTICES_ENABLED } from "@/lib/navigation/app-nav";
import {
  Settings,
  Building2,
  CalendarCheck,
  Wallet,
  Bell,
  Palette,
  Crown,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Check,
  ChevronRight,
  ChevronLeft,
  Phone,
  Mail,
  MapPin,
  LogOut,
  Shield,
  MessageSquare,
  ExternalLink,
  Layers,
  SlidersHorizontal,
  Info,
  RotateCcw,
  Receipt,
  Eye,
} from "lucide-react";
import {
  updateGymProfileAction,
  redeemPilotCodeAction,
} from "@/lib/actions/gym";
import { logoutAction } from "@/lib/actions/auth";
import { useGymTheme } from "@/lib/theme";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { ImageUploadField } from "@/components/ui/image-upload-field";

export type SettingsSectionId =
  | "profile"
  | "membership"
  | "payments"
  | "notifications"
  | "appearance"
  | "billing";

const VALID_SECTIONS: readonly SettingsSectionId[] = [
  "profile",
  "membership",
  "payments",
  "notifications",
  "appearance",
  "billing",
] as const;

function parseSection(
  raw: string | null | undefined
): SettingsSectionId | null {
  if (!raw) return null;
  return (VALID_SECTIONS as readonly string[]).includes(raw)
    ? (raw as SettingsSectionId)
    : null;
}

interface Branch {
  id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  is_active: boolean;
}

interface Plan {
  id: string;
  name: string;
  duration_days: number;
  price: number;
  is_active: boolean;
}

interface SettingsViewClientProps {
  gymId: string;
  gymName: string;
  gymPhone?: string | null;
  gymEmail?: string | null;
  gymAddress?: string | null;
  gymLogoPath?: string | null;
  gymLogoUrl?: string | null;
  branches: Branch[];
  plans: Plan[];
  account: {
    tier: string;
    trialEndsAt?: string | null;
    statusLabel?: string;
    isPilot: boolean;
    daysRemaining: number;
  };
  userEmail: string;
  userRole: string;
  initialSection?: string;
}

interface SectionMeta {
  id: SettingsSectionId;
  title: string;
  desktopSub: string;
  mobileSub: string;
  group: "general" | "communication" | "preferences";
  icon: React.ComponentType<{ className?: string }>;
}

const SETTINGS_SECTIONS: SectionMeta[] = [
  {
    id: "profile",
    title: "Gym Profile",
    desktopSub: "Gym details, contact and branches",
    mobileSub: "Gym details & branch settings",
    group: "general",
    icon: Building2,
  },
  {
    id: "membership",
    title: "Membership & Attendance",
    desktopSub: "Plans link & check-in rules",
    mobileSub: "Plans & check-in enforcement",
    group: "general",
    icon: CalendarCheck,
  },
  {
    id: "payments",
    title: "Payment Collection",
    desktopSub: "Receipt preview & collection channels",
    mobileSub: "Receipts & collection details",
    group: "general",
    icon: Wallet,
  },
  {
    id: "notifications",
    title: "Notifications & Templates",
    desktopSub: "Manual WhatsApp scripts & notices",
    mobileSub: "WhatsApp templates & notices",
    group: "communication",
    icon: Bell,
  },
  {
    id: "appearance",
    title: "Appearance & Preferences",
    desktopSub: "Solid themes, currency & timezone",
    mobileSub: "Theme, currency & timezone",
    group: "preferences",
    icon: Palette,
  },
  {
    id: "billing",
    title: "Subscription & Billing",
    desktopSub: "Plan, pilot code & account",
    mobileSub: "Plan, pilot access & session",
    group: "preferences",
    icon: Crown,
  },
];

const SETTINGS_GROUPS: Array<{
  id: "general" | "communication" | "preferences";
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "general", label: "General", icon: Layers },
  { id: "communication", label: "Communication", icon: MessageSquare },
  { id: "preferences", label: "Preferences", icon: SlidersHorizontal },
];

export function SettingsViewClient({
  gymId,
  gymName: initialGymName,
  gymPhone: initialGymPhone,
  gymEmail: initialGymEmail,
  gymAddress: initialGymAddress,
  gymLogoPath: initialGymLogoPath = null,
  gymLogoUrl: initialGymLogoUrl = null,
  branches,
  plans,
  account,
  userEmail,
  userRole,
  initialSection,
}: SettingsViewClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { theme, changeTheme, themeList } = useGymTheme();
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  const urlSection = parseSection(searchParams.get("section") ?? initialSection);
  const desktopActiveSection: SettingsSectionId = urlSection ?? "profile";
  const mobileActiveSection: SettingsSectionId | null = urlSection;

  function selectSection(section: SettingsSectionId | null) {
    if (section) {
      router.replace(`/app/${gymId}/settings?section=${section}`, {
        scroll: false,
      });
    } else {
      router.replace(`/app/${gymId}/settings`, { scroll: false });
    }
  }

  // Gym Profile Form State (real DB persisted fields)
  const [savedProfile, setSavedProfile] = useState({
    name: initialGymName,
    phone: initialGymPhone || "",
    email: initialGymEmail || "",
    address: initialGymAddress || "",
  });
  const [gymName, setGymName] = useState(initialGymName);
  const [gymPhone, setGymPhone] = useState(initialGymPhone || "");
  const [gymEmail, setGymEmail] = useState(initialGymEmail || "");
  const [gymAddress, setGymAddress] = useState(initialGymAddress || "");
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const isProfileDirty =
    gymName !== savedProfile.name ||
    gymPhone !== savedProfile.phone ||
    gymEmail !== savedProfile.email ||
    gymAddress !== savedProfile.address;

  function handleDiscardProfile() {
    setGymName(savedProfile.name);
    setGymPhone(savedProfile.phone);
    setGymEmail(savedProfile.email);
    setGymAddress(savedProfile.address);
    setProfileMsg(null);
  }

  // Pilot Code Form State
  const [pilotCode, setPilotCode] = useState("");
  const [pilotLoading, setPilotLoading] = useState(false);
  const [pilotMsg, setPilotMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [gymLogoPath, setGymLogoPath] = useState<string | null>(initialGymLogoPath);
  const [gymLogoUrl, setGymLogoUrl] = useState<string | null>(initialGymLogoUrl);

  // Preview dialogs (Receipt / WhatsApp sample preview)
  const [previewKind, setPreviewKind] = useState<"receipt" | "message" | null>(
    null
  );

  async function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (profileLoading || !isProfileDirty) return;
    setProfileLoading(true);
    setProfileMsg(null);

    const res = await updateGymProfileAction({
      gymId,
      name: gymName,
      phone: gymPhone || null,
      email: gymEmail || null,
      address: gymAddress || null,
    });

    setProfileLoading(false);
    if (!res.success) {
      setProfileMsg({
        type: "error",
        text: res.error || "Failed to update gym profile",
      });
    } else {
      setSavedProfile({
        name: gymName.trim(),
        phone: gymPhone.trim(),
        email: gymEmail.trim(),
        address: gymAddress.trim(),
      });
      setProfileMsg({
        type: "success",
        text: "Gym profile updated successfully.",
      });
      router.refresh();
    }
  }

  async function handleRedeemPilot(e: React.FormEvent) {
    e.preventDefault();
    if (pilotLoading) return;
    setPilotLoading(true);
    setPilotMsg(null);

    const res = await redeemPilotCodeAction({
      gymId,
      code: pilotCode,
    });

    setPilotLoading(false);
    if (!res.success) {
      setPilotMsg({
        type: "error",
        text: res.error || "Invalid pilot code",
      });
    } else {
      setPilotMsg({
        type: "success",
        text: res.message || "Pilot code redeemed successfully.",
      });
      setPilotCode("");
      router.refresh();
    }
  }

  const activeBranches = branches.filter((b) => b.is_active);
  const isMultiBranch = branches.length > 1;
  const primaryBranch = activeBranches[0]?.name || branches[0]?.name || "";
  const primaryCity = activeBranches[0]?.city || branches[0]?.city;
  const activePlansCount = plans.filter((p) => p.is_active).length;
  const gymInitial = (initialGymName?.trim()?.[0] || "G").toUpperCase();

  function renderSectionHeader(meta: SectionMeta) {
    const Icon = meta.icon;
    return (
      <div className="flex items-start gap-3 pb-4 border-b border-border">
        <div className="w-10 h-10 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-card-foreground leading-tight">
            {meta.title}
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            {meta.desktopSub}
          </p>
        </div>
      </div>
    );
  }

  function renderSectionContent(section: SettingsSectionId) {
    const meta = SETTINGS_SECTIONS.find((s) => s.id === section)!;

    switch (section) {
      case "profile":
        return (
          <div className="space-y-5">
            {renderSectionHeader(meta)}

            {profileMsg && (
              <div
                role="status"
                className={`p-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-2 border ${
                  profileMsg.type === "success"
                    ? "bg-[var(--success-bg)] text-[var(--success-foreground)] border-[var(--success-border)]"
                    : "bg-[var(--destructive-bg)] text-[var(--destructive-foreground)] border-[var(--destructive-border)]"
                }`}
              >
                {profileMsg.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{profileMsg.text}</span>
              </div>
            )}

            {/* Gym Branding & Logo Upload (Owner-only) */}
            <div className="p-3.5 rounded-lg bg-[var(--card-elevated)] border border-border">
              <ImageUploadField
                category="gym_logo"
                label="Gym Logo"
                helperText="PNG, JPG, or WebP (max 512×512 WebP, preserves transparency). Shown on member payment receipts."
                gymId={gymId}
                entityId={gymId}
                currentPath={gymLogoPath}
                currentDisplayUrl={gymLogoUrl}
                rounded="lg"
                onCommitted={(next) => {
                  setGymLogoPath(next.path);
                  setGymLogoUrl(next.signedUrl);
                  router.refresh();
                }}
              />
            </div>

            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <div className="grid grid-cols-1 @md:grid-cols-2 gap-3.5">
                <div className="min-w-0">
                  <label
                    htmlFor="settings-gym-name"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Gym name{" "}
                    <span className="ml-0.5 text-destructive-foreground">*</span>
                  </label>
                  <input
                    id="settings-gym-name"
                    type="text"
                    required
                    minLength={2}
                    value={gymName}
                    onChange={(e) => setGymName(e.target.value)}
                    className="w-full h-11 px-3.5 bg-background border border-input rounded-lg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus:ring-2 focus:ring-ring"
                  />
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="settings-gym-phone"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Primary contact phone / WhatsApp
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="settings-gym-phone"
                      type="tel"
                      inputMode="tel"
                      value={gymPhone}
                      onChange={(e) => setGymPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full h-11 pl-10 pr-3.5 bg-background border border-input rounded-lg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="settings-gym-email"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Business email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="settings-gym-email"
                      type="email"
                      value={gymEmail}
                      onChange={(e) => setGymEmail(e.target.value)}
                      placeholder="desk@yourgym.in"
                      className="w-full h-11 pl-10 pr-3.5 bg-background border border-input rounded-lg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="settings-gym-address"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Business address (shown on receipts)
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="settings-gym-address"
                      type="text"
                      maxLength={300}
                      value={gymAddress}
                      onChange={(e) => setGymAddress(e.target.value)}
                      placeholder="123 MG Road, Pune"
                      className="w-full h-11 pl-10 pr-3.5 bg-background border border-input rounded-lg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-hidden focus:ring-2 focus:ring-ring"
                    />
                  </div>
                </div>
              </div>

              {/* Branch Management Cross-link (avoid duplicating Branch CRUD here) */}
              <div className="p-3.5 rounded-lg bg-[var(--card-elevated)] border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    {isMultiBranch ? (
                      <>
                        <div className="text-sm font-bold text-foreground">
                          {activeBranches.length} Active{" "}
                          {activeBranches.length === 1 ? "Branch" : "Branches"}
                        </div>
                        {primaryBranch && (
                          <div className="text-xs text-muted-foreground mt-0.5 truncate">
                            Primary: {primaryBranch}
                            {primaryCity ? ` • ${primaryCity}` : ""}
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="text-sm font-bold text-foreground">
                          Locations
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          Add another location when your gym expands.
                        </div>
                      </>
                    )}
                  </div>
                </div>
                <Link
                  href={`/app/${gymId}/branches`}
                  className="min-h-10 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors shrink-0"
                >
                  <span>{isMultiBranch ? "Manage" : "Add Branch"}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {/* Save Footer */}
              <div className="pt-3 border-t border-divider flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                <span className="text-xs text-muted-foreground">
                  {isProfileDirty ? "Unsaved changes" : "All changes saved"}
                </span>
                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDiscardProfile}
                    disabled={!isProfileDirty || profileLoading}
                    className="h-10 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Discard</span>
                  </button>
                  <button
                    type="submit"
                    disabled={profileLoading || !isProfileDirty}
                    className="h-10 inline-flex items-center justify-center gap-1.5 px-4 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {profileLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Save changes</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        );

      case "membership":
        return (
          <div className="space-y-5">
            {renderSectionHeader(meta)}

            {/* Plans & Offers Cross-link (managed cleanly in Memberships) */}
            <div className="p-4 rounded-lg bg-[var(--card-elevated)] border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-sm font-bold text-foreground">
                  Membership plans
                </div>
                <p className="text-xs text-muted-foreground">
                  {activePlansCount} active of {plans.length} configured{" "}
                  {plans.length === 1 ? "plan" : "plans"}. Create, edit, and
                  archive plans in Memberships.
                </p>
              </div>
              <Link
                href={`/app/${gymId}/memberships?tab=plans`}
                className="min-h-10 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors shrink-0"
              >
                <span>Manage plans</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {/* Check-in & Attendance Rules */}
            <div className="space-y-3 pt-2 border-t border-divider">
              <h3 className="text-sm font-bold text-foreground">
                Attendance &amp; Check-In Rules
              </h3>

              <div className="p-3.5 rounded-lg bg-[var(--card-elevated)] border border-border flex items-start gap-3 text-xs text-muted-foreground">
                <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-foreground block mb-0.5">
                    Active Membership Enforcement
                  </span>
                  Active membership is required for standard check-in. Expired
                  memberships require an authorized staff grace override when
                  checking in.
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-[var(--card-elevated)] border border-border flex items-start justify-between gap-3 text-xs">
                <div>
                  <span className="font-semibold text-foreground block mb-0.5">
                    QR Check-In
                  </span>
                  <span className="text-muted-foreground">
                    Self-service dynamic QR check-in is not yet enabled.
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-muted text-muted-foreground border border-border shrink-0">
                  Coming soon
                </span>
              </div>
            </div>
          </div>
        );

      case "payments":
        return (
          <div className="space-y-5">
            {renderSectionHeader(meta)}

            {/* Supported Collection Methods */}
            <div className="p-4 rounded-lg bg-[var(--card-elevated)] border border-border space-y-2.5">
              <div className="text-sm font-bold text-foreground">
                Supported Payment Methods
              </div>
              <p className="text-xs text-muted-foreground">
                Payments can be recorded at your front desk via Cash, UPI,
                Card, and Bank Transfer.
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {["Cash", "UPI", "Card", "Bank Transfer"].map((m) => (
                  <span
                    key={m}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold bg-card border border-border text-foreground"
                  >
                    {m}
                  </span>
                ))}
              </div>
            </div>

            {/* Receipt Format Preview */}
            <div className="p-4 rounded-lg bg-[var(--card-elevated)] border border-border space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-sm font-bold text-foreground">
                    Receipt Branding
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Receipts automatically include your gym name, phone, email,
                    and address from Gym Profile.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewKind("receipt")}
                  className="min-h-9 px-3 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Preview receipt</span>
                </button>
              </div>
            </div>

            {/* Payments Ledger Cross-link */}
            <div className="p-4 rounded-lg bg-[var(--card-elevated)] border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-sm font-bold text-foreground">
                  Payment Ledger &amp; UPI Verifications
                </div>
                <p className="text-xs text-muted-foreground">
                  Review payment receipts, verify UPI entries, and record dues.
                </p>
              </div>
              <Link
                href={`/app/${gymId}/payments`}
                className="min-h-10 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors shrink-0"
              >
                <span>Open Payments</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        );

      case "notifications":
        return (
          <div className="space-y-5">
            {renderSectionHeader(meta)}

            <div className="p-3.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)] text-[var(--info-foreground)] text-xs leading-relaxed">
              GymApra prepares ready-to-send WhatsApp message templates for
              manual outreach. Automated scheduled notifications are not yet
              enabled.
            </div>

            <div className="space-y-3">
              <div className="p-4 rounded-lg bg-[var(--card-elevated)] border border-border space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <WhatsAppIcon className="w-4 h-4 text-success-foreground shrink-0" />
                    <span>Notice Broadcast Template</span>
                  </div>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[var(--success-bg)] text-[var(--success-foreground)] border border-[var(--success-border)]">
                    Manual WhatsApp
                  </span>
                </div>
                <div className="p-3 bg-card rounded-lg border border-border text-xs text-muted-foreground font-mono whitespace-pre-wrap">
                  {`📢 *Notice from Gym Management*\n\nHello {Member Name},\n\n{Notice Message}`}
                </div>
              </div>

              <div className="p-4 rounded-lg bg-[var(--card-elevated)] border border-border space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <WhatsAppIcon className="w-4 h-4 text-success-foreground shrink-0" />
                    <span>Payment Receipt Template</span>
                  </div>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[var(--success-bg)] text-[var(--success-foreground)] border border-[var(--success-border)]">
                    Manual WhatsApp
                  </span>
                </div>
                <div className="p-3 bg-card rounded-lg border border-border text-xs text-muted-foreground font-mono whitespace-pre-wrap">
                  {`🧾 *Gym Payment Receipt*\n\nHello {Member Name},\nPayment of ₹{Amount} received successfully.\nReceipt No: #{Receipt ID}`}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPreviewKind("message")}
                className="min-h-10 px-3.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview message</span>
              </button>
              <Link
                href={`/app/${gymId}/follow-ups`}
                className="min-h-10 px-3.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1.5"
              >
                <span>Follow-ups &amp; Scripts</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
              {NOTICES_ENABLED && (
                <Link
                  href={`/app/${gymId}/notices`}
                  className="min-h-10 px-3.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1.5"
                >
                  <span>Notice Board</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>
          </div>
        );

      case "appearance":
        return (
          <div className="space-y-5">
            {renderSectionHeader(meta)}

            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-foreground">
                Application Theme
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {themeList.map((cfg) => {
                  const isSelected = mounted && theme === cfg.id;

                  return (
                    <button
                      type="button"
                      key={cfg.id}
                      onClick={() => changeTheme(cfg.id)}
                      aria-pressed={isSelected}
                      className={`w-full text-left p-3 rounded-[var(--radius)] cursor-pointer transition-colors flex flex-col gap-2.5 ${
                        isSelected
                          ? "border-2 border-primary bg-[var(--selected)]"
                          : "border border-border bg-[var(--card-elevated)] hover:bg-muted"
                      }`}
                    >
                      {/* Miniature Solid Theme Swatch */}
                      <div
                        className="h-12 w-full rounded-md border border-border p-1.5 flex gap-1.5"
                        style={{ backgroundColor: cfg.bgTone }}
                      >
                        <div
                          className="w-1/4 h-full rounded-xs border border-black/10"
                          style={{
                            backgroundColor:
                              cfg.mode === "dark" ? "#0B0B0B" : "#18181B",
                          }}
                        />
                        <div
                          className="flex-1 h-full rounded-xs p-1.5 flex flex-col gap-1 border border-black/10"
                          style={{ backgroundColor: cfg.swatchColors[0] }}
                        >
                          <div
                            className="h-2 w-2/3 rounded-xs"
                            style={{ backgroundColor: cfg.primaryColor }}
                          />
                          <div
                            className="h-1.5 w-1/2 rounded-xs opacity-35"
                            style={{ backgroundColor: cfg.primaryColor }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 w-full">
                        <div className="min-w-0">
                          <div className="font-semibold text-xs sm:text-sm text-foreground flex items-center gap-1.5 flex-wrap">
                            <span>{cfg.name}</span>
                            <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                              {cfg.mode}
                            </span>
                          </div>
                        </div>
                        {isSelected && (
                          <span className="w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                Theme selection is saved automatically in your workspace browser
                preference.
              </p>
            </div>

            {/* Platform Regional Defaults */}
            <div className="pt-3 border-t border-divider space-y-2.5">
              <h3 className="text-sm font-bold text-foreground">
                Regional Defaults
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-lg bg-[var(--card-elevated)] border border-border">
                  <div className="text-[11px] text-muted-foreground font-medium">
                    Currency
                  </div>
                  <div className="text-sm font-bold text-foreground mt-0.5">
                    INR (₹)
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[var(--card-elevated)] border border-border">
                  <div className="text-[11px] text-muted-foreground font-medium">
                    Date format
                  </div>
                  <div className="text-sm font-bold text-foreground mt-0.5">
                    DD MMM YYYY
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[var(--card-elevated)] border border-border">
                  <div className="text-[11px] text-muted-foreground font-medium">
                    Timezone
                  </div>
                  <div className="text-sm font-bold text-foreground mt-0.5">
                    {APP_TIMEZONE_FULL_LABEL}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );

      case "billing":
        return (
          <div className="space-y-5">
            {renderSectionHeader(meta)}

            {/* Subscription Status Card */}
            <div className="p-4 rounded-lg bg-[var(--card-elevated)] border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold text-accent-foreground uppercase tracking-wider">
                  Current Tier
                </div>
                <div className="text-lg font-black text-foreground uppercase mt-0.5">
                  {account.tier} TIER
                </div>
                <div className="text-xs sm:text-sm text-muted-foreground mt-1">
                  {account.statusLabel ?? (account.daysRemaining > 0
                    ? `Access is active with ${account.daysRemaining} days remaining`
                    : "Trial or pilot has expired")}
                </div>
              </div>
              <span className="px-3 py-1 bg-primary text-primary-foreground rounded-full font-bold text-xs w-fit shrink-0">
                {account.isPilot ? "PILOT ACCESS" : "ACCOUNT"}
              </span>
            </div>

            {/* Pilot Code Redemption Form */}
            <div className="pt-2 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Redeem gym pilot invite code
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Enter an official partner pilot code to extend your workspace
                  access.
                </p>
              </div>

              {pilotMsg && (
                <div
                  role="status"
                  className={`p-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center gap-2 border ${
                    pilotMsg.type === "success"
                      ? "bg-[var(--success-bg)] text-[var(--success-foreground)] border-[var(--success-border)]"
                      : "bg-[var(--destructive-bg)] text-[var(--destructive-foreground)] border-[var(--destructive-border)]"
                  }`}
                >
                  {pilotMsg.type === "success" ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{pilotMsg.text}</span>
                </div>
              )}

              <form
                onSubmit={handleRedeemPilot}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
              >
                <input
                  type="text"
                  required
                  placeholder="Enter pilot invite code"
                  value={pilotCode}
                  onChange={(e) => setPilotCode(e.target.value)}
                  className="flex-1 h-11 px-3.5 bg-background border border-input rounded-lg text-base md:text-sm uppercase font-mono font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 placeholder:normal-case focus:outline-hidden focus:ring-2 focus:ring-ring"
                />
                <button
                  type="submit"
                  disabled={pilotLoading}
                  className="h-11 px-5 bg-primary hover:bg-primary/90 text-primary-foreground text-xs sm:text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
                >
                  {pilotLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin mx-auto" />
                  ) : (
                    "Redeem Code"
                  )}
                </button>
              </form>
            </div>

            {/* Account & Session Info */}
            <div className="pt-4 border-t border-divider space-y-2.5">
              <h3 className="text-sm font-bold text-foreground">
                Account &amp; Session
              </h3>
              <div className="p-3.5 bg-[var(--card-elevated)] rounded-lg border border-border flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-xs text-muted-foreground block font-medium">
                    Signed in Email
                  </span>
                  <span className="text-sm font-bold text-foreground truncate block">
                    {userEmail}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-card text-foreground font-semibold text-xs capitalize border border-border shrink-0">
                  {userRole}
                </span>
              </div>
              <div className="p-3.5 bg-[var(--card-elevated)] rounded-lg border border-border flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs text-muted-foreground block font-medium">
                    Security
                  </span>
                  <span className="text-sm font-semibold text-foreground">
                    Encrypted password authentication
                  </span>
                </div>
                <span className="text-[var(--success-foreground)] font-semibold text-xs flex items-center gap-1 shrink-0">
                  <Shield className="w-3.5 h-3.5" /> Protected
                </span>
              </div>

              <form action={logoutAction} className="pt-1">
                <button
                  type="submit"
                  className="h-10 px-4 rounded-lg border border-border bg-card hover:bg-muted text-destructive text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Log out</span>
                </button>
              </form>
            </div>
          </div>
        );
    }
  }

  function renderOptionButton(item: SectionMeta, active: boolean, compact?: boolean) {
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => selectSection(item.id)}
        aria-current={active ? "page" : undefined}
        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-left transition-colors cursor-pointer ${
          active
            ? "bg-[var(--selected)] text-foreground border-l-2 border-l-primary"
            : "hover:bg-muted text-foreground"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-semibold leading-snug truncate">
              {item.title}
            </div>
            <div className="text-[11px] text-muted-foreground leading-snug mt-0.5 truncate">
              {compact ? item.mobileSub : item.desktopSub}
            </div>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
      </button>
    );
  }

  const identityCard = (
    <div className="p-3 rounded-[var(--radius)] bg-card border border-border shadow-xs flex items-center justify-between gap-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-10 h-10 rounded-full bg-primary text-primary-foreground font-bold text-sm flex items-center justify-center shrink-0">
          {gymInitial}
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-foreground truncate">
            {initialGymName}
          </div>
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground truncate mt-0.5">
            <MapPin className="w-3 h-3 shrink-0" />
            <span className="truncate">{primaryBranch}</span>
          </div>
        </div>
      </div>
      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent text-accent-foreground border border-border capitalize shrink-0">
        {userRole}
      </span>
    </div>
  );

  return (
    <div className="w-full max-w-7xl mx-auto min-w-0">
      {/* MOBILE VIEW (< lg) */}
      <div className="lg:hidden space-y-4">
        {mobileActiveSection === null ? (
          <>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-[var(--radius)] bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                <Settings className="w-5 h-5" />
              </div>
              <h1 className="text-xl font-bold text-foreground tracking-tight">
                Settings
              </h1>
            </div>

            {identityCard}

            {SETTINGS_GROUPS.map((group) => {
              const GroupIcon = group.icon;
              const items = SETTINGS_SECTIONS.filter(
                (s) => s.group === group.id
              );
              return (
                <div key={group.id} className="space-y-1.5">
                  <div className="flex items-center gap-1.5 px-1 text-xs font-semibold text-muted-foreground">
                    <GroupIcon className="w-3.5 h-3.5" />
                    <span>{group.label}</span>
                  </div>
                  <div className="rounded-[var(--radius)] bg-card border border-border shadow-xs divide-y divide-divider overflow-hidden">
                    {items.map((item) => renderOptionButton(item, false, true))}
                  </div>
                </div>
              );
            })}

            <form action={logoutAction} className="pt-1">
              <button
                type="submit"
                className="w-full h-11 px-4 rounded-[var(--radius)] bg-card border border-border hover:bg-muted text-destructive font-semibold text-sm flex items-center gap-2.5 shadow-xs transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Log out</span>
              </button>
            </form>
          </>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => selectSection(null)}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 -ml-1 rounded-lg text-sm font-semibold text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Settings</span>
            </button>

            <div className="bg-card p-4 sm:p-5 rounded-[var(--radius)] border border-border shadow-xs">
              {renderSectionContent(mobileActiveSection)}
            </div>
          </div>
        )}
      </div>

      {/* DESKTOP VIEW (lg+) */}
      <div className="hidden lg:block space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-[var(--radius)] bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
            <Settings className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-bold text-foreground tracking-tight">
            Settings
          </h1>
        </div>

        <div className="flex flex-row gap-5 items-start w-full min-w-0">
          {/* Left Navigation Rail */}
          <nav
            aria-label="Settings sections"
            className="w-[270px] xl:w-[290px] shrink-0 space-y-3.5"
          >
            {identityCard}

            {SETTINGS_GROUPS.map((group) => {
              const GroupIcon = group.icon;
              const items = SETTINGS_SECTIONS.filter(
                (s) => s.group === group.id
              );
              return (
                <div key={group.id} className="space-y-1">
                  <div className="flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <GroupIcon className="w-3 h-3" />
                    <span>{group.label}</span>
                  </div>
                  <div className="rounded-[var(--radius)] bg-card border border-border shadow-xs divide-y divide-divider overflow-hidden">
                    {items.map((item) =>
                      renderOptionButton(item, desktopActiveSection === item.id)
                    )}
                  </div>
                </div>
              );
            })}
          </nav>

          {/* Right Active Section Card */}
          <div className="flex-1 min-w-0 @container bg-card p-6 xl:p-7 rounded-[var(--radius)] border border-border shadow-xs">
            {renderSectionContent(desktopActiveSection)}
          </div>
        </div>
      </div>

      {/* Receipt / Message Sample Preview Dialog */}
      <ResponsiveMemberDialog
        isOpen={Boolean(previewKind)}
        onRequestClose={() => setPreviewKind(null)}
        title={
          previewKind === "receipt" ? "Receipt preview" : "Message preview"
        }
        subtitle="Illustrative sample using your current gym name"
        icon={
          previewKind === "receipt" ? (
            <Receipt className="w-5 h-5" />
          ) : (
            <MessageSquare className="w-5 h-5" />
          )
        }
        maxWidthClass="md:max-w-[440px]"
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setPreviewKind(null)}
              className="h-10 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        }
      >
        {previewKind === "receipt" ? (
          <div className="p-4 rounded-lg border border-border bg-[var(--card-elevated)] space-y-3 text-center">
            <div className="w-11 h-11 rounded-full bg-primary text-primary-foreground font-bold text-base flex items-center justify-center mx-auto">
              {gymInitial}
            </div>
            <div>
              <div className="font-semibold text-sm text-foreground">
                {gymName || initialGymName}
              </div>
              <div className="text-xs text-muted-foreground">
                Sample payment receipt
              </div>
            </div>
            <div className="text-2xl font-bold tabular-nums text-[var(--success-foreground)]">
              ₹1,500
            </div>
            <div className="space-y-1.5 text-sm border-t border-divider pt-2.5 text-left">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Method</span>
                <span className="font-semibold text-foreground">UPI</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Status</span>
                <span className="font-semibold text-foreground">Paid</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Preview only. No payment record was created.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="p-3.5 rounded-lg border border-border bg-[var(--card-elevated)] text-sm font-normal text-foreground leading-relaxed whitespace-pre-wrap">
              {`Hi Rahul,\n\nYour membership at ${
                gymName || initialGymName
              } expires soon. Please contact the gym front desk to renew.\n\nThank you!`}
            </div>
            <p className="text-xs text-muted-foreground">
              Preview only. No WhatsApp message or notification was sent.
            </p>
          </div>
        )}
      </ResponsiveMemberDialog>
    </div>
  );
}
