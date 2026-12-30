"use client";

import {
  useState,
  useMemo,
  useCallback,
  type KeyboardEvent,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Wallet,
  Users,
  CalendarCheck,
  Calendar,
  TrendingUp,
  Receipt,
  UserPlus,
  Layers,
  Clock,
  ChevronDown,
  ChevronRight,
  Percent,
  Activity,
  AlertTriangle,
  RefreshCw,
  Building2,
  Sparkles,
} from "lucide-react";
import {
  ReportDonutChart,
  ReportEmptyState,
  ReportHorizontalBars,
  ReportXyChart,
  type ReportChartPoint,
} from "@/components/reports/report-charts";
import {
  enumerateReportBuckets,
  formatDisplayDate,
  formatRupees,
  getLocalTodayDateString,
  getUnifiedPeriodRange,
  validateCustomDateRange,
  type UnifiedReportPeriod,
} from "@/lib/reports/report-utils";
import { APP_TIMEZONE } from "@/lib/config/timezone";
import {
  deduplicateById,
  sumNetConfirmedCollections,
  summarizeOperationalSnapshot,
  summarizePeriodFinancials,
} from "@/lib/analytics/shared-metrics";
import type { MigratedBalancesSummary } from "@/lib/payments/migrated-balances";

export type UnifiedReportTab = "overview" | "financial" | "members" | "attendance";
type ActiveReportTab = "financial" | "members" | "attendance";

export interface UnifiedReportMember {
  id: string;
  fullName: string;
  status: string;
  branchId: string;
  createdDateIST: string;
  joiningDateIST?: string;
  isMigrated?: boolean;
}

export interface UnifiedReportMembership {
  id: string;
  memberId: string;
  planId?: string | null;
  planName: string;
  planPrice?: number | null;
  startDate: string;
  endDate: string;
  status: string;
  branchId: string;
}

export interface UnifiedReportAttendance {
  id: string;
  memberId: string;
  branchId: string;
  checkInDate: string;
  checkInMethod?: string | null;
}

export interface UnifiedReportPayment {
  id: string;
  amount: number;
  paymentMethod: string;
  paymentStatus: string;
  paymentDate: string;
  membershipId?: string | null;
  branchId: string;
}

export interface UnifiedReportExpense {
  id: string;
  amount: number;
  category: string;
  expenseDate: string;
  paymentMethod: string;
  branchId: string;
  status?: string | null;
}

export interface UnifiedReportsProps {
  gymId: string;
  gymName: string;
  activeBranchName: string;
  branches: Array<{ id: string; name: string }>;
  isMultiBranchScope: boolean;
  todayStr?: string;
  initialTab?: UnifiedReportTab;
  canViewFinancials: boolean;
  members: UnifiedReportMember[];
  memberships: UnifiedReportMembership[];
  attendance: UnifiedReportAttendance[];
  attendanceTruncated?: boolean;
  payments: UnifiedReportPayment[] | null;
  expenses: UnifiedReportExpense[] | null;
  openingBalancesSummary?: MigratedBalancesSummary | null;
  loadError?: string | null;
}

type SemanticTone = "green" | "blue" | "amber" | "red" | "purple" | "slate";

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
  slate: {
    "--tone": "var(--text-secondary)",
    "--tone-solid": "var(--border-strong)",
    "--tone-bg": "var(--muted)",
    "--tone-edge": "var(--border)",
    "--tone-soft": "var(--muted)",
  } as CSSProperties,
};

