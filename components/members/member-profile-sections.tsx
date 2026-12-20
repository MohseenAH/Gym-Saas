"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  CreditCard,
  Crown,
  Edit2,
  Loader2,
  MoreHorizontal,
  Phone,
  User,
  Wallet,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import type { ProfileBadgeInfo } from "@/components/members/member-profile-overview-cards";

export type MemberProfileTab =
  | "overview"
  | "membership"
  | "payments"
  | "attendance";

interface MemberHeroProps {
  gymId: string;
  member: {
    id: string;
    fullName: string;
    phone: string;
    email?: string | null;
    avatarUrl?: string | null;
    status: "active" | "inactive" | "suspended";
    branchName: string;
    createdAt: string;
  };
  initials: string;
  isMultiBranch: boolean;
  hasPhone: boolean;
  telUrl: string;
  waDirectUrl: string;
  hasActiveOrLatestPlan: boolean;
  membershipBadge: ProfileBadgeInfo;
  permissions: {
    canManageMembers: boolean;
    canRecordPayments: boolean;
    canRecordAttendance: boolean;
  };
  activeTab: MemberProfileTab;
  setActiveTab: (tab: MemberProfileTab) => void;
  counts: {
    memberships: number;
    attendance: number;
    payments: number;
  };
  checkInLoading: boolean;
  actionFeedback: {
    type: "success" | "error";
    message: string;
    canOverride?: boolean;
  } | null;
  onDismissFeedback: () => void;
  onMarkAttendance: (isOverride?: boolean) => void;
  onOpenEdit: () => void;
  onOpenPayment: () => void;
  onOpenRenew: () => void;
  onCopyDetails: () => void;
  copiedDetails: boolean;
}

const PROFILE_TABS: {
  id: "overview" | "payments" | "attendance";
  label: string;
  icon: typeof User;
}[] = [
  { id: "overview", label: "Overview", icon: User },
  { id: "payments", label: "Payments", icon: Wallet },
  { id: "attendance", label: "Attendance", icon: Calendar },
];

