"use client";

import Image from "next/image";
import Link from "next/link";
import { StaffRole } from "@/lib/auth/roles";
import { hasCapability } from "@/lib/auth/capabilities";
import { getInitials } from "./shell-controls";
import { ArrowUpRight, ChevronRight } from "lucide-react";

interface WorkspacePlanCardProps {
  gymId: string;
  role: StaffRole;
  planLabel: string;
  currentBranchId?: string | null;
  surface?: "sidebar" | "card";
  onNavigate?: () => void;
}

/**
 * Reusable athletic workspace subscription card with blended local gym equipment imagery.
 * Adapts gradient blending to dark sidebar or card surface tokens across all 4 themes.
 */
export function WorkspacePlanCard({
  gymId,
  role,
  planLabel,
  currentBranchId,
  surface = "sidebar",
  onNavigate,
}: WorkspacePlanCardProps) {
  const canManageSettings = hasCapability(role, "settings:manage");
  const isUpgradeEligible = /pilot|starter|trial/i.test(planLabel);
  const ctaLabel = isUpgradeEligible ? "Upgrade Plan" : "Manage Plan";

  const billingParams = new URLSearchParams({ section: "billing" });
  if (currentBranchId && currentBranchId !== "all") {
    billingParams.set("branchId", currentBranchId);
  }
  const billingHref = `/app/${gymId}/settings?${billingParams.toString()}`;

  const isSidebar = surface === "sidebar";

  return (
    <div
      className={`relative overflow-hidden rounded-xl shrink-0 ${
        isSidebar
          ? "border border-white/[0.1] shadow-2xs"
          : "border border-border bg-card shadow-2xs"
      }`}
      style={
        isSidebar
          ? {
              backgroundColor: "var(--sidebar)",
              color: "var(--sidebar-foreground)",
            }
          : undefined
      }
    >
      {/* Optimized Local Gym Equipment Photo + Theme-Adaptive Gradient Blend */}
      <div className="pointer-events-none absolute inset-0 select-none" aria-hidden="true">
        <Image
          src="/images/auth-gym-dumbbells.jpg"
          alt=""
          fill
          sizes="260px"
          className={`object-cover object-right ${
            isSidebar ? "opacity-40" : "opacity-25 dark:opacity-35"
          }`}
        />
        {isSidebar ? (
          <>
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(120deg, var(--sidebar) 24%, rgba(9, 9, 11, 0.72) 64%, rgba(9, 9, 11, 0.28) 100%)",
              }}
            />
            <div
              className="absolute inset-x-0 bottom-0 h-14"
              style={{
                background:
                  "linear-gradient(to top, var(--sidebar) 12%, transparent 100%)",
              }}
            />
          </>
        ) : (
          <>
            <div className="absolute inset-0 bg-gradient-to-r from-card via-card/90 to-card/35" />
            <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-card via-card/70 to-transparent" />
          </>
        )}
      </div>

      {/* Card Content */}
      <div className="relative z-10 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md font-semibold tracking-tight ${
              isSidebar
                ? "bg-white/[0.1] border border-white/[0.1]"
                : "bg-muted/90 border border-border text-foreground"
            }`}
            style={{
              color: isSidebar ? "var(--sidebar-foreground)" : undefined,
              fontSize: "11px",
              lineHeight: "1.2",
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
            <span>{planLabel}</span>
          </span>

          <span
            className={`font-medium uppercase tracking-wider ${
              isSidebar ? "opacity-70" : "text-muted-foreground"
            }`}
            style={{
              color: isSidebar ? "var(--sidebar-muted)" : undefined,
              fontSize: "10px",
              lineHeight: "1",
            }}
          >
            Workspace
          </span>
        </div>

        <p
          className={`leading-relaxed font-medium ${
            isSidebar ? "" : "text-muted-foreground"
          }`}
          style={{
            color: isSidebar ? "var(--sidebar-muted)" : undefined,
            fontSize: "12px",
            lineHeight: "1.45",
          }}
        >
          Manage. Grow. Automate. Your gym, simplified.
        </p>

        {canManageSettings && (
          <Link
            href={billingHref}
            prefetch={true}
            onClick={onNavigate}
            className={`inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg font-medium transition-colors focus:outline-hidden focus-visible:ring-2 ${
              isSidebar
                ? "bg-white/[0.12] hover:bg-white/[0.2] border border-white/[0.14] focus-visible:ring-white/35"
                : "bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-primary/40"
            }`}
            style={{
              color: isSidebar ? "var(--sidebar-foreground)" : undefined,
              fontSize: "12px",
              lineHeight: "1",
            }}
          >
            <span>{ctaLabel}</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.9} />
          </Link>
        )}
      </div>
    </div>
  );
}

interface WorkspaceProfileCardProps {
  userName?: string;
  userEmail: string;
  onClick: () => void;
  surface?: "sidebar" | "card";
  collapsed?: boolean;
}

/**
 * Reusable profile trigger card displaying authenticated user's name, initials avatar,
 * and "Account & Preferences" across Desktop Sidebar and Mobile More Menu.
 */
export function WorkspaceProfileCard({
  userName,
  userEmail,
  onClick,
  surface = "sidebar",
  collapsed = false,
}: WorkspaceProfileCardProps) {
  const initials = getInitials(userName, userEmail);
  const displayName =
    userName?.trim() || userEmail.split("@")[0] || "Gym Staff";

  if (collapsed && surface === "sidebar") {
    return (
      <button
        type="button"
        onClick={onClick}
        title={`${displayName} — Account & Preferences`}
        aria-label={`${displayName} — Account & Preferences`}
        className="w-10 h-10 mx-auto flex items-center justify-center rounded-xl hover:bg-white/10 transition-colors duration-150 cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/35"
        style={{ color: "var(--sidebar-foreground)" }}
      >
        <span className="w-8 h-8 rounded-full bg-white/15 border border-white/15 font-semibold text-xs flex items-center justify-center shrink-0">
          {initials}
        </span>
      </button>
    );
  }

  const isSidebar = surface === "sidebar";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${displayName} — Account & Preferences`}
      className={`w-full flex items-center justify-between gap-2.5 text-left transition-colors duration-150 cursor-pointer focus:outline-hidden focus-visible:ring-2 ${
        isSidebar
          ? "min-h-[52px] px-2.5 py-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] focus-visible:ring-white/35"
          : "min-h-[58px] px-3.5 py-3 rounded-xl bg-muted/60 hover:bg-muted border border-border focus-visible:ring-primary/35"
      }`}
      style={isSidebar ? { color: "var(--sidebar-foreground)" } : undefined}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <span
          className={`w-8 h-8 rounded-full font-semibold text-xs flex items-center justify-center shrink-0 ${
            isSidebar
              ? "bg-white/15 border border-white/15"
              : "bg-foreground text-background dark:bg-primary/15 dark:text-primary dark:border dark:border-primary/30"
          }`}
        >
          {initials}
        </span>
        <span className="min-w-0">
          <span
            className={`block font-medium leading-tight truncate ${
              isSidebar ? "" : "text-foreground font-semibold"
            }`}
            style={{ fontSize: "13.5px", letterSpacing: "-0.01em" }}
          >
            {displayName}
          </span>
          <span
            className={`block leading-tight truncate mt-0.5 ${
              isSidebar ? "opacity-80" : "text-muted-foreground"
            }`}
            style={{
              color: isSidebar ? "var(--sidebar-muted)" : undefined,
              fontSize: "11.5px",
            }}
          >
            Account &amp; Preferences
          </span>
        </span>
      </span>

      <ChevronRight
        className={`w-4 h-4 shrink-0 ${
          isSidebar ? "opacity-70" : "text-muted-foreground"
        }`}
        strokeWidth={1.75}
        style={isSidebar ? { color: "var(--sidebar-muted)" } : undefined}
      />
    </button>
  );
}