const PERIOD_OPTIONS: Array<{ id: UnifiedReportPeriod; label: string }> = [
  { id: "today", label: "Today" },
  { id: "last_7_days", label: "Last 7 days" },
  { id: "this_month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "this_quarter", label: "This quarter" },
  { id: "this_year", label: "This year" },
  { id: "custom", label: "Custom range" },
];

function formatMethodLabel(method: string | null | undefined): string {
  const normalized = (method || "other").toLowerCase();
  switch (normalized) {
    case "upi":
      return "UPI";
    case "cash":
      return "Cash";
    case "card":
      return "Card";
    case "bank_transfer":
      return "Bank transfer";
    case "cheque":
      return "Cheque";
    case "staff_manual":
      return "Staff manual";
    case "member_portal":
      return "Member portal";
    case "kiosk_qr":
      return "Kiosk QR";
    case "biometric":
      return "Biometric";
    default:
      return normalized.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

function formatCategoryLabel(category: string | null | undefined): string {
  const clean = (category || "other").trim();
  return clean.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function addDaysLocal(baseDateStr: string, deltaDays: number): string {
  const [y, m, d] = baseDateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function computeDelta(
  current: number | null,
  previous: number | null,
  options: { isPercentagePoint?: boolean; invertGood?: boolean } = {}
): { text: string; toneClass: string } {
  if (current === null || previous === null) {
    return { text: "No baseline", toneClass: "text-muted-foreground" };
  }
  const { isPercentagePoint = false, invertGood = false } = options;
  let change: number | null = null;
  if (isPercentagePoint) {
    change = current - previous;
  } else if (previous === 0) {
    return { text: "No baseline", toneClass: "text-muted-foreground" };
  } else {
    change = (100 * (current - previous)) / Math.abs(previous);
  }

  if (Math.abs(change) < 0.05) {
    return { text: "No change", toneClass: "text-muted-foreground" };
  }

  const isUp = change > 0;
  const isPositiveOutcome = invertGood ? !isUp : isUp;
  const arrow = isUp ? "↑" : "↓";
  const unit = isPercentagePoint ? " pp" : "%";
  return {
    text: `${arrow} ${Math.abs(change).toFixed(1)}${unit}`,
    toneClass: isPositiveOutcome
      ? "text-success-foreground"
      : "text-destructive-foreground",
  };
}

function ReportKpiTile({
  tone,
  label,
  value,
  badgeText,
  badgeToneClass,
  icon: Icon,
  href,
}: {
  tone: SemanticTone;
  label: string;
  value: string;
  badgeText: string;
  badgeToneClass?: string;
  icon: typeof Wallet;
  href?: string;
}) {
  const content = (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-3.5 h-[2px] opacity-85"
        style={{
          background: "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-7 -bottom-10 w-24 h-24 rounded-full border opacity-[0.2] -z-10"
        style={{
          borderColor: "var(--tone-edge)",
          boxShadow:
            "0 0 0 12px color-mix(in srgb, var(--tone-edge) 16%, transparent)",
        }}
      />

      <div className="flex items-start justify-between gap-1.5 min-w-0">
        <span className="text-[12px] sm:text-[13px] font-semibold text-text-secondary leading-snug">
          {label}
        </span>
        <span
          className="hidden min-[360px]:inline-flex w-6 h-6 sm:w-[29px] sm:h-[29px] rounded-[7px] sm:rounded-[8px] border items-center justify-center shrink-0"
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

      <div className="text-[clamp(17px,4.8vw,22px)] sm:text-[24px] font-bold tracking-tight text-foreground leading-[1.12] tabular-nums [overflow-wrap:anywhere]">
        {value}
      </div>

      <span
        className={`self-start inline-flex items-center max-w-full rounded-full border px-2 py-0.5 text-[11.5px] sm:text-[12px] font-semibold leading-tight truncate tabular-nums ${
          badgeToneClass || "text-text-secondary"
        }`}
        style={{
          backgroundColor: "var(--tone-soft)",
          borderColor: "var(--tone-edge)",
        }}
      >
        {badgeText}
      </span>
    </>
  );

  const style: CSSProperties = {
    ...TONE_VARS[tone],
    background: "linear-gradient(135deg, var(--tone-bg) 0%, var(--card) 86%)",
    borderColor: "var(--tone-edge)",
  };

  const baseClass =
    "relative isolate overflow-hidden flex flex-col justify-between gap-2 min-w-0 rounded-[14px] border p-2.5 sm:p-3.5 lg:px-4 lg:py-3.5 text-left shadow-[var(--shadow-card)]";

  if (href) {
    return (
      <Link
        href={href}
        style={style}
        className={`${baseClass} transition-all duration-150 motion-reduce:transition-none sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
      >
        {content}
      </Link>
    );
  }

  return (
    <div style={style} className={baseClass}>
      {content}
    </div>
  );
}

export function UnifiedReportsClient({
  gymId,
  activeBranchName,
  branches,
  isMultiBranchScope,
  todayStr: initialTodayStr,
  initialTab = "overview",
  canViewFinancials: authorized,
  members,
  memberships,
  attendance,
  attendanceTruncated = false,
  payments,
  expenses,
  openingBalancesSummary = null,
  loadError,
}: UnifiedReportsProps) {
  const router = useRouter();
  const todayStr = useMemo(
    () => initialTodayStr || getLocalTodayDateString(APP_TIMEZONE),
    [initialTodayStr]
  );

  const canViewFinancials = authorized && payments !== null && expenses !== null;
  const availableTabs = useMemo(() => {
    const tabs: Array<{
      id: ActiveReportTab;
      label: string;
      icon: typeof Wallet;
    }> = [];

    if (authorized) {
      tabs.push({ id: "financial", label: "Financial", icon: Wallet });
    }
    tabs.push({ id: "members", label: "Members", icon: Users });
    tabs.push({ id: "attendance", label: "Attendance", icon: CalendarCheck });
    return tabs;
  }, [authorized]);

  const defaultTab: ActiveReportTab = authorized ? "financial" : "members";

  // Silently normalize ?tab=overview or any invalid/unauthorized tab to defaultTab
  const safeInitialTab: ActiveReportTab = useMemo(() => {
    const matched = availableTabs.find((t) => t.id === initialTab);
    return matched ? matched.id : defaultTab;
  }, [availableTabs, initialTab, defaultTab]);

  const [activeTab, setActiveTab] = useState<ActiveReportTab>(safeInitialTab);
  const [period, setPeriod] = useState<UnifiedReportPeriod>("this_month");
  const [customDraftStart, setCustomDraftStart] = useState<string>(
    `${todayStr.slice(0, 7)}-01`
  );
  const [customDraftEnd, setCustomDraftEnd] = useState<string>(todayStr);
  const [appliedCustomRange, setAppliedCustomRange] = useState<{
    start: string;
    end: string;
  }>({
    start: `${todayStr.slice(0, 7)}-01`,
    end: todayStr,
  });
  const [customError, setCustomError] = useState<string | null>(null);

  const resolvedActiveTab: ActiveReportTab = availableTabs.some(
    (t) => t.id === activeTab
  )
    ? activeTab
    : defaultTab;

  const dateRange = useMemo(
    () =>
      getUnifiedPeriodRange(
        period,
        appliedCustomRange.start,
        appliedCustomRange.end,
        todayStr,
        APP_TIMEZONE
      ),
    [period, appliedCustomRange, todayStr]
  );

  const prevRange = useMemo(
    () => ({
      startDate: addDaysLocal(dateRange.startDate, -dateRange.dayCount),
      endDate: addDaysLocal(dateRange.startDate, -1),
    }),
    [dateRange.startDate, dateRange.dayCount]
  );

  const handlePeriodChange = useCallback(
    (nextPeriod: UnifiedReportPeriod) => {
      setCustomError(null);
      setPeriod(nextPeriod);
      if (nextPeriod === "custom") {
        setCustomDraftStart(dateRange.startDate);
        setCustomDraftEnd(dateRange.endDate);
        setAppliedCustomRange({
          start: dateRange.startDate,
          end: dateRange.endDate,
        });
      }
    },
    [dateRange.startDate, dateRange.endDate]
  );

  const handleApplyCustomRange = () => {
    const check = validateCustomDateRange(
      customDraftStart,
      customDraftEnd,
      todayStr
    );
    if (!check.valid) {
      setCustomError(check.error || "Invalid date range.");
      return;
    }
    setCustomError(null);
    setAppliedCustomRange({ start: customDraftStart, end: customDraftEnd });
    setPeriod("custom");
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const idx = availableTabs.findIndex((t) => t.id === resolvedActiveTab);
    if (idx === -1) return;
    let nextIdx = idx;
    if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = availableTabs.length - 1;
    else if (e.key === "ArrowRight") nextIdx = (idx + 1) % availableTabs.length;
    else if (e.key === "ArrowLeft")
      nextIdx = (idx - 1 + availableTabs.length) % availableTabs.length;
    setActiveTab(availableTabs[nextIdx].id);
  };

  // Current & preceding equal-length financial summaries
  const financialSummary = useMemo(
    () =>
      canViewFinancials
        ? summarizePeriodFinancials(
            payments,
            expenses,
            dateRange.startDate,
            dateRange.endDate
          )
        : null,
    [canViewFinancials, payments, expenses, dateRange]
  );

  const prevFinancialSummary = useMemo(
    () =>
      canViewFinancials
        ? summarizePeriodFinancials(
            payments,
            expenses,
            prevRange.startDate,
            prevRange.endDate
          )
        : null,
    [canViewFinancials, payments, expenses, prevRange]
  );

  const periodPayments = useMemo(
    () => financialSummary?.periodPayments ?? [],
    [financialSummary]
  );
  const periodExpenses = useMemo(
    () => financialSummary?.countableExpenses ?? [],
    [financialSummary]
  );

  const uniqueMembers = useMemo(() => deduplicateById(members), [members]);
  const filterNewMembers = useCallback(
    (start: string, end: string) =>
      uniqueMembers.filter((m) => {
        const effectiveJoinDate =
          m.joiningDateIST !== undefined && m.joiningDateIST !== null
            ? m.joiningDateIST
            : m.isMigrated
              ? ""
              : m.createdDateIST;
        return (
          Boolean(effectiveJoinDate) &&
          effectiveJoinDate >= start &&
          effectiveJoinDate <= end
        );
      }),
    [uniqueMembers]
  );

  const periodNewMembers = useMemo(
    () => filterNewMembers(dateRange.startDate, dateRange.endDate),
    [filterNewMembers, dateRange]
  );
  const prevNewMembersCount = useMemo(
    () => filterNewMembers(prevRange.startDate, prevRange.endDate).length,
    [filterNewMembers, prevRange]
  );

  const uniqueAttendance = useMemo(
    () => deduplicateById(attendance),
    [attendance]
  );
  const periodAttendance = useMemo(
    () =>
      uniqueAttendance.filter(
        (a) =>
          a.checkInDate >= dateRange.startDate &&
          a.checkInDate <= dateRange.endDate
      ),
    [uniqueAttendance, dateRange]
  );
  const prevAttendance = useMemo(
    () =>
      uniqueAttendance.filter(
        (a) =>
          a.checkInDate >= prevRange.startDate &&
          a.checkInDate <= prevRange.endDate
      ),
    [uniqueAttendance, prevRange]
  );

  const operationalSnapshot = useMemo(
    () =>
      summarizeOperationalSnapshot({
        members,
        memberships,
        todayIST: todayStr,
      }),
    [members, memberships, todayStr]
  );

  const memberSnapshot = useMemo(
    () => ({
      totalMembers: operationalSnapshot.totalMembers,
      healthyActive: operationalSnapshot.healthyActiveMembers,
      expiringSoon: operationalSnapshot.expiringSoonMembers,
      withoutValidPlan: operationalSnapshot.withoutValidPlanMembers,
      validPlansMembersCount: operationalSnapshot.validActivePlanMembers,
      popularPlans: operationalSnapshot.popularPlans,
    }),
    [operationalSnapshot]
  );

  // Attendance aggregates
  const totalCheckIns = periodAttendance.length;
  const uniqueVisitors = useMemo(
    () => new Set(periodAttendance.map((a) => a.memberId)).size,
    [periodAttendance]
  );
  const avgDailyVisits = totalCheckIns / dateRange.dayCount;
  const avgVisitsPerMember =
    uniqueVisitors > 0 ? totalCheckIns / uniqueVisitors : null;

  const prevTotalCheckIns = prevAttendance.length;
  const prevUniqueVisitors = useMemo(
    () => new Set(prevAttendance.map((a) => a.memberId)).size,
    [prevAttendance]
  );
  const prevAvgDailyVisits = prevTotalCheckIns / dateRange.dayCount;
  const prevAvgVisitsPerMember =
    prevUniqueVisitors > 0 ? prevTotalCheckIns / prevUniqueVisitors : null;

  // Time-series buckets
  const standardBuckets = useMemo(
    () => enumerateReportBuckets(dateRange.startDate, dateRange.endDate, false),
    [dateRange.startDate, dateRange.endDate]
  );
  const dailyBuckets = useMemo(
    () => enumerateReportBuckets(dateRange.startDate, dateRange.endDate, true),
    [dateRange.startDate, dateRange.endDate]
  );

  const financialBucketRows = useMemo(() => {
    if (!canViewFinancials) return [];
    return standardBuckets.map((bucket) => {
      const pRows = periodPayments.filter(
        (p) => p.paymentDate >= bucket.start && p.paymentDate <= bucket.end
      );
      const eRows = periodExpenses.filter(
        (e) => e.expenseDate >= bucket.start && e.expenseDate <= bucket.end
      );
      const collected = sumNetConfirmedCollections(pRows);
      const spent = eRows.reduce((s, e) => s + Number(e.amount || 0), 0);
      return {
        ...bucket,
        collected,
        spent,
        net: collected - spent,
      };
    });
  }, [canViewFinancials, standardBuckets, periodPayments, periodExpenses]);

  const financialChartPoints = useMemo<ReportChartPoint[]>(
    () =>
      financialBucketRows.map((row) => ({
        key: row.key,
        label: row.label,
        rangeDetail:
          row.start === row.end
            ? formatDisplayDate(row.start)
            : `${formatDisplayDate(row.start)} – ${formatDisplayDate(row.end)}`,
        values: {
          collected: row.collected,
          spent: row.spent,
          net: row.net,
        },
      })),
    [financialBucketRows]
  );

  const memberBucketRows = useMemo(
    () =>
      standardBuckets.map((bucket) => ({
        ...bucket,
        newMembers: periodNewMembers.filter((m) => {
          const effectiveJoinDate =
            m.joiningDateIST !== undefined ? m.joiningDateIST : m.createdDateIST;
          return (
            Boolean(effectiveJoinDate) &&
            effectiveJoinDate >= bucket.start &&
            effectiveJoinDate <= bucket.end
          );
        }).length,
      })),
    [standardBuckets, periodNewMembers]
  );

  const memberChartPoints = useMemo<ReportChartPoint[]>(
    () =>
      memberBucketRows.map((row) => ({
        key: row.key,
        label: row.label,
        rangeDetail:
          row.start === row.end
            ? formatDisplayDate(row.start)
            : `${formatDisplayDate(row.start)} – ${formatDisplayDate(row.end)}`,
        values: {
          newMembers: row.newMembers,
        },
      })),
    [memberBucketRows]
  );

  const attendanceBucketRows = useMemo(
    () =>
      dailyBuckets.map((bucket) => {
        const rows = periodAttendance.filter(
          (a) => a.checkInDate >= bucket.start && a.checkInDate <= bucket.end
        );
        return {
          ...bucket,
          visits: rows.length,
          uniqueVisitors: new Set(rows.map((r) => r.memberId)).size,
        };
      }),
    [dailyBuckets, periodAttendance]
  );

  const attendanceChartPoints = useMemo<ReportChartPoint[]>(
    () =>
      attendanceBucketRows.map((row) => ({
        key: row.key,
        label: row.label,
        rangeDetail:
          row.start === row.end
            ? formatDisplayDate(row.start)
            : `${formatDisplayDate(row.start)} – ${formatDisplayDate(row.end)}`,
        values: {
          visits: row.visits,
        },
      })),
    [attendanceBucketRows]
  );

  // Payment method distribution
  const paymentMethodItems = useMemo(() => {
    if (!canViewFinancials) return [];
    const map = new Map<string, { amount: number; count: number }>();
    for (const p of periodPayments) {
      if (p.paymentStatus === "paid" || p.paymentStatus === "partial") {
        const label = formatMethodLabel(p.paymentMethod);
        const cur = map.get(label) || { amount: 0, count: 0 };
        map.set(label, { amount: cur.amount + p.amount, count: cur.count + 1 });
      }
    }
    return Array.from(map.entries())
      .map(([label, stats]) => ({
        key: label,
        label,
        value: stats.amount,
        sublabel: `${stats.count} ${stats.count === 1 ? "payment" : "payments"}`,
      }))
      .sort((a, b) => b.value - a.value);
  }, [canViewFinancials, periodPayments]);

  // Expense category breakdown
  const expenseCategoryItems = useMemo(() => {
    if (!canViewFinancials) return [];
    const map = new Map<string, { amount: number; count: number; raw: string }>();
    for (const e of periodExpenses) {
      const raw = e.category || "other";
      const cur = map.get(raw) || { amount: 0, count: 0, raw };
      map.set(raw, { amount: cur.amount + e.amount, count: cur.count + 1, raw });
    }
    return Array.from(map.values())
      .map((item) => ({
        key: item.raw,
        label: formatCategoryLabel(item.raw),
        value: item.amount,
        sublabel: `${item.count} ${item.count === 1 ? "voucher" : "vouchers"}`,
        href: `/app/${gymId}/expenses/all?category=${encodeURIComponent(item.raw)}`,
      }))
      .sort((a, b) => b.value - a.value);
  }, [canViewFinancials, periodExpenses, gymId]);

  // Collections by membership plan (mapped from membership_id)
  const collectionsByPlanItems = useMemo(() => {
    if (!canViewFinancials) return [];
    const planNameByMembershipId = new Map<string, string>();
    for (const ms of memberships) {
      planNameByMembershipId.set(ms.id, ms.planName || "Standard Plan");
    }
    const map = new Map<string, { amount: number; count: number }>();
    for (const p of periodPayments) {
      if (p.paymentStatus === "paid" || p.paymentStatus === "partial") {
        const planLabel = p.membershipId
          ? planNameByMembershipId.get(p.membershipId) || "Other Membership"
          : "Unlinked / Direct Payment";
        const cur = map.get(planLabel) || { amount: 0, count: 0 };
        map.set(planLabel, { amount: cur.amount + p.amount, count: cur.count + 1 });
      }
    }
    return Array.from(map.entries())
      .map(([planLabel, stats]) => ({
        key: planLabel,
        label: planLabel,
        value: stats.amount,
        formattedValue: formatRupees(stats.amount),
        sublabel: `${stats.count} ${stats.count === 1 ? "payment" : "payments"}`,
      }))
      .sort((a, b) => b.value - a.value);
  }, [canViewFinancials, memberships, periodPayments]);

  // Branch comparison financial chart (multi-branch only)
  const branchFinancialPoints = useMemo<ReportChartPoint[]>(() => {
    if (!canViewFinancials || !isMultiBranchScope || branches.length <= 1) return [];
    return branches.map((b) => {
      const bCollected = sumNetConfirmedCollections(
        periodPayments.filter((p) => p.branchId === b.id)
      );
      const bSpent = periodExpenses
        .filter((e) => e.branchId === b.id)
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      return {
        key: b.id,
        label: b.name.replace(/\s+Branch$/i, ""),
        rangeDetail: b.name,
        values: { collected: bCollected, spent: bSpent },
      };
    });
  }, [canViewFinancials, isMultiBranchScope, branches, periodPayments, periodExpenses]);

  // Weekday attendance breakdown (Mon..Sun calendar average over selected range)
  const weekdayBars = useMemo(() => {
    const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const dayOccurrences = Array(7).fill(0);
    const visitTotals = Array(7).fill(0);

    for (let i = 0; i < dateRange.dayCount; i++) {
      const dateStr = addDaysLocal(dateRange.startDate, i);
      const weekday = (new Date(`${dateStr}T00:00:00Z`).getUTCDay() + 6) % 7;
      dayOccurrences[weekday] += 1;
    }

    for (const a of periodAttendance) {
      const weekday = (new Date(`${a.checkInDate}T00:00:00Z`).getUTCDay() + 6) % 7;
      visitTotals[weekday] += 1;
    }

    return names.map((name, idx) => {
      const avg = dayOccurrences[idx] > 0 ? visitTotals[idx] / dayOccurrences[idx] : 0;
      return {
        key: name,
        label: name,
        value: avg,
        formattedValue: `${avg.toFixed(1)} avg`,
        sublabel: `${visitTotals[idx]} total`,
      };
    });
  }, [dateRange.startDate, dateRange.dayCount, periodAttendance]);

  // Check-in method breakdown
  const checkInMethodItems = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of periodAttendance) {
      const label = formatMethodLabel(a.checkInMethod);
      map.set(label, (map.get(label) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([label, count]) => ({
        key: label,
        label,
        value: count,
      }))
      .sort((a, b) => b.value - a.value);
  }, [periodAttendance]);

  // Multi-branch attendance breakdown (strictly authorized branches)
  const branchAttendanceBars = useMemo(() => {
    if (!isMultiBranchScope || branches.length <= 1) return [];
    const counts = new Map<string, number>();
    for (const b of branches) {
      counts.set(b.id, 0);
    }
    for (const a of periodAttendance) {
      if (counts.has(a.branchId)) {
        counts.set(a.branchId, (counts.get(a.branchId) || 0) + 1);
      }
    }
    return branches
      .map((b) => {
        const count = counts.get(b.id) || 0;
        return {
          key: b.id,
          label: b.name,
          value: count,
          formattedValue: `${count.toLocaleString("en-IN")} check-ins`,
        };
      })
      .sort((a, b) => b.value - a.value);
  }, [isMultiBranchScope, branches, periodAttendance]);

  // Membership status donut slices (mutually exclusive snapshot)
  const memberStatusDonutItems = useMemo(() => {
    if (memberSnapshot.totalMembers === 0) return [];
    return [
      {
        key: "healthy",
        label: "Valid active (>7d)",
        value: memberSnapshot.healthyActive,
        color: "var(--success)",
      },
      {
        key: "expiring",
        label: "Expiring soon (0–7d)",
        value: memberSnapshot.expiringSoon,
        href: `/app/${gymId}/follow-ups`,
        color: "var(--warning)",
      },
      {
        key: "other",
        label: "No active plan",
        value: memberSnapshot.withoutValidPlan,
        sublabel: "unassigned or lapsed",
        href: `/app/${gymId}/memberships`,
        color: "var(--chart-6)",
      },
    ].filter((s) => s.value > 0);
  }, [memberSnapshot, gymId]);

  // Concise real-data Owner insight per tab
  const financialInsight = useMemo(() => {
    if (!financialSummary) return "";
    if (financialSummary.netCashFlow < 0) {
      return `Spending exceeded collections by ${formatRupees(
        Math.abs(financialSummary.netCashFlow)
      )}. Review the largest expense categories before committing to new purchases.`;
    }
    const topCategory = expenseCategoryItems[0];
    if (topCategory && financialSummary.totalExpenses > 0) {
      const share = ((topCategory.value * 100) / financialSummary.totalExpenses).toFixed(1);
      return `${topCategory.label} accounts for ${share}% of recorded spending. Compare this against the previous period when planning costs.`;
    }
    return "No expenses recorded in this period. Confirm all vouchers are entered before reviewing your surplus.";
  }, [financialSummary, expenseCategoryItems]);

  // Deltas
  const collectionsDelta = computeDelta(
    financialSummary?.totalCollections ?? null,
    prevFinancialSummary?.totalCollections ?? null
  );
  const expensesDelta = computeDelta(
    financialSummary?.totalExpenses ?? null,
    prevFinancialSummary?.totalExpenses ?? null,
    { invertGood: true }
  );
  const netDelta = computeDelta(
    financialSummary?.netCashFlow ?? null,
    prevFinancialSummary?.netCashFlow ?? null
  );
  const marginDelta = computeDelta(
    financialSummary?.cashFlowMarginPct ?? null,
    prevFinancialSummary?.cashFlowMarginPct ?? null,
    { isPercentagePoint: true }
  );
  const newMembersDelta = computeDelta(periodNewMembers.length, prevNewMembersCount);
  const checkInsDelta = computeDelta(totalCheckIns, prevTotalCheckIns);
  const avgDailyDelta = computeDelta(avgDailyVisits, prevAvgDailyVisits);
  const uniqueVisitorsDelta = computeDelta(uniqueVisitors, prevUniqueVisitors);
  const avgPerVisitorDelta = computeDelta(avgVisitsPerMember, prevAvgVisitsPerMember);

  const periodRangeDisplay =
    dateRange.startDate === dateRange.endDate
      ? formatDisplayDate(dateRange.startDate)
      : `${formatDisplayDate(dateRange.startDate)} – ${formatDisplayDate(dateRange.endDate)}`;
  const prevRangeDisplay =
    prevRange.startDate === prevRange.endDate
      ? formatDisplayDate(prevRange.startDate)
      : `${formatDisplayDate(prevRange.startDate)} – ${formatDisplayDate(prevRange.endDate)}`;

  return (
    <div className="space-y-3.5 sm:space-y-4 pb-8 min-w-0">
      {/* Header: Reports heading + branch subtitle | Period selector */}
      <header className="space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h1 className="text-[20px] sm:text-[23px] font-bold tracking-[-0.025em] text-foreground truncate leading-tight">
              Reports
            </h1>
            <p className="text-[12.5px] font-medium text-muted-foreground truncate mt-0.5">
              {isMultiBranchScope && (
                <>
                  <span className="text-foreground font-semibold">{activeBranchName}</span>
                  {" · "}
                </>
              )}
              <span>Cash-basis operational summary</span>
            </p>
          </div>

          <div className="w-[155px] sm:w-[175px] shrink-0">
            <select
              aria-label="Reporting period"
              value={period}
              onChange={(e) =>
                handlePeriodChange(e.target.value as UnifiedReportPeriod)
              }
              className="w-full min-h-[38px] h-[38px] px-3 rounded-[10px] border border-input bg-input-bg text-[12.5px] sm:text-[13px] font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className="bg-popover text-popover-foreground">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Segmented Category Tabs */}
        <nav
          role="tablist"
          aria-label="Report categories"
          className={`grid gap-[3px] p-[3px] min-h-[40px] rounded-[11px] bg-muted border border-border max-w-[570px] no-print ${
            availableTabs.length === 3 ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          {availableTabs.map((tab) => {
            const Icon = tab.icon;
            const isSelected = resolvedActiveTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls="reports-tabpanel"
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={handleTabKeyDown}
                className={`min-h-[34px] flex items-center justify-center gap-1.5 px-1.5 sm:px-2.5 rounded-[8px] text-[12px] sm:text-[13px] font-semibold transition-all duration-150 motion-reduce:transition-none min-w-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  isSelected
                    ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
                    : "text-muted-foreground hover:text-foreground border border-transparent"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Date-Range Control + Comparison Period Subtitle */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] sm:text-[12.5px]">
          <button
            type="button"
            onClick={() => handlePeriodChange("custom")}
            className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline cursor-pointer tabular-nums"
          >
            <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{periodRangeDisplay}</span>
          </button>
          <span className="text-muted-foreground tabular-nums">
            vs {prevRangeDisplay}
          </span>
        </div>

        {/* Preserved Inline Custom Date Range Controls */}
        {period === "custom" && (
          <div className="flex flex-wrap items-end gap-2 pt-0.5 rounded-[12px] border border-border bg-card p-3 shadow-[var(--shadow-card)]">
            <div className="flex flex-col gap-1 text-[11.5px] font-semibold text-muted-foreground w-[150px]">
              <span>From</span>
              <input
                type="date"
                aria-label="Custom start date"
                min="2020-01-01"
                max={todayStr}
                value={customDraftStart}
                onChange={(e) => setCustomDraftStart(e.target.value)}
                className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-[13px] font-semibold text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
              />
            </div>
            <div className="flex flex-col gap-1 text-[11.5px] font-semibold text-muted-foreground w-[150px]">
              <span>To</span>
              <input
                type="date"
                aria-label="Custom end date"
                min="2020-01-01"
                max={todayStr}
                value={customDraftEnd}
                onChange={(e) => setCustomDraftEnd(e.target.value)}
                className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-[13px] font-semibold text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
              />
            </div>
            <button
              type="button"
              onClick={handleApplyCustomRange}
              className="min-h-[38px] px-3.5 rounded-[9px] bg-primary text-primary-foreground hover:bg-primary-hover text-[13px] font-semibold transition-colors cursor-pointer"
            >
              Apply
            </button>
          </div>
        )}

        {customError && (
          <p role="alert" className="text-[12.5px] font-medium text-destructive-foreground">
            {customError}
          </p>
        )}
      </header>

      {/* Non-blocking Server Load Alert */}
      {loadError && (
        <div
          role="alert"
          className="rounded-[12px] border border-destructive-border bg-destructive-bg px-3.5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 text-destructive-foreground no-print"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <p className="text-[13px] font-medium leading-snug">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-[9px] bg-card text-foreground border border-border text-[12.5px] font-semibold hover:bg-hover transition-colors shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {/* Attendance truncation notice */}
      {attendanceTruncated && (
        <div
          role="status"
          className="rounded-[12px] border border-info-border bg-info-bg px-3.5 py-2.5 text-[12.5px] text-info-foreground flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Showing the most recent 5,000 check-in records. Older attendance intervals may be incomplete for multi-year ranges.
          </span>
        </div>
      )}

      {/* Active Report Tab Panel */}
      <div
        id="reports-tabpanel"
        role="tabpanel"
        aria-labelledby={`tab-${resolvedActiveTab}`}
        className="space-y-3.5 sm:space-y-4 min-w-0"
      >
        {/* ================= FINANCIAL TAB ================= */}
        {resolvedActiveTab === "financial" && !financialSummary && (
          <ReportEmptyState message="Financial report data is unavailable or incomplete. Please retry." />
        )}
        {resolvedActiveTab === "financial" && financialSummary && (
          <>
            <section
              aria-label="Financial key metrics"
              className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3"
            >
              <ReportKpiTile
                tone="green"
                label="Collections"
                value={formatRupees(financialSummary.totalCollections)}
                badgeText={collectionsDelta.text}
                badgeToneClass={collectionsDelta.toneClass}
                icon={Wallet}
              />
              <ReportKpiTile
                tone="red"
                label="Total expenses"
                value={formatRupees(financialSummary.totalExpenses)}
                badgeText={expensesDelta.text}
                badgeToneClass={expensesDelta.toneClass}
                icon={Receipt}
              />
              <ReportKpiTile
                tone={financialSummary.netCashFlow < 0 ? "red" : "blue"}
                label="Net cash surplus"
                value={`${financialSummary.netCashFlow < 0 ? "−" : ""}${formatRupees(
                  Math.abs(financialSummary.netCashFlow)
                )}`}
                badgeText={netDelta.text}
                badgeToneClass={netDelta.toneClass}
                icon={TrendingUp}
              />
              <ReportKpiTile
                tone="purple"
                label="Surplus margin"
                value={
                  financialSummary.cashFlowMarginPct !== null
                    ? `${financialSummary.cashFlowMarginPct.toFixed(1)}%`
                    : "—"
                }
                badgeText={marginDelta.text}
                badgeToneClass={marginDelta.toneClass}
                icon={Percent}
              />
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 items-stretch">
              <article className="lg:col-span-2 min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                      Financial trend
                    </h2>
                    <p className="text-[12px] text-muted-foreground">
                      Cash collections, recorded expenses, and net cash movement
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[12.5px] font-semibold">
                    <Link
                      href={`/app/${gymId}/payments`}
                      className="text-primary hover:underline"
                    >
                      Payments ledger
                    </Link>
                    <Link
                      href={`/app/${gymId}/expenses/all`}
                      className="text-primary hover:underline"
                    >
                      Expense vouchers
                    </Link>
                  </div>
                </div>

                <ReportXyChart
                  data={financialChartPoints}
                  series={[
                    { key: "collected", label: "Collections", color: "var(--success)" },
                    { key: "spent", label: "Expenses", color: "var(--destructive)" },
                    { key: "net", label: "Net cash surplus", color: "var(--info)" },
                  ]}
                  kind="bar"
                  isCurrency
                  formatValue={formatRupees}
                  ariaLabel="Financial trend multi-series bar chart"
                  emptyMessage="No financial transactions recorded in this period."
                />
              </article>

              <article className="min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                      Expense categories
                    </h2>
                    <p className="text-[12px] text-muted-foreground tabular-nums">
                      {formatRupees(financialSummary.totalExpenses)} recorded spend in period
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/expenses/all`}
                    className="text-[12.5px] font-semibold text-primary hover:underline inline-flex items-center gap-0.5 shrink-0"
                  >
                    <span>All expenses</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ReportDonutChart
                  items={expenseCategoryItems}
                  formatValue={formatRupees}
                  centerValue={formatRupees(financialSummary.totalExpenses)}
                  centerCaption="Expenses"
                  emptyMessage="No expense vouchers recorded in this period."
                />
              </article>

              <article className="min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                      Collection methods
                    </h2>
                    <p className="text-[12px] text-muted-foreground">
                      Verified receipts breakdown by payment method
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/payments`}
                    className="text-[12.5px] font-semibold text-primary hover:underline inline-flex items-center gap-0.5 shrink-0"
                  >
                    <span>Payments</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ReportDonutChart
                  items={paymentMethodItems}
                  formatValue={formatRupees}
                  centerValue={formatRupees(financialSummary.totalCollections)}
                  centerCaption="Collections"
                  emptyMessage="No verified collections recorded in this period."
                />
              </article>

              <article className="min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                <div>
                  <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                    Collections by plan
                  </h2>
                  <p className="text-[12px] text-muted-foreground">
                    Confirmed collections attributed to linked membership plans
                  </p>
                </div>

                <ReportHorizontalBars
                  items={collectionsByPlanItems}
                  emptyMessage="No collections recorded in this period."
                />
              </article>

              <article className="min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-2.5">
                <div className="flex items-center gap-2">
                  <span
                    className="w-7 h-7 rounded-[8px] border inline-flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: "color-mix(in srgb, var(--primary) 12%, var(--card))",
                      borderColor: "color-mix(in srgb, var(--primary) 28%, var(--border))",
                      color: "var(--primary)",
                    }}
                    aria-hidden="true"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                  </span>
                  <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                    Owner insight
                  </h2>
                </div>
                <p className="text-[13px] text-text-secondary leading-relaxed">
                  {financialInsight}
                </p>
              </article>

              {isMultiBranchScope && branchFinancialPoints.length > 1 && (
                <article className="lg:col-span-2 min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                        Branch comparison
                      </h2>
                      <p className="text-[12px] text-muted-foreground">
                        Active branches · selected period
                      </p>
                    </div>
                  </div>

                  <ReportXyChart
                    data={branchFinancialPoints}
                    series={[
                      { key: "collected", label: "Collections", color: "var(--success)" },
                      { key: "spent", label: "Expenses", color: "var(--destructive)" },
                    ]}
                    kind="bar"
                    isCurrency
                    formatValue={formatRupees}
                    ariaLabel="Branch collections and expenses comparison chart"
                    emptyMessage="No financial activity across branches in this period."
                  />
                </article>
              )}
            </div>
          </>
        )}

        {/* ================= MEMBERS TAB ================= */}
        {resolvedActiveTab === "members" && (
          <>
            <section
              aria-label="Member key metrics"
              className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3"
            >
              <ReportKpiTile
                tone="blue"
                label="New members"
                value={periodNewMembers.length.toLocaleString("en-IN")}
                badgeText={newMembersDelta.text}
                badgeToneClass={newMembersDelta.toneClass}
                icon={UserPlus}
              />
              <ReportKpiTile
                tone="slate"
                label="Total member records"
                value={memberSnapshot.totalMembers.toLocaleString("en-IN")}
                badgeText="Branch snapshot"
                icon={Users}
              />
              <ReportKpiTile
                tone="green"
                label="Valid active plans"
                value={memberSnapshot.validPlansMembersCount.toLocaleString("en-IN")}
                badgeText="Current snapshot"
                icon={Layers}
              />
              <ReportKpiTile
                tone="amber"
                label="Expiring soon (7d)"
                value={memberSnapshot.expiringSoon.toLocaleString("en-IN")}
                badgeText="Next 7 days"
                icon={Clock}
                href={`/app/${gymId}/follow-ups`}
              />
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 items-stretch">
              <article className="lg:col-span-2 min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                      New member registrations
                    </h2>
                    <p className="text-[12px] text-muted-foreground">
                      Members created per interval inside the selected date range
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/members`}
                    className="text-[12.5px] font-semibold text-primary hover:underline inline-flex items-center gap-0.5 shrink-0"
                  >
                    <span>Member directory</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ReportXyChart
                  data={memberChartPoints}
                  series={[
                    { key: "newMembers", label: "New members", color: "var(--info)" },
                  ]}
                  kind="bar"
                  formatValue={(v) => `${Math.round(v)} joined`}
                  ariaLabel="Member registrations bar chart"
                  emptyMessage="No new member registrations in this period."
                />
              </article>

              <article className="min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                      Current membership status
                    </h2>
                    <p className="text-[12px] text-muted-foreground">
                      Mutually exclusive snapshot across {memberSnapshot.totalMembers} member records
                    </p>
                  </div>
                  <span className="text-[11.5px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground shrink-0">
                    Today
                  </span>
                </div>

                <ReportDonutChart
                  items={memberStatusDonutItems}
                  formatValue={(v) => `${Math.round(v)}`}
                  centerValue={memberSnapshot.totalMembers.toLocaleString("en-IN")}
                  centerCaption="Members"
                  emptyMessage="No members added yet."
                />
              </article>

              <article className="min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                      Popular active plans
                    </h2>
                    <p className="text-[12px] text-muted-foreground">
                      Valid active contracts grouped by plan tier
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/memberships`}
                    className="text-[12.5px] font-semibold text-primary hover:underline inline-flex items-center gap-0.5 shrink-0"
                  >
                    <span>Memberships</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ReportHorizontalBars
                  items={memberSnapshot.popularPlans.map((p) => ({
                    key: p.planName,
                    label: p.planName,
                    value: p.count,
                    formattedValue: `${p.count} ${p.count === 1 ? "member" : "members"}`,
                  }))}
                  emptyMessage="No active membership plans right now."
                />
              </article>
            </div>
          </>
        )}

        {/* ================= ATTENDANCE TAB ================= */}
        {resolvedActiveTab === "attendance" && (
          <>
            <section
              aria-label="Attendance key metrics"
              className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3"
            >
              <ReportKpiTile
                tone="purple"
                label="Total check-ins"
                value={totalCheckIns.toLocaleString("en-IN")}
                badgeText={checkInsDelta.text}
                badgeToneClass={checkInsDelta.toneClass}
                icon={CalendarCheck}
              />
              <ReportKpiTile
                tone="blue"
                label="Average daily visits"
                value={avgDailyVisits.toFixed(1)}
                badgeText={avgDailyDelta.text}
                badgeToneClass={avgDailyDelta.toneClass}
                icon={Activity}
              />
              <ReportKpiTile
                tone="green"
                label="Unique visitors"
                value={uniqueVisitors.toLocaleString("en-IN")}
                badgeText={uniqueVisitorsDelta.text}
                badgeToneClass={uniqueVisitorsDelta.toneClass}
                icon={Users}
              />
              <ReportKpiTile
                tone="amber"
                label="Avg visits / visitor"
                value={avgVisitsPerMember !== null ? avgVisitsPerMember.toFixed(1) : "—"}
                badgeText={avgPerVisitorDelta.text}
                badgeToneClass={avgPerVisitorDelta.toneClass}
                icon={Clock}
              />
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 items-stretch">
              <article className="lg:col-span-2 min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                      Attendance trend
                    </h2>
                    <p className="text-[12px] text-muted-foreground tabular-nums">
                      {totalCheckIns.toLocaleString("en-IN")} total check-ins ·{" "}
                      {uniqueVisitors.toLocaleString("en-IN")} unique attending members
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/attendance`}
                    className="text-[12.5px] font-semibold text-primary hover:underline inline-flex items-center gap-0.5 shrink-0"
                  >
                    <span>Daily check-ins</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ReportXyChart
                  data={attendanceChartPoints}
                  series={[
                    { key: "visits", label: "Check-ins", color: "var(--chart-4)" },
                  ]}
                  kind="bar"
                  formatValue={(v) => `${Math.round(v)} visits`}
                  ariaLabel="Attendance visits trend chart"
                  emptyMessage="No check-ins recorded in this period."
                />
              </article>

              <article className="min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                <div>
                  <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                    Visits by weekday
                  </h2>
                  <p className="text-[12px] text-muted-foreground">
                    Average visits per matching calendar day in selected period
                  </p>
                </div>

                <ReportHorizontalBars
                  items={weekdayBars}
                  emptyMessage="No check-ins recorded in this period."
                />
              </article>

              <details className="group self-start min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)]">
                <summary className="flex items-center justify-between gap-2 cursor-pointer list-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md">
                  <div className="min-w-0">
                    <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                      Check-in methods
                    </h2>
                    <p className="text-[12px] text-muted-foreground">
                      Breakdown of check-ins by capture method
                    </p>
                  </div>
                  <ChevronDown
                    className="w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </summary>

                <div className="pt-3.5 mt-3 border-t border-divider">
                  <ReportDonutChart
                    items={checkInMethodItems}
                    formatValue={(v) => `${Math.round(v)}`}
                    centerValue={totalCheckIns.toLocaleString("en-IN")}
                    centerCaption="Visits"
                    emptyMessage="No check-ins recorded in this period."
                  />
                </div>
              </details>

              {isMultiBranchScope && branchAttendanceBars.length > 1 && (
                <article className="lg:col-span-2 min-w-0 rounded-[14px] bg-card border border-border p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                        Branch attendance breakdown
                      </h2>
                      <p className="text-[12px] text-muted-foreground">
                        Check-ins across authorized branches in selected period
                      </p>
                    </div>
                  </div>

                  <ReportHorizontalBars items={branchAttendanceBars} />
                </article>
              )}
            </div>
          </>
        )}
      </div>

      {/* Calm Opening Balances Summary Strip (strictly separate from live revenue/collections) */}
      {canViewFinancials &&
        resolvedActiveTab === "financial" &&
        openingBalancesSummary &&
        openingBalancesSummary.rowCount > 0 && (
          <section
            aria-label="Opening Balances"
            className="rounded-[14px] border border-border bg-card-elevated/70 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-foreground">
                  Opening Balances
                </h2>
                <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                  {openingBalancesSummary.rowCount}{" "}
                  {openingBalancesSummary.rowCount === 1
                    ? "membership"
                    : "memberships"}
                </span>
                {openingBalancesSummary.unconfirmedCount > 0 && (
                  <span className="inline-flex items-center rounded-full border border-warning-border bg-warning-bg px-2 py-0.5 text-[11px] font-semibold text-warning-foreground tabular-nums">
                    {openingBalancesSummary.unconfirmedCount} unconfirmed
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                From previous records — kept separate from live revenue and collections
                {openingBalancesSummary.unconfirmedCount > 0
                  ? ` · ${openingBalancesSummary.unconfirmedCount} unconfirmed ${
                      openingBalancesSummary.unconfirmedCount === 1
                        ? "balance"
                        : "balances"
                    } excluded from ₹ totals`
                  : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 shrink-0">
              <div className="text-left sm:text-right tabular-nums">
                <p className="text-[11px] text-muted-foreground">
                  Previously Collected
                </p>
                <p className="text-sm font-bold text-foreground">
                  {formatRupees(openingBalancesSummary.historicalPaidTotal)}
                </p>
              </div>
              <div className="text-left sm:text-right tabular-nums">
                <p className="text-[11px] text-warning-foreground">
                  Still Pending
                </p>
                <p className="text-sm font-bold text-warning-foreground">
                  {formatRupees(openingBalancesSummary.remainingDueTotal)}
                </p>
              </div>
              <Link
                href={`/app/${gymId}/payments?view=migrated`}
                className="h-8 px-3 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>View Opening Balances</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </section>
        )}

      {/* Concise Metric Footnote */}
      <p className="text-[12px] text-muted-foreground leading-relaxed pb-2">
        {resolvedActiveTab === "financial"
          ? "Net cash surplus is confirmed collections less recorded expenses (cash basis, not accrual accounting profit). Margin changes are in percentage points."
          : resolvedActiveTab === "members"
            ? "New members reflect joining dates recorded within the selected period. Membership status and popular plans show the current branch snapshot."
            : "Daily averages include days with zero check-ins. Weekday bars show averages across matching calendar days in the selected period."}{" "}
        Comparisons use the preceding {dateRange.dayCount} day{dateRange.dayCount === 1 ? "" : "s"}.
      </p>
    </div>
  );
}
