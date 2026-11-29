"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { StaffRole, ROLE_LABELS } from "@/lib/auth/roles";
import {
  BranchSelectorControl,
  NotificationButton,
  ProfileAccountMenu,
  ShellBranch,
} from "./shell-controls";
import { PanelLeft, Search } from "lucide-react";

interface TopbarProps {
  gymId: string;
  gymName: string;
  branches: ShellBranch[];
  currentBranchId?: string | null;
  role: StaffRole;
  userEmail: string;
  userName?: string;
  planLabel: string;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onOpenSearch: () => void;
}

function getRoleDisplayLabel(role: StaffRole): string {
  if (role === "owner") return "Gym Owner";
  return ROLE_LABELS[role] || "Staff";
}

export function Topbar({
  gymId,
  gymName,
  branches,
  currentBranchId,
  role,
  userEmail,
  userName,
  planLabel,
  sidebarCollapsed,
  onToggleSidebar,
  onOpenSearch,
}: TopbarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const activeBranchId = searchParams.get("branchId") ?? currentBranchId ?? null;
  const isMemberProfileRoute = /^\/app\/[^/]+\/members\/[^/]+$/.test(pathname);
  const displayName = userName?.trim() || userEmail.split("@")[0] || "User";
  const roleLabel = getRoleDisplayLabel(role);

  return (
    <>
      {/* Desktop Top Bar */}
      <header className="hidden md:flex h-16 px-5 lg:px-6 bg-card/95 backdrop-blur-xs border-b border-border/80 items-center justify-between gap-4 shrink-0 sticky top-0 z-30 transition-colors">
        {/* Left: Sidebar Toggle & Personalized User Identity */}
        <div className="flex-1 min-w-0 flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!sidebarCollapsed}
            className="w-8 h-8 rounded-lg border border-border/80 text-muted-foreground hover:text-foreground hover:bg-muted/80 flex items-center justify-center transition-colors cursor-pointer shrink-0 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <PanelLeft className="w-[17px] h-[17px]" strokeWidth={1.75} />
          </button>

          <div className="min-w-0">
            <div
              className="font-bold text-foreground leading-tight truncate"
              style={{
                fontSize: "17px",
                letterSpacing: "-0.02em",
              }}
            >
              {displayName}
            </div>
            <div
              className="text-muted-foreground font-medium leading-tight truncate mt-0.5"
              style={{ fontSize: "12px" }}
            >
              {roleLabel}
            </div>
          </div>
        </div>

        {/* Center: Prominent Global Search Trigger */}
        <div className="w-full max-w-[340px] lg:max-w-[400px] shrink flex justify-center">
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search navigation"
            className="w-full h-9 px-3 rounded-lg bg-muted/45 hover:bg-muted/75 border border-border/80 flex items-center justify-between gap-2.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/35"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="w-4 h-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              <span
                className="truncate text-muted-foreground"
                style={{ fontSize: "13px" }}
              >
                Search anything...
              </span>
            </span>
            <kbd
              className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-card border border-border/80 text-muted-foreground font-medium shrink-0 select-none"
              style={{ fontSize: "11px", lineHeight: "1.1" }}
            >
              Ctrl K
            </kbd>
          </button>
        </div>

        {/* Right: Multi-Branch Selector (only if 2+ branches) -> Notification -> Profile Avatar */}
        <div className="flex-1 min-w-0 flex items-center justify-end gap-1.5 sm:gap-2">
          <BranchSelectorControl
            gymId={gymId}
            branches={branches}
            role={role}
            currentBranchId={currentBranchId}
          />

          <NotificationButton
            gymId={gymId}
            role={role}
            currentBranchId={activeBranchId}
          />

          <ProfileAccountMenu
            gymId={gymId}
            gymName={gymName}
            role={role}
            userEmail={userEmail}
            userName={userName}
            planLabel={planLabel}
          />
        </div>
      </header>

      {/* Mobile Top Bar (Display Name & Role left; Search, Notifications, Profile Avatar right) */}
      <header
        className={`${
          isMemberProfileRoute ? "hidden" : "block md:hidden"
        } sticky top-0 z-30 shrink-0 bg-card/95 backdrop-blur-md border-b border-border/80 pt-[env(safe-area-inset-top)] transition-colors`}
      >
        <div className="h-16 px-4 flex items-center justify-between gap-3">
          {/* Left: Personalized User Identity & Role */}
          <div className="flex-1 min-w-0">
            <div
              className="font-bold tracking-tight text-foreground leading-tight truncate"
              style={{ fontSize: "17px", letterSpacing: "-0.02em" }}
            >
              {displayName}
            </div>
            <div
              className="text-muted-foreground font-medium leading-tight truncate mt-0.5"
              style={{ fontSize: "12px" }}
            >
              {roleLabel}
            </div>
          </div>

          {/* Right: 22px Search -> Bell -> Profile Avatar */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search navigation"
              className="w-11 h-11 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <Search className="w-[22px] h-[22px]" strokeWidth={1.85} />
            </button>

            <NotificationButton
              gymId={gymId}
              role={role}
              currentBranchId={activeBranchId}
            />

            <ProfileAccountMenu
              gymId={gymId}
              gymName={gymName}
              role={role}
              userEmail={userEmail}
              userName={userName}
              planLabel={planLabel}
              branches={branches}
              compact
            />
          </div>
        </div>
      </header>
    </>
  );
}
