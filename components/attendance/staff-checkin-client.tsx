"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Loader2,
  MapPin,
  Moon,
  QrCode,
  RotateCcw,
  Search,
  SlidersHorizontal,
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

type SemanticTone = "green" | "blue" | "amber" | "red" | "purple" | "neutral";
type AttendanceStateFilter = "all" | "pending" | "present";
type MembershipStateFilter =
  | "all"
  | "active"
  | "expiring"
  | "expired"
  | "upcoming"
  | "none";
type HistoryMethodFilter =
  | "all"
  | "manual"
  | "override"
  | "member_portal"
  | "kiosk_qr"
  | "biometric";
type RegisterSort = "default" | "name" | "latest_checkin" | "expiry";
type HistorySort = "latest" | "earliest" | "name";

const PAGE_BATCH_SIZE = 50;

const TONE_VARS: Record<SemanticTone, CSSProperties> = {
  green: {
    "--tone": "var(--success-foreground)",
    "--tone-solid": "var(--success)",
    "--tone-bg": "var(--success-bg)",
    "--tone-edge": "var(--success-border)",
    "--tone-soft": "color-mix(in srgb, var(--success) 13%, var(--card))",
  } as CSSProperties,
  blue: {
    "--tone": "var(--info-foreground)",
    "--tone-solid": "var(--info)",
    "--tone-bg": "var(--info-bg)",
    "--tone-edge": "var(--info-border)",
    "--tone-soft": "color-mix(in srgb, var(--info) 13%, var(--card))",
  } as CSSProperties,
  amber: {
    "--tone": "var(--warning-foreground)",
    "--tone-solid": "var(--warning)",
    "--tone-bg": "var(--warning-bg)",
    "--tone-edge": "var(--warning-border)",
    "--tone-soft": "color-mix(in srgb, var(--warning) 14%, var(--card))",
  } as CSSProperties,
  red: {
    "--tone": "var(--destructive-foreground)",
    "--tone-solid": "var(--destructive)",
    "--tone-bg": "var(--destructive-bg)",
    "--tone-edge": "var(--destructive-border)",
    "--tone-soft": "color-mix(in srgb, var(--destructive) 13%, var(--card))",
  } as CSSProperties,
  purple: {
    "--tone": "var(--chart-4)",
    "--tone-solid": "var(--chart-4)",
    "--tone-bg": "color-mix(in srgb, var(--chart-4) 11%, var(--card))",
    "--tone-edge": "color-mix(in srgb, var(--chart-4) 30%, var(--border))",
    "--tone-soft": "color-mix(in srgb, var(--chart-4) 14%, var(--card))",
  } as CSSProperties,
  neutral: {
    "--tone": "var(--muted-foreground)",
    "--tone-solid": "var(--border-strong)",
    "--tone-bg": "var(--muted)",
    "--tone-edge": "var(--border)",
    "--tone-soft": "var(--muted)",
  } as CSSProperties,
};

const ATTENDANCE_FILTER_OPTS: Array<{ value: AttendanceStateFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "pending", label: "Not checked in" },
  { value: "present", label: "Present" },
];

const MEMBERSHIP_FILTER_OPTS: Array<{ value: MembershipStateFilter; label: string }> = [
  { value: "all", label: "All plans" },
  { value: "active", label: "Active" },
  { value: "expiring", label: "Expiring soon" },
  { value: "expired", label: "Expired" },
  { value: "upcoming", label: "Upcoming" },
  { value: "none", label: "No plan" },
];

const HISTORY_METHOD_OPTS: Array<{ value: HistoryMethodFilter; label: string }> = [
  { value: "all", label: "All types" },
  { value: "manual", label: "Manual" },
  { value: "override", label: "Override" },
  { value: "member_portal", label: "Member Portal" },
  { value: "kiosk_qr", label: "QR" },
  { value: "biometric", label: "Biometric" },
];

const REGISTER_SORT_OPTS: Array<{ value: RegisterSort; label: string }> = [
  { value: "default", label: "Pending first" },
  { value: "name", label: "Name A–Z" },
  { value: "latest_checkin", label: "Latest check-in" },
  { value: "expiry", label: "Expiring soonest" },
];

const HISTORY_SORT_OPTS: Array<{ value: HistorySort; label: string }> = [
  { value: "latest", label: "Latest first" },
  { value: "earliest", label: "Earliest first" },
  { value: "name", label: "Name A–Z" },
];

function isExpiringSoon(member: AttendanceMember): boolean {
  return (
    member.hasActiveMembership &&
    typeof member.daysLeft === "number" &&
    member.daysLeft >= 0 &&
    member.daysLeft <= 7
  );
}

function getMembershipBucket(member: AttendanceMember): Exclude<MembershipStateFilter, "all"> {
  if (member.status !== "active") return "none";
  if (member.hasActiveMembership) {
    return isExpiringSoon(member) ? "expiring" : "active";
  }
  if (member.isUpcoming) return "upcoming";
  if (member.isExpired) return "expired";
  return "none";
}

function getMemberVisualState(member: AttendanceMember): {
  tone: SemanticTone;
  statusLabel: string;
  expiryText: string;
  expiryToneClass: string;
} {
  if (member.checkedInToday) {
    const baseBucket = getMembershipBucket(member);
    const statusLabel =
      baseBucket === "expiring"
        ? "Expiring soon"
        : baseBucket === "expired"
          ? "Expired"
          : baseBucket === "upcoming"
            ? "Upcoming"
            : baseBucket === "active"
              ? "Active"
              : member.status !== "active"
                ? "Inactive"
                : "No plan";
    const expiryText =
      member.planEndDate
        ? member.isExpired
          ? `Ended ${formatDisplayDate(member.planEndDate)}`
          : formatDisplayDate(member.planEndDate)
        : "—";
    return {
      tone: "green",
      statusLabel,
      expiryText,
      expiryToneClass: "text-text-secondary",
    };
  }

  if (member.status !== "active") {
    return {
      tone: "neutral",
      statusLabel: "Inactive",
      expiryText: member.planEndDate ? formatDisplayDate(member.planEndDate) : "—",
      expiryToneClass: "text-muted-foreground",
    };
  }

  if (member.hasActiveMembership) {
    if (isExpiringSoon(member)) {
      const daysLabel =
        member.daysLeft === 0
          ? "Ends today"
          : `${member.daysLeft}d left`;
      return {
        tone: "amber",
        statusLabel: "Expiring soon",
        expiryText: member.planEndDate
          ? `${daysLabel} · ${formatDisplayDate(member.planEndDate)}`
          : daysLabel,
        expiryToneClass: "text-warning-foreground",
      };
    }
    return {
      tone: "blue",
      statusLabel: "Active",
      expiryText: member.planEndDate ? formatDisplayDate(member.planEndDate) : "—",
      expiryToneClass: "text-text-secondary",
    };
  }

  if (member.isUpcoming) {
    return {
      tone: "blue",
      statusLabel: "Upcoming",
      expiryText: member.planStartDate
        ? `Starts ${formatDisplayDate(member.planStartDate)}`
        : "Future start",
      expiryToneClass: "text-info-foreground",
    };
  }

  if (member.isExpired) {
    const overdueDays =
      typeof member.daysLeft === "number" && member.daysLeft < 0
        ? Math.abs(member.daysLeft)
        : null;
    return {
      tone: "red",
      statusLabel: "Expired",
      expiryText: overdueDays
        ? `Expired ${overdueDays}d ago`
        : member.planEndDate
          ? `Ended ${formatDisplayDate(member.planEndDate)}`
          : "Expired",
      expiryToneClass: "text-destructive-foreground",
    };
  }

  return {
    tone: "neutral",
    statusLabel: "No plan",
    expiryText: "—",
    expiryToneClass: "text-muted-foreground",
  };
}

