"use client";

import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Check,
  Clock,
  Loader2,
  MapPin,
  Moon,
  QrCode,
  RotateCcw,
  Search,
  ShieldAlert,
  Sun,
  Sunrise,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { undoCheckInAction } from "@/lib/actions/attendance";
import { performManualCheckIn } from "@/lib/attendance/manual-checkin-client";
import { formatDisplayDate, getInitials } from "@/lib/member-form-utils";
import {
  formatAttendanceTimeIST,
  formatCheckInMethod,
  formatFullDateWithWeekdayIST,
  formatShortWeekdayDateIST,
  getPreviousISTDateString,
  getVisitPeriodIST,
  type VisitPeriod,
} from "@/lib/attendance-utils";
import {
  GraceOverrideDialog,
  QrComingSoonDialog,
  UndoCheckInDialog,
  type GraceOverrideTarget,
  type UndoCheckInTarget,
} from "@/components/attendance/attendance-dialogs";

export interface AttendanceMember {
  id: string;
  fullName: string;
  phone: string;
  branchId: string;
  branchName: string;
  status: string;
  hasActiveMembership: boolean;
  planName?: string;
  planStartDate?: string;
  planEndDate?: string;
  daysLeft?: number;
  isExpired?: boolean;
  isUpcoming?: boolean;
  checkedInToday: boolean;
  checkInTime?: string;
  attendanceId?: string;
  frequency?: number;
  avatarUrl?: string | null;
}

export interface LiveCheckInItem {
  id: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  branchId?: string;
  checkInTime: string;
  checkInMethod: "staff_manual" | "member_portal" | "kiosk_qr" | "biometric";
  isOverride: boolean;
  overrideReason?: string | null;
  verifiedBy?: string | null;
  verifiedByName: string;
  branchName: string;
}

export interface AttendanceKPIs {
  totalCheckIns: number;
  yesterdayCount: number;
  lastHourCount: number;
  overrideCount: number;
}

interface StaffCheckInClientProps {
  gymId: string;
  branchId: string;
  branches: { id: string; name: string }[];
  initialMembers: AttendanceMember[];
  initialLiveCheckIns: LiveCheckInItem[];
  canOverride: boolean;
  currentUserName: string;
  selectedDate: string;
  todayDate: string;
  initialView?: "checkin" | "history";
}

function VisitPeriodBadge({ period }: { period: VisitPeriod | null }) {
  if (!period) return null;

  if (period === "Morning") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/12 text-amber-700 [.dark_&]:text-amber-300 border border-amber-500/25">
        <Sunrise className="w-3 h-3" />
        Morning
      </span>
    );
  }

  if (period === "Afternoon") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-orange-500/12 text-orange-700 [.dark_&]:text-orange-300 border border-orange-500/25">
        <Sun className="w-3 h-3" />
        Afternoon
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-500/12 text-indigo-700 [.dark_&]:text-indigo-300 border border-indigo-500/25">
      <Moon className="w-3 h-3" />
      Evening
    </span>
  );
}

