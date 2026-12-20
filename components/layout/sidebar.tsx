"use client";

import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { StaffRole } from "@/lib/auth/roles";
import {
  getPermittedNavItems,
  isNavItemActive,
  buildBranchHref,
} from "@/lib/navigation/app-nav";
import {
  WorkspacePlanCard,
  WorkspaceProfileCard,
  type WorkspaceTrialStatus,
} from "./workspace-plan-card";
import { GymApraLogo } from "@/components/ui/gymapra-logo";
import { ChevronLeft } from "lucide-react";

interface SidebarProps {
  gymId: string;
  gymName: string;
  role: StaffRole;
  userEmail: string;
  userName?: string;
  planLabel: string;
  trialStatus?: WorkspaceTrialStatus;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenHelpSupport: () => void;
  onOpenMyProfile: () => void;
}

export function Sidebar({
  gymId,
  gymName,
  role,
  userEmail,
  userName,
  planLabel,
  trialStatus,
  collapsed,
  onToggleCollapse,
  onOpenHelpSupport,
  onOpenMyProfile,
}: SidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentBranchId = searchParams.get("branchId");

  const permittedItems = getPermittedNavItems(gymId, role);
  const mainItems = permittedItems.filter((item) => item.section === "main");
  const footerItems = permittedItems.filter((item) => item.section === "footer");
  const dashboardHref = buildBranchHref(`/app/${gymId}/dashboard`, currentBranchId);

  return (
    <aside
      style={{
        backgroundColor: "var(--sidebar)",
        color: "var(--sidebar-foreground)",
      }}
      aria-label="Primary sidebar navigation"
      className={`${
        collapsed ? "w-[64px]" : "w-[252px]"
      } transition-[width] duration-200 ease-in-out border-r border-border flex flex-col shrink-0 h-full select-none`}
    >
      {/* Top Brand Header + Subscription Badge + Collapse Control */}
      <div
        className={`h-16 border-b border-[var(--sidebar-border)] flex items-center justify-between gap-2 shrink-0 ${
          collapsed ? "justify-center px-2" : "px-4"
        }`}
      >
        <Link
          href={dashboardHref}
          prefetch={true}
          title={collapsed ? `${gymName} — Dashboard` : gymName}
          className={`flex items-center min-w-0 rounded-lg focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/35 ${
            collapsed ? "justify-center p-1" : "gap-2.5 flex-1 py-1"
          }`}
        >
          <div className="w-8 h-8 rounded-lg bg-[var(--sidebar-surface)] border border-[var(--sidebar-border)] flex items-center justify-center shrink-0 p-1.5">
            <GymApraLogo variant="symbol" size="xs" />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div
                className="font-semibold leading-none truncate"
                style={{
                  color: "var(--sidebar-foreground)",
                  fontSize: "14.5px",
                  letterSpacing: "-0.02em",
                }}
              >
                GymApra
              </div>
              <div
                className="inline-flex items-center gap-1.5 mt-1 px-1.5 py-0.5 rounded bg-[var(--sidebar-surface)] border border-[var(--sidebar-border)] font-medium truncate"
                style={{ color: "var(--sidebar-muted)", fontSize: "10.5px", lineHeight: "1.15" }}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                <span className="truncate">{planLabel}</span>
              </div>
            </div>
          )}
        </Link>

        {!collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="w-7 h-7 rounded-md border border-[var(--sidebar-border)] hover:bg-[var(--sidebar-hover)] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/35"
            style={{ color: "var(--sidebar-muted)" }}
          >
            <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Scrollable Flat Navigation (40–44px non-shrinking rows, 4px gap, thin scrollbar) */}
      <nav
        aria-label="Workspace modules"
        className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain py-2.5 ${
          collapsed
            ? "space-y-1 px-2"
            : "flex flex-col gap-1 px-3 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.14)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/[0.14] hover:[&::-webkit-scrollbar-thumb]:bg-white/[0.24]"
        }`}
      >
        {mainItems.map((item) => {
          const Icon = item.icon;
          const active = isNavItemActive(pathname, item.href);
          const targetHref = item.href
            ? buildBranchHref(item.href, currentBranchId)
            : "#";

          const baseClass = collapsed
            ? "w-10 h-10 mx-auto flex items-center justify-center rounded-xl transition-colors duration-150 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
            : "min-h-[42px] h-[42px] shrink-0 flex items-center gap-3 px-3 rounded-lg font-medium transition-colors duration-150 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/35";

          const stateStyle = active
            ? {
                backgroundColor: "var(--sidebar-accent)",
                color:
                  "var(--sidebar-active-foreground, var(--sidebar-foreground))",
                fontSize: collapsed ? undefined : "14px",
                letterSpacing: collapsed ? undefined : "-0.008em",
              }
            : {
                color: "var(--sidebar-muted)",
                fontSize: collapsed ? undefined : "14px",
                letterSpacing: collapsed ? undefined : "-0.008em",
              };

          return (
            <Link
              key={item.id}
              href={targetHref}
              prefetch={true}
              onMouseEnter={() => router.prefetch(targetHref)}
              title={collapsed ? item.label : undefined}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              className={`${baseClass} ${
                active
                  ? collapsed
                    ? "font-semibold shadow-2xs"
                    : "font-medium"
                  : collapsed
                  ? "font-medium hover:bg-white/10"
                  : "hover:bg-white/[0.06] hover:text-white"
              }`}
              style={stateStyle}
            >
              <Icon
                className="w-[18px] h-[18px] shrink-0"
                strokeWidth={active ? 2 : 1.75}
                style={{
                  color: active
                    ? "var(--sidebar-active-foreground, var(--sidebar-foreground))"
                    : "var(--sidebar-muted)",
                }}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}

        {/* Expanded mode keeps Help & Support inside the independently scrollable navigation */}
        {!collapsed && footerItems.length > 0 && (
          <>
            <div className="my-1.5 border-t border-[var(--sidebar-border)] shrink-0" />
            {footerItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={onOpenHelpSupport}
                  aria-label={item.label}
                  className="w-full min-h-[42px] h-[42px] shrink-0 flex items-center gap-3 px-3 rounded-lg font-medium text-left hover:bg-[var(--sidebar-hover)] hover:text-white transition-colors duration-150 cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/35"
                  style={{
                    color: "var(--sidebar-muted)",
                    fontSize: "14px",
                    letterSpacing: "-0.008em",
                  }}
                >
                  <Icon
                    className="w-[18px] h-[18px] shrink-0"
                    strokeWidth={1.75}
                    style={{ color: "var(--sidebar-muted)" }}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </>
        )}
      </nav>

      {/* Fixed Bottom Footer Area (expanded pins Workspace Plan Card + User Profile Card permanently; collapsed retains icon controls) */}
      <div
        className={`border-t border-[var(--sidebar-border)] shrink-0 ${
          collapsed ? "py-3 px-2 space-y-2" : "p-3 space-y-2.5"
        }`}
      >
        {!collapsed && (
          <WorkspacePlanCard
            gymId={gymId}
            role={role}
            planLabel={planLabel}
            trialStatus={trialStatus}
            currentBranchId={currentBranchId}
            surface="sidebar"
          />
        )}

        {collapsed &&
          footerItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={onOpenHelpSupport}
                title={item.label}
                aria-label={item.label}
                className="w-10 h-10 mx-auto flex items-center justify-center rounded-xl font-medium hover:bg-white/10 transition-colors duration-150 cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/40"
                style={{ color: "var(--sidebar-muted)" }}
              >
                <Icon
                  className="w-[18px] h-[18px] shrink-0"
                  strokeWidth={1.75}
                  style={{ color: "var(--sidebar-muted)" }}
                />
              </button>
            );
          })}

        <WorkspaceProfileCard
          userName={userName}
          userEmail={userEmail}
          onClick={onOpenMyProfile}
          surface="sidebar"
          collapsed={collapsed}
        />
      </div>
    </aside>
  );
}
