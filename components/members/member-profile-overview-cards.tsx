"use client";

import {
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Layers,
  Loader2,
  RefreshCw,
  Wallet,
} from "lucide-react";
import {
  calculateAgeFromDOB,
  formatDisplayDate,
  formatGenderLabel,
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

function computeValidityProgress(
  startDate: string,
  endDate: string
): { totalDays: number; remainingDays: number; remainingPct: number } {
  const start = new Date(`${startDate}T00:00:00+05:30`).getTime();
  const end = new Date(`${endDate}T00:00:00+05:30`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
    return { totalDays: 1, remainingDays: 0, remainingPct: 0 };
  }
  const dayMs = 86400000;
  const totalDays = Math.max(1, Math.round((end - start) / dayMs) + 1);
  const delta = getDaysDeltaFromTodayIST(endDate);
  const remainingDays =
    delta === null ? 0 : Math.min(totalDays, Math.max(0, delta + 1));
  const remainingPct = Math.max(
    0,
    Math.min(100, Math.round((remainingDays / totalDays) * 100))
  );
  return { totalDays, remainingDays, remainingPct };
}

export function MembershipSummaryCard({
  latestPlanRecord,
  activeMembershipDaysLeft,
  membershipsCount,
  badgeInfo,
  canManageMembers,
  onOpenMembershipHistory,
  onOpenRenewOrAssign,
}: {
  latestPlanRecord: ProfilePlanSummary | null;
  activeMembershipDaysLeft?: number;
  membershipsCount: number;
  badgeInfo: ProfileBadgeInfo;
  canManageMembers: boolean;
  onOpenMembershipHistory: () => void;
  onOpenRenewOrAssign: () => void;
}) {
  const daysDelta = latestPlanRecord
    ? activeMembershipDaysLeft ?? getDaysDeltaFromTodayIST(latestPlanRecord.endDate)
    : null;
  const validity = latestPlanRecord
    ? computeValidityProgress(
        latestPlanRecord.startDate,
        latestPlanRecord.endDate
      )
    : null;

  const isUpcomingBadge = badgeInfo.label === "Upcoming";
  const startsDelta = latestPlanRecord
    ? getDaysDeltaFromTodayIST(latestPlanRecord.startDate)
    : null;

  const countdownLabel = isUpcomingBadge
    ? startsDelta === null || startsDelta <= 0
      ? "Starts soon"
      : startsDelta === 1
        ? "Starts tomorrow"
        : `Starts in ${startsDelta} days`
    : daysDelta === null
      ? ""
      : daysDelta < 0
      ? `${Math.abs(daysDelta)} ${
          Math.abs(daysDelta) === 1 ? "day" : "days"
        } since expiry`
      : daysDelta === 0
      ? "Expires today"
      : `${daysDelta} ${daysDelta === 1 ? "day" : "days"} until expiry`;

  return (
    <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers
            className="w-[17px] h-[17px] text-muted-foreground shrink-0"
            aria-hidden="true"
          />
          <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
            Membership
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border ${badgeInfo.className}`}
          >
            {badgeInfo.label}
          </span>
          {membershipsCount > 1 && (
            <button
              type="button"
              onClick={onOpenMembershipHistory}
              className="text-xs font-semibold text-accent-foreground hover:underline cursor-pointer"
            >
              History ({membershipsCount})
            </button>
          )}
        </div>
      </div>

      {latestPlanRecord ? (
        <>
          <p className="text-lg sm:text-[21px] font-bold tracking-tight text-foreground break-words">
            {latestPlanRecord.planName}
          </p>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] text-muted-foreground">Starts</p>
              <p className="text-[13px] sm:text-sm font-semibold text-foreground break-words">
                {formatDisplayDate(latestPlanRecord.startDate)}
              </p>
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] text-muted-foreground">Expires</p>
              <p className="text-[13px] sm:text-sm font-semibold text-foreground break-words">
                {formatDisplayDate(latestPlanRecord.endDate)}
              </p>
            </div>
          </div>

          {validity && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={validity.totalDays}
              aria-valuenow={validity.remainingDays}
              aria-label={`${validity.remainingDays} of ${validity.totalDays} days remaining`}
              className="h-[7px] w-full rounded-[5px] bg-muted overflow-hidden"
            >
              <div
                className={`h-full rounded-[5px] transition-all motion-reduce:transition-none ${
                  badgeInfo.isExpired || (daysDelta !== null && daysDelta < 0)
                    ? "bg-destructive"
                    : "bg-primary"
                }`}
                style={{ width: `${validity.remainingPct}%` }}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span
              className={`text-xs font-medium ${
                daysDelta !== null && daysDelta < 0
                  ? "text-destructive-foreground"
                  : "text-muted-foreground"
              }`}
            >
              {countdownLabel}
            </span>

            {canManageMembers && (
              <button
                type="button"
                onClick={onOpenRenewOrAssign}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>Renew</span>
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <p className="text-lg sm:text-[21px] font-bold tracking-tight text-foreground">
            No membership assigned
          </p>
          {canManageMembers && (
            <button
              type="button"
              onClick={onOpenRenewOrAssign}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>Assign membership</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function PaymentSummaryCard({
  totalPaid,
  outstandingDues,
  isBalanceKnown = true,
  lastPayment,
  canRecordPayments,
  onOpenPaymentsTab,
  onOpenRecordPayment,
}: {
  totalPaid: number;
  outstandingDues: number;
  isBalanceKnown?: boolean;
  lastPayment?: { amount: number; paymentDate: string } | null;
  canRecordPayments: boolean;
  onOpenPaymentsTab: () => void;
  onOpenRecordPayment: () => void;
}) {
  const showUnknownBalance = !isBalanceKnown;
  return (
    <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Wallet
            className="w-[17px] h-[17px] text-muted-foreground shrink-0"
            aria-hidden="true"
          />
          <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
            Payment summary
          </h2>
        </div>

        <button
          type="button"
          onClick={onOpenPaymentsTab}
          className="inline-flex items-center gap-1 text-xs font-semibold text-accent-foreground hover:underline cursor-pointer py-1"
        >
          <span>History</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Outstanding balance</p>
          <p
            className={`text-2xl sm:text-[26px] font-bold tracking-tight tabular-nums leading-tight mt-0.5 break-words ${
              showUnknownBalance
                ? "text-muted-foreground"
                : outstandingDues > 0
                  ? "text-warning-foreground"
                  : "text-success-foreground"
            }`}
          >
            {showUnknownBalance
              ? "Not recorded"
              : `₹${outstandingDues.toLocaleString("en-IN")}`}
          </p>
        </div>

        {showUnknownBalance ? (
          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center px-2.5 py-1 rounded-[6px] text-[11px] font-semibold bg-muted text-muted-foreground border border-border">
              Opening balance not recorded
            </span>
            {canRecordPayments && (
              <button
                type="button"
                onClick={onOpenRecordPayment}
                className="min-h-[40px] px-3.5 py-2 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <Wallet className="w-3.5 h-3.5 shrink-0" />
                <span>Record payment</span>
              </button>
            )}
          </div>
        ) : outstandingDues > 0 ? (
          canRecordPayments && (
            <button
              type="button"
              onClick={onOpenRecordPayment}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Wallet className="w-3.5 h-3.5 shrink-0" />
              <span>Record payment</span>
            </button>
          )
        ) : (
          <span className="inline-flex items-center px-2.5 py-1 rounded-[6px] text-[11px] font-semibold bg-success-bg text-success-foreground border border-success-border shrink-0">
            No dues
          </span>
        )}
      </div>

      <div className="h-px bg-divider" />

      <div className="space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-3">
          <span className="text-muted-foreground">Total recorded payments</span>
          <span className="font-semibold text-foreground tabular-nums">
            ₹{totalPaid.toLocaleString("en-IN")}
          </span>
        </div>

        {lastPayment && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground truncate">
              Last payment · {formatDisplayDate(lastPayment.paymentDate)}
            </span>
            <span className="font-semibold text-foreground tabular-nums shrink-0">
              ₹{lastPayment.amount.toLocaleString("en-IN")}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}

export function AttendanceSummaryCard({
  currentMonthAttendance,
  lastVisitDate,
  canRecordAttendance,
  checkInLoading,
  onMarkAttendance,
  onOpenAttendanceTab,
}: {
  currentMonthAttendance: number;
  lastVisitDate?: string | null;
  canRecordAttendance: boolean;
  checkInLoading: boolean;
  onMarkAttendance: () => void;
  onOpenAttendanceTab: () => void;
}) {
  return (
    <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Calendar
            className="w-[17px] h-[17px] text-muted-foreground shrink-0"
            aria-hidden="true"
          />
          <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
            Attendance
          </h2>
        </div>

        <button
          type="button"
          onClick={onOpenAttendanceTab}
          className="inline-flex items-center gap-1 text-xs font-semibold text-accent-foreground hover:underline cursor-pointer py-1"
        >
          <span>History</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div className="min-w-0 space-y-0.5">
          <p className="text-[11px] text-muted-foreground">Last visit</p>
          <p className="text-[13px] sm:text-sm font-semibold text-foreground break-words">
            {lastVisitDate ? formatDisplayDate(lastVisitDate) : "Never visited"}
          </p>
        </div>

        <div className="min-w-0 space-y-0.5">
          <p className="text-[11px] text-muted-foreground">Visits this month</p>
          <p className="text-[13px] sm:text-sm font-semibold text-foreground tabular-nums">
            {currentMonthAttendance}
          </p>
        </div>
      </div>

      {canRecordAttendance && (
        <div className="pt-0.5">
          <button
            type="button"
            disabled={checkInLoading}
            onClick={onMarkAttendance}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {checkInLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
            ) : (
              <CheckSquare className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Check in today</span>
          </button>
        </div>
      )}
    </section>
  );
}

export function AdditionalInformationCard({
  member,
  todayStr,
  canManageMembers,
  onEdit,
}: {
  member: {
    email?: string | null;
    branchName: string;
    status: string;
    notes?: string | null;
    createdAt: string;
    joiningDate?: string | null;
    importedAt?: string | null;
    gender?: string | null;
    dateOfBirth?: string | null;
    address?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    extendedProfileSupported?: boolean;
  };
  todayStr?: string;
  canManageMembers: boolean;
  onEdit: () => void;
}) {
  const accountStatusMeta = getMemberAccountStatusMeta(member.status);
  const joiningLabel = member.joiningDate
    ? formatDisplayDate(member.joiningDate)
    : member.importedAt
      ? "Not recorded"
      : formatDisplayDate(member.createdAt);
  const calculatedAge = calculateAgeFromDOB(member.dateOfBirth, todayStr);
  const emergencyLabel = [
    member.emergencyContactName?.trim(),
    member.emergencyContactPhone?.trim(),
  ]
    .filter(Boolean)
    .join(" · ");
  const showExtended =
    member.extendedProfileSupported !== false ||
    Boolean(
      member.gender ||
        member.dateOfBirth ||
        member.address?.trim() ||
        emergencyLabel
    );

  return (
    <details className="group rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)]">
      <summary className="list-none cursor-pointer flex items-center justify-between gap-2 min-h-[36px] text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-md">
        <span>Additional information</span>
        <ChevronDown
          className="w-4 h-4 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none shrink-0"
          aria-hidden="true"
        />
      </summary>

      <div className="mt-2 pt-2 border-t border-divider space-y-1 text-[13px]">
        <div className="flex items-start justify-between gap-3 py-1.5">
          <span className="text-muted-foreground">Joined</span>
          <span className="font-semibold text-foreground text-right">
            {joiningLabel}
          </span>
        </div>

        {member.importedAt && (
          <div className="flex items-start justify-between gap-3 py-1.5">
            <span className="text-muted-foreground">Migrated on</span>
            <span className="font-semibold text-foreground text-right">
              {formatDisplayDate(member.importedAt)}
            </span>
          </div>
        )}

        <div className="flex items-start justify-between gap-3 py-1.5">
          <span className="text-muted-foreground">Branch</span>
          <span className="font-semibold text-foreground text-right break-words">
            {member.branchName}
          </span>
        </div>

        <div className="flex items-start justify-between gap-3 py-1.5">
          <span className="text-muted-foreground">Email</span>
          <span className="font-semibold text-foreground text-right break-all">
            {member.email?.trim() ? member.email : "Not provided"}
          </span>
        </div>

        <div className="flex items-start justify-between gap-3 py-1.5">
          <span className="text-muted-foreground">Account status</span>
          <span className="font-semibold text-foreground text-right">
            {accountStatusMeta.label}
          </span>
        </div>

        {showExtended && (
          <>
            <div className="flex items-start justify-between gap-3 py-1.5">
              <span className="text-muted-foreground">Gender</span>
              <span className="font-semibold text-foreground text-right">
                {formatGenderLabel(member.gender)}
              </span>
            </div>

            <div className="flex items-start justify-between gap-3 py-1.5">
              <span className="text-muted-foreground">Date of birth</span>
              <span className="font-semibold text-foreground text-right">
                {member.dateOfBirth
                  ? `${formatDisplayDate(member.dateOfBirth)}${
                      calculatedAge !== null ? ` (${calculatedAge} yrs)` : ""
                    }`
                  : "Not provided"}
              </span>
            </div>

            <div className="flex items-start justify-between gap-3 py-1.5">
              <span className="text-muted-foreground">Address</span>
              <span className="font-semibold text-foreground text-right break-words max-w-[65%]">
                {member.address?.trim() ? member.address : "Not provided"}
              </span>
            </div>

            <div className="flex items-start justify-between gap-3 py-1.5">
              <span className="text-muted-foreground">Emergency contact</span>
              <span className="font-semibold text-foreground text-right break-words max-w-[65%]">
                {emergencyLabel || "Not provided"}
              </span>
            </div>
          </>
        )}

        <div className="flex items-start justify-between gap-3 py-1.5">
          <span className="text-muted-foreground">
            Notes
            {canManageMembers && (
              <>
                {" · "}
                <button
                  type="button"
                  onClick={onEdit}
                  className="text-xs font-semibold text-accent-foreground hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </>
            )}
          </span>
          <span className="font-semibold text-foreground text-right whitespace-pre-line break-words max-w-[65%]">
            {member.notes?.trim() ? member.notes : "None recorded"}
          </span>
        </div>
      </div>
    </details>
  );
}