function VisitPeriodBadge({ period }: { period: VisitPeriod | null }) {
  if (!period) return null;

  if (period === "Morning") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-semibold bg-warning-bg text-warning-foreground border border-warning-border shrink-0">
        <Sunrise className="w-3 h-3" aria-hidden="true" />
        Morning
      </span>
    );
  }

  if (period === "Afternoon") {
    return (
      <span
        style={{
          backgroundColor: "color-mix(in srgb, var(--chart-3) 14%, var(--card))",
          borderColor: "color-mix(in srgb, var(--chart-3) 34%, var(--border))",
          color: "var(--warning-foreground)",
        }}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-semibold border shrink-0"
      >
        <Sun className="w-3 h-3" aria-hidden="true" />
        Afternoon
      </span>
    );
  }

  return (
    <span
      style={{
        backgroundColor: "color-mix(in srgb, var(--chart-4) 12%, var(--card))",
        borderColor: "color-mix(in srgb, var(--chart-4) 30%, var(--border))",
        color: "var(--chart-4)",
      }}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-semibold border shrink-0"
    >
      <Moon className="w-3 h-3" aria-hidden="true" />
      Evening
    </span>
  );
}

function MemberAvatar({
  fullName,
  avatarUrl,
  tone = "blue",
  sizeClass = "w-9 h-9 rounded-[10px]",
}: {
  fullName: string;
  avatarUrl?: string | null;
  tone?: SemanticTone;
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
      style={{
        ...TONE_VARS[tone],
        backgroundColor: "var(--tone-soft)",
        borderColor: "var(--tone-edge)",
        color: "var(--tone)",
      }}
      className={`${sizeClass} border font-bold text-[12px] flex items-center justify-center shrink-0`}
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
  const compactQuery = normalized.replace(/[\s+()-]/g, "");
  const compactPhone = fields.phone.replace(/[\s+()-]/g, "").toLowerCase();
  return (
    fields.fullName.toLowerCase().includes(normalized) ||
    fields.phone.toLowerCase().includes(normalized) ||
    (compactQuery.length > 0 && compactPhone.includes(compactQuery)) ||
    fields.id.toLowerCase().includes(normalized)
  );
}

function shortenBranchName(name: string): string {
  return name.replace(/\s+Branch$/i, "");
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
  const filterWrapRef = useRef<HTMLDivElement>(null);

  const [viewMode, setViewMode] = useState<"checkin" | "history">(initialView);
  const [searchQuery, setSearchQuery] = useState("");
  const [branchFilter, setBranchFilter] = useState<string>("all");

  // Applied filter & sort state (Quick Check-In & History)
  const [attendanceFilter, setAttendanceFilter] = useState<AttendanceStateFilter>("all");
  const [membershipFilter, setMembershipFilter] = useState<MembershipStateFilter>("all");
  const [historyMethodFilter, setHistoryMethodFilter] = useState<HistoryMethodFilter>("all");
  const [registerSort, setRegisterSort] = useState<RegisterSort>("default");
  const [historySort, setHistorySort] = useState<HistorySort>("latest");

  // Draft state inside filter popover / bottom sheet
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftBranch, setDraftBranch] = useState<string>("all");
  const [draftAttendance, setDraftAttendance] = useState<AttendanceStateFilter>("all");
  const [draftMembership, setDraftMembership] = useState<MembershipStateFilter>("all");
  const [draftHistoryMethod, setDraftHistoryMethod] = useState<HistoryMethodFilter>("all");
  const [draftRegisterSort, setDraftRegisterSort] = useState<RegisterSort>("default");
  const [draftHistorySort, setDraftHistorySort] = useState<HistorySort>("latest");

  // Progressive list limits for snappy mobile scrolling
  const [registerLimit, setRegisterLimit] = useState(PAGE_BATCH_SIZE);
  const [historyLimit, setHistoryLimit] = useState(PAGE_BATCH_SIZE);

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

  // Close filter popover/sheet on Escape or outside click (desktop popover)
  useEffect(() => {
    if (!filtersOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setFiltersOpen(false);
      }
    }
    function onMouseDown(e: MouseEvent) {
      if (
        filterWrapRef.current &&
        !filterWrapRef.current.contains(e.target as Node)
      ) {
        setFiltersOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [filtersOpen]);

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

  const branchScopedMembers = useMemo(() => {
    if (!hasMultipleBranches || branchFilter === "all") return resolvedMembers;
    return resolvedMembers.filter((m) => m.branchId === branchFilter);
  }, [resolvedMembers, hasMultipleBranches, branchFilter]);

  const registerStats = useMemo(() => {
    let present = 0;
    let ready = 0;
    let expiring = 0;
    let expired = 0;
    let upcoming = 0;
    let noPlan = 0;

    for (const m of branchScopedMembers) {
      if (m.checkedInToday) present += 1;
      const bucket = getMembershipBucket(m);
      if (m.hasActiveMembership && !m.checkedInToday && m.status === "active") {
        ready += 1;
      }
      if (bucket === "expiring") expiring += 1;
      else if (bucket === "expired") expired += 1;
      else if (bucket === "upcoming") upcoming += 1;
      else if (bucket === "none") noPlan += 1;
    }

    return {
      total: branchScopedMembers.length,
      present,
      ready,
      expiring,
      expired,
      upcoming,
      noPlan,
    };
  }, [branchScopedMembers]);

  // Filter pool counts inside popover/sheet (computed against draft branch)
  const draftBranchMembers = useMemo(() => {
    if (!hasMultipleBranches || draftBranch === "all") return resolvedMembers;
    return resolvedMembers.filter((m) => m.branchId === draftBranch);
  }, [resolvedMembers, hasMultipleBranches, draftBranch]);

  const filteredMembers = useMemo(() => {
    const matched = branchScopedMembers.filter((m) => {
      if (attendanceFilter === "present" && !m.checkedInToday) return false;
      if (attendanceFilter === "pending" && m.checkedInToday) return false;
      if (membershipFilter !== "all" && getMembershipBucket(m) !== membershipFilter) {
        return false;
      }
      return matchesSearchQuery(searchQuery, {
        fullName: m.fullName,
        phone: m.phone,
        id: m.id,
      });
    });

    return matched.sort((a, b) => {
      if (registerSort === "name") {
        return a.fullName.localeCompare(b.fullName);
      }
      if (registerSort === "latest_checkin") {
        const aTime = a.checkInTime || "";
        const bTime = b.checkInTime || "";
        if (aTime !== bTime) return bTime.localeCompare(aTime);
        return a.fullName.localeCompare(b.fullName);
      }
      if (registerSort === "expiry") {
        const aEnd = a.planEndDate || "9999-12-31";
        const bEnd = b.planEndDate || "9999-12-31";
        if (aEnd !== bEnd) return aEnd.localeCompare(bEnd);
        return a.fullName.localeCompare(b.fullName);
      }
      return (
        Number(a.checkedInToday) - Number(b.checkedInToday) ||
        a.fullName.localeCompare(b.fullName)
      );
    });
  }, [
    branchScopedMembers,
    attendanceFilter,
    membershipFilter,
    searchQuery,
    registerSort,
  ]);

  const presentTodayCount = registerStats.present;

  // Today's recent check-ins derived strictly from resolvedMembers (works even when History is on a past date)
  const todayRecentCheckIns = useMemo(() => {
    const overrideLookup = new Map<string, boolean>();
    if (selectedDate === todayDate) {
      initialLiveCheckIns.forEach((item) => {
        if (!removedAttendanceIds.has(item.id)) {
          overrideLookup.set(item.memberId, item.isOverride);
        }
      });
    }
    Object.values(addedCheckIns).forEach((item) => {
      if (!removedAttendanceIds.has(item.id)) {
        overrideLookup.set(item.memberId, item.isOverride);
      }
    });

    return branchScopedMembers
      .filter((m) => m.checkedInToday && Boolean(m.checkInTime))
      .sort((a, b) => (b.checkInTime || "").localeCompare(a.checkInTime || ""))
      .slice(0, 5)
      .map((m) => ({
        id: m.attendanceId || m.id,
        memberId: m.id,
        fullName: m.fullName,
        checkInTime: m.checkInTime || "",
        isOverride: Boolean(overrideLookup.get(m.id)),
      }));
  }, [
    branchScopedMembers,
    selectedDate,
    todayDate,
    initialLiveCheckIns,
    removedAttendanceIds,
    addedCheckIns,
  ]);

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

  const branchScopedHistory = useMemo(() => {
    if (!hasMultipleBranches || branchFilter === "all") return historyRecords;
    return historyRecords.filter(
      (item) => !item.branchId || item.branchId === branchFilter
    );
  }, [historyRecords, hasMultipleBranches, branchFilter]);

  const draftBranchHistory = useMemo(() => {
    if (!hasMultipleBranches || draftBranch === "all") return historyRecords;
    return historyRecords.filter(
      (item) => !item.branchId || item.branchId === draftBranch
    );
  }, [historyRecords, hasMultipleBranches, draftBranch]);

  const filteredHistory = useMemo(() => {
    const matched = branchScopedHistory.filter((item) => {
      if (historyMethodFilter !== "all") {
        if (historyMethodFilter === "override") {
          if (!item.isOverride) return false;
        } else if (historyMethodFilter === "manual") {
          if (item.checkInMethod !== "staff_manual" || item.isOverride) return false;
        } else if (item.checkInMethod !== historyMethodFilter) {
          return false;
        }
      }
      return matchesSearchQuery(searchQuery, {
        fullName: item.memberName,
        phone: item.memberPhone,
        id: item.memberId,
      });
    });

    return matched.sort((a, b) => {
      if (historySort === "earliest") {
        return a.checkInTime.localeCompare(b.checkInTime);
      }
      if (historySort === "name") {
        return a.memberName.localeCompare(b.memberName);
      }
      return b.checkInTime.localeCompare(a.checkInTime);
    });
  }, [branchScopedHistory, historyMethodFilter, searchQuery, historySort]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];

    if (hasMultipleBranches && branchFilter !== "all") {
      const bName = branches.find((b) => b.id === branchFilter)?.name || "Branch";
      chips.push({
        id: "branch",
        label: shortenBranchName(bName),
        onRemove: () => setBranchFilter("all"),
      });
    }

    if (viewMode === "checkin") {
      if (attendanceFilter !== "all") {
        const opt = ATTENDANCE_FILTER_OPTS.find((o) => o.value === attendanceFilter);
        chips.push({
          id: "attendance",
          label: opt?.label || attendanceFilter,
          onRemove: () => setAttendanceFilter("all"),
        });
      }
      if (membershipFilter !== "all") {
        const opt = MEMBERSHIP_FILTER_OPTS.find((o) => o.value === membershipFilter);
        chips.push({
          id: "membership",
          label: opt?.label || membershipFilter,
          onRemove: () => setMembershipFilter("all"),
        });
      }
      if (registerSort !== "default") {
        const opt = REGISTER_SORT_OPTS.find((o) => o.value === registerSort);
        chips.push({
          id: "sort",
          label: opt?.label || registerSort,
          onRemove: () => setRegisterSort("default"),
        });
      }
    } else {
      if (historyMethodFilter !== "all") {
        const opt = HISTORY_METHOD_OPTS.find((o) => o.value === historyMethodFilter);
        chips.push({
          id: "method",
          label: opt?.label || historyMethodFilter,
          onRemove: () => setHistoryMethodFilter("all"),
        });
      }
      if (historySort !== "latest") {
        const opt = HISTORY_SORT_OPTS.find((o) => o.value === historySort);
        chips.push({
          id: "hsort",
          label: opt?.label || historySort,
          onRemove: () => setHistorySort("latest"),
        });
      }
    }

    return chips;
  }, [
    hasMultipleBranches,
    branchFilter,
    branches,
    viewMode,
    attendanceFilter,
    membershipFilter,
    registerSort,
    historyMethodFilter,
    historySort,
  ]);

  const activeFilterCount = activeFilterChips.length;
  const hasQueryOrFilters = activeFilterCount > 0 || searchQuery.trim().length > 0;

  const currentBranchSubtitle = useMemo(() => {
    if (!hasMultipleBranches) return "";
    if (branchFilter === "all") return "All branches";
    const found = branches.find((b) => b.id === branchFilter);
    return found ? shortenBranchName(found.name) : "All branches";
  }, [hasMultipleBranches, branchFilter, branches]);

  const openFilters = () => {
    if (filtersOpen) {
      setFiltersOpen(false);
      return;
    }
    setDraftBranch(branchFilter);
    setDraftAttendance(attendanceFilter);
    setDraftMembership(membershipFilter);
    setDraftHistoryMethod(historyMethodFilter);
    setDraftRegisterSort(registerSort);
    setDraftHistorySort(historySort);
    setFiltersOpen(true);
  };

  const applyFilters = () => {
    setBranchFilter(draftBranch);
    if (viewMode === "checkin") {
      setAttendanceFilter(draftAttendance);
      setMembershipFilter(draftMembership);
      setRegisterSort(draftRegisterSort);
      setRegisterLimit(PAGE_BATCH_SIZE);
    } else {
      setHistoryMethodFilter(draftHistoryMethod);
      setHistorySort(draftHistorySort);
      setHistoryLimit(PAGE_BATCH_SIZE);
    }
    setFiltersOpen(false);
  };

  const resetDraftFilters = () => {
    setDraftBranch("all");
    setDraftAttendance("all");
    setDraftMembership("all");
    setDraftHistoryMethod("all");
    setDraftRegisterSort("default");
    setDraftHistorySort("latest");
  };

  const clearAllFilters = () => {
    setSearchQuery("");
    setBranchFilter("all");
    setAttendanceFilter("all");
    setMembershipFilter("all");
    setHistoryMethodFilter("all");
    setRegisterSort("default");
    setHistorySort("latest");
    setRegisterLimit(PAGE_BATCH_SIZE);
    setHistoryLimit(PAGE_BATCH_SIZE);
    setFiltersOpen(false);
  };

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

    if (
      member.status !== "active" ||
      (!member.hasActiveMembership && !member.isExpired && !member.isUpcoming)
    ) {
      setFeedbackBanner({
        type: "error",
        message:
          member.status !== "active"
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
    setHistoryLimit(PAGE_BATCH_SIZE);
    router.push(`/app/${gymId}/attendance?date=${targetDate}&view=history`, {
      scroll: false,
    });
  };

  const overrideSourceMember = useMemo(() => {
    if (!overrideTarget) return null;
    return resolvedMembers.find((m) => m.id === overrideTarget.id) || null;
  }, [overrideTarget, resolvedMembers]);

  const visibleMembers = filteredMembers.slice(0, registerLimit);
  const remainingMembers = Math.max(0, filteredMembers.length - visibleMembers.length);

  const visibleHistory = filteredHistory.slice(0, historyLimit);
  const remainingHistory = Math.max(0, filteredHistory.length - visibleHistory.length);

  const countForHistoryMethod = (method: HistoryMethodFilter) => {
    if (method === "all") return draftBranchHistory.length;
    if (method === "override") return draftBranchHistory.filter((i) => i.isOverride).length;
    if (method === "manual") {
      return draftBranchHistory.filter(
        (i) => i.checkInMethod === "staff_manual" && !i.isOverride
      ).length;
    }
    return draftBranchHistory.filter((i) => i.checkInMethod === method).length;
  };

  return (
    <div className="space-y-2.5 sm:space-y-3 min-w-0">
      {/* Compact Header — Desktop date + branch context; Mobile present badge */}
      <header className="flex items-center justify-between gap-2.5 min-w-0">
        <div className="min-w-0">
          <h1 className="text-[20px] sm:text-[23px] font-bold tracking-[-0.025em] text-foreground leading-tight truncate">
            Attendance
          </h1>
          <p className="hidden md:block text-[12.5px] text-muted-foreground leading-snug truncate mt-0.5">
            {formatFullDateWithWeekdayIST(todayDate)}
            {currentBranchSubtitle ? ` · ${currentBranchSubtitle}` : ""}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Mobile compact Today's present badge */}
          <span
            style={{
              ...TONE_VARS.purple,
              backgroundColor: "var(--tone-bg)",
              borderColor: "var(--tone-edge)",
              color: "var(--tone)",
            }}
            aria-label={`${presentTodayCount} present today`}
            className="md:hidden inline-flex items-center gap-1.5 h-[32px] px-2.5 rounded-full border text-[12.5px] font-semibold whitespace-nowrap tabular-nums"
          >
            <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <strong className="font-bold text-foreground">{presentTodayCount}</strong>
            <span>Present</span>
          </span>

          {/* Preserved Dynamic QR Attendance coming-soon trigger */}
          <button
            type="button"
            onClick={() => setIsQrModalOpen(true)}
            aria-label="Dynamic QR Attendance — Coming Soon"
            className="min-h-[38px] sm:min-h-[36px] px-2.5 sm:px-3 rounded-[10px] border border-border bg-card hover:bg-hover hover:border-border-strong text-foreground inline-flex items-center justify-center gap-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <QrCode className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">QR</span>
          </button>
        </div>
      </header>

      {/* Main Responsive Layout: 68% Workspace | 32% Desktop-only Analytics Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,68fr)_minmax(290px,32fr)] gap-4 items-start min-w-0">
        {/* LEFT COLUMN: Register / History */}
        <div className="flex flex-col gap-2 min-w-0">
          {/* Compact Segmented Switcher (full-width on mobile & desktop left column) */}
          <div
            role="tablist"
            aria-label="Attendance views"
            className="grid grid-cols-2 gap-[3px] p-[3px] min-h-[40px] rounded-[11px] bg-muted border border-border"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "checkin"}
              onClick={() => {
                setViewMode("checkin");
                setFiltersOpen(false);
              }}
              className={`min-h-[34px] px-2.5 rounded-[8px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewMode === "checkin"
                  ? "bg-card text-foreground shadow-[var(--shadow-card)] border border-border/80"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Quick Check-In</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={viewMode === "history"}
              onClick={() => {
                setViewMode("history");
                setFiltersOpen(false);
              }}
              className={`min-h-[34px] px-2.5 rounded-[8px] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewMode === "history"
                  ? "bg-card text-foreground shadow-[var(--shadow-card)] border border-border/80"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">History</span>
            </button>
          </div>

          {/* Sticky Search + Filters + Optional History Date Bar */}
          <div className="sticky top-0 z-10 bg-canvas py-1.5 space-y-2">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(220px,1fr)_auto_auto] gap-2 items-center">
              {/* Search */}
              <div className="relative min-w-0">
                <Search
                  className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setRegisterLimit(PAGE_BATCH_SIZE);
                    setHistoryLimit(PAGE_BATCH_SIZE);
                  }}
                  placeholder="Name or phone"
                  aria-label="Search attendance members by name or phone"
                  className="w-full h-[42px] pl-9 pr-8 rounded-[11px] border border-border bg-card text-[14px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/45 focus:border-border-strong transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    className="p-1 rounded-md text-muted-foreground hover:text-foreground absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Filters Trigger + Responsive Popover (lg+) / Bottom Sheet (<lg) */}
              <div ref={filterWrapRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={openFilters}
                  aria-expanded={filtersOpen}
                  aria-haspopup="dialog"
                  className={`inline-flex items-center justify-center gap-1.5 h-[42px] px-3 rounded-[11px] border text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    activeFilterCount > 0 || filtersOpen
                      ? "bg-primary/10 border-primary/40 text-primary"
                      : "bg-card border-border text-foreground hover:bg-hover hover:border-border-strong"
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[19px] h-[19px] px-1 rounded-full bg-primary text-primary-foreground text-[11.5px] font-bold tabular-nums leading-none">
                      {activeFilterCount}
                    </span>
                  )}
                </button>

                {filtersOpen && (
                  <>
                    {/* Mobile backdrop */}
                    <div
                      aria-hidden="true"
                      onClick={() => setFiltersOpen(false)}
                      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-[1px] lg:hidden"
                    />

                    <div
                      role="dialog"
                      aria-label="Filter and sort attendance"
                      className="fixed inset-x-0 bottom-0 z-[71] max-h-[82dvh] flex flex-col rounded-t-[18px] border border-border bg-popover shadow-[var(--shadow-popover)] pb-[env(safe-area-inset-bottom)] lg:absolute lg:inset-auto lg:left-0 lg:top-[calc(100%+6px)] lg:z-40 lg:w-[360px] lg:max-h-[70vh] lg:rounded-[14px] lg:pb-0"
                    >
                      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-divider shrink-0">
                        <strong className="text-[14.5px] font-bold text-foreground">
                          Filters &amp; sort
                        </strong>
                        <button
                          type="button"
                          onClick={() => setFiltersOpen(false)}
                          aria-label="Close filters"
                          className="w-8 h-8 rounded-lg bg-muted hover:bg-hover text-muted-foreground hover:text-foreground inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="p-4 space-y-3.5 overflow-y-auto flex-1 min-h-0">
                        {/* Branch filter (multi-branch only) */}
                        {hasMultipleBranches && (
                          <div className="space-y-1.5">
                            <span className="block text-[11.5px] font-bold uppercase tracking-[0.04em] text-muted-foreground">
                              Branch
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                aria-pressed={draftBranch === "all"}
                                onClick={() => setDraftBranch("all")}
                                className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-[9px] border text-[12.5px] font-medium transition-colors cursor-pointer ${
                                  draftBranch === "all"
                                    ? "bg-primary/10 border-primary/40 text-primary font-semibold"
                                    : "bg-card-elevated border-border text-text-secondary hover:text-foreground hover:border-border-strong"
                                }`}
                              >
                                All Branches
                              </button>
                              {branches.map((b) => (
                                <button
                                  key={b.id}
                                  type="button"
                                  aria-pressed={draftBranch === b.id}
                                  onClick={() => setDraftBranch(b.id)}
                                  className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-[9px] border text-[12.5px] font-medium transition-colors cursor-pointer ${
                                    draftBranch === b.id
                                      ? "bg-primary/10 border-primary/40 text-primary font-semibold"
                                      : "bg-card-elevated border-border text-text-secondary hover:text-foreground hover:border-border-strong"
                                  }`}
                                >
                                  {shortenBranchName(b.name)}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {viewMode === "checkin" ? (
                          <>
                            <div className="space-y-1.5">
                              <span className="block text-[11.5px] font-bold uppercase tracking-[0.04em] text-muted-foreground">
                                Attendance status
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {ATTENDANCE_FILTER_OPTS.map((opt) => {
                                  const count =
                                    opt.value === "all"
                                      ? draftBranchMembers.length
                                      : opt.value === "present"
                                        ? draftBranchMembers.filter((m) => m.checkedInToday)
                                            .length
                                        : draftBranchMembers.filter((m) => !m.checkedInToday)
                                            .length;
                                  const active = draftAttendance === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => setDraftAttendance(opt.value)}
                                      className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-[9px] border text-[12.5px] transition-colors cursor-pointer ${
                                        active
                                          ? "bg-primary/10 border-primary/40 text-primary font-semibold"
                                          : "bg-card-elevated border-border text-text-secondary hover:text-foreground hover:border-border-strong font-medium"
                                      }`}
                                    >
                                      <span>{opt.label}</span>
                                      <b className="tabular-nums text-[11.5px] opacity-85">
                                        {count}
                                      </b>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <span className="block text-[11.5px] font-bold uppercase tracking-[0.04em] text-muted-foreground">
                                Membership status
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {MEMBERSHIP_FILTER_OPTS.map((opt) => {
                                  const count =
                                    opt.value === "all"
                                      ? draftBranchMembers.length
                                      : draftBranchMembers.filter(
                                          (m) => getMembershipBucket(m) === opt.value
                                        ).length;
                                  const active = draftMembership === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => setDraftMembership(opt.value)}
                                      className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-[9px] border text-[12.5px] transition-colors cursor-pointer ${
                                        active
                                          ? "bg-primary/10 border-primary/40 text-primary font-semibold"
                                          : "bg-card-elevated border-border text-text-secondary hover:text-foreground hover:border-border-strong font-medium"
                                      }`}
                                    >
                                      <span>{opt.label}</span>
                                      <b className="tabular-nums text-[11.5px] opacity-85">
                                        {count}
                                      </b>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <span className="block text-[11.5px] font-bold uppercase tracking-[0.04em] text-muted-foreground">
                                Sorting
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {REGISTER_SORT_OPTS.map((opt) => {
                                  const active = draftRegisterSort === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => setDraftRegisterSort(opt.value)}
                                      className={`inline-flex items-center min-h-[34px] px-2.5 rounded-[9px] border text-[12.5px] transition-colors cursor-pointer ${
                                        active
                                          ? "bg-primary/10 border-primary/40 text-primary font-semibold"
                                          : "bg-card-elevated border-border text-text-secondary hover:text-foreground hover:border-border-strong font-medium"
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="space-y-1.5">
                              <span className="block text-[11.5px] font-bold uppercase tracking-[0.04em] text-muted-foreground">
                                Check-in type
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {HISTORY_METHOD_OPTS.map((opt) => {
                                  const count = countForHistoryMethod(opt.value);
                                  const active = draftHistoryMethod === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => setDraftHistoryMethod(opt.value)}
                                      className={`inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-[9px] border text-[12.5px] transition-colors cursor-pointer ${
                                        active
                                          ? "bg-primary/10 border-primary/40 text-primary font-semibold"
                                          : "bg-card-elevated border-border text-text-secondary hover:text-foreground hover:border-border-strong font-medium"
                                      }`}
                                    >
                                      <span>{opt.label}</span>
                                      <b className="tabular-nums text-[11.5px] opacity-85">
                                        {count}
                                      </b>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <span className="block text-[11.5px] font-bold uppercase tracking-[0.04em] text-muted-foreground">
                                Sorting
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {HISTORY_SORT_OPTS.map((opt) => {
                                  const active = draftHistorySort === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => setDraftHistorySort(opt.value)}
                                      className={`inline-flex items-center min-h-[34px] px-2.5 rounded-[9px] border text-[12.5px] transition-colors cursor-pointer ${
                                        active
                                          ? "bg-primary/10 border-primary/40 text-primary font-semibold"
                                          : "bg-card-elevated border-border text-text-secondary hover:text-foreground hover:border-border-strong font-medium"
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </>
                        )}
                      </div>

                      <div className="grid grid-cols-[1fr_1.5fr] gap-2 p-3 border-t border-divider shrink-0">
                        <button
                          type="button"
                          onClick={resetDraftFilters}
                          className="min-h-[40px] rounded-[10px] border border-border bg-card hover:bg-hover text-[13px] font-semibold text-foreground transition-colors cursor-pointer"
                        >
                          Reset
                        </button>
                        <button
                          type="button"
                          onClick={applyFilters}
                          className="min-h-[40px] rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-[13px] font-semibold transition-colors cursor-pointer"
                        >
                          Apply filters
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Desktop inline count + Reset */}
              <div className="hidden lg:flex items-center justify-end gap-2.5 text-[12.5px] text-muted-foreground whitespace-nowrap">
                <span className="tabular-nums">
                  {viewMode === "checkin"
                    ? `${filteredMembers.length} ${
                        filteredMembers.length === 1 ? "member" : "members"
                      }`
                    : `${filteredHistory.length} ${
                        filteredHistory.length === 1 ? "check-in" : "check-ins"
                      }`}
                </span>
                {hasQueryOrFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* History Date Controls */}
            {viewMode === "history" && (
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => handleNavigateHistoryDate(todayDate)}
                  aria-pressed={selectedDate === todayDate}
                  className={`flex-1 sm:flex-none min-h-[38px] px-3.5 rounded-[9px] text-[12.5px] font-semibold border transition-colors cursor-pointer ${
                    selectedDate === todayDate
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-text-secondary border-border hover:bg-hover hover:text-foreground"
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigateHistoryDate(yesterdayDate)}
                  aria-pressed={selectedDate === yesterdayDate}
                  className={`flex-1 sm:flex-none min-h-[38px] px-3.5 rounded-[9px] text-[12.5px] font-semibold border transition-colors cursor-pointer ${
                    selectedDate === yesterdayDate
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-text-secondary border-border hover:bg-hover hover:text-foreground"
                  }`}
                >
                  Yesterday
                </button>

                <div
                  onClick={() => dateInputRef.current?.showPicker?.()}
                  className={`relative min-h-[38px] px-3 rounded-[9px] border inline-flex items-center gap-1.5 cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-ring shrink-0 ${
                    selectedDate !== todayDate && selectedDate !== yesterdayDate
                      ? "bg-primary/10 border-primary/40 text-primary"
                      : "bg-card border-border text-foreground hover:bg-hover"
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline text-[12.5px] font-semibold whitespace-nowrap">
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
            )}
          </div>

          {/* Active filter pills & compact checked-in summary strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[12px]">
            {viewMode === "checkin" ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-success-foreground tabular-nums">
                <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{presentTodayCount}</span> checked in today
              </span>
            ) : (
              <span className="text-muted-foreground font-medium tabular-nums">
                {formatShortWeekdayDateIST(selectedDate)} · {filteredHistory.length}{" "}
                {filteredHistory.length === 1 ? "check-in" : "check-ins"}
              </span>
            )}

            <div className="flex items-center gap-2 lg:hidden text-muted-foreground tabular-nums">
              {viewMode === "checkin" && (
                <span>
                  {filteredMembers.length}{" "}
                  {filteredMembers.length === 1 ? "member" : "members"}
                </span>
              )}
              {hasQueryOrFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="font-semibold text-primary hover:underline cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {activeFilterChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={chip.onRemove}
                  aria-label={`Remove ${chip.label} filter`}
                  className="inline-flex items-center gap-1 h-[25px] px-2.5 rounded-full bg-primary/10 border border-primary/25 text-primary text-[12px] font-semibold hover:bg-primary/15 transition-colors cursor-pointer"
                >
                  <span>{chip.label}</span>
                  <X className="w-3 h-3 shrink-0" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-[12px] font-semibold text-muted-foreground hover:text-foreground px-1 cursor-pointer"
              >
                Clear all
              </button>
            </div>
          )}

          {/* Inline Feedback Banner */}
          {feedbackBanner && (
            <div
              role="status"
              className={`rounded-[10px] border px-3 py-2 flex items-center justify-between gap-2 text-[12.5px] ${
                feedbackBanner.type === "error"
                  ? "border-destructive-border bg-destructive-bg text-destructive-foreground"
                  : "border-success-border bg-success-bg text-success-foreground"
              }`}
            >
              <span className="font-medium leading-snug">{feedbackBanner.message}</span>
              <button
                type="button"
                onClick={() => setFeedbackBanner(null)}
                aria-label="Dismiss message"
                className="p-1 rounded-md hover:bg-hover cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* VIEW 04-A: QUICK CHECK-IN REGISTER */}
          {viewMode === "checkin" && (
            <>
              {filteredMembers.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-border bg-card px-4 py-7 text-center space-y-2">
                  <p className="text-[14px] font-semibold text-foreground">
                    {initialMembers.length === 0
                      ? "No members registered yet"
                      : "No matching members found"}
                  </p>
                  <p className="text-[12.5px] text-muted-foreground max-w-xs mx-auto">
                    {initialMembers.length === 0
                      ? "Members assigned to this branch will appear here for quick check-in."
                      : "Try a different name, phone number, or reset active filters."}
                  </p>
                  {hasQueryOrFilters && (
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="mt-1 inline-flex items-center min-h-[36px] px-3 rounded-[9px] border border-border bg-card-elevated hover:bg-hover text-[12.5px] font-semibold text-foreground cursor-pointer"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5 sm:gap-2 pb-2">
                  {visibleMembers.map((member) => {
                    const isPending = Boolean(pendingMemberIds[member.id]);
                    const needsOverride = !member.hasActiveMembership;
                    const isRestricted =
                      needsOverride &&
                      (!canOverride ||
                        !member.isExpired ||
                        member.status !== "active");
                    const visual = getMemberVisualState(member);
                    const branchLabel =
                      hasMultipleBranches && member.branchName
                        ? shortenBranchName(member.branchName)
                        : "";
                    const mobilePlanSummary =
                      member.planName ||
                      (member.isUpcoming
                        ? "Upcoming"
                        : member.isExpired
                          ? "Expired"
                          : member.status !== "active"
                            ? "Inactive"
                            : "No plan");

                    return (
                      <article
                        key={member.id}
                        style={{
                          ...TONE_VARS[visual.tone],
                          borderLeftColor: "var(--tone-solid)",
                          background: member.checkedInToday
                            ? "linear-gradient(120deg, var(--success-bg) 0%, var(--card) 60%)"
                            : undefined,
                        }}
                        className="group min-w-0 rounded-[12px] border border-border border-l-[3px] bg-card hover:border-border-strong px-2.5 py-2 sm:px-3.5 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-3 lg:grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1.15fr)_minmax(96px,0.7fr)_auto] transition-colors"
                      >
                        {/* Member Identity */}
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <MemberAvatar
                            fullName={member.fullName}
                            avatarUrl={member.avatarUrl}
                            tone={visual.tone}
                            sizeClass="w-8 h-8 min-[360px]:w-9 min-[360px]:h-9 rounded-[9px]"
                          />
                          <div className="min-w-0 flex-1">
                            <Link
                              href={`/app/${gymId}/members/${member.id}`}
                              className="block text-[14px] sm:text-[14.5px] font-semibold text-foreground hover:underline leading-tight truncate"
                            >
                              {member.fullName}
                            </Link>
                            <p className="text-[12px] text-muted-foreground leading-snug truncate mt-0.5 tabular-nums">
                              {member.phone || "No phone"}
                              {branchLabel ? ` · ${branchLabel}` : ""}
                              <span className="lg:hidden">
                                {" · "}
                                <span
                                  style={{
                                    color:
                                      visual.tone === "neutral"
                                        ? undefined
                                        : "var(--tone)",
                                  }}
                                  className="font-semibold"
                                >
                                  {mobilePlanSummary}
                                </span>
                              </span>
                            </p>
                          </div>
                        </div>

                        {/* Desktop Plan + Status Chip */}
                        <div className="hidden lg:flex items-center gap-1.5 min-w-0 flex-wrap">
                          <span className="text-[13px] font-medium text-foreground truncate max-w-[160px]">
                            {member.planName ||
                              (member.isUpcoming
                                ? "Upcoming plan"
                                : member.isExpired
                                  ? "Expired plan"
                                  : "No active plan")}
                          </span>
                          <span
                            style={{
                              backgroundColor: "var(--tone-bg)",
                              borderColor: "var(--tone-edge)",
                              color: "var(--tone)",
                            }}
                            className="inline-flex items-center px-2 py-0.5 rounded-full border text-[11.5px] font-semibold leading-none whitespace-nowrap"
                          >
                            {visual.statusLabel}
                          </span>
                        </div>

                        {/* Desktop Expiry Info */}
                        <div
                          className={`hidden lg:block text-[12px] font-medium tabular-nums truncate ${visual.expiryToneClass}`}
                        >
                          {visual.expiryText}
                        </div>

                        {/* Right Action (44px accessible touch target) */}
                        <div className="shrink-0 flex items-center justify-end">
                          {member.checkedInToday ? (
                            <div className="min-h-[42px] min-w-[78px] sm:min-w-[110px] px-2 sm:px-3 flex flex-col items-end justify-center text-right">
                              <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-success-foreground leading-tight whitespace-nowrap">
                                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Present</span>
                              </span>
                              {member.checkInTime && (
                                <span className="text-[11.5px] text-text-secondary tabular-nums leading-tight mt-0.5">
                                  {formatAttendanceTimeIST(member.checkInTime)}
                                </span>
                              )}
                            </div>
                          ) : member.isUpcoming ? (
                            <button
                              type="button"
                              onClick={() => handleTapCheckIn(member)}
                              className="min-h-[40px] px-2.5 sm:min-w-[110px] rounded-[10px] border border-info-border bg-info-bg text-info-foreground text-[12px] font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                            >
                              <span className="sm:hidden">Upcoming</span>
                              <span className="hidden sm:inline">
                                Starts {member.planStartDate || "later"}
                              </span>
                            </button>
                          ) : isRestricted ? (
                            <button
                              type="button"
                              onClick={() => handleTapCheckIn(member)}
                              className={`min-h-[36px] min-w-[72px] sm:min-w-[96px] px-2.5 rounded-[9px] border text-[12px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                                member.isExpired
                                  ? "bg-destructive-bg border-destructive-border text-destructive-foreground"
                                  : "bg-muted border-border text-muted-foreground"
                              }`}
                            >
                              <span>
                                {member.status !== "active"
                                  ? "Inactive"
                                  : member.isExpired
                                    ? "Expired"
                                    : "No Plan"}
                              </span>
                            </button>
                          ) : needsOverride ? (
                            <button
                              type="button"
                              onClick={() => handleTapCheckIn(member)}
                              title="Membership expired · Click for manual override"
                              className="min-h-[42px] min-w-[82px] sm:min-w-[110px] px-2.5 sm:px-3 rounded-[10px] border border-warning-border bg-warning-bg text-warning-foreground hover:border-warning text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Override</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleTapCheckIn(member)}
                              disabled={isPending}
                              aria-busy={isPending}
                              className="min-h-[42px] min-w-[82px] sm:min-w-[110px] px-2.5 sm:px-3.5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card"
                            >
                              {isPending ? (
                                <>
                                  <Loader2
                                    className="w-3.5 h-3.5 animate-spin shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="sm:hidden">Checking...</span>
                                  <span className="hidden sm:inline">Checking In...</span>
                                </>
                              ) : (
                                <span>Check In</span>
                              )}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}

                  {remainingMembers > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setRegisterLimit((prev) => prev + PAGE_BATCH_SIZE)
                      }
                      className="mt-1 w-full min-h-[42px] rounded-[11px] border border-border bg-card hover:bg-hover text-[13px] font-semibold text-foreground transition-colors cursor-pointer tabular-nums"
                    >
                      Show more ({remainingMembers} remaining)
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* VIEW 04-B: ATTENDANCE HISTORY */}
          {viewMode === "history" && (
            <div className="rounded-[14px] border border-border bg-card overflow-hidden shadow-[var(--shadow-card)]">
              <div className="px-3.5 py-2.5 border-b border-divider flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[14.5px] font-bold text-foreground truncate">
                    Attendance History
                  </h2>
                  <p className="text-[12px] text-muted-foreground truncate">
                    Records for {formatShortWeekdayDateIST(selectedDate)}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-foreground shrink-0 tabular-nums">
                  <Users className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                  <span>{filteredHistory.length}</span>
                  <span className="text-muted-foreground">
                    {filteredHistory.length === 1 ? "check-in" : "check-ins"}
                  </span>
                </span>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="px-4 py-7 text-center space-y-1.5">
                  <Clock
                    className="w-5 h-5 text-muted-foreground mx-auto"
                    aria-hidden="true"
                  />
                  <p className="text-[14px] font-semibold text-foreground">
                    No attendance records found
                  </p>
                  <p className="text-[12.5px] text-muted-foreground">
                    {hasQueryOrFilters
                      ? "Try adjusting your search or filters."
                      : "No check-ins recorded on this date."}
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile History Cards */}
                  <div className="md:hidden divide-y divide-divider">
                    {visibleHistory.map((item) => {
                      const period = getVisitPeriodIST(item.checkInTime);
                      const methodLabel = formatCheckInMethod(item.checkInMethod);

                      return (
                        <div
                          key={item.id}
                          className="p-3 flex items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <MemberAvatar
                              fullName={item.memberName}
                              tone={item.isOverride ? "amber" : "green"}
                              sizeClass="w-9 h-9 rounded-full"
                            />

                            <div className="min-w-0 flex-1 space-y-0.5">
                              <Link
                                href={`/app/${gymId}/members/${item.memberId}`}
                                className="block text-[14px] font-semibold text-foreground hover:underline truncate"
                              >
                                {item.memberName}
                              </Link>

                              <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                                <span className="font-semibold text-foreground tabular-nums">
                                  {formatAttendanceTimeIST(item.checkInTime)}
                                </span>
                                <VisitPeriodBadge period={period} />
                              </div>

                              <p className="text-[12px] text-muted-foreground truncate">
                                {hasMultipleBranches
                                  ? `${shortenBranchName(item.branchName)} · `
                                  : ""}
                                {methodLabel} · {item.verifiedByName}
                              </p>

                              {item.isOverride && (
                                <p className="text-[12px] text-warning-foreground truncate">
                                  Override
                                  {item.overrideReason
                                    ? `: ${item.overrideReason}`
                                    : ""}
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
                              className="min-h-[38px] px-2.5 rounded-[9px] border border-border bg-card hover:bg-hover text-[12px] font-semibold text-foreground inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Undo</span>
                            </button>
                          ) : (
                            <span className="text-[11.5px] text-muted-foreground shrink-0">
                              Past
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop History Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-[12.5px]">
                      <thead className="bg-muted text-muted-foreground font-semibold border-b border-divider text-[11.5px]">
                        <tr>
                          <th className="py-2.5 pl-4 pr-3">Member</th>
                          <th className="py-2.5 px-3">Check-In Time</th>
                          {hasMultipleBranches && (
                            <th className="py-2.5 px-3">Branch</th>
                          )}
                          <th className="py-2.5 px-3">Recorded By</th>
                          <th className="py-2.5 px-3">Method</th>
                          <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-divider">
                        {visibleHistory.map((item) => {
                          const period = getVisitPeriodIST(item.checkInTime);
                          const methodLabel = formatCheckInMethod(item.checkInMethod);

                          return (
                            <tr
                              key={item.id}
                              className="hover:bg-hover/60 transition-colors"
                            >
                              <td className="py-2.5 pl-4 pr-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <MemberAvatar
                                    fullName={item.memberName}
                                    tone={item.isOverride ? "amber" : "green"}
                                    sizeClass="w-8 h-8 rounded-full"
                                  />
                                  <div className="min-w-0">
                                    <Link
                                      href={`/app/${gymId}/members/${item.memberId}`}
                                      className="font-semibold text-foreground hover:underline block truncate"
                                    >
                                      {item.memberName}
                                    </Link>
                                    {item.memberPhone && (
                                      <span className="text-[11.5px] text-muted-foreground tabular-nums">
                                        {item.memberPhone}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>

                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-foreground tabular-nums whitespace-nowrap">
                                    {formatAttendanceTimeIST(item.checkInTime)}
                                  </span>
                                  <VisitPeriodBadge period={period} />
                                </div>
                              </td>

                              {hasMultipleBranches && (
                                <td className="py-2.5 px-3 text-muted-foreground font-medium whitespace-nowrap">
                                  {shortenBranchName(item.branchName)}
                                </td>
                              )}

                              <td className="py-2.5 px-3 text-muted-foreground font-medium">
                                {item.verifiedByName}
                              </td>

                              <td className="py-2.5 px-3">
                                <div className="space-y-1">
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11.5px] font-semibold ${
                                      item.isOverride
                                        ? "bg-warning-bg text-warning-foreground border-warning-border"
                                        : "bg-primary/10 text-primary border-primary/25"
                                    }`}
                                  >
                                    {item.isOverride ? "Override" : methodLabel}
                                  </span>
                                  {item.isOverride && item.overrideReason && (
                                    <div
                                      className="text-[11.5px] text-warning-foreground max-w-[210px] truncate"
                                      title={item.overrideReason}
                                    >
                                      {item.overrideReason}
                                    </div>
                                  )}
                                </div>
                              </td>

                              <td className="py-2.5 pl-3 pr-4 text-right">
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
                                    className="min-h-[34px] px-2.5 rounded-[9px] border border-border bg-card hover:bg-hover text-[12px] font-semibold text-foreground inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Undo</span>
                                  </button>
                                ) : (
                                  <span className="text-[11.5px] text-muted-foreground">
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

                  {remainingHistory > 0 && (
                    <div className="p-3 border-t border-divider">
                      <button
                        type="button"
                        onClick={() =>
                          setHistoryLimit((prev) => prev + PAGE_BATCH_SIZE)
                        }
                        className="w-full min-h-[38px] rounded-[9px] border border-border bg-card-elevated hover:bg-hover text-[12.5px] font-semibold text-foreground transition-colors cursor-pointer tabular-nums"
                      >
                        Show more ({remainingHistory} remaining)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Desktop-only secondary panel (authorized real data only) */}
        <aside
          aria-label="Attendance summary"
          className="hidden lg:flex lg:flex-col lg:gap-3 lg:sticky lg:top-2 min-w-0"
        >
          {/* Today's Check-Ins KPI Card (Purple Master V2 style) */}
          <div
            style={{
              ...TONE_VARS.purple,
              background:
                "linear-gradient(135deg, var(--tone-bg) 0%, var(--card) 86%)",
              borderColor: "var(--tone-edge)",
            }}
            className="relative isolate overflow-hidden rounded-[14px] border p-4 shadow-[var(--shadow-card)] space-y-2"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 inset-x-3.5 h-[2px] opacity-85"
              style={{
                background:
                  "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-text-secondary">
                Today&apos;s check-ins
              </span>
              <span
                className="w-7 h-7 rounded-[8px] border inline-flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: "var(--tone-soft)",
                  borderColor: "var(--tone-edge)",
                  color: "var(--tone)",
                }}
                aria-hidden="true"
              >
                <UserCheck className="w-3.5 h-3.5" />
              </span>
            </div>

            <div className="text-[28px] font-bold tracking-tight text-foreground leading-none tabular-nums">
              {presentTodayCount}
            </div>

            <span
              style={{
                backgroundColor: "var(--tone-soft)",
                borderColor: "var(--tone-edge)",
                color: "var(--tone)",
              }}
              className="inline-flex items-center px-2 py-0.5 rounded-full border text-[12px] font-semibold tabular-nums"
            >
              {registerStats.ready} ready · {registerStats.total} members
            </span>
          </div>

          {/* Quick Register Breakdown (click to filter Quick Check-In) */}
          <section className="rounded-[14px] border border-border bg-card p-3.5 shadow-[var(--shadow-card)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13.5px] font-bold text-foreground">
                Register status
              </h2>
              {hasQueryOrFilters && viewMode === "checkin" && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-[12px] font-semibold text-primary hover:underline cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  {
                    id: "ready",
                    label: "Ready",
                    count: registerStats.ready,
                    tone: "blue" as SemanticTone,
                    onClick: () => {
                      setViewMode("checkin");
                      setAttendanceFilter("pending");
                      setMembershipFilter("all");
                      setRegisterLimit(PAGE_BATCH_SIZE);
                    },
                  },
                  {
                    id: "expiring",
                    label: "Expiring",
                    count: registerStats.expiring,
                    tone: "amber" as SemanticTone,
                    onClick: () => {
                      setViewMode("checkin");
                      setAttendanceFilter("all");
                      setMembershipFilter("expiring");
                      setRegisterLimit(PAGE_BATCH_SIZE);
                    },
                  },
                  {
                    id: "expired",
                    label: "Expired",
                    count: registerStats.expired,
                    tone: "red" as SemanticTone,
                    onClick: () => {
                      setViewMode("checkin");
                      setAttendanceFilter("all");
                      setMembershipFilter("expired");
                      setRegisterLimit(PAGE_BATCH_SIZE);
                    },
                  },
                  ...(registerStats.upcoming > 0
                    ? [
                        {
                          id: "upcoming",
                          label: "Upcoming",
                          count: registerStats.upcoming,
                          tone: "blue" as SemanticTone,
                          onClick: () => {
                            setViewMode("checkin");
                            setAttendanceFilter("all");
                            setMembershipFilter("upcoming");
                            setRegisterLimit(PAGE_BATCH_SIZE);
                          },
                        },
                      ]
                    : []),
                  {
                    id: "noplan",
                    label: "No plan",
                    count: registerStats.noPlan,
                    tone: "neutral" as SemanticTone,
                    onClick: () => {
                      setViewMode("checkin");
                      setAttendanceFilter("all");
                      setMembershipFilter("none");
                      setRegisterLimit(PAGE_BATCH_SIZE);
                    },
                  },
                ]
              ).map((stat) => (
                <button
                  key={stat.id}
                  type="button"
                  onClick={stat.onClick}
                  style={TONE_VARS[stat.tone]}
                  className="flex items-center justify-between gap-2 min-h-[38px] px-2.5 rounded-[9px] border border-border bg-card-elevated hover:bg-hover hover:border-border-strong text-[12px] transition-colors cursor-pointer"
                >
                  <span className="text-text-secondary font-medium truncate">
                    {stat.label}
                  </span>
                  <strong
                    className="font-bold tabular-nums"
                    style={{ color: "var(--tone)" }}
                  >
                    {stat.count}
                  </strong>
                </button>
              ))}
            </div>
          </section>

          {/* Recent Check-Ins Today */}
          <section className="rounded-[14px] border border-border bg-card p-3.5 shadow-[var(--shadow-card)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13.5px] font-bold text-foreground">
                Recent check-ins
              </h2>
              <button
                type="button"
                onClick={() => {
                  setViewMode("history");
                  if (selectedDate !== todayDate) {
                    handleNavigateHistoryDate(todayDate);
                  }
                }}
                className="inline-flex items-center gap-0.5 text-[12px] font-semibold text-primary hover:underline cursor-pointer"
              >
                <span>History</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {todayRecentCheckIns.length === 0 ? (
              <p className="text-[12.5px] text-muted-foreground py-2">
                No visits recorded yet today.
              </p>
            ) : (
              <ul className="divide-y divide-divider">
                {todayRecentCheckIns.map((ci) => (
                  <li key={ci.id}>
                    <Link
                      href={`/app/${gymId}/members/${ci.memberId}`}
                      className="flex items-center justify-between gap-2 py-2 px-1 -mx-1 rounded-lg hover:bg-hover transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <MemberAvatar
                          fullName={ci.fullName}
                          tone={ci.isOverride ? "amber" : "green"}
                          sizeClass="w-7 h-7 rounded-[7px]"
                        />
                        <span className="text-[12.5px] font-semibold text-foreground truncate">
                          {ci.fullName}
                        </span>
                      </div>
                      <span className="text-[11.5px] text-muted-foreground tabular-nums whitespace-nowrap shrink-0">
                        {formatAttendanceTimeIST(ci.checkInTime)}
                        {ci.isOverride ? " · Ovr" : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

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
