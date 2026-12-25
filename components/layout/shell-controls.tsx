"use client";

import { setPreferenceCookie } from "@/lib/preference-cookie";
import { useState, useRef, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { logoutAction } from "@/lib/actions/auth";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { StaffRole, ROLE_LABELS } from "@/lib/auth/roles";
import { hasCapability } from "@/lib/auth/capabilities";
import { THEME_LIST, ThemeId, useGymTheme } from "@/lib/theme";
import {
  buildBranchHref,
  getPermittedNavItems,
  AppNavItem,
  NOTICES_ENABLED,
} from "@/lib/navigation/app-nav";
import {
  Building2,
  ChevronDown,
  LogOut,
  Settings,
  ArrowLeftRight,
  Check,
  Palette,
  Search,
  Bell,
  X,
  CreditCard,
  PhoneCall,
  ArrowRight,
} from "lucide-react";

export interface ShellBranch {
  id: string;
  name: string;
}

export function getInitials(name?: string, email?: string): string {
  const cleanName = (name || "").trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  }
  const cleanEmail = (email || "").trim();
  return cleanEmail ? cleanEmail.slice(0, 2).toUpperCase() : "U";
}

interface BranchSelectorControlProps {
  gymId: string;
  branches: ShellBranch[];
  role: StaffRole;
  currentBranchId?: string | null;
  compact?: boolean;
}

export interface BranchSelectorDisplayState {
  canSwitch: boolean;
  canSelectAll: boolean;
  isAllSelected: boolean;
  label: string;
}

export function resolveBranchSelectorState({
  branches,
  role,
  activeBranchId,
}: {
  branches: ShellBranch[];
  role: StaffRole;
  activeBranchId: string | null;
}): BranchSelectorDisplayState | null {
  if (branches.length === 0) return null;
  if (branches.length === 1) {
    return {
      canSwitch: false,
      canSelectAll: false,
      isAllSelected: false,
      label: branches[0].name,
    };
  }
  const canSelectAll = role === "owner" || role === "partner" || role === "manager";
  const selectedBranch = branches.find((b) => b.id === activeBranchId);
  const isAllSelected = canSelectAll && (!activeBranchId || activeBranchId === "all");
  const label = isAllSelected
    ? "All Branches"
    : selectedBranch?.name || branches[0].name;

  return {
    canSwitch: true,
    canSelectAll,
    isAllSelected,
    label,
  };
}

/**
 * Shared Branch Selector used in Desktop Top Bar and Mobile Header.
 * Always displays actual selected branch name (never hardcodes "Main Branch").
 * Disables switching for single-branch access; enables authorized dropdown for 2+ branches.
 */
