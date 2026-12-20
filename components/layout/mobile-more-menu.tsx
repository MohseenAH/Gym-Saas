"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { StaffRole } from "@/lib/auth/roles";
import {
  buildBranchHref,
  getPermittedNavItems,
  isNavItemActive,
} from "@/lib/navigation/app-nav";
import {
  WorkspacePlanCard,
  WorkspaceProfileCard,
  type WorkspaceTrialStatus,
} from "./workspace-plan-card";
import { GymApraLogo } from "@/components/ui/gymapra-logo";
import { X, ChevronRight } from "lucide-react";

interface MobileMoreMenuProps {
  open: boolean;
  onClose: () => void;
  gymId: string;
  role: StaffRole;
  userName?: string;
  userEmail: string;
  planLabel?: string;
  trialStatus?: WorkspaceTrialStatus;
  onOpenHelpSupport: () => void;
  onOpenMyProfile: () => void;
}

/**
 * Full-screen mobile navigation view opened by the "More" tab in MobileBottomNav.
 * Independently scrollable flat list with 48px rows, Help & Support, Workspace Plan Card, and User Profile Card.
 */
export function MobileMoreMenu({
  open,
  onClose,
  gymId,
  role,
  userName,
  userEmail,
  planLabel = "Pilot Pro",
  trialStatus,
  onOpenHelpSupport,
  onOpenMyProfile,
}: MobileMoreMenuProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  // Lock background scroll while full-screen More menu is open
  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [open]);

  if (!open) return null;

  const currentBranchId = searchParams.get("branchId");
  const permittedItems = getPermittedNavItems(gymId, role);

  // All permitted page routes in flat list above divider; Help & Support below divider
  const mainDestinations = permittedItems.filter(
    (item) => item.id !== "help-support"
  );
  const helpItem = permittedItems.find((item) => item.id === "help-support");

  const dashboardPath = `/app/${gymId}/dashboard`;
  const isDashboardCurrent = pathname === dashboardPath;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full navigation menu"
      className="fixed inset-0 z-50 md:hidden bg-modal text-card-foreground flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] animate-in fade-in duration-150"
    >
      {/* Fixed Header: Brand Logo + Close Button */}
      <div className="h-16 px-4 border-b border-border flex items-center justify-between gap-3 shrink-0 bg-topbar">
        <Link
          href={buildBranchHref(dashboardPath, currentBranchId)}
          onClick={onClose}
          className="flex items-center gap-2.5 min-h-[44px] py-1"
        >
          <GymApraLogo variant="symbol" size="sm" />
          <span className="text-[16px] font-black tracking-tight text-foreground leading-none">
            GymApra
          </span>
        </Link>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="w-11 h-11 rounded-xl hover:bg-muted text-foreground flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Independently Scrollable Flat Navigation List (~48px rows) */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3">
        <nav aria-label="All workspace pages" className="space-y-1">
          {mainDestinations.map((item) => {
            const Icon = item.icon;
            const active = isNavItemActive(pathname, item.href);
            const targetHref = item.href
              ? buildBranchHref(item.href, currentBranchId)
              : "#";
            const shouldReplace = !isDashboardCurrent && pathname !== item.href;

            return (
              <Link
                key={item.id}
                href={targetHref}
                replace={shouldReplace}
                prefetch={true}
                onTouchStart={() => router.prefetch(targetHref)}
                onClick={onClose}
                aria-current={active ? "page" : undefined}
                className={`min-h-[48px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl transition-colors ${
                  active
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-foreground hover:bg-muted font-medium"
                }`}
                style={{ fontSize: "15px", lineHeight: "1.35" }}
              >
                <span className="flex items-center gap-3.5 min-w-0">
                  <Icon
                    className={`w-[19px] h-[19px] shrink-0 ${
                      active ? "text-primary" : "text-muted-foreground"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                <ChevronRight
                  className={`w-4 h-4 shrink-0 ${
                    active ? "text-primary" : "text-muted-foreground"
                  }`}
                />
              </Link>
            );
          })}
        </nav>

        <div className="my-3.5 border-t border-border" />

        {/* Bottom Area: Help & Support + Workspace Plan Card + User Profile Card */}
        <div className="space-y-3 pb-6">
          {helpItem && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenHelpSupport();
              }}
              className="w-full min-h-[48px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl font-medium text-foreground hover:bg-muted transition-colors cursor-pointer text-left"
              style={{ fontSize: "15px", lineHeight: "1.35" }}
            >
              <span className="flex items-center gap-3.5 min-w-0">
                <helpItem.icon className="w-[19px] h-[19px] text-muted-foreground shrink-0" />
                <span className="truncate">{helpItem.label}</span>
              </span>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>
          )}

          <WorkspacePlanCard
            gymId={gymId}
            role={role}
            planLabel={planLabel}
            trialStatus={trialStatus}
            currentBranchId={currentBranchId}
            surface="card"
            onNavigate={onClose}
          />

          <WorkspaceProfileCard
            userName={userName}
            userEmail={userEmail}
            surface="card"
            onClick={() => {
              onClose();
              onOpenMyProfile();
            }}
          />
        </div>
      </div>
    </div>
  );
}
