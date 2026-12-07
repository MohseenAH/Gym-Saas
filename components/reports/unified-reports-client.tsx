"use client";

import { useState, useMemo, useCallback, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Wallet,
  Users,
  CalendarCheck,
  TrendingUp,
  Receipt,
  UserPlus,
  Layers,
  Clock,
  ChevronRight,
  Percent,
  Activity,
  AlertTriangle,
  RefreshCw,
  Building2,
  FileText,
} from "lucide-react";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import {
  CHART_COLORS,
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

export type UnifiedReportTab = "overview" | "financial" | "members" | "attendance";

export interface UnifiedReportMember {
  id: string;
  fullName: string;
  status: string;
  branchId: string;
  createdDateIST: string;
}

export interface UnifiedReportMembership {
  id: string;
  memberId: string;
  planId?: string | null;
  planName: string;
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
  loadError?: string | null;
}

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

function sumConfirmedPayments(rows: UnifiedReportPayment[]): number {
  let total = 0;
  for (const p of rows) {
    if (p.paymentStatus === "paid" || p.paymentStatus === "partial") {
      total += p.amount;
    } else if (p.paymentStatus === "refunded") {
      total -= p.amount;
    }
  }
  return Math.max(0, total);
}

export function UnifiedReportsClient({
  gymId,
  activeBranchName,
  branches,
  isMultiBranchScope,
  todayStr: initialTodayStr,
  initialTab = "overview",
  canViewFinancials,
  members,
  memberships,
  attendance,
  attendanceTruncated = false,
  payments,
  expenses,
  loadError,
}: UnifiedReportsProps) {
  const router = useRouter();
  const todayStr = useMemo(
    () => initialTodayStr || getLocalTodayDateString(APP_TIMEZONE),
    [initialTodayStr]
  );

  const authorizedPayments = useMemo(
    () => (canViewFinancials && Array.isArray(payments) ? payments : []),
    [canViewFinancials, payments]
  );
  const authorizedExpenses = useMemo(
    () => (canViewFinancials && Array.isArray(expenses) ? expenses : []),
    [canViewFinancials, expenses]
  );

  const availableTabs = useMemo(() => {
    const tabs: Array<{
      id: UnifiedReportTab;
      label: string;
      icon: typeof LayoutDashboard;
    }> = [{ id: "overview", label: "Overview", icon: LayoutDashboard }];

    if (canViewFinancials) {
      tabs.push({ id: "financial", label: "Financial", icon: Wallet });
    }
    tabs.push({ id: "members", label: "Members", icon: Users });
    tabs.push({ id: "attendance", label: "Attendance", icon: CalendarCheck });
    return tabs;
  }, [canViewFinancials]);

  const safeInitialTab: UnifiedReportTab = useMemo(() => {
    if (availableTabs.some((t) => t.id === initialTab)) {
      return initialTab;
    }
    return "overview";
  }, [availableTabs, initialTab]);

  const [activeTab, setActiveTab] = useState<UnifiedReportTab>(safeInitialTab);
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

  const resolvedActiveTab: UnifiedReportTab = availableTabs.some(
    (t) => t.id === activeTab
  )
    ? activeTab
    : "overview";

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

  // Filtered datasets for selected period
  const periodPayments = useMemo(
    () =>
      canViewFinancials
        ? authorizedPayments.filter(
            (p) =>
              p.paymentDate >= dateRange.startDate &&
              p.paymentDate <= dateRange.endDate
          )
        : [],
    [canViewFinancials, authorizedPayments, dateRange]
  );

  const periodExpenses = useMemo(
    () =>
      canViewFinancials
        ? authorizedExpenses.filter(
            (e) =>
              e.expenseDate >= dateRange.startDate &&
              e.expenseDate <= dateRange.endDate
          )
        : [],
    [canViewFinancials, authorizedExpenses, dateRange]
  );

  const periodNewMembers = useMemo(
    () =>
      members.filter(
        (m) =>
          m.createdDateIST >= dateRange.startDate &&
          m.createdDateIST <= dateRange.endDate
      ),
    [members, dateRange]
  );

  const periodAttendance = useMemo(
    () =>
      attendance.filter(
        (a) =>
          a.checkInDate >= dateRange.startDate &&
          a.checkInDate <= dateRange.endDate
      ),
    [attendance, dateRange]
  );

  // Financial aggregates (authorized roles only)
  const totalCollections = useMemo(
    () => sumConfirmedPayments(periodPayments),
    [periodPayments]
  );

  const totalExpenses = useMemo(
    () => periodExpenses.reduce((sum, e) => sum + e.amount, 0),
    [periodExpenses]
  );

  const netCashSurplus = totalCollections - totalExpenses;
  const cashSurplusMargin =
    totalCollections > 0 ? (netCashSurplus / totalCollections) * 100 : null;

  // Membership & active-plan snapshot aggregates (strictly mutually exclusive per unique member)
  const sevenDaysAheadStr = useMemo(
    () => addDaysLocal(todayStr, 7),
    [todayStr]
  );

  const memberSnapshot = useMemo(() => {
    const validEndByMember = new Map<string, string>();
    const activePlanCountMap = new Map<string, number>();

    for (const ms of memberships) {
      if (ms.status === "active" && ms.endDate >= todayStr) {
        const currentBest = validEndByMember.get(ms.memberId);
        if (!currentBest || ms.endDate > currentBest) {
          validEndByMember.set(ms.memberId, ms.endDate);
        }
        const planLabel = ms.planName.trim() || "Standard Plan";
        activePlanCountMap.set(
          planLabel,
          (activePlanCountMap.get(planLabel) || 0) + 1
        );
      }
    }

    let healthyActive = 0;
    let expiringSoon = 0;
    let withoutValidPlan = 0;

    for (const member of members) {
      const endDate = validEndByMember.get(member.id);
      if (!endDate) {
        withoutValidPlan += 1;
      } else if (endDate <= sevenDaysAheadStr) {
        expiringSoon += 1;
      } else {
        healthyActive += 1;
      }
    }

    const totalMembers = members.length;
    const validPlansMembersCount = healthyActive + expiringSoon;

    const popularPlans = Array.from(activePlanCountMap.entries())
      .map(([planName, count]) => ({ planName, count }))
      .sort((a, b) => b.count - a.count || a.planName.localeCompare(b.planName));

    return {
      totalMembers,
      healthyActive,
      expiringSoon,
      withoutValidPlan,
      validPlansMembersCount,
      popularPlans,
    };
  }, [members, memberships, todayStr, sevenDaysAheadStr]);

  // Attendance aggregates
  const totalCheckIns = periodAttendance.length;
  const uniqueVisitors = useMemo(
    () => new Set(periodAttendance.map((a) => a.memberId)).size,
    [periodAttendance]
  );
  const avgDailyVisits = totalCheckIns / dateRange.dayCount;
  const avgVisitsPerMember =
    uniqueVisitors > 0 ? totalCheckIns / uniqueVisitors : null;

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
      const collected = sumConfirmedPayments(pRows);
      const spent = eRows.reduce((s, e) => s + e.amount, 0);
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
        newMembers: periodNewMembers.filter(
          (m) => m.createdDateIST >= bucket.start && m.createdDateIST <= bucket.end
        ).length,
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
        formattedValue: formatRupees(item.amount),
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

  return (
    <div className="space-y-4 sm:space-y-5 pb-10">
      {/* Page Header + Inline Period Selector */}
      <header className="space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground min-w-0 truncate">
            Reports
          </h1>

          <label className="inline-flex items-center shrink-0">
            <span className="sr-only">Reporting period</span>
            <select
              aria-label="Reporting period"
              value={period}
              onChange={(e) =>
                handlePeriodChange(e.target.value as UnifiedReportPeriod)
              }
              className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs sm:text-sm font-semibold text-foreground shadow-[var(--shadow-card)] max-w-[175px] sm:max-w-none focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <p className="text-xs font-medium text-muted-foreground tabular-nums">
          <span className="text-foreground font-semibold">{activeBranchName}</span>
          {" · "}
          <span>
            {formatDisplayDate(dateRange.startDate)}
            {dateRange.startDate !== dateRange.endDate &&
              ` – ${formatDisplayDate(dateRange.endDate)}`}
          </span>
        </p>

        {period === "custom" && (
          <div className="flex flex-wrap items-end gap-2 pt-1">
            <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">
              <span>From</span>
              <input
                type="date"
                aria-label="Custom start date"
                min="2020-01-01"
                max={todayStr}
                value={customDraftStart}
                onChange={(e) => setCustomDraftStart(e.target.value)}
                className="rounded-lg border border-border bg-input-bg px-2.5 py-1.5 text-xs font-semibold text-foreground"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">
              <span>To</span>
              <input
                type="date"
                aria-label="Custom end date"
                min="2020-01-01"
                max={todayStr}
                value={customDraftEnd}
                onChange={(e) => setCustomDraftEnd(e.target.value)}
                className="rounded-lg border border-border bg-input-bg px-2.5 py-1.5 text-xs font-semibold text-foreground"
              />
            </label>
            <button
              type="button"
              onClick={handleApplyCustomRange}
              className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary-hover text-xs font-semibold transition-colors cursor-pointer"
            >
              Apply
            </button>
          </div>
        )}

        {customError && (
          <p role="alert" className="text-xs font-medium text-destructive-foreground">
            {customError}
          </p>
        )}
      </header>

      {/* Non-blocking Server Load Alert */}
      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-bg px-4 py-3 flex items-center justify-between gap-3 text-destructive-foreground no-print"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <p className="text-xs sm:text-sm font-medium truncate">{loadError}</p>
          </div>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-card text-foreground border border-border text-xs font-semibold hover:bg-hover transition-colors shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      )}

      {/* Attendance truncation notice if 5,000+ rows hit */}
      {attendanceTruncated && (
        <div
          role="status"
          className="rounded-xl border border-info/30 bg-info-bg px-4 py-2.5 text-xs text-info-foreground flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Showing the most recent 5,000 check-in records. Older attendance intervals may be incomplete for multi-year ranges.
          </span>
        </div>
      )}

      {/* Report Category Tabs */}
      <nav
        role="tablist"
        aria-label="Report categories"
        className={`grid gap-1 p-1 rounded-xl bg-surface-inset border border-border max-w-xl no-print ${
          availableTabs.length === 4 ? "grid-cols-4" : "grid-cols-3"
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
              className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors min-w-0 cursor-pointer ${
                isSelected
                  ? "bg-card text-foreground border border-border shadow-[var(--shadow-card)]"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden="true" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Report Tab Panel */}
      <div
        id="reports-tabpanel"
        role="tabpanel"
        aria-labelledby={`tab-${resolvedActiveTab}`}
        className="space-y-4 sm:space-y-5"
      >
        {/* ================= OVERVIEW TAB ================= */}
        {resolvedActiveTab === "overview" && (
          <>
            <KpiGrid columns="4" ariaLabel="Overview key metrics">
              {canViewFinancials ? (
                <>
                  <KpiCard
                    solid
                    density="responsive"
                    variant="green"
                    label="Collections"
                    value={formatRupees(totalCollections)}
                    subtext="Confirmed receipts"
                    icon={<Wallet className="w-4 h-4" />}
                  />
                  <KpiCard
                    solid
                    density="responsive"
                    variant="amber"
                    label="Expenses"
                    value={formatRupees(totalExpenses)}
                    subtext="Recorded expenses"
                    icon={<Receipt className="w-4 h-4" />}
                  />
                  <KpiCard
                    solid
                    density="responsive"
                    variant="blue"
                    label="Net cash surplus"
                    value={`${netCashSurplus < 0 ? "−" : ""}${formatRupees(Math.abs(netCashSurplus))}`}
                    subtext="Collections minus expenses"
                    icon={<TrendingUp className="w-4 h-4" />}
                  />
                  <KpiCard
                    solid
                    density="responsive"
                    variant="purple"
                    label="New members"
                    value={periodNewMembers.length.toLocaleString("en-IN")}
                    subtext={dateRange.label}
                    icon={<UserPlus className="w-4 h-4" />}
                  />
                </>
              ) : (
                <>
                  <KpiCard
                    solid
                    density="responsive"
                    variant="purple"
                    label="New members"
                    value={periodNewMembers.length.toLocaleString("en-IN")}
                    subtext={dateRange.label}
                    icon={<UserPlus className="w-4 h-4" />}
                  />
                  <KpiCard
                    solid
                    density="responsive"
                    variant="green"
                    label="Active plans"
                    value={memberSnapshot.validPlansMembersCount.toLocaleString("en-IN")}
                    subtext="Valid right now"
                    icon={<Layers className="w-4 h-4" />}
                  />
                  <KpiCard
                    solid
                    density="responsive"
                    variant="blue"
                    label="Total check-ins"
                    value={totalCheckIns.toLocaleString("en-IN")}
                    subtext={dateRange.label}
                    icon={<CalendarCheck className="w-4 h-4" />}
                  />
                  <KpiCard
                    solid
                    density="responsive"
                    variant="slate"
                    label="Unique visitors"
                    value={uniqueVisitors.toLocaleString("en-IN")}
                    subtext="Distinct members"
                    icon={<Users className="w-4 h-4" />}
                  />
                </>
              )}
            </KpiGrid>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
              {canViewFinancials && (
                <>
                  <article className="lg:col-span-7 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold text-foreground">
                          Collections vs expenses
                        </h2>
                        <p className="text-xs text-muted-foreground">
                          Recorded inflows and expenses across the selected period
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab("financial")}
                        className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                      >
                        <span>Financial</span>
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <ReportXyChart
                      data={financialChartPoints}
                      series={[
                        { key: "collected", label: "Collections", color: CHART_COLORS[0] },
                        { key: "spent", label: "Expenses", color: CHART_COLORS[1] },
                      ]}
                      kind="bar"
                      isCurrency
                      formatValue={formatRupees}
                      ariaLabel="Collections vs expenses bar chart"
                      emptyMessage="No collections or expenses recorded in this period."
                    />
                  </article>

                  <article className="lg:col-span-5 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-base font-bold text-foreground">
                          Collection methods
                        </h2>
                        <p className="text-xs text-muted-foreground">
                          Share of verified receipts by channel
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab("financial")}
                        className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                      >
                        <span>Details</span>
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <ReportDonutChart
                      items={paymentMethodItems}
                      formatValue={formatRupees}
                      centerValue={formatRupees(totalCollections)}
                      centerCaption="Collected"
                      emptyMessage="No verified collections in this period."
                    />
                  </article>
                </>
              )}

              <article className="lg:col-span-6 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      New member registrations
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {periodNewMembers.length.toLocaleString("en-IN")} new in period ·{" "}
                      {memberSnapshot.totalMembers.toLocaleString("en-IN")} total records
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("members")}
                    className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                  >
                    <span>Members</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <ReportXyChart
                  data={memberChartPoints}
                  series={[
                    { key: "newMembers", label: "New members", color: CHART_COLORS[0] },
                  ]}
                  kind="bar"
                  formatValue={(v) => `${Math.round(v)}`}
                  ariaLabel="New member registrations chart"
                  emptyMessage="No new member registrations in this period."
                />
              </article>

              <article className="lg:col-span-6 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Attendance trend
                    </h2>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {totalCheckIns.toLocaleString("en-IN")} check-ins ·{" "}
                      {uniqueVisitors.toLocaleString("en-IN")} unique visitors
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("attendance")}
                    className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
                  >
                    <span>Attendance</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <ReportXyChart
                  data={attendanceChartPoints}
                  series={[{ key: "visits", label: "Check-ins", color: CHART_COLORS[1] }]}
                  kind="line"
                  formatValue={(v) => `${Math.round(v)} check-ins`}
                  ariaLabel="Attendance check-ins trend chart"
                  emptyMessage="No check-ins recorded in this period."
                />
              </article>
            </div>
          </>
        )}

        {/* ================= FINANCIAL TAB ================= */}
        {resolvedActiveTab === "financial" && canViewFinancials && (
          <>
            <KpiGrid columns="4" ariaLabel="Financial key metrics">
              <KpiCard
                solid
                density="responsive"
                variant="green"
                label="Collections"
                value={formatRupees(totalCollections)}
                subtext="Net of refunds"
                icon={<Wallet className="w-4 h-4" />}
              />
              <KpiCard
                solid
                density="responsive"
                variant="amber"
                label="Total expenses"
                value={formatRupees(totalExpenses)}
                subtext={`${periodExpenses.length} vouchers`}
                icon={<Receipt className="w-4 h-4" />}
              />
              <KpiCard
                solid
                density="responsive"
                variant="blue"
                label="Net cash surplus"
                value={`${netCashSurplus < 0 ? "−" : ""}${formatRupees(Math.abs(netCashSurplus))}`}
                subtext="Cash basis"
                icon={<TrendingUp className="w-4 h-4" />}
              />
              <KpiCard
                solid
                density="responsive"
                variant="purple"
                label="Surplus margin"
                value={
                  cashSurplusMargin !== null
                    ? `${cashSurplusMargin.toFixed(1)}%`
                    : "—"
                }
                subtext="Share of collections"
                icon={<Percent className="w-4 h-4" />}
              />
            </KpiGrid>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
              <article className="lg:col-span-12 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Financial trend
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Cash collections, recorded expenses, and resulting net cash movement
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-semibold">
                    <Link
                      href={`/app/${gymId}/payments`}
                      className="text-accent hover:underline"
                    >
                      Payments ledger
                    </Link>
                    <Link
                      href={`/app/${gymId}/expenses/all`}
                      className="text-accent hover:underline"
                    >
                      Expense vouchers
                    </Link>
                  </div>
                </div>

                <ReportXyChart
                  data={financialChartPoints}
                  series={[
                    { key: "collected", label: "Collections", color: CHART_COLORS[0] },
                    { key: "spent", label: "Expenses", color: CHART_COLORS[1] },
                    { key: "net", label: "Net cash surplus", color: CHART_COLORS[4] },
                  ]}
                  kind="line"
                  isCurrency
                  formatValue={formatRupees}
                  ariaLabel="Financial trend multi-series line chart"
                  emptyMessage="No financial transactions recorded in this period."
                />
              </article>

              <article className="lg:col-span-6 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Expense categories
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {formatRupees(totalExpenses)} recorded spend in period
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/expenses/all`}
                    className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5"
                  >
                    <span>All expenses</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ReportHorizontalBars
                  items={expenseCategoryItems}
                  emptyMessage="No expense vouchers recorded in this period."
                />
              </article>

              <article className="lg:col-span-6 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Collection methods
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Verified receipts breakdown by payment method
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/payments`}
                    className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5"
                  >
                    <span>Payments</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ReportDonutChart
                  items={paymentMethodItems}
                  formatValue={formatRupees}
                  centerValue={formatRupees(totalCollections)}
                  centerCaption="Collections"
                  emptyMessage="No verified collections recorded in this period."
                />
              </article>

              <article className="lg:col-span-12 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Collections by plan
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Confirmed collections attributed to linked membership plans
                    </p>
                  </div>
                </div>

                <ReportHorizontalBars
                  items={collectionsByPlanItems}
                  emptyMessage="No collections recorded in this period."
                />
              </article>

              <article className="lg:col-span-12 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    Cash flow summary
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Cash basis — confirmed collections minus recorded expenses, not accrual accounting profit
                  </p>
                </div>

                {financialBucketRows.length === 0 ? (
                  <ReportEmptyState message="No intervals in this period." />
                ) : (
                  <div className="overflow-x-auto max-w-full rounded-lg border border-border">
                    <table className="w-full text-xs tabular-nums border-collapse whitespace-nowrap">
                      <thead>
                        <tr className="bg-muted text-muted-foreground">
                          <th className="text-left font-semibold px-3 py-2.5 border-b border-border">
                            Period
                          </th>
                          <th className="text-right font-semibold px-3 py-2.5 border-b border-border">
                            Collections
                          </th>
                          <th className="text-right font-semibold px-3 py-2.5 border-b border-border">
                            Expenses
                          </th>
                          <th className="text-right font-semibold px-3 py-2.5 border-b border-border">
                            Net cash movement
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {financialBucketRows.map((row) => (
                          <tr key={row.key} className="border-b border-divider last:border-b-0">
                            <td className="px-3 py-2.5 font-medium text-foreground">
                              {row.start === row.end
                                ? formatDisplayDate(row.start)
                                : `${formatDisplayDate(row.start)} – ${formatDisplayDate(row.end)}`}
                            </td>
                            <td className="px-3 py-2.5 text-right text-foreground">
                              {formatRupees(row.collected)}
                            </td>
                            <td className="px-3 py-2.5 text-right text-foreground">
                              {formatRupees(row.spent)}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-semibold ${
                                row.net < 0
                                  ? "text-destructive-foreground"
                                  : "text-foreground"
                              }`}
                            >
                              {row.net < 0 ? "−" : ""}
                              {formatRupees(Math.abs(row.net))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-card-elevated font-bold text-foreground border-t border-border">
                          <td className="px-3 py-2.5">Total</td>
                          <td className="px-3 py-2.5 text-right">
                            {formatRupees(totalCollections)}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {formatRupees(totalExpenses)}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right ${
                              netCashSurplus < 0
                                ? "text-destructive-foreground"
                                : "text-foreground"
                            }`}
                          >
                            {netCashSurplus < 0 ? "−" : ""}
                            {formatRupees(Math.abs(netCashSurplus))}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </article>
            </div>
          </>
        )}

        {/* ================= MEMBERS TAB ================= */}
        {resolvedActiveTab === "members" && (
          <>
            <KpiGrid columns="4" ariaLabel="Member key metrics">
              <KpiCard
                solid
                density="responsive"
                variant="blue"
                label="New members"
                value={periodNewMembers.length.toLocaleString("en-IN")}
                subtext={dateRange.label}
                icon={<UserPlus className="w-4 h-4" />}
              />
              <KpiCard
                solid
                density="responsive"
                variant="slate"
                label="Total member records"
                value={memberSnapshot.totalMembers.toLocaleString("en-IN")}
                subtext="Branch snapshot"
                icon={<Users className="w-4 h-4" />}
              />
              <KpiCard
                solid
                density="responsive"
                variant="green"
                label="Valid active plans"
                value={memberSnapshot.validPlansMembersCount.toLocaleString("en-IN")}
                subtext="End date >= today"
                icon={<Layers className="w-4 h-4" />}
              />
              <KpiCard
                solid
                density="responsive"
                variant="amber"
                label="Expiring soon (7d)"
                value={memberSnapshot.expiringSoon.toLocaleString("en-IN")}
                subtext="Next 7 days"
                icon={<Clock className="w-4 h-4" />}
                href={`/app/${gymId}/follow-ups`}
              />
            </KpiGrid>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
              <article className="lg:col-span-12 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      New member registrations
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Members created per interval inside the selected date range
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/members`}
                    className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5"
                  >
                    <span>Member directory</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ReportXyChart
                  data={memberChartPoints}
                  series={[
                    { key: "newMembers", label: "New members", color: CHART_COLORS[0] },
                  ]}
                  kind="bar"
                  formatValue={(v) => `${Math.round(v)} joined`}
                  ariaLabel="Member registrations bar chart"
                  emptyMessage="No new member registrations in this period."
                />
              </article>

              <article className="lg:col-span-6 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Current membership status
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Mutually exclusive snapshot across {memberSnapshot.totalMembers} member records
                    </p>
                  </div>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-muted text-muted-foreground">
                    Today
                  </span>
                </div>

                {memberSnapshot.totalMembers === 0 ? (
                  <ReportEmptyState message="No members added yet." />
                ) : (
                  <div className="space-y-3">
                    <div className="h-3.5 w-full rounded-full bg-surface-inset overflow-hidden flex gap-0.5 p-0.5 border border-border">
                      {[
                        {
                          key: "healthy",
                          label: "Valid active (>7d)",
                          count: memberSnapshot.healthyActive,
                          color: "var(--success)",
                        },
                        {
                          key: "expiring",
                          label: "Expiring soon (0–7d)",
                          count: memberSnapshot.expiringSoon,
                          color: "var(--warning)",
                        },
                        {
                          key: "other",
                          label: "No active plan",
                          count: memberSnapshot.withoutValidPlan,
                          color: "var(--chart-6)",
                        },
                      ]
                        .filter((s) => s.count > 0)
                        .map((seg) => (
                          <div
                            key={seg.key}
                            title={`${seg.label}: ${seg.count}`}
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(
                                3,
                                Math.round(
                                  (seg.count / memberSnapshot.totalMembers) * 100
                                )
                              )}%`,
                              backgroundColor: seg.color,
                            }}
                          />
                        ))}
                    </div>

                    <ReportHorizontalBars
                      items={[
                        {
                          key: "healthy",
                          label: "Valid active (>7 days left)",
                          value: memberSnapshot.healthyActive,
                          formattedValue: `${memberSnapshot.healthyActive} (${Math.round(
                            (memberSnapshot.healthyActive /
                              memberSnapshot.totalMembers) *
                              100
                          )}%)`,
                          color: "var(--success)",
                        },
                        {
                          key: "expiring",
                          label: "Expiring soon (0–7 days)",
                          value: memberSnapshot.expiringSoon,
                          formattedValue: `${memberSnapshot.expiringSoon} (${Math.round(
                            (memberSnapshot.expiringSoon /
                              memberSnapshot.totalMembers) *
                              100
                          )}%)`,
                          href: `/app/${gymId}/follow-ups`,
                          color: "var(--warning)",
                        },
                        {
                          key: "other",
                          label: "No active plan",
                          value: memberSnapshot.withoutValidPlan,
                          formattedValue: `${memberSnapshot.withoutValidPlan} (${Math.round(
                            (memberSnapshot.withoutValidPlan /
                              memberSnapshot.totalMembers) *
                              100
                          )}%)`,
                          sublabel: "unassigned or lapsed",
                          href: `/app/${gymId}/memberships`,
                          color: "var(--chart-6)",
                        },
                      ]}
                    />
                  </div>
                )}
              </article>

              <article className="lg:col-span-6 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Popular active plans
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Valid active contracts grouped by plan tier
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/memberships`}
                    className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5"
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
            <KpiGrid columns="4" ariaLabel="Attendance key metrics">
              <KpiCard
                solid
                density="responsive"
                variant="blue"
                label="Total check-ins"
                value={totalCheckIns.toLocaleString("en-IN")}
                subtext="All recorded visits"
                icon={<CalendarCheck className="w-4 h-4" />}
              />
              <KpiCard
                solid
                density="responsive"
                variant="purple"
                label="Average daily visits"
                value={avgDailyVisits.toFixed(1)}
                subtext={`${dateRange.dayCount}-day average`}
                icon={<Activity className="w-4 h-4" />}
              />
              <KpiCard
                solid
                density="responsive"
                variant="green"
                label="Unique visitors"
                value={uniqueVisitors.toLocaleString("en-IN")}
                subtext="Distinct members"
                icon={<Users className="w-4 h-4" />}
              />
              <KpiCard
                solid
                density="responsive"
                variant="slate"
                label="Avg visits / visitor"
                value={avgVisitsPerMember !== null ? avgVisitsPerMember.toFixed(1) : "—"}
                subtext="Among visiting members"
                icon={<Clock className="w-4 h-4" />}
              />
            </KpiGrid>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
              <article className="lg:col-span-12 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Attendance trend
                    </h2>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {totalCheckIns.toLocaleString("en-IN")} total check-ins ·{" "}
                      {uniqueVisitors.toLocaleString("en-IN")} unique attending members
                    </p>
                  </div>
                  <Link
                    href={`/app/${gymId}/attendance`}
                    className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5"
                  >
                    <span>Daily check-ins</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <ReportXyChart
                  data={attendanceChartPoints}
                  series={[{ key: "visits", label: "Check-ins", color: CHART_COLORS[0] }]}
                  kind="line"
                  formatValue={(v) => `${Math.round(v)} visits`}
                  ariaLabel="Attendance visits trend chart"
                  emptyMessage="No check-ins recorded in this period."
                />
              </article>

              <article className="lg:col-span-6 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    Visits by weekday
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Average visits per matching calendar day in selected period
                  </p>
                </div>

                <ReportHorizontalBars
                  items={weekdayBars}
                  emptyMessage="No check-ins recorded in this period."
                />
              </article>

              <article className="lg:col-span-6 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                <div>
                  <h2 className="text-base font-bold text-foreground">
                    Check-in methods
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Breakdown of check-ins by capture method
                  </p>
                </div>

                <ReportDonutChart
                  items={checkInMethodItems}
                  formatValue={(v) => `${Math.round(v)}`}
                  centerValue={totalCheckIns.toLocaleString("en-IN")}
                  centerCaption="Visits"
                  emptyMessage="No check-ins recorded in this period."
                />
              </article>

              {isMultiBranchScope && branchAttendanceBars.length > 1 && (
                <article className="lg:col-span-12 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-accent" aria-hidden="true" />
                    <div>
                      <h2 className="text-base font-bold text-foreground">
                        Branch attendance breakdown
                      </h2>
                      <p className="text-xs text-muted-foreground">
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

      {/* Upcoming Detailed PDF Reports Information Card */}
      <section
        aria-label="Detailed business reports"
        className="rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-foreground">
              Detailed business reports
            </h2>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-info-bg text-info-foreground border border-info/25">
              Coming soon
            </span>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
            Get your gym&apos;s complete business performance report, from one month to one year, in a downloadable PDF.
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5" aria-label="Planned reporting periods">
            {["1 month", "3 months", "6 months", "1 year"].map((horizon) => (
              <span
                key={horizon}
                className="inline-flex items-center px-2.5 py-1 rounded-md bg-card-elevated border border-border text-xs font-medium text-text-secondary"
              >
                {horizon}
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-border bg-disabled-bg text-disabled-text text-xs sm:text-sm font-semibold cursor-not-allowed opacity-80"
          >
            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Download PDF report</span>
          </button>
          <span className="text-[11px] text-muted-foreground">
            PDF export is not available yet
          </span>
        </div>
      </section>
    </div>
  );
}
