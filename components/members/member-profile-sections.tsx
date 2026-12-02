"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  Building,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Crown,
  Edit2,
  IndianRupee,
  Loader2,
  Mail,
  MoreHorizontal,
  MoreVertical,
  Phone,
  RefreshCw,
  User,
  AlertTriangle,
} from "lucide-react";
import { GymApraLogo } from "@/components/ui/gymapra-logo";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { formatDisplayDate, getMemberAccountStatusMeta } from "@/lib/member-form-utils";
import type { ProfileBadgeInfo } from "@/components/members/member-profile-overview-cards";

export type MemberProfileTab =
  | "overview"
  | "membership"
  | "attendance"
  | "payments"
  | "activity";

interface MemberHeroProps {
  gymId: string;
  member: {
    id: string;
    fullName: string;
    phone: string;
    email?: string | null;
    status: "active" | "inactive" | "suspended";
    branchName: string;
    createdAt: string;
  };
  initials: string;
  shortMemberId: string;
  hasPhone: boolean;
  telUrl: string;
  waDirectUrl: string;
  outstandingDues: number;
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
    activity: number;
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
  onCopyMemberId: () => void;
  copiedId: boolean;
  onCopyDetails: () => void;
  copiedDetails: boolean;
}

const FOUR_TABS: {
  id: Exclude<MemberProfileTab, "membership">;
  label: string;
  icon: typeof User;
}[] = [
  { id: "overview", label: "Overview", icon: User },
  { id: "attendance", label: "Attendance", icon: Clock },
  { id: "payments", label: "Payments", icon: CreditCard },
  { id: "activity", label: "History", icon: Calendar },
];

