"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { StaffRole } from "@/lib/auth/roles";
import {
  buildBranchHref,
  getPageTitleFromPathname,
} from "@/lib/navigation/app-nav";
import { GymApraLogo } from "@/components/ui/gymapra-logo";
import {
  BranchSelectorControl,
  NotificationButton,
  ProfileAccountMenu,
  ShellBranch,
} from "./shell-controls";
import { Menu, Search } from "lucide-react";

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
  const pageTitle = getPageTitleFromPathname(pathname);
  const dashboardHref = buildBranchHref(`/app/${gymId}/dashboard`, activeBranchId);
  const isMemberProfileRoute = /^\/app\/[^/]+\/members\/[^/]+$/.test(pathname);

  return (
    <>
      {/* Desktop Top Bar */}
      <header className="hidden md:flex h-16 px-5 lg:px-6 bg-card/95 backdrop-blur-xs border-b border-border/80 items-center justify-between gap-4 shrink-0 sticky top-0 z-30 transition-colors">
        {/* Left: Sidebar Toggle & Current Page Title */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!sidebarCollapsed}
            className="w-8 h-8 rounded-lg border border-border/80 text-muted-foreground hover:text-foreground hover:bg-muted/80 flex items-center justify-center transition-colors cursor-pointer shrink-0 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <Menu className="w-[17px] h-[17px]" strokeWidth={1.75} />
          </button>

          <h1
            className="font-semibold text-foreground truncate"
            style={{
              fontSize: "15.5px",
              lineHeight: "1.25",
              letterSpacing: "-0.02em",
            }}
          >
            {pageTitle}
          </h1>
        </div>

        {/* Right: Branch Selector -> Search -> Notification -> Profile Avatar */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <BranchSelectorControl
            gymId={gymId}
            branches={branches}
            role={role}
            currentBranchId={currentBranchId}
          />

          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search navigation"
            title="Search (Ctrl+K)"
            className="w-8 h-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/80 flex items-center justify-center transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <Search className="w-[17px] h-[17px]" strokeWidth={1.75} />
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
          />
        </div>
      </header>

      {/* Mobile Top Bar (Logo & Plan left; Search, Notifications, Profile Avatar right) */}
      <header
        className={`${
          isMemberProfileRoute ? "hidden" : "block md:hidden"
        } sticky top-0 z-30 shrink-0 bg-card/95 backdrop-blur-md border-b border-border pt-[env(safe-area-inset-top)] transition-colors`}
      >
        <div className="h-16 px-4 flex items-center justify-between gap-2">
          {/* Left: Clickable GymApra Brand + Subscription Indicator -> Dashboard */}
          <Link
            href={dashboardHref}
            prefetch={true}
            aria-label="GymApra Dashboard"
            className="flex items-center gap-2.5 min-h-[44px] py-1 min-w-0 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30 rounded-lg"
          >
            <GymApraLogo variant="symbol" size="sm" />
            <div className="min-w-0">
              <div
                className="font-extrabold tracking-tight text-foreground leading-none truncate"
                style={{ fontSize: "15px" }}
              >
                GymApra
              </div>
              <div
                className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded bg-muted border border-border/70 font-semibold text-muted-foreground max-w-full"
                style={{ fontSize: "10.5px", lineHeight: "1" }}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                <span className="truncate">{planLabel}</span>
              </div>
            </div>
          </Link>

          {/* Right: Search -> Bell -> Profile Avatar */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onOpenSearch}
              aria-label="Search navigation"
              className="w-10 h-10 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted flex items-center justify-center transition-colors cursor-pointer"
            >
              <Search className="w-[19px] h-[19px]" />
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