export function BranchSelectorControl({
  gymId,
  branches,
  role,
  currentBranchId: initialBranchId,
  compact = false,
}: BranchSelectorControlProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const urlBranchId = searchParams.get("branchId");
  const activeBranchId = urlBranchId !== null ? urlBranchId : initialBranchId || null;
  const state = resolveBranchSelectorState({ branches, role, activeBranchId });
  if (!state || branches.length <= 1) return null;
  const { canSelectAll, isAllSelected, label } = state;

  function handleBranchChange(newBranchId: string | null) {
    setOpen(false);
    const cookieName = `gymapra_branch_${gymId}`;
    if (!newBranchId || newBranchId === "all") {
      setPreferenceCookie(cookieName, "", 0);
    } else {
      setPreferenceCookie(cookieName, newBranchId, 31536000);
    }

    const params = new URLSearchParams(searchParams.toString());
    if (!newBranchId || newBranchId === "all") {
      params.delete("branchId");
    } else {
      params.set("branchId", newBranchId);
    }

    const newQuery = params.toString();
    const targetUrl = newQuery ? `${pathname}?${newQuery}` : pathname;
    router.push(targetUrl);
    router.refresh();
  }

  // Single-branch user is hidden cleanly above; only render dropdown for 2+ authorized branches
  const currentLabel = label;

  return (
    <div className="relative min-w-0" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title={currentLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label="Select gym branch"
        className={`inline-flex items-center justify-between gap-1.5 bg-muted hover:bg-hover border border-border text-foreground font-medium transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30 min-w-0 ${
          compact
            ? "h-8 px-2.5 rounded-xl text-xs max-w-[220px]"
            : "h-8 px-2.5 rounded-lg text-[13px] max-w-[210px]"
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <Building2 className="w-3.5 h-3.5 text-primary shrink-0" strokeWidth={1.75} />
          <span className="truncate">{currentLabel}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          strokeWidth={1.75}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute mt-1.5 w-64 max-w-[calc(100vw-1.5rem)] bg-popover text-popover-foreground rounded-xl border border-border shadow-lg p-1.5 z-50 animate-in fade-in-50 zoom-in-95 duration-150 ${
            compact ? "left-0" : "right-0"
          }`}
        >
          <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Authorized Branches
          </div>

          {canSelectAll && (
            <>
              <button
                type="button"
                onClick={() => handleBranchChange(null)}
                role="option"
                aria-selected={isAllSelected}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer ${
                  isAllSelected
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-foreground hover:bg-muted"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Building2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <span className="truncate">All Branches (Consolidated)</span>
                </span>
                {isAllSelected && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
              </button>
              <div className="my-1 border-t border-border" />
            </>
          )}

          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {branches.map((branch) => {
              const isSelected = activeBranchId
                ? activeBranchId === branch.id
                : !canSelectAll && branches[0]?.id === branch.id;
              return (
                <button
                  key={branch.id}
                  type="button"
                  onClick={() => handleBranchChange(branch.id)}
                  role="option"
                  aria-selected={isSelected}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-primary/10 text-primary font-semibold"
                      : "text-foreground hover:bg-muted"
                  }`}
                >
                  <span className="truncate">{branch.name}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

interface ProfileAccountMenuProps {
  gymId: string;
  gymName: string;
  role: StaffRole;
  userEmail: string;
  userName?: string;
  planLabel: string;
  branches?: ShellBranch[];
  currentBranchId?: string | null;
  compact?: boolean;
}

function AccountPanelContent({
  gymId,
  gymName,
  role,
  userId,
  userEmail,
  userName,
  userAvatarPath = null,
  userAvatarUrl = null,
  planLabel,
  branches = [],
  currentBranchId = null,
  showBranchSelector = false,
  showAvatarEditor = false,
  onNavigate,
}: {
  gymId: string;
  gymName: string;
  role: StaffRole;
  userId?: string;
  userEmail: string;
  userName?: string;
  userAvatarPath?: string | null;
  userAvatarUrl?: string | null;
  planLabel: string;
  branches?: ShellBranch[];
  currentBranchId?: string | null;
  showBranchSelector?: boolean;
  showAvatarEditor?: boolean;
  onNavigate: () => void;
}) {
  const router = useRouter();
  const { theme, changeTheme } = useGymTheme();
  const [avatarPath, setAvatarPath] = useState<string | null>(userAvatarPath);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(userAvatarUrl);
  const roleLabel = ROLE_LABELS[role] || "Staff";
  const canManageSettings = hasCapability(role, "settings:manage");

  return (
    <>
      {/* Identity Summary */}
      <div className="px-3 py-2.5 bg-muted rounded-xl mb-2 border border-border">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-bold text-foreground truncate">
            {userName || "Gym Staff"}
          </div>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-primary/15 text-primary uppercase tracking-wider shrink-0">
            {roleLabel}
          </span>
        </div>
        <div className="text-xs text-muted-foreground truncate mt-0.5">
          {userEmail}
        </div>
        <div className="mt-2 pt-2 border-t border-border flex items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-1.5 text-foreground/85 font-medium min-w-0">
            <Building2 className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="truncate">{gymName}</span>
          </span>
          <span className="px-1.5 py-0.5 rounded bg-card border border-border text-[10px] font-semibold text-foreground shrink-0">
            {planLabel}
          </span>
        </div>
      </div>

      {/* Own Profile Photograph (available to every active user) */}
      {showAvatarEditor && userId && (
        <div className="px-3 py-2.5 bg-muted rounded-xl mb-2 border border-border">
          <ImageUploadField
            category="profile_avatar"
            label="Profile Photo"
            helperText="JPEG, PNG, or WebP (max 256×256 WebP)"
            entityId={userId}
            currentPath={avatarPath}
            currentDisplayUrl={avatarUrl}
            rounded="full"
            captureMode="user"
            onCommitted={(next) => {
              setAvatarPath(next.path);
              setAvatarUrl(next.signedUrl);
              router.refresh();
            }}
          />
        </div>
      )}

      {/* Authorized Branch Control (rendered only when multiple authorized branches exist) */}
      {showBranchSelector && branches.length > 1 && (
        <div className="px-2.5 py-2 mb-2 bg-muted rounded-xl border border-border flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground shrink-0">
            Branch
          </span>
          <BranchSelectorControl
            gymId={gymId}
            branches={branches}
            role={role}
            currentBranchId={currentBranchId}
            compact
          />
        </div>
      )}

      {/* Appearance Preferences (inside Profile controls) */}
      <div className="px-2 py-2 mb-2 bg-muted rounded-xl border border-border">
        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5 px-1">
          <span className="flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-primary" />
            Appearance
          </span>
          <span className="text-primary font-semibold capitalize text-[11px]">
            {THEME_LIST.find((item) => item.id === theme)?.name || theme}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {THEME_LIST.map((t) => {
            const isSelected = theme === (t.id as ThemeId);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => changeTheme(t.id)}
                title={t.name}
                role="menuitemradio"
                aria-checked={isSelected}
                className={`py-1.5 px-1 rounded-lg text-[10px] font-semibold flex flex-col items-center gap-1 transition-all border cursor-pointer ${
                  isSelected
                    ? "border-primary bg-accent text-accent-foreground"
                    : "border-border bg-card hover:bg-hover text-muted-foreground hover:text-foreground"
                }`}
              >
                <span
                  className="w-4 h-4 rounded-full border border-border flex items-center justify-center shrink-0"
                  style={{ backgroundColor: t.swatchColors[0] }}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: t.swatchColors[1] }}
                  />
                </span>
                <span className="truncate w-full text-center">
                  {t.name.split(" ")[0]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Account & Workspace Actions */}
      <div className="space-y-0.5">
        {canManageSettings && (
          <>
            <Link
              href={`/app/${gymId}/settings`}
              prefetch={true}
              onMouseEnter={() => router.prefetch(`/app/${gymId}/settings`)}
              onClick={onNavigate}
              className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-foreground hover:bg-muted transition-colors"
              role="menuitem"
            >
              <Settings className="w-4 h-4 text-muted-foreground shrink-0" />
              <span>Account &amp; Settings</span>
            </Link>
            <Link
              href={`/app/${gymId}/settings?section=billing`}
              prefetch={true}
              onClick={onNavigate}
              className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-foreground hover:bg-muted transition-colors"
              role="menuitem"
            >
              <span className="flex items-center gap-2.5">
                <CreditCard className="w-4 h-4 text-muted-foreground shrink-0" />
                <span>Subscription</span>
              </span>
              <span className="text-[11px] font-semibold text-primary">
                {planLabel}
              </span>
            </Link>
          </>
        )}

        <Link
          href="/select-workspace"
          prefetch={true}
          onMouseEnter={() => router.prefetch("/select-workspace")}
          onClick={onNavigate}
          className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-foreground hover:bg-muted transition-colors"
          role="menuitem"
        >
          <ArrowLeftRight className="w-4 h-4 text-muted-foreground shrink-0" />
          <span>Switch Workspace</span>
        </Link>
      </div>

      <div className="my-1.5 border-t border-border" />

      <form action={logoutAction}>
        <button
          type="submit"
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium text-rose-600 hover:bg-rose-500/10 transition-colors cursor-pointer"
          role="menuitem"
        >
          <LogOut className="w-4 h-4 text-rose-500 shrink-0" />
          <span>Sign out</span>
        </button>
      </form>
    </>
  );
}

/**
 * Shared Profile Avatar & Account Dropdown (Desktop & Mobile).
 * Houses Profile identity, Branch control (mobile), Subscription indicator, Appearance, Settings, Switch Workspace, and Sign Out.
 */
export function ProfileAccountMenu({
  gymId,
  gymName,
  role,
  userEmail,
  userName,
  planLabel,
  branches = [],
  currentBranchId = null,
  compact = false,
}: ProfileAccountMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const initials = getInitials(userName, userEmail);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="User account menu"
        className={`flex items-center gap-1.5 rounded-full hover:bg-muted transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30 ${
          compact ? "p-1 min-w-[44px] min-h-[44px] justify-center" : "p-1 pr-1.5"
        }`}
      >
        <span className="w-8 h-8 rounded-full bg-foreground text-background dark:bg-primary/15 dark:text-primary dark:border dark:border-primary/30 font-bold text-xs flex items-center justify-center shrink-0 select-none">
          {initials}
        </span>
        {!compact && (
          <ChevronDown
            className={`w-3.5 h-3.5 text-muted-foreground transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-72 max-w-[calc(100vw-1.5rem)] bg-popover text-popover-foreground rounded-2xl border border-border shadow-lg p-2 z-50 animate-in fade-in-50 zoom-in-95 duration-150"
        >
          <AccountPanelContent
            gymId={gymId}
            gymName={gymName}
            role={role}
            userEmail={userEmail}
            userName={userName}
            planLabel={planLabel}
            branches={branches}
            currentBranchId={currentBranchId}
            showBranchSelector={compact}
            onNavigate={() => setOpen(false)}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Account & Preferences Modal triggered from "My Profile" in Desktop Sidebar & Mobile More Menu.
 */
export function MyProfileModal({
  open,
  onClose,
  gymId,
  gymName,
  role,
  userId,
  userEmail,
  userName,
  userAvatarPath = null,
  userAvatarUrl = null,
  planLabel,
  branches = [],
  currentBranchId = null,
}: {
  open: boolean;
  onClose: () => void;
  gymId: string;
  gymName: string;
  role: StaffRole;
  userId?: string;
  userEmail: string;
  userName?: string;
  userAvatarPath?: string | null;
  userAvatarUrl?: string | null;
  planLabel: string;
  branches?: ShellBranch[];
  currentBranchId?: string | null;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="My Profile and Preferences"
    >
      <button
        type="button"
        aria-label="Close profile backdrop"
        onClick={onClose}
        className="fixed inset-0 w-full h-full cursor-default"
      />

      <div className="relative z-10 w-full max-w-sm bg-modal text-card-foreground border border-border rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden p-3.5 max-h-[90dvh] overflow-y-auto pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-3.5">
        <div className="flex items-center justify-between px-1 pb-2.5">
          <div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">My Profile</h2>
            <p className="text-sm font-normal text-muted-foreground">
              Account &amp; Preferences
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close My Profile"
            className="w-9 h-9 rounded-xl border border-border bg-muted hover:bg-hover text-muted-foreground hover:text-foreground flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <AccountPanelContent
          gymId={gymId}
          gymName={gymName}
          role={role}
          userId={userId}
          userEmail={userEmail}
          userName={userName}
          userAvatarPath={userAvatarPath}
          userAvatarUrl={userAvatarUrl}
          planLabel={planLabel}
          branches={branches}
          currentBranchId={currentBranchId}
          showBranchSelector
          showAvatarEditor
          onNavigate={onClose}
        />
      </div>
    </div>
  );
}

interface NotificationButtonProps {
  gymId: string;
  role: StaffRole;
  currentBranchId?: string | null;
}

/**
 * Shared Notification / Notices quick menu (uses existing Notices & Follow-Ups routes, zero fake alerts).
 */
export function NotificationButton({
  gymId,
  role,
  currentBranchId,
}: NotificationButtonProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const canViewNotices = NOTICES_ENABLED && hasCapability(role, "notices:view");
  const canViewMembers = hasCapability(role, "members:view");

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={NOTICES_ENABLED ? "Notifications and notices" : "Notifications and alerts"}
        aria-expanded={open}
        aria-haspopup="menu"
        className="w-11 h-11 md:w-8 md:h-8 rounded-xl md:rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/80 flex items-center justify-center transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30"
      >
        <Bell className="w-[21px] h-[21px] md:w-[17px] md:h-[17px]" strokeWidth={1.8} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-72 max-w-[calc(100vw-1.5rem)] bg-popover text-popover-foreground rounded-2xl border border-border shadow-lg p-2 z-50 animate-in fade-in-50 zoom-in-95 duration-150"
        >
          <div className="px-2.5 py-1.5 border-b border-border mb-1.5">
            <div className="text-xs font-bold text-foreground">
              {NOTICES_ENABLED ? "Notices & Alerts" : "Alerts & Follow-Ups"}
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {NOTICES_ENABLED
                ? "Real-time unread feed is not provisioned; jump directly to gym notices or due follow-ups."
                : "Real-time unread feed is not provisioned; jump directly to due follow-ups."}
            </div>
          </div>

          <div className="space-y-1">
            {canViewNotices && (
              <Link
                href={buildBranchHref(`/app/${gymId}/notices`, currentBranchId)}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-muted text-xs font-medium text-foreground transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-primary shrink-0" />
                  <span>Gym Notice Board</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              </Link>
            )}

            {canViewMembers && (
              <Link
                href={buildBranchHref(`/app/${gymId}/follow-ups`, currentBranchId)}
                onClick={() => setOpen(false)}
                role="menuitem"
                className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-muted text-xs font-medium text-foreground transition-colors"
              >
                <span className="flex items-center gap-2">
                  <PhoneCall className="w-4 h-4 text-primary shrink-0" />
                  <span>Follow-Ups &amp; Dues</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface ShellSearchModalProps {
  open: boolean;
  onClose: () => void;
  gymId: string;
  role: StaffRole;
  currentBranchId?: string | null;
  onOpenHelpSupport: () => void;
}

/**
 * Quick Module Search modal shared by Desktop and Mobile search triggers.
 * Searches across all permitted navigation routes without fabricating cross-table DB search.
 */
export function ShellSearchModal({
  open,
  onClose,
  gymId,
  role,
  currentBranchId,
  onOpenHelpSupport,
}: ShellSearchModalProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setQuery("");
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const items = useMemo(() => {
    const permitted = getPermittedNavItems(gymId, role);
    const q = query.trim().toLowerCase();
    if (!q) return permitted;
    return permitted.filter((item) => item.label.toLowerCase().includes(q));
  }, [gymId, role, query]);

  if (!open) return null;

  function handleClose() {
    setQuery("");
    onClose();
  }

  function handleSelect(item: AppNavItem) {
    handleClose();
    if (item.action === "help-support") {
      onOpenHelpSupport();
      return;
    }
    if (item.href) {
      router.push(buildBranchHref(item.href, currentBranchId));
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 sm:pt-24 bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation search"
    >
      <button
        type="button"
        aria-label="Close search backdrop"
        onClick={handleClose}
        className="fixed inset-0 w-full h-full cursor-default"
      />

      <div className="relative z-10 w-full max-w-lg bg-modal text-card-foreground border border-border rounded-2xl shadow-xl overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-border flex items-center gap-2.5">
          <Search className="w-4 h-4 text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page (Dashboard, Members, Payments...)"
            className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden"
          />
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close search"
            className="w-8 h-8 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-2 max-h-72 overflow-y-auto space-y-0.5">
          {items.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              No matching pages for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item)}
                  className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl hover:bg-muted text-left text-xs sm:text-sm font-medium text-foreground transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 text-primary shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                </button>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-border bg-muted text-[11px] text-muted-foreground">
          Quick module navigation. For member or invoice search, open Members or Payments.
        </div>
      </div>
    </div>
  );
}