function MemberAvatar({
  fullName,
  avatarUrl,
  sizeClass = "w-10 h-10 rounded-xl",
}: {
  fullName: string;
  avatarUrl?: string | null;
  sizeClass?: string;
}) {
  if (avatarUrl) {
    return (
      <Image
        src={avatarUrl}
        alt={fullName}
        width={40}
        height={40}
        unoptimized
        className={`${sizeClass} object-cover border border-border shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} bg-primary/15 text-primary border border-primary/20 font-bold text-xs flex items-center justify-center shrink-0`}
    >
      {getInitials(fullName)}
    </div>
  );
}

function matchesSearchQuery(
  query: string,
  fields: { fullName: string; phone: string; id: string }
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return (
    fields.fullName.toLowerCase().includes(normalized) ||
    fields.phone.toLowerCase().includes(normalized) ||
    fields.id.toLowerCase().includes(normalized)
  );
}

export function StaffCheckInClient({
  gymId,
  branchId,
  branches,
  initialMembers,
  initialLiveCheckIns,
  canOverride,
  currentUserName,
  selectedDate,
  todayDate,
  initialView = "checkin",
}: StaffCheckInClientProps) {
  const router = useRouter();
  const dateInputRef = useRef<HTMLInputElement>(null);

  const [viewMode, setViewMode] = useState<"checkin" | "history">(initialView);
  const [searchQuery, setSearchQuery] = useState("");
  const [branchFilter, setBranchFilter] = useState<string>("all");

  // Session-local optimistic mutations keyed for seamless consistency between Quick Check-In and History
  const [addedCheckIns, setAddedCheckIns] = useState<Record<string, LiveCheckInItem>>({});
  const [removedAttendanceIds, setRemovedAttendanceIds] = useState<Set<string>>(
    () => new Set()
  );

  const [pendingMemberIds, setPendingMemberIds] = useState<Record<string, boolean>>({});
  const pendingMemberIdsRef = useRef<Set<string>>(new Set());
  const overrideSubmittingRef = useRef(false);
  const undoSubmittingRef = useRef(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: "error" | "info";
    message: string;
  } | null>(null);

  // Dialog states (04-C, 04-D, 04-F)
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [overrideTarget, setOverrideTarget] = useState<GraceOverrideTarget | null>(null);
  const [overrideSubmitting, setOverrideSubmitting] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const [undoTarget, setUndoTarget] = useState<UndoCheckInTarget | null>(null);
  const [undoSubmitting, setUndoSubmitting] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);

  const hasMultipleBranches = branches.length > 1;
  const yesterdayDate = useMemo(
    () => getPreviousISTDateString(todayDate),
    [todayDate]
  );

  const resolvedMembers = useMemo(() => {
    return initialMembers.map((member) => {
      const localAdded = addedCheckIns[member.id];
      if (localAdded && !removedAttendanceIds.has(localAdded.id)) {
        return {
          ...member,
          checkedInToday: true,
          checkInTime: localAdded.checkInTime,
          attendanceId: localAdded.id,
        };
      }

      if (member.attendanceId && removedAttendanceIds.has(member.attendanceId)) {
        return {
          ...member,
          checkedInToday: false,
          checkInTime: undefined,
          attendanceId: undefined,
        };
      }

      return member;
    });
  }, [initialMembers, addedCheckIns, removedAttendanceIds]);

  const filteredMembers = useMemo(() => {
    return resolvedMembers
      .filter((m) => {
        if (hasMultipleBranches && branchFilter !== "all" && m.branchId !== branchFilter) {
          return false;
        }
        return matchesSearchQuery(searchQuery, {
          fullName: m.fullName,
          phone: m.phone,
          id: m.id,
        });
      })
      .sort(
        (a, b) =>
          Number(a.checkedInToday) - Number(b.checkedInToday) ||
          a.fullName.localeCompare(b.fullName)
      );
  }, [resolvedMembers, hasMultipleBranches, branchFilter, searchQuery]);

  const presentTodayCount = useMemo(() => {
    return resolvedMembers.filter((m) => {
      if (hasMultipleBranches && branchFilter !== "all" && m.branchId !== branchFilter) {
        return false;
      }
      return m.checkedInToday;
    }).length;
  }, [resolvedMembers, hasMultipleBranches, branchFilter]);

  const historyRecords = useMemo(() => {
    const base = initialLiveCheckIns.filter(
      (item) => !removedAttendanceIds.has(item.id)
    );

    if (selectedDate !== todayDate) {
      return base;
    }

    const existingIds = new Set(base.map((item) => item.id));
    const existingMemberIds = new Set(base.map((item) => item.memberId));
    const additions = Object.values(addedCheckIns).filter(
      (item) =>
        !removedAttendanceIds.has(item.id) &&
        !existingIds.has(item.id) &&
        !existingMemberIds.has(item.memberId)
    );

    return [...additions, ...base].sort((a, b) =>
      b.checkInTime.localeCompare(a.checkInTime)
    );
  }, [initialLiveCheckIns, removedAttendanceIds, selectedDate, todayDate, addedCheckIns]);

  const filteredHistory = useMemo(() => {
    return historyRecords.filter((item) => {
      if (
        hasMultipleBranches &&
        branchFilter !== "all" &&
        item.branchId &&
        item.branchId !== branchFilter
      ) {
        return false;
      }
      return matchesSearchQuery(searchQuery, {
        fullName: item.memberName,
        phone: item.memberPhone,
        id: item.memberId,
      });
    });
  }, [historyRecords, hasMultipleBranches, branchFilter, searchQuery]);

  const recordCheckInForMember = async (
    member: AttendanceMember,
    isOverride: boolean,
    overrideReason?: string
  ) => {
    if (isOverride) {
      if (overrideSubmittingRef.current) return;
      overrideSubmittingRef.current = true;
      setOverrideSubmitting(true);
      setOverrideError(null);
    } else {
      if (pendingMemberIdsRef.current.has(member.id)) return;
      pendingMemberIdsRef.current.add(member.id);
      setPendingMemberIds((prev) => ({ ...prev, [member.id]: true }));
    }

    setFeedbackBanner(null);

    try {
      const targetBranchId = member.branchId || branchId;
      const res = await performManualCheckIn({
        gymId,
        branchId: targetBranchId,
        memberId: member.id,
        isOverride,
        overrideReason,
      });

      if (res.success && (res.checkInTime || res.checkInId || res.alreadyCheckedIn)) {
        const resolvedId = res.checkInId || `checkin-${member.id}-${todayDate}`;
        const resolvedTime = res.checkInTime || new Date().toISOString();
        const created: LiveCheckInItem = {
          id: resolvedId,
          memberId: member.id,
          memberName: member.fullName,
          memberPhone: member.phone,
          branchId: targetBranchId,
          checkInTime: resolvedTime,
          checkInMethod: "staff_manual",
          isOverride,
          overrideReason: isOverride ? overrideReason?.trim() || null : null,
          verifiedByName: currentUserName,
          branchName: member.branchName,
        };
        setAddedCheckIns((prev) => ({ ...prev, [member.id]: created }));
        setRemovedAttendanceIds((prev) => {
          if (!prev.has(resolvedId)) return prev;
          const next = new Set(prev);
          next.delete(resolvedId);
          return next;
        });
        setOverrideTarget(null);
        return;
      }

      if (res.isUpcoming) {
        setFeedbackBanner({
          type: "error",
          message:
            res.error ||
            `${member.fullName}'s membership starts on ${
              res.planStartDate || member.planStartDate || "a future date"
            }. Early check-in is not permitted.`,
        });
        return;
      }

      if (!res.success && (res.needsManagerOverride || res.isExpired) && canOverride && !isOverride) {
        setOverrideError(null);
        setOverrideTarget({
          id: member.id,
          fullName: member.fullName,
          status: member.status,
          planName: member.planName,
          planEndDate: member.planEndDate,
          daysLeft: member.daysLeft,
          isExpired: member.isExpired,
        });
        return;
      }

      const errMsg = !res.success
        ? res.error || "Unable to complete check-in. Please try again."
        : "Unable to complete check-in.";

      if (isOverride) {
        setOverrideError(errMsg);
      } else {
        setFeedbackBanner({ type: "error", message: errMsg });
      }
    } catch {
      const errMsg = "Unable to complete check-in. Please try again.";
      if (isOverride) {
        setOverrideError(errMsg);
      } else {
        setFeedbackBanner({ type: "error", message: errMsg });
      }
    } finally {
      if (isOverride) {
        overrideSubmittingRef.current = false;
        setOverrideSubmitting(false);
      } else {
        pendingMemberIdsRef.current.delete(member.id);
        setPendingMemberIds((prev) => {
          if (!prev[member.id]) return prev;
          const next = { ...prev };
          delete next[member.id];
          return next;
        });
      }
    }
  };

  const handleTapCheckIn = (member: AttendanceMember) => {
    if (
      member.checkedInToday ||
      pendingMemberIdsRef.current.has(member.id) ||
      Boolean(pendingMemberIds[member.id])
    ) {
      return;
    }

    if (member.status !== "active" || (!member.hasActiveMembership && !member.isExpired && !member.isUpcoming)) {
      setFeedbackBanner({
        type: "error",
        message: member.status !== "active"
          ? "Inactive or suspended members cannot check in."
          : "No eligible membership. Grace requires an expired membership.",
      });
      return;
    }
    if (member.isUpcoming) {
      setFeedbackBanner({
        type: "error",
        message: `${member.fullName}'s membership starts on ${
          member.planStartDate || "a future date"
        }. Early check-in is not permitted.`,
      });
      return;
    }

    if (!member.hasActiveMembership) {
      if (canOverride) {
        setOverrideError(null);
        setOverrideTarget({
          id: member.id,
          fullName: member.fullName,
          status: member.status,
          planName: member.planName,
          planEndDate: member.planEndDate,
          daysLeft: member.daysLeft,
          isExpired: member.isExpired,
        });
      } else {
        setFeedbackBanner({
          type: "error",
          message: `${member.fullName} does not have an active membership. Grace requires an owner, partner or assigned manager.`,
        });
      }
      return;
    }

    void recordCheckInForMember(member, false);
  };

  const handleConfirmUndo = async () => {
    const target = undoTarget;
    if (!target || undoSubmittingRef.current) return;
    undoSubmittingRef.current = true;
    setUndoSubmitting(true);
    setUndoError(null);

    try {
      const res = await undoCheckInAction({
        gymId,
        attendanceId: target.id,
        branchId: target.branchId,
      });

      if (!res.success) {
        setUndoError(res.error || "Could not remove attendance record.");
        return;
      }

      setRemovedAttendanceIds((prev) => {
        const next = new Set(prev);
        next.add(target.id);
        return next;
      });
      setAddedCheckIns((prev) => {
        if (!prev[target.memberId]) return prev;
        const next = { ...prev };
        delete next[target.memberId];
        return next;
      });

      setUndoTarget(null);
    } catch (err) {
      setUndoError(
        err instanceof Error ? err.message : "Could not remove attendance record."
      );
    } finally {
      undoSubmittingRef.current = false;
      setUndoSubmitting(false);
    }
  };

  const handleNavigateHistoryDate = (targetDate: string) => {
    if (!targetDate || targetDate > todayDate) return;
    router.push(`/app/${gymId}/attendance?date=${targetDate}&view=history`, {
      scroll: false,
    });
  };

  const overrideSourceMember = useMemo(() => {
    if (!overrideTarget) return null;
    return resolvedMembers.find((m) => m.id === overrideTarget.id) || null;
  }, [overrideTarget, resolvedMembers]);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Header (shared across 04-A and 04-B) */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-primary/12 border border-primary/25 text-primary flex items-center justify-center shrink-0">
            <Calendar className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-foreground truncate">
              Attendance
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground truncate">
              {formatFullDateWithWeekdayIST(todayDate)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsQrModalOpen(true)}
          aria-label="Dynamic QR Attendance — Coming Soon"
          className="min-h-[44px] px-3 sm:px-3.5 rounded-xl border border-primary/35 bg-card hover:bg-muted text-foreground inline-flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 transition-colors cursor-pointer shrink-0"
        >
          <QrCode className="w-4 h-4 text-primary" />
          <span className="text-[11px] sm:text-xs font-bold leading-none">QR</span>
        </button>
      </div>

      {/* Quick Check-In | History Underline Tabs */}
      <nav
        role="tablist"
        aria-label="Attendance views"
        className="flex items-center gap-1 border-b border-border"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "checkin"}
          onClick={() => setViewMode("checkin")}
          className={`min-h-[42px] px-3 sm:px-4 py-2 border-b-2 text-xs sm:text-[13px] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            viewMode === "checkin"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Users className="w-4 h-4 shrink-0" />
          <span>Quick Check-In</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "history"}
          onClick={() => setViewMode("history")}
          className={`min-h-[42px] px-3 sm:px-4 py-2 border-b-2 text-xs sm:text-[13px] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
            viewMode === "history"
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Clock className="w-4 h-4 shrink-0" />
          <span>History</span>
        </button>
      </nav>

      {/* Inline Feedback Banner */}
      {feedbackBanner && (
        <div
          role="status"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-rose-700 [.dark_&]:text-rose-300"
        >
          <span className="font-medium">{feedbackBanner.message}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            aria-label="Dismiss message"
            className="p-1 rounded-lg hover:bg-rose-500/15 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* VIEW 04-A: QUICK CHECK-IN REGISTER */}
      {viewMode === "checkin" && (
        <div className="space-y-3">
          {/* Search + Optional Branch Selector */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name or phone"
                aria-label="Search attendance members by name or phone"
                className="w-full h-11 pl-10 pr-9 rounded-xl border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {hasMultipleBranches && (
              <div className="relative sm:w-52 shrink-0">
                <MapPin className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  aria-label="Filter members by branch"
                  className="w-full h-11 pl-9 pr-3 rounded-xl border border-border bg-card text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="all">All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Count Summary Line */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2 className="text-sm font-bold text-foreground">
              Member Register
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 [.dark_&]:text-emerald-400">
              <UserCheck className="w-3.5 h-3.5" />
              <span className="tabular-nums">{presentTodayCount}</span> checked in today
            </span>
          </div>

          {/* Compact Member Rows */}
          {filteredMembers.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-2">
              <p className="text-sm font-bold text-foreground">
                No matching members found
              </p>
              <p className="text-xs text-muted-foreground">
                {searchQuery
                  ? "Try a different name, phone number or member code."
                  : "No members are currently assigned to this filter."}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredMembers.map((member) => {
                const isPending = Boolean(pendingMemberIds[member.id]);
                const needsOverride = !member.hasActiveMembership;
                const isRestricted = needsOverride && (!canOverride || !member.isExpired || member.status !== "active");

                return (
                  <div
                    key={member.id}
                    className={`rounded-2xl border p-3 sm:px-4 sm:py-3 flex items-center justify-between gap-3 transition-colors ${
                      member.checkedInToday
                        ? "border-emerald-500/35 bg-emerald-500/[0.04]"
                        : "border-border bg-card"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <MemberAvatar
                        fullName={member.fullName}
                        avatarUrl={member.avatarUrl}
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <Link
                            href={`/app/${gymId}/members/${member.id}`}
                            className="text-sm font-bold text-foreground hover:underline truncate"
                          >
                            {member.fullName}
                          </Link>
                          {needsOverride && !member.checkedInToday && (
                            <span className="sm:hidden inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-700 [.dark_&]:text-amber-300 border border-amber-500/30 shrink-0">
                              {member.isUpcoming
                                ? "Upcoming"
                                : member.isExpired
                                  ? "Expired"
                                  : "No Plan"}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] sm:text-xs text-muted-foreground truncate mt-0.5">
                          {member.phone || "No phone"}
                          {hasMultipleBranches && member.branchName
                            ? ` · ${member.branchName}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    {/* Desktop Plan Pill */}
                    <div className="hidden sm:flex items-center shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                          needsOverride
                            ? "bg-amber-500/12 text-amber-700 [.dark_&]:text-amber-300 border-amber-500/30"
                            : "bg-muted text-muted-foreground border-border"
                        }`}
                      >
                        {member.planName ||
                          (member.isUpcoming
                            ? "Upcoming Plan"
                            : member.isExpired
                              ? "Expired Plan"
                              : "No Active Plan")}
                      </span>
                    </div>

                    {/* Right Action: Present or Direct 1-Tap Check In */}
                    <div className="shrink-0">
                      {member.checkedInToday ? (
                        <div className="min-h-[44px] px-3.5 sm:min-w-[146px] rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 [.dark_&]:text-emerald-300 flex flex-col items-center justify-center">
                          <span className="inline-flex items-center gap-1 text-xs font-bold leading-tight">
                            <Check className="w-3.5 h-3.5" />
                            <span>Present</span>
                          </span>
                          {member.checkInTime && (
                            <span className="text-[10px] opacity-85 tabular-nums leading-tight mt-0.5">
                              <span className="hidden sm:inline">Checked in at </span>
                              {formatAttendanceTimeIST(member.checkInTime)}
                            </span>
                          )}
                        </div>
                      ) : member.isUpcoming ? (
                        <button
                          type="button"
                          onClick={() => handleTapCheckIn(member)}
                          className="min-h-[44px] px-3 sm:min-w-[146px] rounded-xl border border-info-border bg-info-bg text-info-foreground text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>Starts {member.planStartDate || "later"}</span>
                        </button>
                      ) : isRestricted ? (
                        <button
                          type="button"
                          onClick={() => handleTapCheckIn(member)}
                          className="min-h-[44px] px-3 sm:min-w-[146px] rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-700 [.dark_&]:text-amber-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>{member.isExpired ? "Expired" : "No Plan"}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleTapCheckIn(member)}
                          disabled={isPending}
                          aria-busy={isPending}
                          className="min-h-[44px] px-3.5 sm:min-w-[146px] rounded-xl bg-primary text-primary-foreground text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60"
                        >
                          {isPending ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Checking In...</span>
                            </>
                          ) : (
                            <span>Check In</span>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* VIEW 04-B: ATTENDANCE HISTORY */}
      {viewMode === "history" && (
        <div className="space-y-3">
          {/* History Controls: Date Shortcuts + Calendar Picker + Search + Branch */}
          <div className="flex flex-col md:flex-row md:items-center gap-2.5">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleNavigateHistoryDate(todayDate)}
                className={`flex-1 md:flex-none min-h-[42px] px-4 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  selectedDate === todayDate
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => handleNavigateHistoryDate(yesterdayDate)}
                className={`flex-1 md:flex-none min-h-[42px] px-4 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  selectedDate === yesterdayDate
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                Yesterday
              </button>

              <div
                onClick={() => dateInputRef.current?.showPicker?.()}
                className={`relative min-h-[42px] px-3 rounded-xl border inline-flex items-center gap-2 cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-primary/40 ${
                  selectedDate !== todayDate && selectedDate !== yesterdayDate
                    ? "bg-primary/12 border-primary/45 text-foreground"
                    : "bg-card border-border text-foreground hover:bg-muted/60"
                }`}
              >
                <Calendar className="w-4 h-4 text-primary shrink-0" />
                <span className="hidden md:inline text-xs font-semibold whitespace-nowrap">
                  {formatDisplayDate(selectedDate)}
                </span>
                <input
                  ref={dateInputRef}
                  type="date"
                  value={selectedDate}
                  max={todayDate}
                  onChange={(e) => handleNavigateHistoryDate(e.target.value)}
                  aria-label="Pick attendance history date"
                  className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                />
              </div>
            </div>

            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name or phone"
                aria-label="Search attendance history"
                className="w-full h-[42px] pl-10 pr-9 rounded-xl border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {hasMultipleBranches && (
              <div className="relative md:w-48 shrink-0">
                <MapPin className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  aria-label="Filter history by branch"
                  className="w-full h-[42px] pl-9 pr-3 rounded-xl border border-border bg-card text-xs sm:text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="all">All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* History Card Container */}
          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="px-4 py-3.5 border-b border-border flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground">
                  Attendance History
                </h2>
                <p className="text-xs text-muted-foreground">
                  Records for {formatShortWeekdayDateIST(selectedDate)}
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground shrink-0">
                <Users className="w-3.5 h-3.5 text-primary" />
                <span className="tabular-nums">{filteredHistory.length}</span>
                <span className="text-muted-foreground">
                  {filteredHistory.length === 1 ? "check-in" : "check-ins"}
                </span>
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <Search className="w-6 h-6 text-muted-foreground/70 mx-auto" />
                <p className="text-sm font-bold text-foreground">
                  No attendance records found
                </p>
                <p className="text-xs text-muted-foreground">
                  Try a different date or search term.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile History Cards */}
                <div className="md:hidden divide-y divide-border">
                  {filteredHistory.map((item) => {
                    const period = getVisitPeriodIST(item.checkInTime);
                    const methodLabel = formatCheckInMethod(item.checkInMethod);

                    return (
                      <div
                        key={item.id}
                        className="p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <MemberAvatar
                            fullName={item.memberName}
                            sizeClass="w-10 h-10 rounded-full"
                          />

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Link
                                href={`/app/${gymId}/members/${item.memberId}`}
                                className="text-sm font-bold text-foreground hover:underline truncate"
                              >
                                {item.memberName}
                              </Link>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground tabular-nums">
                                {formatAttendanceTimeIST(item.checkInTime)}
                              </span>
                              <VisitPeriodBadge period={period} />
                            </div>

                            <p className="text-[11px] text-muted-foreground truncate">
                              {hasMultipleBranches ? `${item.branchName} • ` : ""}
                              {methodLabel} • {item.verifiedByName}
                            </p>
                            {item.isOverride && (
                              <p className="text-[11px] text-warning-foreground truncate">
                                Override{item.overrideReason ? `: ${item.overrideReason}` : ""}
                              </p>
                            )}
                          </div>
                        </div>

                        {selectedDate === todayDate ? (
                          <button
                            type="button"
                            onClick={() => {
                              setUndoError(null);
                              setUndoTarget({
                                id: item.id,
                                memberId: item.memberId,
                                branchId: item.branchId || branchId,
                                memberName: item.memberName,
                                checkInDate: selectedDate,
                                checkInTime: item.checkInTime,
                                branchName: item.branchName,
                                verifiedByName: item.verifiedByName,
                              });
                            }}
                            className="min-h-[40px] px-3 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Undo</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground shrink-0">
                            Past record
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop History Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted text-muted-foreground font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="py-3 pl-4 pr-3">Member</th>
                        <th className="py-3 px-3">Check-In Time</th>
                        {hasMultipleBranches && <th className="py-3 px-3">Branch</th>}
                        <th className="py-3 px-3">Recorded By</th>
                        <th className="py-3 px-3">Method</th>
                        <th className="py-3 pl-3 pr-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredHistory.map((item) => {
                        const period = getVisitPeriodIST(item.checkInTime);
                        const methodLabel = formatCheckInMethod(item.checkInMethod);

                        return (
                          <tr
                            key={item.id}
                            className="hover:bg-muted/25 transition-colors"
                          >
                            <td className="py-3 pl-4 pr-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <MemberAvatar
                                  fullName={item.memberName}
                                  sizeClass="w-8 h-8 rounded-full"
                                />
                                <div className="min-w-0">
                                  <Link
                                    href={`/app/${gymId}/members/${item.memberId}`}
                                    className="font-bold text-foreground hover:underline block truncate"
                                  >
                                    {item.memberName}
                                  </Link>
                                  {item.memberPhone && (
                                    <span className="text-[11px] text-muted-foreground">
                                      {item.memberPhone}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-foreground tabular-nums">
                                  {formatAttendanceTimeIST(item.checkInTime)}
                                </span>
                                <VisitPeriodBadge period={period} />
                              </div>
                            </td>

                            {hasMultipleBranches && (
                              <td className="py-3 px-3 text-muted-foreground font-medium">
                                {item.branchName}
                              </td>
                            )}

                            <td className="py-3 px-3 text-muted-foreground font-medium">
                              {item.verifiedByName}
                            </td>

                            <td className="py-3 px-3">
                              <div className="space-y-1">
                                <span className="px-2.5 py-0.5 rounded-full bg-primary/12 text-primary border border-primary/25 font-semibold text-[11px]">
                                  {methodLabel}
                                </span>
                                {item.isOverride && (
                                  <div
                                    className="text-[11px] text-warning-foreground max-w-[220px] truncate"
                                    title={item.overrideReason || "Grace override"}
                                  >
                                    Override{item.overrideReason ? `: ${item.overrideReason}` : ""}
                                  </div>
                                )}
                              </div>
                            </td>

                            <td className="py-3 pl-3 pr-4 text-right">
                              {selectedDate === todayDate ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUndoError(null);
                                    setUndoTarget({
                                      id: item.id,
                                      memberId: item.memberId,
                                      memberName: item.memberName,
                                      checkInDate: selectedDate,
                                      checkInTime: item.checkInTime,
                                      branchName: item.branchName,
                                      verifiedByName: item.verifiedByName,
                                    });
                                  }}
                                  className="min-h-[34px] px-3 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  <span>Undo</span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-muted-foreground">
                                  Past record
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* 04-C: Undo Check-In Confirmation Dialog */}
      <UndoCheckInDialog
        target={undoTarget}
        isSubmitting={undoSubmitting}
        error={undoError}
        onClose={() => setUndoTarget(null)}
        onConfirm={handleConfirmUndo}
      />

      {/* 04-D: Dynamic QR Attendance Coming Soon Dialog */}
      <QrComingSoonDialog
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
      />

      {/* 04-F: Grace Period Override Dialog */}
      <GraceOverrideDialog
        key={overrideTarget?.id ?? "closed"}
        member={overrideTarget}
        isSubmitting={overrideSubmitting}
        error={overrideError}
        onClose={() => setOverrideTarget(null)}
        onConfirm={(reason) => {
          if (overrideSourceMember) {
            void recordCheckInForMember(overrideSourceMember, true, reason);
          }
        }}
      />
    </div>
  );
}
