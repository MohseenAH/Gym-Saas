"use client";

import {
  useState,
  useMemo,
  useTransition,
  useEffect,
  useRef,
  useId,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Users,
  CalendarCheck,
  Wallet,
  AlertTriangle,
  CreditCard,
  QrCode,
  Layers,
  Clock,
  ChevronRight,
  ChevronDown,
  Check,
  Zap,
  CheckCircle2,
  UserPlus,
  RefreshCw,
  PhoneCall,
  Upload,
  X,
  ArrowRight,
  BadgeAlert,
  Sunrise,
  Sun,
  Sunset,
  Moon,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { QuickEnrollModal } from "@/components/members/quick-enroll-modal";
import { BulkImportModal } from "@/components/members/bulk-import-modal";
import { CreatePlanModal } from "@/components/memberships/create-plan-modal";
import {
  DashboardHelpSupportBar,
  dismissSetupForSession,
  useSetupCompletionState,
} from "@/components/dashboard/setup-onboarding-modal";
import { CheckInTimeBadge } from "@/components/dashboard/dashboard-live-timestamp";
import { COMPANY_CONTACT } from "@/lib/config/company";
import { formatCurrency } from "@/lib/utils";

export interface AttendanceTrendPoint {
  date: string;
  dayLabel: string;
  count: number;
}

export interface FinancialChartPoint {
  key: string;
  label: string;
  collected: number;
}

export interface FinancialDailyPoint {
  date: string;
  collected: number;
  expenses: number;
}

export interface BranchPerformanceItem {
  id: string;
  name: string;
  todayCollection: number | null;
  pendingDues: number | null;
  todayVisits: number;
}

export interface MembersOverviewSegment {
  key: string;
  label: string;
  count: number;
  tone: "success" | "warning" | "danger" | "info";
  href: string;
}

export interface NeedsAttentionSummary {
  expiringCount: number;
  expiringRenewalValue: number | null;
  unpaidBalancesCount: number | null;
  pendingDuesTotal: number | null;
  pendingPaymentApprovalsCount: number | null;
  unassignedCount: number;
}

export interface RecentActivityItem {
  id: string;
  type: "check_in" | "payment" | "membership" | "member" | "plan";
  title: string;
  meta?: string;
  timestamp: string;
  href: string;
}

export interface DashboardViewProps {
  gymId: string;
  gymName: string;
  branchName: string;
  selectedBranchId: string;
  explicitBranchId?: string;
  branches: Array<{ id: string; name: string }>;
  quickImportBranches?: Array<{ id: string; name: string }>;
  userFirstName: string;
  greeting: string;
  todayIST?: string;
  formattedDateIST: string;
  generatedAtIso: string;
  capabilities: {
    canManageMembers: boolean;
    canQuickImport?: boolean;
    canRecordPayments: boolean;
    canRecordAttendance: boolean;
    canManagePlans: boolean;
    canViewMembers: boolean;
    canViewReports: boolean;
    canViewFinancials: boolean;
  };
  kpis: {
    activeMembersCount: number;
    presentTodayCount: number;
    moneyCollectedThisMonth: number | null;
    todayCollection: number | null;
    todayUpiCollection?: number | null;
    pendingDuesTotal: number | null;
    unpaidBalancesCount: number | null;
  };
  financialOverview: {
    collectedThisMonth: number;
    collectedToday: number;
    expensesReady?: boolean;
    dailySeries?: FinancialDailyPoint[];
    weekPoints: FinancialChartPoint[];
    monthBuckets: FinancialChartPoint[];
  } | null;
  branchPerformance?: BranchPerformanceItem[] | null;
  attendanceTrend: {
    points7D: AttendanceTrendPoint[];
    points30D: AttendanceTrendPoint[];
    uniqueMembers7D: number;
  };
  membersOverview: {
    totalWithKnownStatus: number;
    segments: MembersOverviewSegment[];
    hasOtherMembers: boolean;
  };
  needsAttention: NeedsAttentionSummary;
  recentActivities: RecentActivityItem[];
  modalPlans: Array<{
    id: string;
    name: string;
    price: number;
    durationDays: number;
    branchId?: string | null;
  }>;
  pilotStatus?: {
    isPilot: boolean;
    isActive: boolean;
    daysRemaining: number;
    badgeText: string;
  };
  hasUnknownBalances?: boolean;
  loadError?: string | null;
  setupProgress: {
    plansCount: number;
    membersCount: number;
  };
}

type FinancialRange = "week" | "this_month" | "month" | "3months" | "year";
type FinancialMetric = "collections" | "expenses" | "net";
type AttendanceRange = "7d" | "30d";
type SemanticTone = "green" | "blue" | "amber" | "purple" | "orange" | "red";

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
  purple: {
    "--tone": "var(--chart-4)",
    "--tone-solid": "var(--chart-4)",
    "--tone-bg": "color-mix(in srgb, var(--chart-4) 11%, var(--card))",
    "--tone-edge": "color-mix(in srgb, var(--chart-4) 30%, var(--border))",
    "--tone-soft": "color-mix(in srgb, var(--chart-4) 14%, var(--card))",
  } as CSSProperties,
  orange: {
    "--tone": "var(--warning-foreground)",
    "--tone-solid": "var(--chart-3)",
    "--tone-bg": "color-mix(in srgb, var(--chart-3) 12%, var(--card))",
    "--tone-edge": "color-mix(in srgb, var(--chart-3) 32%, var(--border))",
    "--tone-soft": "color-mix(in srgb, var(--chart-3) 15%, var(--card))",
  } as CSSProperties,
  red: {
    "--tone": "var(--destructive-foreground)",
    "--tone-solid": "var(--destructive)",
    "--tone-bg": "var(--destructive-bg)",
    "--tone-edge": "var(--destructive-border)",
    "--tone-soft": "color-mix(in srgb, var(--destructive) 13%, var(--card))",
  } as CSSProperties,
};

const FINANCIAL_RANGE_OPTIONS: Array<{ value: FinancialRange; label: string }> = [
  { value: "week", label: "Last 7 days" },
  { value: "this_month", label: "This month" },
  { value: "month", label: "Last 30 days" },
  { value: "3months", label: "Last 12 weeks" },
  { value: "year", label: "Last 12 months" },
];

const ATTENDANCE_RANGE_OPTIONS: Array<{ value: AttendanceRange; label: string }> = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];

const emptySubscribe = () => () => {};
function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function getISTClockParts(date: Date): {
  hour: number;
  dateStr: string;
  timeStr: string;
} {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  }).formatToParts(date);
  const hour = parseInt(parts.find((p) => p.type === "hour")?.value || "9", 10) % 24;
  const minute = parseInt(parts.find((p) => p.type === "minute")?.value || "0", 10);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour >= 12 ? "PM" : "AM";
  const timeStr = `${String(h12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${ampm} IST`;
  const dateStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
  return { hour, dateStr, timeStr };
}

function getShiftContext(hour: number): {
  shift: string;
  context: string;
  tone: SemanticTone;
  Icon: typeof Sun;
} {
  if (hour >= 5 && hour <= 7) {
    return {
      shift: "Early Morning Shift",
      context: "Morning rush warming up",
      tone: "amber",
      Icon: Sunrise,
    };
  }
  if (hour >= 8 && hour <= 11) {
    return {
      shift: "Morning Session",
      context: "Peak morning floor active",
      tone: "amber",
      Icon: Sun,
    };
  }
  if (hour >= 12 && hour <= 16) {
    return {
      shift: "Afternoon Window",
      context: "Mid-day operations steady",
      tone: "orange",
      Icon: Sun,
    };
  }
  if (hour >= 17 && hour <= 20) {
    return {
      shift: "Evening Peak",
      context: "Prime evening floor hours",
      tone: "purple",
      Icon: Sunset,
    };
  }
  if (hour >= 21 && hour <= 23) {
    return {
      shift: "Late Evening Wrap-up",
      context: "Day-end closing & ledger review",
      tone: "blue",
      Icon: Moon,
    };
  }
  return {
    shift: "Overnight Window",
    context: "After-hours operations",
    tone: "purple",
    Icon: Moon,
  };
}

function LiveISTClock({
  generatedAtIso,
  fallbackDate,
}: {
  generatedAtIso: string;
  fallbackDate: string;
}) {
  const isHydrated = useIsHydrated();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!isHydrated) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => window.clearInterval(id);
  }, [isHydrated]);

  const label = useMemo(() => {
    if (!isHydrated) return fallbackDate;
    void tick;
    try {
      const { dateStr, timeStr } = getISTClockParts(new Date());
      return `${dateStr} · ${timeStr}`;
    } catch {
      const { dateStr, timeStr } = getISTClockParts(new Date(generatedAtIso));
      return `${dateStr} · ${timeStr}`;
    }
  }, [isHydrated, tick, fallbackDate, generatedAtIso]);

  return (
    <span className="tabular-nums" suppressHydrationWarning>
      {label}
    </span>
  );
}

