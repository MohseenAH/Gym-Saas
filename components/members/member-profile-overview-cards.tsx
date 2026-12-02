"use client";

import { useState } from "react";
import {
  Activity,
  Building,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Crown,
  Edit2,
  Info,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  User,
  Wallet,
  Zap,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { formatDate } from "@/lib/utils";
import {
  formatDisplayDate,
  formatMemberCode,
  getDaysDeltaFromTodayIST,
  getMemberAccountStatusMeta,
} from "@/lib/member-form-utils";

export interface ProfilePlanSummary {
  id: string;
  planName: string;
  planPrice: number;
  startDate: string;
  endDate: string;
  status: string;
  daysLeft?: number;
}

export interface ProfileBadgeInfo {
  label: string;
  className: string;
  isExpired?: boolean;
  isTrial?: boolean;
  isUnassigned?: boolean;
}

function computeValidityProgress(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00+05:30`).getTime();
  const end = new Date(`${endDate}T00:00:00+05:30`).getTime();
  const now = Date.now();
  if (isNaN(start) || isNaN(end) || end <= start) return 100;
  const pct = Math.round(((now - start) / (end - start)) * 100);
  return Math.max(0, Math.min(100, pct));
}

export function MembershipSummaryCard({
  latestPlanRecord,
  activeMembershipDaysLeft,
  badgeInfo,
  canManageMembers,
  onOpenMembershipHistory,
  onOpenRenewOrAssign,
}: {
  latestPlanRecord: ProfilePlanSummary | null;
  activeMembershipDaysLeft?: number;
  badgeInfo: ProfileBadgeInfo;
  canManageMembers: boolean;
  onOpenMembershipHistory: () => void;
  onOpenRenewOrAssign: () => void;
}) {
  const daysDelta = latestPlanRecord
    ? activeMembershipDaysLeft ?? getDaysDeltaFromTodayIST(latestPlanRecord.endDate)
    : null;
  const progressPct = latestPlanRecord
    ? computeValidityProgress(latestPlanRecord.startDate, latestPlanRecord.endDate)
    : 0;

  const showPrimaryAssignOrRenew =
    !latestPlanRecord ||
    Boolean(badgeInfo.isExpired) ||
    Boolean(badgeInfo.isUnassigned) ||
    (daysDelta !== null && daysDelta <= 7);

  const daysPillLabel = !latestPlanRecord
    ? "No Plan"
    : daysDelta === null
    ? badgeInfo.label
    : daysDelta < 0
    ? `Expired ${Math.abs(daysDelta)}d ago`
    : daysDelta === 0
    ? "Expires today"
    : `${daysDelta} days left`;

  const daysPillClass = !latestPlanRecord || badgeInfo.isUnassigned
    ? "bg-muted text-muted-foreground border-border"
    : badgeInfo.isExpired || (daysDelta !== null && daysDelta < 0)
    ? "bg-rose-500/12 text-rose-700 [.dark_&]:text-rose-300 border-rose-500/30"
    : daysDelta !== null && daysDelta <= 16
    ? "bg-amber-500/12 text-amber-700 [.dark_&]:text-amber-300 border-amber-500/30"
    : "bg-emerald-500/12 text-emerald-700 [.dark_&]:text-emerald-300 border-emerald-500/30";

  return (
    <section className="bg-card rounded-2xl border border-border/90 shadow-xs p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-amber-500/12 text-amber-600 [.dark_&]:text-amber-400 flex items-center justify-center shrink-0">
            <Crown className="w-4 h-4" />
          </span>
          <h2 className="text-sm font-bold text-foreground">Membership</h2>
        </div>
        <button
          type="button"
          onClick={onOpenMembershipHistory}
          aria-label="View membership history"
          className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <span>Contracts</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {latestPlanRecord ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="text-base sm:text-lg font-extrabold text-foreground truncate">
              {latestPlanRecord.planName}
            </p>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-bold border shrink-0 ${daysPillClass}`}
            >
              {daysPillLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="flex items-start gap-2 min-w-0">
              <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">Start Date</p>
                <p className="font-semibold text-foreground truncate">
                  {formatDisplayDate(latestPlanRecord.startDate)}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2 min-w-0">
              <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">Expiry Date</p>
                <p className="font-semibold text-foreground truncate">
                  {formatDisplayDate(latestPlanRecord.endDate)}
                </p>
              </div>
            </div>
          </div>

          {/* Validity Progress Bar */}
          <div className="flex items-center gap-3">
            <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  badgeInfo.isExpired
                    ? "bg-rose-500"
                    : "bg-orange-500"
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-xs font-semibold text-muted-foreground tabular-nums shrink-0">
              {progressPct}%
            </span>
          </div>

          {canManageMembers && (
            <div className="pt-0.5 flex items-center justify-end">
              {showPrimaryAssignOrRenew ? (
                <button
                  type="button"
                  onClick={onOpenRenewOrAssign}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{badgeInfo.isExpired ? "Renew Membership" : "Renew Plan"}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenMembershipHistory}
                  className="inline-flex items-center gap-1 text-xs font-bold text-orange-600 [.dark_&]:text-orange-400 hover:underline cursor-pointer"
                >
                  <span>View Membership</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-border bg-muted/25 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <p className="text-sm font-bold text-foreground">No Membership Assigned</p>
            <p className="text-xs text-muted-foreground">
              Assign a membership plan to track validity and check-ins.
            </p>
          </div>
          {canManageMembers && (
            <button
              type="button"
              onClick={onOpenRenewOrAssign}
              className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              Add Membership
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function PaymentSummaryCard({
  totalBilled,
  totalPaid,
  outstandingDues,
  canRecordPayments,
  onOpenPaymentsTab,
  onOpenRecordPayment,
}: {
  totalBilled: number;
  totalPaid: number;
  outstandingDues: number;
  canRecordPayments: boolean;
  onOpenPaymentsTab: () => void;
  onOpenRecordPayment: () => void;
}) {
  return (
    <section className="bg-card rounded-2xl border border-border/90 shadow-xs p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-amber-500/12 text-amber-600 [.dark_&]:text-amber-400 flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4" />
          </span>
          <h2 className="text-sm font-bold text-foreground">Payment Summary</h2>
        </div>
        <button
          type="button"
          onClick={onOpenPaymentsTab}
          aria-label="Open payment ledger"
          className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl p-2.5 text-center bg-violet-500/10 [.dark_&]:bg-violet-950/40 border border-violet-500/20">
          <p className="text-sm sm:text-base font-extrabold text-violet-700 [.dark_&]:text-violet-300 tabular-nums truncate">
            ₹{totalBilled.toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] font-medium text-muted-foreground mt-0.5">Total</p>
        </div>

        <div className="rounded-xl p-2.5 text-center bg-emerald-500/10 [.dark_&]:bg-emerald-950/40 border border-emerald-500/20">
          <p className="text-sm sm:text-base font-extrabold text-emerald-700 [.dark_&]:text-emerald-300 tabular-nums truncate">
            ₹{totalPaid.toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] font-medium text-muted-foreground mt-0.5">Paid</p>
        </div>

        <div
          className={`rounded-xl p-2.5 text-center border ${
            outstandingDues > 0
              ? "bg-amber-500/12 [.dark_&]:bg-amber-950/45 border-amber-500/30"
              : "bg-sky-500/10 [.dark_&]:bg-sky-950/40 border-sky-500/20"
          }`}
        >
          <p
            className={`text-sm sm:text-base font-extrabold tabular-nums truncate ${
              outstandingDues > 0
                ? "text-amber-700 [.dark_&]:text-amber-300"
                : "text-sky-700 [.dark_&]:text-sky-300"
            }`}
          >
            ₹{outstandingDues.toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] font-medium text-muted-foreground mt-0.5">Due</p>
        </div>
      </div>

      {outstandingDues === 0 ? (
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 [.dark_&]:text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Fully paid · No outstanding balance</span>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-amber-700 [.dark_&]:text-amber-300">
            ₹{outstandingDues.toLocaleString("en-IN")} pending dues
          </span>
          {canRecordPayments && (
            <button
              type="button"
              onClick={onOpenRecordPayment}
              className="font-bold text-orange-600 [.dark_&]:text-orange-400 hover:underline cursor-pointer shrink-0"
            >
              Collect Payment →
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function AttendanceSummaryCard({
  currentMonthAttendance,
  totalWorkouts,
  lastVisitDate,
  onOpenAttendanceTab,
}: {
  currentMonthAttendance: number;
  totalWorkouts: number;
  lastVisitDate?: string | null;
  onOpenAttendanceTab: () => void;
}) {
  return (
    <section className="bg-card rounded-2xl border border-border/90 shadow-xs p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-amber-500/12 text-amber-600 [.dark_&]:text-amber-400 flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4" />
          </span>
          <h2 className="text-sm font-bold text-foreground">Attendance</h2>
        </div>
        <button
          type="button"
          onClick={onOpenAttendanceTab}
          aria-label="View attendance logs"
          className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2.5 text-left">
        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">This Month</p>
          <p className="text-sm font-extrabold text-foreground mt-0.5 tabular-nums">
            {currentMonthAttendance}{" "}
            <span className="font-normal text-xs text-muted-foreground">
              {currentMonthAttendance === 1 ? "visit" : "visits"}
            </span>
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">Total Visits</p>
          <p className="text-sm font-extrabold text-foreground mt-0.5 tabular-nums">
            {totalWorkouts}{" "}
            <span className="font-normal text-xs text-muted-foreground">
              {totalWorkouts === 1 ? "visit" : "visits"}
            </span>
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-[11px] text-muted-foreground">Last Visit</p>
          <p className="text-sm font-extrabold text-foreground mt-0.5 truncate">
            {lastVisitDate ? formatDate(lastVisitDate) : "No visits yet"}
          </p>
        </div>
      </div>
    </section>
  );
}

export function MemberQuickActionsCard({
  permissions,
  hasLatestPlan,
  hasPhone,
  waDirectUrl,
  checkInLoading,
  onMarkAttendance,
  onOpenRenewOrAssign,
  onOpenRecordPayment,
  onViewMembership,
}: {
  permissions: {
    canRecordAttendance: boolean;
    canManageMembers: boolean;
    canRecordPayments: boolean;
  };
  hasLatestPlan: boolean;
  hasPhone: boolean;
  waDirectUrl: string;
  checkInLoading: boolean;
  onMarkAttendance: () => void;
  onOpenRenewOrAssign: () => void;
  onOpenRecordPayment: () => void;
  onViewMembership: () => void;
}) {
  return (
    <section className="bg-card rounded-2xl border border-border/90 shadow-xs p-4 space-y-2.5">
      <div className="flex items-center gap-2">
        <span className="w-7 h-7 rounded-lg bg-amber-500/12 text-amber-600 [.dark_&]:text-amber-400 flex items-center justify-center shrink-0">
          <Zap className="w-4 h-4" />
        </span>
        <h2 className="text-sm font-bold text-foreground">Quick Actions</h2>
      </div>

      <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
        <button
          type="button"
          disabled={!permissions.canRecordAttendance || checkInLoading}
          onClick={onMarkAttendance}
          className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-xl border border-border bg-background/70 hover:bg-muted/60 text-foreground text-[11px] font-semibold transition-colors disabled:opacity-45 cursor-pointer text-center"
        >
          {checkInLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
          ) : (
            <CheckSquare className="w-4 h-4 text-foreground/80" />
          )}
          <span className="leading-tight">Mark Attendance</span>
        </button>

        <button
          type="button"
          disabled={!permissions.canManageMembers}
          onClick={onOpenRenewOrAssign}
          className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-xl border border-orange-500/35 bg-orange-500/10 hover:bg-orange-500/16 text-orange-700 [.dark_&]:text-orange-300 text-[11px] font-bold transition-colors disabled:opacity-45 cursor-pointer text-center"
        >
          <RefreshCw className="w-4 h-4" />
          <span className="leading-tight">
            {hasLatestPlan ? "Renew Plan" : "Add Plan"}
          </span>
        </button>

        <button
          type="button"
          disabled={!permissions.canRecordPayments}
          onClick={onOpenRecordPayment}
          className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-xl border border-border bg-background/70 hover:bg-muted/60 text-foreground text-[11px] font-semibold transition-colors disabled:opacity-45 cursor-pointer text-center"
        >
          <CreditCard className="w-4 h-4 text-foreground/80" />
          <span className="leading-tight">Record Payment</span>
        </button>

        <button
          type="button"
          onClick={onViewMembership}
          className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-xl border border-border bg-background/70 hover:bg-muted/60 text-foreground text-[11px] font-semibold transition-colors cursor-pointer text-center"
        >
          <Crown className="w-4 h-4 text-foreground/80" />
          <span className="leading-tight">View Contract</span>
        </button>

        <a
          href={waDirectUrl}
          target={hasPhone ? "_blank" : undefined}
          rel="noopener noreferrer"
          aria-disabled={!hasPhone}
          onClick={(e) => {
            if (!hasPhone) e.preventDefault();
          }}
          className={`flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-xl border border-border bg-background/70 text-[11px] font-semibold transition-colors text-center ${
            hasPhone
              ? "hover:bg-muted/60 text-foreground cursor-pointer"
              : "opacity-45 pointer-events-none text-muted-foreground"
          }`}
        >
          <Send className="w-4 h-4 text-foreground/80" />
          <span className="leading-tight">Send Message</span>
        </a>
      </div>
    </section>
  );
}

export function MemberDetailsCard({
  member,
  canManageMembers,
  collapsible = false,
  defaultExpanded = true,
  onEdit,
}: {
  member: {
    id: string;
    phone: string;
    email?: string | null;
    branchName: string;
    status: string;
    createdAt: string;
  };
  canManageMembers: boolean;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  onEdit: () => void;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const statusMeta = getMemberAccountStatusMeta(member.status);
  const isOpen = collapsible ? expanded : true;

  const content = (
    <div className="space-y-3.5 text-xs">
      {/* Contact Information */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold text-foreground">Contact Information</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Phone className="w-3 h-3 shrink-0" />
              <span>Phone</span>
            </p>
            <p className="font-semibold text-foreground mt-0.5 truncate">{member.phone}</p>
          </div>

          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <WhatsAppIcon className="w-3 h-3 text-[#25D366] shrink-0" />
              <span>WhatsApp</span>
            </p>
            <p className="font-semibold text-foreground mt-0.5 truncate">{member.phone}</p>
            <p className="text-[10px] text-muted-foreground">(Same as phone)</p>
          </div>

          <div className="col-span-2 min-w-0">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Mail className="w-3 h-3 shrink-0" />
              <span>Email</span>
            </p>
            <p className="font-semibold text-foreground mt-0.5 break-all">
              {member.email || "Not provided"}
            </p>
          </div>
        </div>
      </div>

      <div className="border-t border-border/50" />

      {/* Personal Information (Honest DB schema transparency) */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold text-foreground">Personal Information</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Gender</p>
            <p className="text-muted-foreground font-medium mt-0.5">Not set (DB pending)</p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Date of Birth</p>
            <p className="text-muted-foreground font-medium mt-0.5">Not set (DB pending)</p>
          </div>
        </div>
      </div>

      <div className="border-t border-border/50" />

      {/* Gym Information */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold text-foreground">Gym Information</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Member ID</p>
            <p className="font-mono font-bold text-foreground mt-0.5 truncate">
              {formatMemberCode(member.id)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">Joined Date</p>
            <p className="font-semibold text-foreground mt-0.5 truncate">
              {formatDisplayDate(member.createdAt)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Building className="w-3 h-3 shrink-0" />
              <span>Branch</span>
            </p>
            <p className="font-semibold text-foreground mt-0.5 truncate">{member.branchName}</p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 shrink-0" />
              <span>Account Status</span>
            </p>
            <span
              className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusMeta.badgeClass}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
              {statusMeta.label}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <section className="bg-card rounded-2xl border border-border/90 shadow-xs overflow-hidden">
      {collapsible ? (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="w-full p-4 flex items-center justify-between gap-2 text-left hover:bg-muted/30 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </span>
            <span className="text-sm font-bold text-foreground">Member Details</span>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-muted-foreground transition-transform duration-200 ${
              expanded ? "rotate-180" : ""
            }`}
          />
        </button>
      ) : (
        <div className="px-4 pt-4 pb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </span>
            <h2 className="text-sm font-bold text-foreground">Member Details</h2>
          </div>
          {canManageMembers && (
            <button
              type="button"
              onClick={onEdit}
              aria-label="Edit member details"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {isOpen && (
        <div className={collapsible ? "px-4 pb-4 pt-1 border-t border-border/60" : "px-4 pb-4 pt-1"}>
          {content}
        </div>
      )}
    </section>
  );
}

export function AdditionalInformationCard({
  notes,
  canManageMembers,
  onEdit,
}: {
  notes?: string | null;
  canManageMembers: boolean;
  onEdit: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section className="bg-card rounded-2xl border border-border/90 shadow-xs overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full p-4 flex items-center justify-between gap-2 text-left hover:bg-muted/30 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-amber-500/12 text-amber-600 [.dark_&]:text-amber-400 flex items-center justify-center shrink-0">
            <Info className="w-4 h-4" />
          </span>
          <span className="text-sm font-bold text-foreground">Additional Information</span>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-muted-foreground transition-transform duration-200 ${
            expanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-2 border-t border-border/60 space-y-3 text-xs">
          <div>
            <p className="text-[11px] font-semibold text-foreground">Emergency Contact</p>
            <p className="text-muted-foreground mt-0.5">
              Not stored (emergency contact fields await database update)
            </p>
          </div>

          <div className="border-t border-border/40 pt-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold text-foreground">
                Medical / Physical Notes
              </p>
              {canManageMembers && (
                <button
                  type="button"
                  onClick={onEdit}
                  className="text-[11px] font-bold text-orange-600 [.dark_&]:text-orange-400 hover:underline cursor-pointer"
                >
                  Edit Notes
                </button>
              )}
            </div>
            <p className="text-foreground/90 mt-1 whitespace-pre-line">
              {notes?.trim() ? notes : "No medical or physical notes recorded."}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

export function MemberAccountCard({
  status,
  hasPortalUser,
  pendingInviteUrl,
  onCopyInviteUrl,
  copiedInvite,
}: {
  status: string;
  hasPortalUser: boolean;
  pendingInviteUrl?: string | null;
  onCopyInviteUrl: () => void;
  copiedInvite: boolean;
}) {
  const statusMeta = getMemberAccountStatusMeta(status);

  return (
    <section className="bg-card rounded-2xl border border-border/90 shadow-xs p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-muted text-foreground/80 border border-border flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-foreground">Member Account</h2>
            <p className="text-[11px] text-muted-foreground truncate">
              {hasPortalUser ? "Portal linked · Self check-in ready" : "Portal access not claimed yet"}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border shrink-0 ${statusMeta.badgeClass}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
          {statusMeta.label}
        </span>
      </div>

      {!hasPortalUser && pendingInviteUrl && (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/50 text-xs">
          <span className="text-muted-foreground truncate">Pending member portal invite</span>
          <button
            type="button"
            onClick={onCopyInviteUrl}
            className="px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/15 text-primary font-bold shrink-0 cursor-pointer"
          >
            {copiedInvite ? "Copied!" : "Copy Invite"}
          </button>
        </div>
      )}
    </section>
  );
}
