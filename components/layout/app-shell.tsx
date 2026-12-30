"use client";

import { setPreferenceCookie } from "@/lib/preference-cookie";
import { useState, useEffect, useRef, useSyncExternalStore, useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { StaffRole } from "@/lib/auth/roles";
import { hasCapability } from "@/lib/auth/capabilities";
import { getAppNavItems } from "@/lib/navigation/app-nav";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { MobileBottomNav } from "./mobile-bottom-nav";
import { MobileMoreMenu } from "./mobile-more-menu";
import { ShellActionsProvider, HelpTopic } from "./shell-context";
import { HelpSupportModal } from "./help-support-modal";
import {
  ShellSearchModal,
  ShellBranch,
  MyProfileModal,
} from "./shell-controls";
import type { WorkspaceTrialStatus } from "./workspace-plan-card";

const SIDEBAR_STORAGE_KEY = "gymapra_sidebar_collapsed";
const SIDEBAR_EVENT = "gymapra-sidebar-change";

function subscribeSidebarState(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(SIDEBAR_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(SIDEBAR_EVENT, handler);
  };
}

function getSidebarCollapsedSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

interface AppShellProps {
  gymId: string;
  gymName: string;
  role: StaffRole;
  branches: ShellBranch[];
  initialBranchId?: string | null;
  userId?: string;
  userEmail: string;
  userName: string;
  userAvatarPath?: string | null;
  userAvatarUrl?: string | null;
  planLabel?: string;
  trialStatus?: WorkspaceTrialStatus;
  children: React.ReactNode;
}

export function AppShell({
  gymId,
  gymName,
  role,
  branches,
  initialBranchId = null,
  userId,
  userEmail,
  userName,
  userAvatarPath = null,
  userAvatarUrl = null,
  planLabel = "Pilot Pro",
  trialStatus,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentBranchId = searchParams.get("branchId") ?? initialBranchId ?? null;

  const sidebarCollapsed = useSyncExternalStore(
    subscribeSidebarState,
    getSidebarCollapsedSnapshot,
    () => false
  );

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTopic, setHelpTopic] = useState<HelpTopic>("plans");
  const [profileOpen, setProfileOpen] = useState(false);

  const moreOpenRef = useRef(moreMenuOpen);
  const searchOpenRef = useRef(searchOpen);
  const helpOpenRef = useRef(helpOpen);
  const profileOpenRef = useRef(profileOpen);

  useEffect(() => {
    moreOpenRef.current = moreMenuOpen;
  }, [moreMenuOpen]);

  useEffect(() => {
    searchOpenRef.current = searchOpen;
  }, [searchOpen]);

  useEffect(() => {
    helpOpenRef.current = helpOpen;
  }, [helpOpen]);

  useEffect(() => {
    profileOpenRef.current = profileOpen;
  }, [profileOpen]);

  const toggleSidebar = useCallback(() => {
    try {
      const next = !getSidebarCollapsedSnapshot();
      localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      window.dispatchEvent(new Event(SIDEBAR_EVENT));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const openHelpSupport = useCallback((topic?: HelpTopic) => {
    if (topic) setHelpTopic(topic);
    setHelpOpen(true);
  }, []);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
  }, []);

  useEffect(() => {
    if (gymId && typeof document !== "undefined") {
      setPreferenceCookie("gymapra_last_gym_id", gymId, 31536000);
    }
  }, [gymId]);

  // Global Cmd+K / Ctrl+K shortcut for quick navigation search
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Push lightweight overlay history entry when opening Full-Screen More menu on mobile so Back closes it cleanly
  function handleOpenMoreMenu() {
    setMoreMenuOpen(true);
    if (typeof window !== "undefined") {
      window.history.pushState({ gymapraOverlayGuard: true }, "");
    }
  }

  // Dashboard-First Mobile & PWA Back Navigation (no double-back timer or exit toast)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const isStandalonePWA =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    const isMobileViewport = window.matchMedia("(max-width: 767px)").matches;

    if (!isStandalonePWA && !isMobileViewport) return;

    const dashboardPath = `/app/${gymId}/dashboard`;
    const primaryPaths = new Set(
      getAppNavItems(gymId)
        .map((item) => item.href)
        .filter((href): href is string => Boolean(href))
    );

    function handlePopState() {
      // 1. Close Full-Screen More Menu / Search / Help overlays if open
      if (moreOpenRef.current) {
        setMoreMenuOpen(false);
        return;
      }
      if (searchOpenRef.current) {
        setSearchOpen(false);
        window.history.pushState({ gymapraOverlayGuard: true }, "");
        return;
      }
      if (helpOpenRef.current) {
        setHelpOpen(false);
        window.history.pushState({ gymapraOverlayGuard: true }, "");
        return;
      }
      if (profileOpenRef.current) {
        setProfileOpen(false);
        window.history.pushState({ gymapraOverlayGuard: true }, "");
        return;
      }

      // 2. Close active modal/dialog if open
      const openDialog = document.querySelector('[role="dialog"][aria-modal="true"]');
      if (openDialog) {
        const closeBtn = openDialog.querySelector<HTMLButtonElement>(
          'button[aria-label*="Close" i], button[aria-label*="Dismiss" i]'
        );
        if (closeBtn) {
          closeBtn.click();
        } else {
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        }
        window.history.pushState({ gymapraOverlayGuard: true }, "");
        return;
      }

      // 3. Preserve unsaved form protection
      const unsavedForm = document.querySelector(
        'form[data-dirty="true"], [data-unsaved="true"]'
      );
      if (unsavedForm) {
        return;
      }

      if (!isStandalonePWA) return;

      // 4. Dashboard-first back navigation in installed PWA
      if (pathname !== dashboardPath && primaryPaths.has(pathname)) {
        router.replace(dashboardPath);
      }
    }

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [gymId, pathname, router]);

  return (
    <ShellActionsProvider value={{ openHelpSupport, openSearch }}>
      <div className="relative isolate min-h-dvh bg-background text-foreground">
        {/* Main App Container (isolated root; no z-index trap on <main> so modals/drawers never clip beneath topbar) */}
        <div className="relative z-0 flex h-dvh w-full overflow-hidden bg-background">
          {/* Desktop Collapsible Flat Sidebar */}
          <div className="hidden md:flex shrink-0 relative z-20">
            <Sidebar
              gymId={gymId}
              gymName={gymName}
              role={role}
              userEmail={userEmail}
              userName={userName}
              planLabel={planLabel}
              trialStatus={trialStatus}
              collapsed={sidebarCollapsed}
              onToggleCollapse={toggleSidebar}
              onOpenHelpSupport={() => openHelpSupport("plans")}
              onOpenMyProfile={() => setProfileOpen(true)}
            />
          </div>

          {/* Main Content Viewport */}
          <div className="relative flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden bg-canvas">
            <Topbar
              gymId={gymId}
              gymName={gymName}
              role={role}
              branches={branches}
              currentBranchId={currentBranchId}
              userEmail={userEmail}
              userName={userName}
              planLabel={planLabel}
              sidebarCollapsed={sidebarCollapsed}
              onToggleSidebar={toggleSidebar}
              onOpenSearch={openSearch}
            />

            <main className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain p-3.5 sm:p-5 md:p-6 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-6 bg-canvas">
              {children}
            </main>
          </div>
        </div>

        {/* Mobile Bottom Navigation */}
        <MobileBottomNav
          gymId={gymId}
          role={role}
          moreOpen={moreMenuOpen}
          onOpenMore={handleOpenMoreMenu}
        />

        {/* Mobile Full-Screen More Navigation */}
        <MobileMoreMenu
          open={moreMenuOpen}
          onClose={() => setMoreMenuOpen(false)}
          gymId={gymId}
          role={role}
          userName={userName}
          userEmail={userEmail}
          planLabel={planLabel}
          trialStatus={trialStatus}
          onOpenHelpSupport={() => openHelpSupport("plans")}
          onOpenMyProfile={() => setProfileOpen(true)}
        />

        {/* Shared My Profile & Preferences Modal */}
        <MyProfileModal
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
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
        />

        {/* Shared Quick Search Modal */}
        <ShellSearchModal
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          gymId={gymId}
          role={role}
          currentBranchId={currentBranchId}
          onOpenHelpSupport={() => openHelpSupport("plans")}
        />

        {/* Shared Help & Support Modal */}
        <HelpSupportModal
          open={helpOpen}
          onClose={() => setHelpOpen(false)}
          gymId={gymId}
          initialTopic={helpTopic}
          canManageMembers={hasCapability(role, "members:manage")}
        />
      </div>
    </ShellActionsProvider>
  );
}