export function MemberProfileHeroAndTabs({
  gymId,
  member,
  initials,
  shortMemberId,
  hasPhone,
  telUrl,
  waDirectUrl,
  outstandingDues,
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
  onCopyMemberId,
  copiedId,
  onCopyDetails,
  copiedDetails,
}: MemberHeroProps) {
  const [desktopMenuOpen, setDesktopMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const accountStatusMeta = getMemberAccountStatusMeta(member.status);

  const renderMoreMenuItems = (closeMenu: () => void) => (
    <div className="w-52 bg-popover text-popover-foreground border border-border rounded-2xl shadow-xl p-1.5 text-xs font-semibold">
      {permissions.canManageMembers && (
        <button
          type="button"
          onClick={() => {
            closeMenu();
            onOpenEdit();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-muted text-left transition-colors cursor-pointer"
        >
          <Edit2 className="w-3.5 h-3.5 text-primary" />
          <span>Edit Member</span>
        </button>
      )}
      {permissions.canRecordPayments && (
        <button
          type="button"
          onClick={() => {
            closeMenu();
            onOpenPayment();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-muted text-left transition-colors cursor-pointer"
        >
          <IndianRupee className="w-3.5 h-3.5 text-emerald-600" />
          <span>Record Payment</span>
        </button>
      )}
      {permissions.canRecordAttendance && (
        <button
          type="button"
          disabled={checkInLoading}
          onClick={() => {
            closeMenu();
            onMarkAttendance(false);
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-muted text-left transition-colors cursor-pointer disabled:opacity-50"
        >
          <CheckSquare className="w-3.5 h-3.5 text-amber-600" />
          <span>Mark Attendance</span>
        </button>
      )}
      {permissions.canManageMembers && (
        <button
          type="button"
          onClick={() => {
            closeMenu();
            onOpenRenew();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-muted text-left transition-colors cursor-pointer"
        >
          <Crown className="w-3.5 h-3.5 text-orange-600" />
          <span>{hasActiveOrLatestPlan ? "Renew Membership" : "Add Membership"}</span>
        </button>
      )}
      <div className="my-1 border-t border-border/60" />
      <button
        type="button"
        onClick={() => {
          onCopyDetails();
          closeMenu();
        }}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-muted text-left transition-colors cursor-pointer"
      >
        {copiedDetails ? (
          <Check className="w-3.5 h-3.5 text-emerald-600" />
        ) : (
          <Copy className="w-3.5 h-3.5 text-muted-foreground" />
        )}
        <span>{copiedDetails ? "Copied Details" : "Copy Member Details"}</span>
      </button>
      <button
        type="button"
        onClick={() => {
          onCopyMemberId();
          closeMenu();
        }}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-muted text-left transition-colors cursor-pointer"
      >
        {copiedId ? (
          <Check className="w-3.5 h-3.5 text-emerald-600" />
        ) : (
          <Copy className="w-3.5 h-3.5 text-muted-foreground" />
        )}
        <span>{copiedId ? "Copied ID" : "Copy Member ID"}</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-3 md:space-y-4">
      {/* MOBILE: Compact Top Navigation + Identity Hero + Call/WhatsApp/Email */}
      <div className="md:hidden space-y-3">
        <div className="relative flex items-center justify-between gap-2">
          <Link
            href={`/app/${gymId}/members`}
            aria-label="Back to Members"
            className="h-9 w-9 rounded-full bg-card border border-border shadow-2xs flex items-center justify-center text-foreground hover:bg-muted transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>

          <Link
            href={`/app/${gymId}/dashboard`}
            className="inline-flex items-center gap-1.5 min-w-0"
          >
            <GymApraLogo variant="symbol" size="sm" />
            <span className="text-base font-black tracking-tight text-foreground truncate">
              GymApra
            </span>
          </Link>

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Member actions menu"
              className="h-9 w-9 rounded-full bg-card border border-border shadow-2xs flex items-center justify-center text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {mobileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setMobileMenuOpen(false)}
                />
                <div className="absolute right-0 top-11 z-30">
                  {renderMoreMenuItems(() => setMobileMenuOpen(false))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* 1. Mobile Identity Card */}
        <div className="relative overflow-hidden rounded-2xl border border-border bg-zinc-950 p-3.5 text-white shadow-sm">
          <Image
            src="/images/auth-gym-dumbbells.jpg"
            alt=""
            fill
            sizes="100vw"
            className="object-cover object-center opacity-25 pointer-events-none"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/92 via-zinc-950/82 to-zinc-900/65" />

          <div className="relative z-10 flex items-center gap-3.5">
            <div className="w-16 h-16 rounded-2xl bg-zinc-800/90 border border-white/20 text-white font-extrabold text-xl flex items-center justify-center shrink-0">
              {initials}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-extrabold tracking-tight text-white truncate">
                  {member.fullName}
                </h1>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${
                    member.status === "active"
                      ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/40"
                      : member.status === "suspended"
                      ? "bg-rose-500/20 text-rose-200 border-rose-400/40"
                      : "bg-amber-500/20 text-amber-200 border-amber-400/40"
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${accountStatusMeta.dotClass}`} />
                  {accountStatusMeta.label}
                </span>
              </div>

              <p className="text-xs font-mono text-zinc-300 truncate">{shortMemberId}</p>

              <div className="space-y-0.5 text-xs text-zinc-200">
                <p className="flex items-center gap-1.5 truncate">
                  <Phone className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span className="truncate">{member.phone}</span>
                </p>
                <p className="flex items-center gap-1.5 truncate">
                  <Building className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span className="truncate">{member.branchName}</span>
                </p>
                <p className="flex items-center gap-1.5 truncate text-zinc-300">
                  <Calendar className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span className="truncate">Joined: {formatDisplayDate(member.createdAt)}</span>
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Mobile Quick Communication Row (Above Fold) */}
        <div className="grid grid-cols-3 gap-2">
          <a
            href={telUrl}
            aria-disabled={!hasPhone}
            onClick={(e) => {
              if (!hasPhone) e.preventDefault();
            }}
            className={`h-11 rounded-xl border border-border bg-card text-foreground text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              hasPhone ? "hover:bg-muted/60" : "opacity-45 pointer-events-none"
            }`}
          >
            <Phone className="w-4 h-4 text-blue-600 [.dark_&]:text-blue-400 shrink-0" />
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
            className={`h-11 rounded-xl border border-emerald-500/35 bg-emerald-500/12 text-emerald-700 [.dark_&]:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              hasPhone ? "hover:bg-emerald-500/18" : "opacity-45 pointer-events-none"
            }`}
          >
            <WhatsAppIcon className="w-4 h-4 text-[#25D366] shrink-0" />
            <span>WhatsApp</span>
          </a>

          <a
            href={member.email ? `mailto:${member.email}` : "#"}
            aria-disabled={!member.email}
            onClick={(e) => {
              if (!member.email) e.preventDefault();
            }}
            className={`h-11 rounded-xl border border-border bg-card text-foreground text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              member.email ? "hover:bg-muted/60" : "opacity-45 pointer-events-none"
            }`}
          >
            <Mail className="w-4 h-4 text-foreground/80 shrink-0" />
            <span>Email</span>
          </a>
        </div>
      </div>

      {/* DESKTOP: Breadcrumb + Full-Width Member Identity Hero + 4-Button Communication Toolbar */}
      <div className="hidden md:block space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <Link
              href={`/app/${gymId}/members`}
              className="hover:text-foreground font-medium transition-colors"
            >
              Members
            </Link>
            <ChevronRight className="w-3.5 h-3.5" />
            <span className="font-semibold text-foreground">Member Profile</span>
          </div>
          {outstandingDues > 0 && (
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/12 text-amber-700 [.dark_&]:text-amber-300 border border-amber-500/30 font-semibold">
              Dues: ₹{outstandingDues.toLocaleString("en-IN")}
            </span>
          )}
        </div>

        {/* Full-Width Identity Hero Banner */}
        <div className="relative overflow-hidden rounded-2xl border border-border/90 bg-zinc-950 p-5 text-white shadow-sm">
          <Image
            src="/images/auth-gym-dumbbells.jpg"
            alt=""
            fill
            sizes="100vw"
            className="object-cover object-center opacity-25 pointer-events-none"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/92 via-zinc-950/78 to-zinc-900/55" />

          <div className="relative z-10 flex items-center justify-between gap-5">
            {/* Left Avatar + Member Info */}
            <div className="flex items-center gap-5 min-w-0 flex-1">
              <div className="w-24 h-24 rounded-2xl bg-zinc-800/90 border border-white/20 text-white font-extrabold text-3xl flex items-center justify-center shrink-0 shadow-md">
                {initials}
              </div>

              <div className="min-w-0 space-y-2">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-2xl font-extrabold tracking-tight text-white truncate">
                    {member.fullName}
                  </h1>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border shrink-0 ${
                      member.status === "active"
                        ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/40"
                        : member.status === "suspended"
                        ? "bg-rose-500/20 text-rose-200 border-rose-400/40"
                        : "bg-amber-500/20 text-amber-200 border-amber-400/40"
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${accountStatusMeta.dotClass}`} />
                    {accountStatusMeta.label}
                  </span>
                  {membershipBadge.isTrial && (
                    <span className="px-2.5 py-0.5 rounded-full bg-purple-500/25 text-purple-200 border border-purple-400/40 text-xs font-bold">
                      Trial
                    </span>
                  )}
                </div>

                <p className="text-xs font-medium text-zinc-300">
                  Member ID:{" "}
                  <span className="font-mono font-bold text-white">{shortMemberId}</span>
                </p>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-zinc-200">
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-zinc-400" />
                    <span>{member.phone}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-zinc-400" />
                    <span className="truncate max-w-[240px]">
                      {member.email || "No email"}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Building className="w-3.5 h-3.5 text-zinc-400" />
                    <span>{member.branchName}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Joined: {formatDisplayDate(member.createdAt)}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Right Action Stack */}
            <div className="flex items-start gap-2.5 shrink-0">
              <div className="w-48 space-y-2">
                <button
                  type="button"
                  disabled={!permissions.canManageMembers}
                  onClick={onOpenEdit}
                  className="w-full h-9 px-3 rounded-xl bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors disabled:opacity-45 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Member</span>
                </button>

                <button
                  type="button"
                  disabled={!permissions.canRecordPayments}
                  onClick={onOpenPayment}
                  className="w-full h-9 px-3 rounded-xl bg-white hover:bg-zinc-100 text-zinc-900 text-xs font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors disabled:opacity-45 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Record Payment</span>
                </button>

                <button
                  type="button"
                  disabled={!permissions.canManageMembers}
                  onClick={onOpenRenew}
                  className="w-full h-9 px-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors disabled:opacity-45 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{hasActiveOrLatestPlan ? "Renew Membership" : "Add Membership"}</span>
                </button>
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setDesktopMenuOpen((v) => !v)}
                  aria-label="More member actions"
                  className="w-8 h-8 rounded-full bg-white/90 hover:bg-white text-zinc-900 flex items-center justify-center shadow-xs transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
                {desktopMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setDesktopMenuOpen(false)}
                    />
                    <div className="absolute right-0 top-10 z-30">
                      {renderMoreMenuItems(() => setDesktopMenuOpen(false))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Quick Communication Toolbar */}
        <div className="grid grid-cols-4 gap-2.5">
          <a
            href={telUrl}
            aria-disabled={!hasPhone}
            onClick={(e) => {
              if (!hasPhone) e.preventDefault();
            }}
            className={`h-10 rounded-xl border border-border bg-card text-foreground text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors ${
              hasPhone ? "hover:bg-muted/50" : "opacity-45 pointer-events-none"
            }`}
          >
            <Phone className="w-4 h-4 text-blue-600 [.dark_&]:text-blue-400 shrink-0" />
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
            className={`h-10 rounded-xl border border-emerald-500/35 bg-emerald-500/12 text-emerald-700 [.dark_&]:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors ${
              hasPhone ? "hover:bg-emerald-500/18" : "opacity-45 pointer-events-none"
            }`}
          >
            <WhatsAppIcon className="w-4 h-4 text-[#25D366] shrink-0" />
            <span>WhatsApp</span>
          </a>

          <a
            href={member.email ? `mailto:${member.email}` : "#"}
            aria-disabled={!member.email}
            onClick={(e) => {
              if (!member.email) e.preventDefault();
            }}
            className={`h-10 rounded-xl border border-border bg-card text-foreground text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors ${
              member.email ? "hover:bg-muted/50" : "opacity-45 pointer-events-none"
            }`}
          >
            <Mail className="w-4 h-4 text-foreground/80 shrink-0" />
            <span>Email</span>
          </a>

          <button
            type="button"
            onClick={onCopyDetails}
            className="h-10 rounded-xl border border-border bg-card hover:bg-muted/50 text-foreground text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {copiedDetails ? (
              <Check className="w-4 h-4 text-emerald-600 [.dark_&]:text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-4 h-4 text-foreground/80 shrink-0" />
            )}
            <span>{copiedDetails ? "Copied Details" : "Copy Details"}</span>
          </button>
        </div>
      </div>

      {/* Action Feedback Banner (Shared Desktop + Mobile) */}
      {actionFeedback && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-xs font-semibold ${
            actionFeedback.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 [.dark_&]:text-emerald-400"
              : "bg-rose-500/10 border-rose-500/25 text-rose-700 [.dark_&]:text-rose-400"
          }`}
        >
          <span className="flex items-center gap-2">
            {actionFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            {actionFeedback.message}
          </span>
          <div className="flex items-center gap-2">
            {actionFeedback.canOverride && permissions.canRecordAttendance && (
              <button
                type="button"
                disabled={checkInLoading}
                onClick={() => onMarkAttendance(true)}
                className="px-3 py-1 bg-rose-600 text-white rounded-lg text-[11px] font-bold hover:bg-rose-700 transition-colors cursor-pointer inline-flex items-center gap-1"
              >
                {checkInLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                Override Check-in
              </button>
            )}
            <button
              type="button"
              onClick={onDismissFeedback}
              className="opacity-70 hover:opacity-100 underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 3. STRICT 4-Tab Bar (Desktop & Mobile — Overview, Attendance, Payments, History) */}
      <nav
        aria-label="Member Profile Sections"
        className="flex md:grid md:grid-cols-4 items-center justify-between gap-1 p-1 bg-card border border-border rounded-xl shadow-2xs"
      >
        {FOUR_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const badgeCount =
            tab.id === "attendance"
              ? counts.attendance
              : tab.id === "payments"
              ? counts.payments
              : tab.id === "activity"
              ? counts.activity
              : null;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className={`min-h-[38px] flex-1 md:flex-none px-1.5 md:px-2 py-1.5 rounded-lg text-[11px] md:text-xs font-bold transition-all cursor-pointer inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                isActive
                  ? "bg-zinc-900 text-white [.dark_&]:bg-primary [.dark_&]:text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
              }`}
            >
              <span>{tab.label}</span>
              {badgeCount !== null && badgeCount > 0 && (
                <span
                  className={`hidden md:inline-flex items-center justify-center px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    isActive
                      ? "bg-white/20 text-white [.dark_&]:bg-black/20"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Back to Overview Strip when viewing Membership Contracts sub-view */}
      {activeTab === "membership" && (
        <div className="flex items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-600 [.dark_&]:text-orange-400 hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Overview</span>
          </button>
          <span className="text-xs font-semibold text-muted-foreground">
            {counts.memberships} contract{counts.memberships === 1 ? "" : "s"}
          </span>
        </div>
      )}
    </div>
  );
}