function shiftDateUTC(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function formatDayShortUTC(dateStr: string, includeWeekday = false): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    ...(includeWeekday ? { weekday: "short" as const } : { day: "numeric" as const, month: "short" as const }),
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function formatDayFullUTC(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function formatMonthShortUTC(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    month: "short",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function formatMonthFullUTC(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function formatCompactINR(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(1)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(1)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1)}k`;
  return `${sign}₹${Math.round(abs)}`;
}

function formatCompactCount(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

function formatRelativeTime(timestampIso: string, referenceIso: string): string {
  const refMs = new Date(referenceIso).getTime();
  const targetMs = new Date(timestampIso).getTime();
  if (Number.isNaN(targetMs) || Number.isNaN(refMs)) return "Recently";

  const diffMin = Math.max(0, Math.floor((refMs - targetMs) / 60000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestampIso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
}

function getActivityMeta(type: RecentActivityItem["type"]): {
  icon: typeof CalendarCheck;
  tone: SemanticTone;
} {
  switch (type) {
    case "check_in":
      return { icon: CalendarCheck, tone: "purple" };
    case "payment":
      return { icon: CreditCard, tone: "green" };
    case "membership":
      return { icon: Layers, tone: "amber" };
    case "plan":
      return { icon: Zap, tone: "blue" };
    case "member":
    default:
      return { icon: UserPlus, tone: "blue" };
  }
}

function TimeRangeDropdown<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocPointerDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const selected = options.find((o) => o.value === value) || options[0];

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 min-h-[38px] sm:min-h-[32px] px-2.5 sm:px-3 rounded-lg border border-border bg-card-elevated hover:border-border-strong text-[12.5px] font-semibold text-foreground whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span>{selected.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute right-0 top-[calc(100%+6px)] z-40 w-[164px] rounded-[10px] border border-border bg-popover p-1 shadow-[var(--shadow-popover)]"
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 min-h-[38px] sm:min-h-[32px] px-2.5 rounded-md text-[12.5px] text-left transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-text-secondary hover:bg-hover hover:text-foreground"
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ChartPointDatum {
  key: string;
  label: string;
  shortLabel: string;
  value: number;
  formattedValue: string;
}

function buildRoundedCurrencyBounds(values: number[]): { minY: number; maxY: number } {
  const rawMax = Math.max(0, ...values);
  const rawMin = Math.min(0, ...values);
  const span = Math.max(1000, rawMax - rawMin);
  const step =
    span <= 4000
      ? 1000
      : span <= 20000
        ? 5000
        : span <= 50000
          ? 10000
          : span <= 200000
            ? 50000
            : Math.ceil(span / 4 / 10000) * 10000;
  const maxY = rawMax > 0 ? Math.ceil(rawMax / step) * step : rawMin < 0 ? 0 : step;
  const minY = rawMin < 0 ? Math.floor(rawMin / step) * step : 0;
  return { minY, maxY: maxY === minY ? minY + step : maxY };
}

function FinancialAreaChart({
  data,
  ariaLabel,
  emptyLabel,
  strokeVar,
  tickStep = 1,
}: {
  data: ChartPointDatum[];
  ariaLabel: string;
  emptyLabel: string;
  strokeVar: string;
  tickStep?: number;
}) {
  const rawGradId = useId();
  const gradId = `fin-area-${rawGradId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const hasNonZero = useMemo(() => data.some((d) => d.value !== 0), [data]);

  if (data.length === 0 || !hasNonZero) {
    return (
      <div className="h-[172px] rounded-xl border border-dashed border-border bg-card-elevated/60 flex items-center justify-center px-4 text-center text-[13px] text-muted-foreground">
        {emptyLabel}
      </div>
    );
  }

  const activeIdx =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < data.length
      ? selectedIndex
      : data.length - 1;
  const activePoint = data[activeIdx];

  const { minY, maxY } = buildRoundedCurrencyBounds(data.map((d) => d.value));
  const rangeY = Math.max(1, maxY - minY);
  const W = 1000;
  const H = 140;
  const padTop = 6;
  const padBottom = 6;
  const plotH = H - padTop - padBottom;

  const yFor = (val: number) => padTop + plotH * (1 - (val - minY) / rangeY);
  const yZero = yFor(0);

  const pts = data.map((d, i) => ({
    x: data.length === 1 ? W / 2 : (W * (i + 0.5)) / data.length,
    y: yFor(d.value),
  }));

  let linePath = `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 1) {
    linePath = `M 0 ${pts[0].y} L ${W} ${pts[0].y}`;
  } else {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const midX = (a.x + b.x) / 2;
      linePath += ` C ${midX} ${a.y} ${midX} ${b.y} ${b.x} ${b.y}`;
    }
  }

  const areaPath =
    pts.length === 1
      ? `${linePath} L ${W} ${yZero} L 0 ${yZero} Z`
      : `${linePath} L ${pts[pts.length - 1].x} ${yZero} L ${pts[0].x} ${yZero} Z`;

  const markerX = (pts[activeIdx].x / W) * 100;
  const markerY = (pts[activeIdx].y / H) * 100;
  const zeroPct = (yZero / H) * 100;

  const yTicks = [
    maxY,
    Math.round(minY + rangeY * 0.66),
    Math.round(minY + rangeY * 0.33),
    minY,
  ];

  return (
    <div className="space-y-2 min-w-0">
      <div className="flex items-center justify-between gap-2 text-[12.5px] min-h-[20px]">
        <span className="inline-flex items-center gap-2 text-text-secondary min-w-0">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: strokeVar }}
            aria-hidden="true"
          />
          <span className="truncate">{activePoint.label}</span>
        </span>
        <strong className="font-bold text-foreground tabular-nums shrink-0">
          {activePoint.formattedValue}
        </strong>
      </div>

      <div className="grid grid-cols-[46px_minmax(0,1fr)] sm:grid-cols-[52px_minmax(0,1fr)] gap-1.5 sm:gap-2 h-[156px] sm:h-[168px]">
        <div
          aria-hidden="true"
          className="flex flex-col justify-between text-right text-[11.5px] sm:text-[12px] text-muted-foreground tabular-nums pb-[22px] leading-none"
        >
          {yTicks.map((tick, idx) => (
            <span key={idx} className="truncate">
              {formatCompactINR(tick)}
            </span>
          ))}
        </div>

        <div className="relative flex flex-col min-w-0">
          <div className="relative flex-1 min-h-0">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col justify-between"
            >
              {[0, 1, 2, 3].map((row) => (
                <div
                  key={row}
                  className="w-full border-t border-dashed"
                  style={{ borderColor: "var(--chart-grid)" }}
                />
              ))}
            </div>

            {minY < 0 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 border-t"
                style={{
                  top: `${zeroPct}%`,
                  borderColor: "var(--border-strong)",
                }}
              />
            )}

            <svg
              viewBox={`0 0 ${W} ${H}`}
              preserveAspectRatio="none"
              aria-hidden="true"
              className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={strokeVar} stopOpacity={0.26} />
                  <stop offset="100%" stopColor={strokeVar} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <path d={areaPath} fill={`url(#${gradId})`} />
              <path
                d={linePath}
                fill="none"
                stroke={strokeVar}
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 border-l border-dashed transition-all duration-150 motion-reduce:transition-none"
              style={{
                left: `${markerX}%`,
                borderColor: strokeVar,
                opacity: 0.4,
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute w-2.5 h-2.5 rounded-full border-2 -translate-x-1/2 -translate-y-1/2 transition-all duration-150 motion-reduce:transition-none"
              style={{
                left: `${markerX}%`,
                top: `${markerY}%`,
                backgroundColor: strokeVar,
                borderColor: "var(--card)",
                boxShadow: `0 0 0 1px ${strokeVar}`,
              }}
            />

            <div
              role="group"
              aria-label={ariaLabel}
              className="absolute inset-0 grid z-10"
              style={{
                gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))`,
              }}
            >
              {data.map((d, i) => (
                <button
                  key={d.key}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(i)}
                  onFocus={() => setSelectedIndex(i)}
                  onClick={() => setSelectedIndex(i)}
                  aria-label={`${d.label}: ${d.formattedValue}`}
                  aria-pressed={i === activeIdx}
                  className="min-w-0 h-full bg-transparent border-0 p-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring rounded-xs"
                />
              ))}
            </div>
          </div>

          <div
            aria-hidden="true"
            className="h-[22px] grid items-end text-[11.5px] sm:text-[12px] tabular-nums"
            style={{
              gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))`,
              color: "var(--chart-axis)",
            }}
          >
            {data.map((d, i) => {
              const show =
                i % tickStep === 0 || (i === data.length - 1 && data.length <= 12);
              return (
                <span key={d.key} className="text-center whitespace-nowrap overflow-hidden">
                  {show ? d.shortLabel : ""}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function AttendanceBarChart({
  data,
  ariaLabel,
  emptyLabel,
  tickStep = 1,
}: {
  data: ChartPointDatum[];
  ariaLabel: string;
  emptyLabel: string;
  tickStep?: number;
}) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const totalValue = useMemo(
    () => data.reduce((sum, item) => sum + item.value, 0),
    [data]
  );

  if (data.length === 0 || totalValue === 0) {
    return (
      <div className="h-[172px] rounded-xl border border-dashed border-border bg-card-elevated/60 flex items-center justify-center px-4 text-center text-[13px] text-muted-foreground">
        {emptyLabel}
      </div>
    );
  }

  const activeIdx =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < data.length
      ? selectedIndex
      : data.length - 1;
  const activeDatum = data[activeIdx];
  const rawMax = Math.max(1, ...data.map((d) => d.value));
  const stepSize = rawMax <= 10 ? 2 : rawMax <= 40 ? 10 : Math.ceil(rawMax / 4 / 10) * 10;
  const yMax = Math.ceil(rawMax / stepSize) * stepSize;
  const yTicks = [
    yMax,
    Math.round(yMax * 0.66),
    Math.round(yMax * 0.33),
    0,
  ];

  return (
    <div className="space-y-2 min-w-0">
      <div className="flex items-center justify-between gap-2 text-[12.5px] min-h-[20px]">
        <span className="inline-flex items-center gap-2 text-text-secondary min-w-0">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: "var(--chart-4)" }}
            aria-hidden="true"
          />
          <span className="truncate">{activeDatum.label}</span>
        </span>
        <strong className="font-bold text-foreground tabular-nums shrink-0">
          {activeDatum.formattedValue}
        </strong>
      </div>

      <div className="grid grid-cols-[34px_minmax(0,1fr)] sm:grid-cols-[40px_minmax(0,1fr)] gap-1.5 sm:gap-2 h-[156px] sm:h-[168px]">
        <div
          aria-hidden="true"
          className="flex flex-col justify-between text-right text-[11.5px] sm:text-[12px] text-muted-foreground tabular-nums pb-[22px] leading-none"
        >
          {yTicks.map((tick, idx) => (
            <span key={idx}>{formatCompactCount(tick)}</span>
          ))}
        </div>

        <div className="relative flex flex-col min-w-0">
          <div className="relative flex-1 min-h-0">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col justify-between"
            >
              {[0, 1, 2, 3].map((row) => (
                <div
                  key={row}
                  className="w-full border-t border-dashed"
                  style={{ borderColor: "var(--chart-grid)" }}
                />
              ))}
            </div>

            <div
              role="group"
              aria-label={ariaLabel}
              className="relative z-10 h-full grid items-end gap-[2px] sm:gap-1"
              style={{
                gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))`,
              }}
            >
              {data.map((item, idx) => {
                const pct =
                  item.value > 0
                    ? Math.max(5, Math.round((item.value / yMax) * 100))
                    : 0;
                const isActive = idx === activeIdx;

                return (
                  <button
                    key={item.key}
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onFocus={() => setSelectedIndex(idx)}
                    onClick={() => setSelectedIndex(idx)}
                    aria-label={`${item.label}: ${item.formattedValue}`}
                    aria-pressed={isActive}
                    className={`h-full min-w-0 flex items-end justify-center px-[1px] sm:px-0.5 rounded-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isActive ? "bg-muted/70" : "hover:bg-muted/50"
                    }`}
                  >
                    <span
                      className={`w-full max-w-[26px] rounded-t-[4px] rounded-b-[1px] transition-all duration-200 motion-reduce:transition-none ${
                        isActive ? "opacity-100" : "opacity-80"
                      }`}
                      style={{
                        height: `${pct}%`,
                        backgroundColor: "var(--chart-4)",
                      }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div
            aria-hidden="true"
            className="h-[22px] grid items-end text-[11.5px] sm:text-[12px] tabular-nums"
            style={{
              gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))`,
              color: "var(--chart-axis)",
            }}
          >
            {data.map((item, idx) => {
              const show =
                idx % tickStep === 0 || (idx === data.length - 1 && data.length <= 12);
              return (
                <span key={item.key} className="text-center whitespace-nowrap overflow-hidden">
                  {show ? item.shortLabel : ""}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function DashboardKpiTile({
  tone,
  label,
  value,
  badge,
  cue,
  icon: Icon,
  href,
  title,
}: {
  tone: SemanticTone;
  label: string;
  value: string;
  badge: string;
  cue: string;
  icon: typeof Wallet;
  href: string;
  title?: string;
}) {
  return (
    <Link
      href={href}
      title={title}
      style={{
        ...TONE_VARS[tone],
        background: "linear-gradient(135deg, var(--tone-bg) 0%, var(--card) 86%)",
        borderColor: "var(--tone-edge)",
      }}
      className="group relative isolate overflow-hidden flex flex-col justify-between gap-2 min-w-0 rounded-[14px] border p-2.5 sm:p-3.5 lg:px-4 lg:py-3.5 text-left shadow-[var(--shadow-card)] transition-all duration-150 ease-out motion-reduce:transition-none sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      {/* Top accent line */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-3.5 h-[2px] opacity-85"
        style={{
          background: "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
        }}
      />
      {/* Subtle decorative corner ring */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-7 -bottom-10 w-24 h-24 rounded-full border opacity-[0.22] -z-10"
        style={{
          borderColor: "var(--tone-edge)",
          boxShadow: "0 0 0 12px color-mix(in srgb, var(--tone-edge) 18%, transparent)",
        }}
      />

      <div className="flex items-start justify-between gap-1.5 min-w-0">
        <span className="text-[12px] sm:text-[13px] font-semibold text-text-secondary leading-snug line-clamp-2 sm:truncate">
          {label}
        </span>
        <span
          className="hidden min-[360px]:inline-flex w-6 h-6 sm:w-[30px] sm:h-[30px] rounded-[7px] sm:rounded-[8px] border items-center justify-center shrink-0"
          style={{
            backgroundColor: "var(--tone-soft)",
            borderColor: "var(--tone-edge)",
            color: "var(--tone)",
          }}
          aria-hidden="true"
        >
          <Icon className="w-3.5 h-3.5" />
        </span>
      </div>

      <div className="text-[clamp(17px,5.2vw,21px)] sm:text-[24px] font-bold tracking-tight text-foreground leading-[1.12] tabular-nums [overflow-wrap:anywhere]">
        {value}
      </div>

      <div className="flex items-center justify-between gap-1.5 min-w-0 flex-wrap">
        <span
          className="inline-flex items-center max-w-full rounded-full border px-1.5 sm:px-2 py-0.5 text-[11.5px] sm:text-[12px] font-semibold leading-tight truncate tabular-nums"
          style={{
            backgroundColor: "var(--tone-soft)",
            borderColor: "var(--tone-edge)",
            color: "var(--tone)",
          }}
        >
          {badge}
        </span>
        <span
          className="hidden sm:inline-flex items-center gap-0.5 text-[12px] font-semibold shrink-0 transition-transform duration-150 motion-reduce:transition-none group-hover:translate-x-0.5"
          style={{ color: "var(--tone)" }}
        >
          <span>{cue}</span>
          <ChevronRight className="w-3 h-3" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}

export function DashboardViewClient({
  gymId,
  gymName,
  branchName,
  selectedBranchId,
  explicitBranchId,
  branches,
  quickImportBranches,
  userFirstName,
  greeting,
  todayIST,
  formattedDateIST,
  generatedAtIso,
  capabilities,
  kpis,
  financialOverview,
  branchPerformance,
  attendanceTrend,
  membersOverview,
  needsAttention,
  recentActivities,
  modalPlans,
  pilotStatus,
  hasUnknownBalances = false,
  loadError,
  setupProgress,
}: DashboardViewProps) {
  const router = useRouter();
  const [quickEnrollOpen, setQuickEnrollOpen] = useState(false);
  const [createPlanOpen, setCreatePlanOpen] = useState(false);
  const [financialRange, setFinancialRange] = useState<FinancialRange>("week");
  const [financialMetric, setFinancialMetric] = useState<FinancialMetric>("collections");
  const [attendanceRange, setAttendanceRange] = useState<AttendanceRange>("7d");
  const [retrying, startRetry] = useTransition();

  const showFinancials = capabilities.canViewFinancials;
  const effectiveTodayIST = todayIST || generatedAtIso.slice(0, 10);

  const shiftContext = useMemo(() => {
    const { hour } = getISTClockParts(new Date(generatedAtIso));
    return getShiftContext(hour);
  }, [generatedAtIso]);
  const ShiftIcon = shiftContext.Icon;

  const canSeeSetup = capabilities.canManagePlans || capabilities.canManageMembers;
  const setupState = useSetupCompletionState(
    gymId,
    selectedBranchId,
    setupProgress.plansCount,
    setupProgress.membersCount
  );

  const showOnboardingCard =
    canSeeSetup && !setupState.isSetupCompleted && !setupState.dismissedInSession;
  const completedStepsCount =
    (setupState.hasPlans ? 1 : 0) + (setupState.hasMembers ? 1 : 0);

  const quickActions = useMemo(() => {
    const actions: Array<{
      id: string;
      label: string;
      icon: typeof UserPlus;
      tone: SemanticTone;
      href?: string;
      onClick?: () => void;
    }> = [];

    if (capabilities.canManageMembers) {
      actions.push({
        id: "add-member",
        label: "Add Member",
        icon: UserPlus,
        tone: "blue",
        onClick: () => setQuickEnrollOpen(true),
      });
    }
    if (capabilities.canRecordPayments) {
      actions.push({
        id: "record-payment",
        label: "Record Payment",
        icon: CreditCard,
        tone: "green",
        href: `/app/${gymId}/payments`,
      });
    }
    if (capabilities.canRecordAttendance) {
      actions.push({
        id: "check-in",
        label: "Quick Check-In",
        icon: QrCode,
        tone: "purple",
        href: `/app/${gymId}/attendance`,
      });
    }
    if (capabilities.canManagePlans) {
      actions.push({
        id: "create-plan",
        label: "Create Plan",
        icon: Layers,
        tone: "orange",
        onClick: () => setCreatePlanOpen(true),
      });
    }

    return actions;
  }, [capabilities, gymId]);

  const hasFinancialOverview = showFinancials && financialOverview !== null;
  const expensesReady = Boolean(financialOverview?.expensesReady);

  // Build consistent IST financial range buckets from sparse server-aggregated daily totals
  const financialSeries = useMemo(() => {
    if (!financialOverview) {
      return {
        buckets: [] as Array<{
          key: string;
          label: string;
          shortLabel: string;
          collected: number;
          expenses: number;
          net: number;
        }>,
        totalCollections: 0,
        totalExpenses: 0,
        totalNet: 0,
        tickStep: 1,
      };
    }

    const dailyMap = new Map<string, { collected: number; expenses: number }>();
    if (financialOverview.dailySeries && financialOverview.dailySeries.length > 0) {
      for (const row of financialOverview.dailySeries) {
        dailyMap.set(row.date, {
          collected: Number(row.collected || 0),
          expenses: Number(row.expenses || 0),
        });
      }
    } else {
      // Compatibility fallback if only weekPoints are provided
      for (const pt of financialOverview.weekPoints) {
        dailyMap.set(pt.key, { collected: Number(pt.collected || 0), expenses: 0 });
      }
    }

    const sumRange = (start: string, end: string) => {
      let collected = 0;
      let expenses = 0;
      dailyMap.forEach((val, date) => {
        if (date >= start && date <= end) {
          collected += val.collected;
          expenses += val.expenses;
        }
      });
      return {
        collected: Math.round(collected * 100) / 100,
        expenses: Math.round(expenses * 100) / 100,
      };
    };

    const buckets: Array<{
      key: string;
      label: string;
      shortLabel: string;
      collected: number;
      expenses: number;
      net: number;
    }> = [];
    let tickStep = 1;

    if (financialRange === "week") {
      for (let i = 6; i >= 0; i--) {
        const dStr = shiftDateUTC(effectiveTodayIST, -i);
        const vals = sumRange(dStr, dStr);
        buckets.push({
          key: dStr,
          label: formatDayFullUTC(dStr),
          shortLabel: formatDayShortUTC(dStr, true),
          collected: vals.collected,
          expenses: vals.expenses,
          net: Math.round((vals.collected - vals.expenses) * 100) / 100,
        });
      }
      tickStep = 1;
    } else if (financialRange === "this_month") {
      const monthPrefix = effectiveTodayIST.slice(0, 7);
      const dayCount = Math.max(1, Number(effectiveTodayIST.slice(8, 10)));
      for (let day = 1; day <= dayCount; day++) {
        const dStr = `${monthPrefix}-${String(day).padStart(2, "0")}`;
        const vals = sumRange(dStr, dStr);
        buckets.push({
          key: dStr,
          label: formatDayFullUTC(dStr),
          shortLabel: String(day),
          collected: vals.collected,
          expenses: vals.expenses,
          net: Math.round((vals.collected - vals.expenses) * 100) / 100,
        });
      }
      tickStep = dayCount > 18 ? 5 : dayCount > 10 ? 3 : 1;
    } else if (financialRange === "month") {
      for (let i = 29; i >= 0; i--) {
        const dStr = shiftDateUTC(effectiveTodayIST, -i);
        const vals = sumRange(dStr, dStr);
        buckets.push({
          key: dStr,
          label: formatDayFullUTC(dStr),
          shortLabel: dStr.slice(8, 10),
          collected: vals.collected,
          expenses: vals.expenses,
          net: Math.round((vals.collected - vals.expenses) * 100) / 100,
        });
      }
      tickStep = 5;
    } else if (financialRange === "3months") {
      for (let i = 11; i >= 0; i--) {
        const endStr = shiftDateUTC(effectiveTodayIST, -i * 7);
        const startStr = shiftDateUTC(endStr, -6);
        const vals = sumRange(startStr, endStr);
        buckets.push({
          key: endStr,
          label: `${formatDayShortUTC(startStr)} – ${formatDayShortUTC(endStr)}`,
          shortLabel: formatDayShortUTC(endStr),
          collected: vals.collected,
          expenses: vals.expenses,
          net: Math.round((vals.collected - vals.expenses) * 100) / 100,
        });
      }
      tickStep = 3;
    } else {
      const [currY, currM] = effectiveTodayIST.split("-").map(Number);
      for (let i = 11; i >= 0; i--) {
        const d = new Date(Date.UTC(currY, currM - 1 - i, 1));
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth() + 1;
        const ym = `${y}-${String(m).padStart(2, "0")}`;
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const vals = sumRange(`${ym}-01`, `${ym}-${String(lastDay).padStart(2, "0")}`);
        buckets.push({
          key: ym,
          label: formatMonthFullUTC(ym),
          shortLabel: formatMonthShortUTC(ym),
          collected: vals.collected,
          expenses: vals.expenses,
          net: Math.round((vals.collected - vals.expenses) * 100) / 100,
        });
      }
      tickStep = 2;
    }

    const totalCollections = Math.round(
      buckets.reduce((s, b) => s + b.collected, 0) * 100
    ) / 100;
    const totalExpenses = Math.round(
      buckets.reduce((s, b) => s + b.expenses, 0) * 100
    ) / 100;
    const totalNet = Math.round((totalCollections - totalExpenses) * 100) / 100;

    return {
      buckets,
      totalCollections,
      totalExpenses,
      totalNet,
      tickStep,
    };
  }, [financialOverview, financialRange, effectiveTodayIST]);

  const effectiveFinancialMetric: FinancialMetric =
    !expensesReady && financialMetric !== "collections"
      ? "collections"
      : financialMetric;

  const financialChartData = useMemo<ChartPointDatum[]>(() => {
    return financialSeries.buckets.map((b) => {
      const val =
        effectiveFinancialMetric === "expenses"
          ? b.expenses
          : effectiveFinancialMetric === "net"
            ? b.net
            : b.collected;
      return {
        key: b.key,
        label: b.label,
        shortLabel: b.shortLabel,
        value: val,
        formattedValue: formatCurrency(val),
      };
    });
  }, [financialSeries.buckets, effectiveFinancialMetric]);

  const financialChartStroke =
    effectiveFinancialMetric === "expenses"
      ? "var(--destructive)"
      : effectiveFinancialMetric === "net"
        ? financialSeries.totalNet < 0
          ? "var(--destructive)"
          : "var(--success)"
        : "var(--primary)";

  const financialEmptyLabel =
    effectiveFinancialMetric === "expenses"
      ? "No expenses recorded in this period"
      : effectiveFinancialMetric === "net"
        ? "No financial activity in this period"
        : "No payments recorded in this period";

  const attendanceChartData = useMemo<ChartPointDatum[]>(() => {
    const points =
      attendanceRange === "7d"
        ? attendanceTrend.points7D
        : attendanceTrend.points30D;

    return points.map((point) => ({
      key: point.date,
      label: point.dayLabel,
      shortLabel:
        attendanceRange === "7d"
          ? formatDayShortUTC(point.date, true)
          : point.date.slice(8, 10),
      value: point.count,
      formattedValue: `${point.count} ${point.count === 1 ? "check-in" : "check-ins"}`,
    }));
  }, [attendanceRange, attendanceTrend]);

  const totalAttendanceInRange = useMemo(
    () => attendanceChartData.reduce((sum, item) => sum + item.value, 0),
    [attendanceChartData]
  );

  const yesterdayCheckIns = useMemo(() => {
    const pts = attendanceTrend.points7D;
    if (pts.length >= 2) return pts[pts.length - 2].count;
    return null;
  }, [attendanceTrend.points7D]);

  const attentionItems = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      subtitle: string;
      count: number;
      href: string;
      tone: SemanticTone;
      icon: typeof AlertTriangle;
    }> = [];

    if (needsAttention.expiringCount > 0) {
      const renewalNote =
        showFinancials &&
        needsAttention.expiringRenewalValue !== null &&
        needsAttention.expiringRenewalValue > 0
          ? ` · ${formatCurrency(needsAttention.expiringRenewalValue)} potential`
          : "";
      items.push({
        id: "expiring-soon",
        title: "Memberships expiring soon",
        subtitle: `Within 7 days${renewalNote}`,
        count: needsAttention.expiringCount,
        href: `/app/${gymId}/follow-ups`,
        tone: "amber",
        icon: Clock,
      });
    }

    if (
      showFinancials &&
      needsAttention.pendingDuesTotal !== null &&
      needsAttention.unpaidBalancesCount !== null &&
      needsAttention.unpaidBalancesCount > 0
    ) {
      items.push({
        id: "pending-dues",
        title: "Pending payments",
        subtitle: `${needsAttention.unpaidBalancesCount} ${
          needsAttention.unpaidBalancesCount === 1 ? "member" : "members"
        } · ${formatCurrency(needsAttention.pendingDuesTotal)} due`,
        count: needsAttention.unpaidBalancesCount,
        href: `/app/${gymId}/follow-ups`,
        tone: "red",
        icon: Wallet,
      });
    }

    if (
      showFinancials &&
      needsAttention.pendingPaymentApprovalsCount !== null &&
      needsAttention.pendingPaymentApprovalsCount > 0
    ) {
      items.push({
        id: "payment-approvals",
        title: "Pending payment approvals",
        subtitle: `${needsAttention.pendingPaymentApprovalsCount} awaiting verification`,
        count: needsAttention.pendingPaymentApprovalsCount,
        href: `/app/${gymId}/payments`,
        tone: "blue",
        icon: BadgeAlert,
      });
    }

    if (capabilities.canManageMembers && needsAttention.unassignedCount > 0) {
      items.push({
        id: "unassigned-members",
        title: "Members awaiting a plan",
        subtitle: "Without an active membership",
        count: needsAttention.unassignedCount,
        href: `/app/${gymId}/memberships?tab=unassigned`,
        tone: "orange",
        icon: UserPlus,
      });
    }

    return items;
  }, [needsAttention, showFinancials, capabilities.canManageMembers, gymId]);

  const showTodayCollectionKpi = showFinancials && kpis.todayCollection !== null;
  const showPendingDuesKpi = showFinancials && kpis.pendingDuesTotal !== null;
  const visibleKpiCount =
    2 + (showTodayCollectionKpi ? 1 : 0) + (showPendingDuesKpi ? 1 : 0);

  const kpiGridClass =
    visibleKpiCount === 4
      ? "grid-cols-2 lg:grid-cols-4"
      : visibleKpiCount === 3
        ? "grid-cols-2 lg:grid-cols-3"
        : "grid-cols-2";

  const quickActionsGridClass =
    quickActions.length >= 4
      ? "grid-cols-4"
      : quickActions.length === 3
        ? "grid-cols-3"
        : quickActions.length === 2
          ? "grid-cols-2"
          : "grid-cols-1";

  const showBranchPerformance = Boolean(
    branchPerformance && branchPerformance.length > 1
  );

  return (
    <div className="space-y-3 sm:space-y-4 min-w-0">
      {/* Screen-reader heading on mobile when Welcome Hero is hidden */}
      <h1 className="sr-only md:hidden">Dashboard</h1>

      {/* 1. DESKTOP WELCOME HERO CARD (Hidden on mobile 320px/390px) */}
      <section
        aria-label="Welcome summary"
        className="hidden md:grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 relative overflow-hidden rounded-[14px] border border-border px-5 py-4 shadow-[var(--shadow-card)]"
        style={{
          background:
            "radial-gradient(620px circle at 0% 0%, color-mix(in srgb, var(--primary) 11%, transparent), transparent 58%), var(--card)",
        }}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-4 right-4 h-px"
          style={{
            background:
              "linear-gradient(90deg, color-mix(in srgb, var(--primary) 42%, transparent), transparent 65%)",
          }}
        />

        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              style={{
                ...TONE_VARS[shiftContext.tone],
                backgroundColor: "var(--tone-soft)",
                borderColor: "var(--tone-edge)",
                color: "var(--tone)",
              }}
              className="inline-flex items-center gap-1.5 h-[22px] px-2.5 rounded-full border text-[12px] font-semibold leading-none"
            >
              <ShiftIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{shiftContext.shift}</span>
            </span>
            {pilotStatus?.isPilot && pilotStatus?.isActive && (
              <span className="inline-flex items-center h-[22px] px-2.5 rounded-full border border-border bg-card-elevated text-[12px] font-semibold text-text-secondary leading-none">
                {pilotStatus.badgeText}
              </span>
            )}
            <span className="text-[12.5px] text-muted-foreground">
              {shiftContext.context}
            </span>
          </div>
          <h1 className="text-[22px] font-bold tracking-[-0.025em] text-foreground leading-tight truncate">
            {greeting}, {userFirstName}
          </h1>
        </div>

        <div className="flex flex-col items-end gap-1.5 shrink-0 max-w-[320px]">
          {branches.length > 1 ? (
            <Link
              href={`/app/${gymId}/branches`}
              title="Manage or switch branch"
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-border bg-card-elevated hover:border-border-strong text-[12.5px] font-semibold text-foreground transition-colors max-w-full"
            >
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full shrink-0 animate-pulse motion-reduce:animate-none"
                style={{ backgroundColor: "var(--success)" }}
              />
              <span className="truncate">
                {gymName} · {branchName}
              </span>
            </Link>
          ) : (
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-border bg-card-elevated text-[12.5px] font-semibold text-foreground max-w-full">
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full shrink-0 animate-pulse motion-reduce:animate-none"
                style={{ backgroundColor: "var(--success)" }}
              />
              <span className="truncate">
                {gymName} · {branchName}
              </span>
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <LiveISTClock
              generatedAtIso={generatedAtIso}
              fallbackDate={formattedDateIST}
            />
          </div>
        </div>
      </section>

      {/* Non-blocking data fetch alert */}
      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive-border bg-destructive-bg px-3.5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 text-destructive-foreground"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <p className="text-[13px] font-medium leading-snug">{loadError}</p>
          </div>
          <button
            type="button"
            disabled={retrying}
            onClick={() => startRetry(() => router.refresh())}
            className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[32px] px-3 rounded-lg bg-card text-foreground border border-border text-[12.5px] font-semibold hover:bg-hover transition-colors shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {retrying ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      {showFinancials && hasUnknownBalances && (
        <p role="status" className="text-[13px] text-muted-foreground">
          Some opening balances were not recorded. Pending dues include only known balances.
        </p>
      )}

      {/* 2. 4-COLUMN COLORED KPI CARDS (2x2 ON MOBILE, 4-UP ON DESKTOP) */}
      <section aria-label="Key metrics">
        <div className={`grid ${kpiGridClass} gap-2 sm:gap-3`}>
          {showTodayCollectionKpi && kpis.todayCollection !== null && (
            <DashboardKpiTile
              tone="green"
              label="Today's collection"
              value={formatCurrency(kpis.todayCollection)}
              badge={
                kpis.todayUpiCollection !== null &&
                kpis.todayUpiCollection !== undefined
                  ? `UPI ${formatCurrency(kpis.todayUpiCollection)}`
                  : kpis.moneyCollectedThisMonth !== null
                    ? `Month ${formatCurrency(kpis.moneyCollectedThisMonth)}`
                    : "Today"
              }
              cue="Breakdown"
              icon={Wallet}
              href={`/app/${gymId}/payments`}
            />
          )}

          <DashboardKpiTile
            tone="blue"
            label="Active members"
            value={kpis.activeMembersCount.toLocaleString("en-IN")}
            badge={
              needsAttention.expiringCount > 0
                ? `${needsAttention.expiringCount} expiring`
                : "Valid plans"
            }
            cue="Valid plans"
            icon={Users}
            href={`/app/${gymId}/members`}
            title="Includes memberships expiring soon"
          />

          {showPendingDuesKpi && kpis.pendingDuesTotal !== null && (
            <DashboardKpiTile
              tone="amber"
              label="Pending dues"
              value={formatCurrency(kpis.pendingDuesTotal)}
              badge={
                kpis.unpaidBalancesCount && kpis.unpaidBalancesCount > 0
                  ? `${kpis.unpaidBalancesCount} ${
                      kpis.unpaidBalancesCount === 1 ? "member" : "members"
                    }`
                  : "All balances settled"
              }
              cue="Follow-ups"
              icon={AlertTriangle}
              href={`/app/${gymId}/follow-ups`}
            />
          )}

          <DashboardKpiTile
            tone="purple"
            label="Today's check-ins"
            value={kpis.presentTodayCount.toLocaleString("en-IN")}
            badge={
              yesterdayCheckIns !== null
                ? `${yesterdayCheckIns} yesterday`
                : "Checked in today"
            }
            cue="Checked in"
            icon={CalendarCheck}
            href={`/app/${gymId}/attendance`}
          />
        </div>
      </section>

      {/* 3. QUICK ACTIONS CARD (Hidden on mobile 320px/390px) */}
      {quickActions.length > 0 && (
        <section
          aria-label="Quick actions"
          className="hidden md:block rounded-[14px] bg-card border border-border px-4 py-3.5 shadow-[var(--shadow-card)]"
        >
          <h2 className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-muted-foreground mb-2.5">
            Quick Actions
          </h2>

          <div className={`grid ${quickActionsGridClass} gap-2.5`}>
            {quickActions.map((action) => {
              const Icon = action.icon;
              const style: CSSProperties = {
                ...TONE_VARS[action.tone],
                background:
                  "linear-gradient(125deg, var(--tone-bg) 0%, var(--card) 100%)",
                borderColor: "var(--tone-edge)",
                color: "var(--tone)",
              };
              const sharedClass =
                "group flex items-center gap-2.5 min-w-0 px-3 py-2.5 rounded-[10px] border text-[13.5px] font-semibold text-left transition-all duration-150 ease-out motion-reduce:transition-none hover:-translate-y-0.5 hover:shadow-[var(--shadow-card)] active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

              const inner = (
                <>
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{action.label}</span>
                  <ChevronRight
                    className="w-3.5 h-3.5 ml-auto opacity-70 shrink-0 transition-transform duration-150 motion-reduce:transition-none group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </>
              );

              if (action.href) {
                return (
                  <Link
                    key={action.id}
                    href={action.href}
                    style={style}
                    className={sharedClass}
                  >
                    {inner}
                  </Link>
                );
              }

              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={action.onClick}
                  style={style}
                  className={sharedClass}
                >
                  {inner}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Inline Assisted Onboarding Checklist (shown only for new/empty gyms) */}
      {showOnboardingCard && (
        <section
          aria-label="Get your gym ready"
          className="rounded-[14px] bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[16px] font-bold text-foreground">
                  Get your gym ready
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[12px] font-semibold bg-primary/10 text-primary border border-primary/20 tabular-nums">
                  {completedStepsCount} of 2 done
                </span>
              </div>
              <p className="text-[13px] text-muted-foreground leading-relaxed">
                Set up membership plans and bring in your members to start tracking attendance, renewals, and dues.
              </p>
            </div>

            <button
              type="button"
              onClick={() => dismissSetupForSession(setupState.dismissedSessionKey)}
              aria-label="Dismiss onboarding checklist"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-hover transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div
            role="progressbar"
            aria-valuenow={completedStepsCount}
            aria-valuemin={0}
            aria-valuemax={2}
            aria-label="Onboarding setup progress"
            className="h-1.5 w-full rounded-full bg-muted overflow-hidden"
          >
            <div
              className="h-full bg-primary transition-all duration-200 motion-reduce:transition-none"
              style={{ width: `${(completedStepsCount / 2) * 100}%` }}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Step 1: Create membership plans */}
            <div className="rounded-xl border border-border bg-card-elevated p-3.5 sm:p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start gap-3">
                <span
                  className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-[12px] font-bold shrink-0 ${
                    setupState.hasPlans
                      ? "bg-success-bg text-success-foreground border border-success-border"
                      : "bg-primary text-primary-foreground"
                  }`}
                >
                  {setupState.hasPlans ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    "1"
                  )}
                </span>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-[14px] font-semibold text-foreground">
                    Create membership plans
                  </h3>
                  <p className="text-[13px] text-muted-foreground leading-relaxed">
                    {setupState.hasPlans
                      ? `${setupProgress.plansCount} active ${
                          setupProgress.plansCount === 1 ? "plan" : "plans"
                        } configured. Set up your gym's membership packages and durations.`
                      : "Set up your gym's membership packages and durations."}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pl-9">
                <Link
                  href={`/app/${gymId}/memberships`}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
                    setupState.hasPlans
                      ? "bg-card text-foreground border border-border hover:bg-hover"
                      : "bg-primary text-primary-foreground hover:bg-primary-hover"
                  }`}
                >
                  <span>{setupState.hasPlans ? "View plans" : "Create plans"}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {/* Step 2: Quick data migration */}
            <div className="rounded-xl border border-border bg-card-elevated p-3.5 sm:p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start gap-3">
                <span
                  className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-[12px] font-bold shrink-0 ${
                    setupState.hasMembers
                      ? "bg-success-bg text-success-foreground border border-success-border"
                      : "bg-primary text-primary-foreground"
                  }`}
                >
                  {setupState.hasMembers ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    "2"
                  )}
                </span>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-[14px] font-semibold text-foreground">
                    Quick Migration
                  </h3>
                  <p className="text-[13px] text-muted-foreground leading-relaxed">
                    Bring your existing members, membership dates, and opening balances into GymApra via CSV or Excel (.xlsx).
                  </p>
                  {!setupState.hasPlans ? (
                    <p className="text-[12px] font-medium text-warning-foreground leading-relaxed">
                      Create at least one active membership plan in Step 1 before migrating members.
                    </p>
                  ) : (
                    <p className="text-[12px] text-muted-foreground leading-relaxed">
                      Supports CSV &amp; Excel templates up to 500 records per batch with plan matching and safe duplicate protection.
                    </p>
                  )}
                </div>
              </div>

              {(capabilities.canQuickImport ?? capabilities.canManageMembers) && (
                <div className="flex flex-wrap items-center gap-2 pl-9">
                  {(() => {
                    const importBranches = quickImportBranches ?? branches;
                    const importBranchId =
                      importBranches.length === 1
                        ? importBranches[0]?.id || ""
                        : explicitBranchId !== undefined
                          ? explicitBranchId
                          : "";
                    return (
                      <BulkImportModal
                        gymId={gymId}
                        branchId={importBranchId}
                        branches={importBranches}
                        plans={modalPlans.map((p) => ({ ...p, isActive: true }))}
                        triggerLabel="Quick Migration"
                        triggerClassName="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-primary text-primary-foreground hover:bg-primary-hover transition-colors cursor-pointer"
                      />
                    );
                  })()}
                  {capabilities.canManageMembers && (
                    <button
                      type="button"
                      onClick={() => setQuickEnrollOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold bg-card text-foreground border border-border hover:bg-hover transition-colors cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add member manually</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* GymApra Onboarding Assistance */}
          <div className="rounded-xl border border-border bg-muted/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <Upload className="w-4 h-4 text-primary shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-foreground">
                  Let us help you migrate
                </p>
                <p className="text-[12.5px] text-muted-foreground">
                  Our team can help you prepare your existing Excel files, paper registers and member records in the required GymApra format.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={COMPANY_CONTACT.callUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold bg-card text-foreground border border-border hover:bg-hover transition-colors"
              >
                <PhoneCall className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Call {COMPANY_CONTACT.phone}</span>
              </a>
              <a
                href={COMPANY_CONTACT.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold bg-success-bg text-success-foreground border border-success-border hover:opacity-90 transition-opacity"
              >
                <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                <span>WhatsApp support</span>
              </a>
            </div>
          </div>
        </section>
      )}

      {/* 4. ROW 1: FINANCIAL OVERVIEW (7fr) + REQUIRES ATTENTION (5fr) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
        {hasFinancialOverview && financialOverview && (
          <section
            aria-label="Financial overview"
            className="lg:col-span-7 min-w-0 rounded-[14px] bg-card border border-border p-3 sm:p-4 shadow-[var(--shadow-card)] flex flex-col justify-between gap-3"
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
                Financial overview
              </h2>
              <TimeRangeDropdown
                value={financialRange}
                options={FINANCIAL_RANGE_OPTIONS}
                onChange={setFinancialRange}
                ariaLabel="Financial overview range"
              />
            </div>

            {/* 3-column selectable summary: Collections / Expenses / Net flow */}
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 min-w-0">
              <button
                type="button"
                aria-pressed={effectiveFinancialMetric === "collections"}
                onClick={() => setFinancialMetric("collections")}
                className={`min-w-0 min-h-[56px] flex flex-col justify-between gap-1 rounded-[10px] border p-2 sm:p-2.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  effectiveFinancialMetric === "collections"
                    ? "bg-primary/10 border-primary/45 text-primary"
                    : "bg-card-elevated border-border text-text-secondary hover:bg-hover hover:border-border-strong"
                }`}
              >
                <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight truncate">
                  Collections
                </span>
                <span className="text-[clamp(12px,3.6vw,17px)] sm:text-[18px] font-bold tracking-tight text-foreground tabular-nums leading-tight [overflow-wrap:anywhere]">
                  {formatCurrency(financialSeries.totalCollections)}
                </span>
              </button>

              <button
                type="button"
                disabled={!expensesReady}
                aria-pressed={effectiveFinancialMetric === "expenses"}
                onClick={() => setFinancialMetric("expenses")}
                className={`min-w-0 min-h-[56px] flex flex-col justify-between gap-1 rounded-[10px] border p-2 sm:p-2.5 text-left transition-colors disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  effectiveFinancialMetric === "expenses"
                    ? "bg-destructive-bg border-destructive-border text-destructive-foreground"
                    : "bg-card-elevated border-border text-text-secondary hover:bg-hover hover:border-border-strong"
                }`}
              >
                <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight truncate">
                  Expenses
                </span>
                <span className="text-[clamp(12px,3.6vw,17px)] sm:text-[18px] font-bold tracking-tight text-foreground tabular-nums leading-tight [overflow-wrap:anywhere]">
                  {expensesReady
                    ? formatCurrency(financialSeries.totalExpenses)
                    : "Unavailable"}
                </span>
              </button>

              <button
                type="button"
                disabled={!expensesReady}
                aria-pressed={effectiveFinancialMetric === "net"}
                onClick={() => setFinancialMetric("net")}
                className={`min-w-0 min-h-[56px] flex flex-col justify-between gap-1 rounded-[10px] border p-2 sm:p-2.5 text-left transition-colors disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  effectiveFinancialMetric === "net"
                    ? financialSeries.totalNet < 0
                      ? "bg-destructive-bg border-destructive-border text-destructive-foreground"
                      : "bg-success-bg border-success-border text-success-foreground"
                    : "bg-card-elevated border-border text-text-secondary hover:bg-hover hover:border-border-strong"
                }`}
              >
                <span className="text-[11.5px] sm:text-[12.5px] font-medium leading-tight truncate">
                  Net flow
                </span>
                <span
                  className={`text-[clamp(12px,3.6vw,17px)] sm:text-[18px] font-bold tracking-tight tabular-nums leading-tight [overflow-wrap:anywhere] ${
                    !expensesReady
                      ? "text-muted-foreground"
                      : financialSeries.totalNet < 0
                        ? "text-destructive-foreground"
                        : "text-foreground"
                  }`}
                >
                  {expensesReady
                    ? formatCurrency(financialSeries.totalNet)
                    : "Unavailable"}
                </span>
              </button>
            </div>

            <FinancialAreaChart
              data={financialChartData}
              ariaLabel={`${effectiveFinancialMetric} trend chart`}
              emptyLabel={financialEmptyLabel}
              strokeVar={financialChartStroke}
              tickStep={financialSeries.tickStep}
            />

            <div className="flex items-center justify-between gap-2 pt-0.5 text-[12px] text-muted-foreground">
              <span className="truncate tabular-nums">
                {kpis.pendingDuesTotal === null
                  ? hasUnknownBalances
                    ? "Pending dues: Not recorded"
                    : "Pending dues: Unavailable"
                  : `Pending dues: ${formatCurrency(kpis.pendingDuesTotal)}`}
              </span>
              <Link
                href={
                  capabilities.canViewReports
                    ? `/app/${gymId}/reports`
                    : `/app/${gymId}/payments`
                }
                className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline shrink-0"
              >
                <span>{capabilities.canViewReports ? "Reports" : "Payments"}</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </section>
        )}

        {/* Requires Attention */}
        <section
          aria-label="Requires attention"
          className={`${
            hasFinancialOverview ? "lg:col-span-5" : "lg:col-span-12"
          } min-w-0 rounded-[14px] bg-card border border-border p-3 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-2.5`}
        >
          <div className="flex items-center justify-between gap-2 mb-0.5">
            <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
              Requires attention
            </h2>
            <Link
              href={`/app/${gymId}/follow-ups`}
              className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-primary hover:underline shrink-0"
            >
              <span>Follow-ups</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {attentionItems.length === 0 &&
          showFinancials &&
          kpis.pendingDuesTotal === null ? (
            <div className="flex-1 rounded-xl border border-dashed border-border bg-card-elevated/60 p-5 flex items-center justify-center text-center text-[13px] text-muted-foreground">
              Payment follow-ups cannot be confirmed.
            </div>
          ) : attentionItems.length === 0 ? (
            <div className="flex-1 rounded-xl border border-dashed border-border bg-card-elevated/60 p-6 flex flex-col items-center justify-center text-center gap-2">
              <span className="w-9 h-9 rounded-full bg-success-bg text-success-foreground border border-success-border inline-flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              </span>
              <p className="text-[14px] font-semibold text-foreground">All caught up</p>
              <p className="text-[12.5px] text-muted-foreground max-w-xs">
                No urgent expiring memberships or follow-ups at the moment.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {attentionItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    style={{
                      ...TONE_VARS[item.tone],
                      background:
                        "linear-gradient(125deg, var(--tone-bg) 0%, var(--card) 100%)",
                      borderColor: "var(--tone-edge)",
                    }}
                    className="group flex items-center gap-2.5 min-h-[52px] w-full px-3 py-2 rounded-[10px] border text-left transition-all duration-150 motion-reduce:transition-none hover:translate-x-[1px] hover:shadow-[var(--shadow-card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      className="w-8 h-8 rounded-[8px] border inline-flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: "var(--tone-soft)",
                        borderColor: "var(--tone-edge)",
                        color: "var(--tone)",
                      }}
                      aria-hidden="true"
                    >
                      <Icon className="w-4 h-4" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-semibold text-foreground leading-snug truncate">
                        {item.title}
                      </p>
                      <p className="text-[12px] text-text-secondary leading-snug truncate tabular-nums">
                        {item.subtitle}
                      </p>
                    </div>

                    <span
                      className="text-[17px] font-bold tabular-nums shrink-0 pl-1"
                      style={{ color: "var(--tone)" }}
                    >
                      {item.count}
                    </span>
                    <ChevronRight
                      className="w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-150 motion-reduce:transition-none group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 5. BRANCH PERFORMANCE (MULTI-BRANCH ALL-BRANCHES VIEW ONLY) */}
      {showBranchPerformance && branchPerformance && (
        <section
          aria-label="Branch performance"
          className="min-w-0 rounded-[14px] bg-card border border-border p-3 sm:p-4 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
              Branch performance
            </h2>
            <Link
              href={`/app/${gymId}/branches`}
              className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-primary hover:underline shrink-0"
            >
              <span>Switch branch</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div
            className={`grid ${
              showFinancials
                ? "grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)_36px] sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)_48px]"
                : "grid-cols-[minmax(0,1fr)_auto]"
            } gap-1.5 sm:gap-2 px-1 sm:px-2 pb-2 text-[12px] font-medium text-muted-foreground`}
          >
            <span>Branch</span>
            {showFinancials && (
              <>
                <span className="text-right">Today</span>
                <span className="text-right">Dues</span>
              </>
            )}
            <span className="text-right">Visits</span>
          </div>

          <div className="divide-y divide-divider border-t border-divider">
            {branchPerformance.map((branch) => (
              <Link
                key={branch.id}
                href={`/app/${gymId}/dashboard?branchId=${encodeURIComponent(branch.id)}`}
                className={`grid ${
                  showFinancials
                    ? "grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)_36px] sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)_48px]"
                    : "grid-cols-[minmax(0,1fr)_auto]"
                } items-center gap-1.5 sm:gap-2 min-h-[44px] px-1 sm:px-2 py-2 text-[12px] sm:text-[13px] hover:bg-hover rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
              >
                <span className="font-semibold text-foreground truncate min-w-0">
                  {branch.name.replace(/ Branch$/i, "")}
                </span>
                {showFinancials && (
                  <>
                    <span className="text-right font-semibold text-success-foreground tabular-nums leading-tight [overflow-wrap:anywhere] sm:truncate">
                      {branch.todayCollection === null
                        ? "—"
                        : formatCurrency(branch.todayCollection)}
                    </span>
                    <span className="text-right font-semibold text-warning-foreground tabular-nums leading-tight [overflow-wrap:anywhere] sm:truncate">
                      {branch.pendingDues === null
                        ? "—"
                        : formatCurrency(branch.pendingDues)}
                    </span>
                  </>
                )}
                <span className="text-right font-semibold text-foreground tabular-nums">
                  {branch.todayVisits}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* 6. FULL-WIDTH MEMBERS OVERVIEW BAR */}
      <section
        aria-label="Members overview"
        className="min-w-0 rounded-[14px] bg-card border border-border p-3 sm:p-4 shadow-[var(--shadow-card)] space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
            Members overview
          </h2>
          <Link
            href={`/app/${gymId}/members`}
            className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-primary hover:underline shrink-0"
          >
            <span>View all</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>

        {membersOverview.totalWithKnownStatus === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-[13px] text-muted-foreground">
              No active memberships in this branch yet.
            </p>
            <Link
              href={`/app/${gymId}/memberships`}
              className="text-[13px] font-semibold text-primary hover:underline shrink-0"
            >
              Assign or create a plan
            </Link>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div
              role="group"
              aria-label="Active membership distribution"
              className="flex gap-1 h-[14px] w-full rounded-[7px] bg-muted p-[2px] border border-border/70 overflow-hidden"
            >
              {membersOverview.segments
                .filter((seg) => seg.count > 0)
                .map((seg) => {
                  const toneColor =
                    seg.tone === "warning"
                      ? "var(--warning)"
                      : seg.tone === "danger"
                        ? "var(--destructive)"
                        : seg.tone === "info"
                          ? "var(--info)"
                          : "var(--success)";

                  return (
                    <Link
                      key={seg.key}
                      href={seg.href}
                      aria-label={`${seg.label}: ${seg.count} members`}
                      title={`${seg.label}: ${seg.count}`}
                      className="h-full rounded-[5px] transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      style={{
                        flexGrow: seg.count,
                        flexBasis: 0,
                        minWidth: "6px",
                        backgroundColor: toneColor,
                      }}
                    />
                  );
                })}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px]">
              {membersOverview.segments.map((seg) => {
                const pct = Math.round(
                  (seg.count / membersOverview.totalWithKnownStatus) * 100
                );
                const dotColor =
                  seg.tone === "warning"
                    ? "var(--warning)"
                    : seg.tone === "danger"
                      ? "var(--destructive)"
                      : seg.tone === "info"
                        ? "var(--info)"
                        : "var(--success)";

                return (
                  <Link
                    key={seg.key}
                    href={seg.href}
                    className="inline-flex items-center gap-1.5 hover:underline min-w-0"
                  >
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-[3px] shrink-0"
                      style={{ backgroundColor: dotColor }}
                    />
                    <span className="text-text-secondary font-medium">{seg.label}</span>
                    <strong className="font-bold text-foreground tabular-nums">
                      {seg.count}
                    </strong>
                    <span className="text-muted-foreground tabular-nums">({pct}%)</span>
                  </Link>
                );
              })}

              <span className="sm:ml-auto text-[12px] text-muted-foreground tabular-nums">
                {membersOverview.totalWithKnownStatus} active total
              </span>
            </div>

            {membersOverview.hasOtherMembers && (
              <p className="text-[12px] text-muted-foreground leading-snug">
                Reflects active memberships only; members awaiting plan assignment or with past contracts are tracked in{" "}
                <Link href={`/app/${gymId}/members`} className="text-primary hover:underline">
                  Members
                </Link>
                .
              </p>
            )}
          </div>
        )}
      </section>

      {/* 7. ROW 3: ATTENDANCE TREND (7fr) + RECENT ACTIVITY (5fr) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
        <section
          aria-label="Attendance trend"
          className="lg:col-span-7 min-w-0 rounded-[14px] bg-card border border-border p-3 sm:p-4 shadow-[var(--shadow-card)] flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
              Attendance trend
            </h2>
            <TimeRangeDropdown
              value={attendanceRange}
              options={ATTENDANCE_RANGE_OPTIONS}
              onChange={setAttendanceRange}
              ariaLabel="Attendance trend range"
            />
          </div>

          <AttendanceBarChart
            data={attendanceChartData}
            ariaLabel="Daily member check-ins bar chart"
            emptyLabel="No check-ins recorded in this window"
            tickStep={attendanceRange === "7d" ? 1 : 5}
          />

          <div className="flex items-center justify-between gap-2 pt-0.5 text-[12px] text-muted-foreground">
            <span className="truncate tabular-nums">
              {attendanceRange === "7d"
                ? `${totalAttendanceInRange} total check-ins · ${attendanceTrend.uniqueMembers7D} unique ${
                    attendanceTrend.uniqueMembers7D === 1 ? "member" : "members"
                  }`
                : `${totalAttendanceInRange} total check-ins in last 30 days`}
            </span>
            <Link
              href={`/app/${gymId}/attendance`}
              className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline shrink-0"
            >
              <span>Attendance</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <section
          aria-label="Recent activity"
          className="lg:col-span-5 min-w-0 rounded-[14px] bg-card border border-border p-3 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
              Recent activity
            </h2>
            <Link
              href={
                capabilities.canRecordAttendance
                  ? `/app/${gymId}/attendance`
                  : `/app/${gymId}/members`
              }
              className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-primary hover:underline shrink-0"
            >
              <span>View log</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {recentActivities.length === 0 ? (
            <div className="flex-1 rounded-xl border border-dashed border-border bg-card-elevated/60 p-6 flex flex-col items-center justify-center text-center gap-1.5">
              <Clock className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
              <p className="text-[14px] font-semibold text-foreground">
                No recent activity yet
              </p>
              <p className="text-[12.5px] text-muted-foreground">
                Member enrollments, payments, and check-ins will appear here.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-divider">
              {recentActivities.slice(0, 5).map((item) => {
                const { icon: Icon, tone } = getActivityMeta(item.type);
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      style={TONE_VARS[tone]}
                      className="flex items-center gap-2.5 min-h-[48px] py-2 px-1.5 -mx-1.5 rounded-lg hover:bg-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span
                        className="w-7 h-7 rounded-[7px] border inline-flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: "var(--tone-soft)",
                          borderColor: "var(--tone-edge)",
                          color: "var(--tone)",
                        }}
                        aria-hidden="true"
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-semibold text-foreground leading-snug truncate">
                          {item.title}
                        </p>
                        <p className="text-[12px] text-muted-foreground leading-snug truncate">
                          {item.meta
                            ? `${item.meta} · ${formatRelativeTime(item.timestamp, generatedAtIso)}`
                            : formatRelativeTime(item.timestamp, generatedAtIso)}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <CheckInTimeBadge isoTime={item.timestamp} />
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Persistent Help & Support Bar */}
      <DashboardHelpSupportBar gymId={gymId} />

      {/* Controlled Action Modals */}
      {capabilities.canManageMembers && (
        <QuickEnrollModal
          gymId={gymId}
          branchId={selectedBranchId}
          branches={branches}
          plans={modalPlans}
          hideTrigger
          controlledOpen={quickEnrollOpen}
          onControlledClose={() => setQuickEnrollOpen(false)}
          onSuccess={() => router.refresh()}
        />
      )}

      {capabilities.canManagePlans && (
        <CreatePlanModal
          gymId={gymId}
          branches={branches}
          defaultBranchId={selectedBranchId}
          isOpen={createPlanOpen}
          onClose={() => setCreatePlanOpen(false)}
        />
      )}
    </div>
  );
}