export function MemberProfileHeroAndTabs({
  gymId,
  member,
  initials,
  isMultiBranch,
  hasPhone,
  telUrl,
  waDirectUrl,
  hasActiveOrLatestPlan,
  membershipBadge,
  permissions,
  activeTab,
  setActiveTab,
  counts,
  checkInLoading,
  actionFeedback,
  onDismissFeedback,
  onMarkAttendance,
  onOpenEdit,
  onOpenPayment,
  onOpenRenew,
  onCopyDetails,
  copiedDetails,
}: MemberHeroProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const isAccessRestricted =
    member.status === "inactive" || member.status === "suspended";

  const renderMoreMenu = (closeMenu: () => void) => (
    <div className="w-52 bg-popover text-popover-foreground border border-border rounded-[var(--radius)] shadow-[var(--shadow-popover)] p-1.5 text-xs font-semibold">
      {permissions.canRecordAttendance && (
        <button
          type="button"
          disabled={checkInLoading}
          onClick={() => {
            closeMenu();
            onMarkAttendance(false);
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-hover text-left transition-colors cursor-pointer disabled:opacity-50"
        >
          <CheckSquare className="w-3.5 h-3.5 text-primary shrink-0" />
          <span>Mark check-in</span>
        </button>
      )}
      {permissions.canRecordPayments && (
        <button
          type="button"
          onClick={() => {
            closeMenu();
            onOpenPayment();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-hover text-left transition-colors cursor-pointer"
        >
          <CreditCard className="w-3.5 h-3.5 text-success-foreground shrink-0" />
          <span>Record payment</span>
        </button>
      )}
      {permissions.canManageMembers && (
        <button
          type="button"
          onClick={() => {
            closeMenu();
            onOpenRenew();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-hover text-left transition-colors cursor-pointer"
        >
          <Crown className="w-3.5 h-3.5 text-warning-foreground shrink-0" />
          <span>
            {hasActiveOrLatestPlan ? "Renew membership" : "Assign membership"}
          </span>
        </button>
      )}
      <div className="my-1 border-t border-divider" />
      <button
        type="button"
        onClick={() => {
          onCopyDetails();
          closeMenu();
        }}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-hover text-left transition-colors cursor-pointer"
      >
        {copiedDetails ? (
          <Check className="w-3.5 h-3.5 text-success-foreground shrink-0" />
        ) : (
          <Copy className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
        )}
        <span>{copiedDetails ? "Copied details" : "Copy member details"}</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-3 md:space-y-3.5">
      {/* Back to Members + Secondary Actions */}
      <div className="flex items-center justify-between gap-2">
        <Link
          href={`/app/${gymId}/members`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-foreground hover:underline py-1 min-h-[36px]"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span>Members</span>
        </Link>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="More member actions"
            aria-expanded={menuOpen}
            className="h-9 px-2.5 rounded-lg border border-border bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <MoreHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">Actions</span>
          </button>
          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-20"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute right-0 top-10 z-30">
                {renderMoreMenu(() => setMenuOpen(false))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Compact Solid Identity Card */}
      <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)]">
        <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {member.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={member.avatarUrl}
                alt={member.fullName}
                className="w-12 h-12 sm:w-16 sm:h-16 rounded-full object-cover border border-border shrink-0"
              />
            ) : (
              <div
                aria-hidden="true"
                className="w-12 h-12 sm:w-16 sm:h-16 rounded-full bg-accent text-accent-foreground border border-border font-bold text-lg sm:text-2xl flex items-center justify-center shrink-0"
              >
                {initials}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-foreground leading-snug break-words">
                {member.fullName}
              </h1>
              <p className="text-xs sm:text-[13px] text-muted-foreground mt-0.5 tabular-nums truncate">
                {member.phone}
              </p>

              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border ${membershipBadge.className}`}
                >
                  {membershipBadge.label}
                </span>

                {isAccessRestricted && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-semibold bg-destructive-bg text-destructive-foreground border border-destructive-border">
                    {member.status === "suspended"
                      ? "Access restricted"
                      : "Account inactive"}
                  </span>
                )}

                {isMultiBranch && member.branchName && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-semibold bg-muted text-muted-foreground border border-border">
                    {member.branchName}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Primary Actions: Call, WhatsApp, Edit Profile */}
          <div
            className={`grid gap-1.5 sm:gap-2 w-full md:w-auto md:flex md:items-center md:shrink-0 ${
              permissions.canManageMembers
                ? "grid-cols-[1fr_1fr_1.15fr]"
                : "grid-cols-2"
            }`}
          >
            <a
              href={telUrl}
              aria-disabled={!hasPhone}
              onClick={(e) => {
                if (!hasPhone) e.preventDefault();
              }}
              className={`min-h-[44px] md:min-h-[40px] px-2.5 sm:px-3 rounded-lg border border-border-strong bg-card text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                hasPhone
                  ? "hover:bg-hover"
                  : "opacity-45 pointer-events-none"
              }`}
            >
              <Phone className="w-3.5 h-3.5 shrink-0" />
              <span>Call</span>
            </a>

            <a
              href={waDirectUrl}
              target={hasPhone ? "_blank" : undefined}
              rel="noopener noreferrer"
              aria-disabled={!hasPhone}
              onClick={(e) => {
                if (!hasPhone) e.preventDefault();
              }}
              className={`min-h-[44px] md:min-h-[40px] px-2.5 sm:px-3 rounded-lg border border-border-strong bg-card text-success-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                hasPhone
                  ? "hover:bg-hover"
                  : "opacity-45 pointer-events-none"
              }`}
            >
              <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
              <span>WhatsApp</span>
            </a>

            {permissions.canManageMembers && (
              <button
                type="button"
                onClick={onOpenEdit}
                className="min-h-[44px] md:min-h-[40px] px-2.5 sm:px-3 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <Edit2 className="w-3.5 h-3.5 shrink-0" />
                <span>Edit profile</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Action Feedback Banner */}
      {actionFeedback && (
        <div
          role={actionFeedback.type === "error" ? "alert" : "status"}
          className={`flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-[var(--radius)] border text-xs font-semibold ${
            actionFeedback.type === "success"
              ? "bg-success-bg border-success-border text-success-foreground"
              : "bg-destructive-bg border-destructive-border text-destructive-foreground"
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            {actionFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span className="break-words">{actionFeedback.message}</span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {actionFeedback.canOverride && permissions.canRecordAttendance && (
              <button
                type="button"
                disabled={checkInLoading}
                onClick={() => onMarkAttendance(true)}
                className="px-2.5 py-1 bg-destructive text-white rounded-lg text-[11px] font-semibold hover:opacity-90 transition-opacity cursor-pointer inline-flex items-center gap-1"
              >
                {checkInLoading && (
                  <Loader2 className="w-3 h-3 animate-spin motion-reduce:animate-none" />
                )}
                Override check-in
              </button>
            )}
            <button
              type="button"
              onClick={onDismissFeedback}
              className="underline opacity-80 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 3-Tab Underline Bar: Overview | Payments | Attendance */}
      <nav
        role="tablist"
        aria-label="Member details"
        className="flex items-center gap-1 border-b border-border overflow-x-auto"
      >
        {PROFILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isSelected =
            activeTab === tab.id ||
            (activeTab === "membership" && tab.id === "overview");
          const count =
            tab.id === "payments"
              ? counts.payments
              : tab.id === "attendance"
              ? counts.attendance
              : null;

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] flex-1 md:flex-none px-2.5 sm:px-4 py-2 border-b-2 text-xs sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                isSelected
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{tab.label}</span>
              {count !== null && count > 0 && (
                <span className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Sub-view return strip when inspecting full subscription history */}
      {activeTab === "membership" && (
        <div className="flex items-center justify-between gap-2 px-0.5">
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-foreground hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Overview</span>
          </button>
          <span className="text-xs font-medium text-muted-foreground">
            {counts.memberships} contract{counts.memberships === 1 ? "" : "s"}
          </span>
        </div>
      )}
    </div>
  );
}
