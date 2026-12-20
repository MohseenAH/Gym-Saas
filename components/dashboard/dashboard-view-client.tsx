"use client";

import { useState, useMemo, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Users,
  Calendar,
  CalendarCheck,
  Wallet,
  AlertTriangle,
  CreditCard,
  QrCode,
  Layers,
  Clock,
  ChevronRight,
  Zap,
  CheckCircle2,
  UserPlus,
  RefreshCw,
  PhoneCall,
  Upload,
  X,
  ArrowRight,
  BadgeAlert,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { QuickEnrollModal } from "@/components/members/quick-enroll-modal";
import { BulkImportModal } from "@/components/members/bulk-import-modal";
import { CreatePlanModal } from "@/components/memberships/create-plan-modal";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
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

export interface MembersOverviewSegment {
  key: string;
  label: string;
  count: number;
  tone: "success" | "warning" | "danger";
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
    pendingDuesTotal: number | null;
    unpaidBalancesCount: number | null;
  };
  financialOverview: {
    collectedThisMonth: number;
    collectedToday: number;
    weekPoints: FinancialChartPoint[];
    monthBuckets: FinancialChartPoint[];
  } | null;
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

type FinancialRange = "week" | "month";
type AttendanceRange = "7d" | "30d";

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

function getActivityMeta(type: RecentActivityItem["type"]) {
  switch (type) {
    case "check_in":
      return {
        icon: CalendarCheck,
        badgeClass: "bg-success-bg text-success-foreground border border-success/20",
      };
    case "payment":
      return {
        icon: CreditCard,
        badgeClass: "bg-info-bg text-info-foreground border border-info/20",
      };
    case "membership":
      return {
        icon: Layers,
        badgeClass: "bg-warning-bg text-warning-foreground border border-warning/20",
      };
    case "plan":
      return {
        icon: Zap,
        badgeClass: "bg-accent-subtle text-accent border border-accent/20",
      };
    case "member":
    default:
      return {
        icon: UserPlus,
        badgeClass: "bg-accent-subtle text-accent border border-accent/20",
      };
  }
}

interface BarDatum {
  key: string;
  label: string;
  shortLabel: string;
  value: number;
  formattedValue: string;
}

function InteractiveBarChart({
  data,
  ariaLabel,
  emptyLabel,
  barColorVar = "--chart-1",
  showEveryNthLabel = 1,
}: {
  data: BarDatum[];
  ariaLabel: string;
  emptyLabel: string;
  barColorVar?: "--chart-1" | "--chart-2";
  showEveryNthLabel?: number;
}) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const safeSelectedIdx =
    selectedIndex !== null && selectedIndex >= 0 && selectedIndex < data.length
      ? selectedIndex
      : null;
  const activeDatum = safeSelectedIdx !== null ? data[safeSelectedIdx] : null;

  const totalValue = useMemo(
    () => data.reduce((sum, item) => sum + item.value, 0),
    [data]
  );
  const maxValue = useMemo(
    () => Math.max(1, ...data.map((item) => item.value)),
    [data]
  );

  if (data.length === 0) {
    return (
      <div className="h-44 rounded-lg border border-dashed border-border bg-card-elevated/60 flex items-center justify-center text-xs text-muted-foreground">
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="min-h-[24px] flex items-center justify-between gap-2 text-xs">
        {activeDatum ? (
          <div
            className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs font-medium shadow-sm"
            style={{
              backgroundColor: "var(--chart-tooltip-bg)",
              color: "var(--chart-tooltip-text)",
              borderColor: "var(--chart-tooltip-border)",
            }}
          >
            <span>{activeDatum.label}:</span>
            <span className="font-bold tabular-nums">{activeDatum.formattedValue}</span>
          </div>
        ) : (
          <span className="text-muted-foreground">
            {totalValue === 0 ? emptyLabel : "Hover or tap a bar to inspect details"}
          </span>
        )}
      </div>

      <div
        role="region"
        aria-label={ariaLabel}
        className="relative h-40 pt-3 pb-6 px-2 rounded-lg border border-border bg-card-elevated"
      >
        {/* Horizontal semantic gridlines */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 top-3 bottom-6 flex flex-col justify-between"
        >
          {[0, 1, 2, 3].map((row) => (
            <div
              key={row}
              className="w-full border-t"
              style={{ borderColor: "var(--chart-grid)" }}
            />
          ))}
        </div>

        {/* Bars */}
        <div
          className="relative z-10 h-full grid gap-1.5 items-end"
          style={{
            gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))`,
          }}
        >
          {data.map((item, idx) => {
            const pct = item.value > 0 ? Math.max(8, Math.round((item.value / maxValue) * 100)) : 4;
            const isSelected = safeSelectedIdx === idx;
            const showLabel =
              idx % showEveryNthLabel === 0 || idx === data.length - 1;

            return (
              <div
                key={item.key}
                className="h-full flex flex-col items-center justify-end relative group"
              >
                <button
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onFocus={() => setSelectedIndex(idx)}
                  onClick={() =>
                    setSelectedIndex((prev) => (prev === idx ? null : idx))
                  }
                  aria-label={`${item.label}: ${item.formattedValue}`}
                  aria-pressed={isSelected}
                  className="w-full h-full flex items-end justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm cursor-pointer"
                >
                  <span
                    className={`w-full max-w-[28px] rounded-t-sm transition-all duration-150 motion-reduce:transition-none ${
                      isSelected ? "opacity-100 ring-2 ring-ring" : "opacity-85 group-hover:opacity-100"
                    }`}
                    style={{
                      height: `${pct}%`,
                      backgroundColor:
                        item.value > 0 ? `var(${barColorVar})` : "var(--chart-grid)",
                    }}
                  />
                </button>

                {showLabel && (
                  <span
                    className="absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-medium tabular-nums"
                    style={{ color: "var(--chart-axis)" }}
                  >
                    {item.shortLabel}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function DashboardViewClient({
  gymId,
  selectedBranchId,
  explicitBranchId,
  branches,
  quickImportBranches,
  formattedDateIST,
  generatedAtIso,
  capabilities,
  kpis,
  financialOverview,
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
  const [attendanceRange, setAttendanceRange] = useState<AttendanceRange>("7d");

  const [retrying, startRetry] = useTransition();
  const showFinancials = capabilities.canViewFinancials;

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
      href?: string;
      onClick?: () => void;
      emphasis?: boolean;
    }> = [];

    if (capabilities.canManageMembers) {
      actions.push({
        id: "add-member",
        label: "Add member",
        icon: UserPlus,
        onClick: () => setQuickEnrollOpen(true),
        emphasis: true,
      });
    }
    if (capabilities.canRecordPayments) {
      actions.push({
        id: "record-payment",
        label: "Record payment",
        icon: CreditCard,
        href: `/app/${gymId}/payments`,
      });
    }
    if (capabilities.canRecordAttendance) {
      actions.push({
        id: "check-in",
        label: "Check-in",
        icon: QrCode,
        href: `/app/${gymId}/attendance`,
      });
    }
    if (capabilities.canManagePlans) {
      actions.push({
        id: "create-plan",
        label: "Create plan",
        icon: Layers,
        onClick: () => setCreatePlanOpen(true),
      });
    }

    return actions;
  }, [capabilities, gymId]);

  const financialChartData = useMemo<BarDatum[]>(() => {
    if (!financialOverview) return [];
    const source =
      financialRange === "week"
        ? financialOverview.weekPoints
        : financialOverview.monthBuckets;

    return source.map((point) => ({
      key: point.key,
      label: point.label,
      shortLabel: point.label,
      value: point.collected,
      formattedValue: formatCurrency(point.collected),
    }));
  }, [financialOverview, financialRange]);

  const attendanceChartData = useMemo<BarDatum[]>(() => {
    const points =
      attendanceRange === "7d"
        ? attendanceTrend.points7D
        : attendanceTrend.points30D;

    return points.map((point) => ({
      key: point.date,
      label: point.dayLabel,
      shortLabel:
        attendanceRange === "7d" ? point.dayLabel : point.date.slice(8, 10),
      value: point.count,
      formattedValue: `${point.count} ${point.count === 1 ? "check-in" : "check-ins"}`,
    }));
  }, [attendanceRange, attendanceTrend]);

  const totalAttendanceInRange = useMemo(
    () => attendanceChartData.reduce((sum, item) => sum + item.value, 0),
    [attendanceChartData]
  );

  const attentionItems = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      subtitle: string;
      count: number;
      href: string;
      badgeClass: string;
      icon: typeof AlertTriangle;
    }> = [];

    if (needsAttention.expiringCount > 0) {
      const renewalNote =
        showFinancials &&
        needsAttention.expiringRenewalValue !== null &&
        needsAttention.expiringRenewalValue > 0
          ? ` · ${formatCurrency(needsAttention.expiringRenewalValue)} potential renewal`
          : "";
      items.push({
        id: "expiring-soon",
        title: "Memberships expiring soon",
        subtitle: `${needsAttention.expiringCount} within 7 days${renewalNote}`,
        count: needsAttention.expiringCount,
        href: `/app/${gymId}/follow-ups`,
        badgeClass: "bg-warning-bg text-warning-foreground border border-warning/25",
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
        } · ${formatCurrency(needsAttention.pendingDuesTotal)}`,
        count: needsAttention.unpaidBalancesCount,
        href: `/app/${gymId}/follow-ups`,
        badgeClass:
          "bg-destructive-bg text-destructive-foreground border border-destructive/25",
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
        badgeClass: "bg-info-bg text-info-foreground border border-info/25",
        icon: BadgeAlert,
      });
    }

    if (capabilities.canManageMembers && needsAttention.unassignedCount > 0) {
      items.push({
        id: "unassigned-members",
        title: "Members awaiting a plan",
        subtitle: `${needsAttention.unassignedCount} without an active membership`,
        count: needsAttention.unassignedCount,
        href: `/app/${gymId}/memberships?tab=unassigned`,
        badgeClass: "bg-accent-subtle text-accent border border-accent/25",
        icon: UserPlus,
      });
    }

    return items;
  }, [needsAttention, showFinancials, capabilities.canManageMembers, gymId]);

  const kpiColumns =
    showFinancials &&
    kpis.moneyCollectedThisMonth !== null &&
    kpis.pendingDuesTotal !== null
      ? "4"
      : "2";

  const quickActionsGridClass =
    quickActions.length >= 4
      ? "grid-cols-4"
      : quickActions.length === 3
        ? "grid-cols-3"
        : quickActions.length === 2
          ? "grid-cols-2"
          : "grid-cols-1";

  const hasFinancialOverview = showFinancials && financialOverview !== null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Heading + Current Date (Zero duplicate branch selector) */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            Dashboard
          </h1>
          {pilotStatus?.isPilot && pilotStatus?.isActive && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-accent-subtle text-accent border border-border">
              {pilotStatus.badgeText}
            </span>
          )}
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-card border border-border text-xs sm:text-sm font-medium text-foreground shadow-[var(--shadow-card)]">
          <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
          <time dateTime={generatedAtIso.slice(0, 10)}>{formattedDateIST}</time>
        </div>
      </header>

      {/* Non-blocking data fetch alert */}
      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-bg px-4 py-3 flex items-center justify-between gap-3 text-destructive-foreground"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <p className="text-xs sm:text-sm font-medium">{loadError}</p>
          </div>
          <button
            type="button"
            disabled={retrying}
            onClick={() => startRetry(() => router.refresh())}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-card text-foreground border border-border text-xs font-semibold hover:bg-hover transition-colors shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {retrying ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      {showFinancials && hasUnknownBalances && (
        <p role="status" className="text-sm text-muted-foreground">
          Some opening balances were not recorded. Pending dues include only known balances.
        </p>
      )}

      {/* 4 Primary KPIs (B — Inline on mobile, compact stacked on desktop) */}
      <section aria-label="Key metrics">
        <KpiGrid columns={kpiColumns} ariaLabel="Dashboard key metrics">
          {showFinancials && kpis.moneyCollectedThisMonth !== null && (
            <KpiCard
              solid
              density="responsive"
              variant="green"
              label="Revenue collected"
              value={formatCurrency(kpis.moneyCollectedThisMonth)}
              subtext="This month"
              icon={<Wallet className="w-4 h-4" />}
              href={`/app/${gymId}/payments`}
            />
          )}

          <KpiCard
            solid
            density="responsive"
            variant="blue"
            label="Active members"
            value={kpis.activeMembersCount.toLocaleString("en-IN")}
            subtext="Valid plans"
            icon={<Users className="w-4 h-4" />}
            href={`/app/${gymId}/members`}
            title="Includes memberships expiring soon"
          />

          {showFinancials && kpis.pendingDuesTotal !== null && (
            <KpiCard
              solid
              density="responsive"
              variant="amber"
              label="Pending dues"
              value={formatCurrency(kpis.pendingDuesTotal)}
              subtext={
                kpis.unpaidBalancesCount && kpis.unpaidBalancesCount > 0
                  ? `${kpis.unpaidBalancesCount} ${
                      kpis.unpaidBalancesCount === 1 ? "member" : "members"
                    }`
                  : "All balances settled"
              }
              icon={<AlertTriangle className="w-4 h-4" />}
              href={`/app/${gymId}/follow-ups`}
            />
          )}

          <KpiCard
            solid
            density="responsive"
            variant="purple"
            label="Today's attendance"
            value={kpis.presentTodayCount.toLocaleString("en-IN")}
            subtext="Checked in today"
            icon={<CalendarCheck className="w-4 h-4" />}
            href={`/app/${gymId}/attendance`}
          />
        </KpiGrid>
      </section>

      {/* Single compact Quick Actions bar */}
      {quickActions.length > 0 && (
        <section
          aria-label="Quick actions"
          className="rounded-xl bg-card border border-border p-3 sm:p-4 shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Quick actions
            </h2>
          </div>

          <div className={`grid ${quickActionsGridClass} gap-2 sm:gap-3`}>
            {quickActions.map((action) => {
              const Icon = action.icon;
              const sharedClass = `flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1.5 sm:gap-2.5 rounded-lg border px-1.5 py-2.5 sm:px-3.5 sm:py-2.5 text-center sm:text-left transition-colors min-w-0 cursor-pointer ${
                action.emphasis
                  ? "bg-primary text-primary-foreground border-primary hover:bg-primary-hover"
                  : "bg-card-elevated text-foreground border-border hover:bg-hover"
              }`;

              const inner = (
                <>
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="text-[11px] sm:text-sm font-semibold leading-tight break-words sm:truncate max-w-full">
                    {action.label}
                  </span>
                </>
              );

              if (action.href) {
                return (
                  <Link key={action.id} href={action.href} className={sharedClass}>
                    {inner}
                  </Link>
                );
              }

              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={action.onClick}
                  className={sharedClass}
                >
                  {inner}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Inline Assisted Onboarding Checklist ("Get your gym ready") */}
      {showOnboardingCard && (
        <section
          aria-label="Get your gym ready"
          className="rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-foreground">
                  Get your gym ready
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-accent-subtle text-accent border border-border tabular-nums">
                  {completedStepsCount} of 2 done
                </span>
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground">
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
            className="h-1.5 w-full rounded-full bg-surface-inset overflow-hidden"
          >
            <div
              className="h-full bg-accent transition-all duration-200 motion-reduce:transition-none"
              style={{ width: `${(completedStepsCount / 2) * 100}%` }}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Step 1: Create membership plans (routes cleanly to Memberships) */}
            <div className="rounded-lg border border-border bg-card-elevated p-3.5 sm:p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start gap-3">
                <span
                  className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-bold shrink-0 ${
                    setupState.hasPlans
                      ? "bg-success-bg text-success-foreground border border-success/25"
                      : "bg-accent text-accent-foreground"
                  }`}
                >
                  {setupState.hasPlans ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    "1"
                  )}
                </span>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">
                    Create membership plans
                  </h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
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
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    setupState.hasPlans
                      ? "bg-card text-foreground border border-border hover:bg-hover"
                      : "bg-primary text-primary-foreground hover:bg-primary-hover"
                  }`}
                >
                  <span>
                    {setupState.hasPlans ? "View plans" : "Create plans"}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            {/* Step 2: Quick data migration */}
            <div className="rounded-lg border border-border bg-card-elevated p-3.5 sm:p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start gap-3">
                <span
                  className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-bold shrink-0 ${
                    setupState.hasMembers
                      ? "bg-success-bg text-success-foreground border border-success/25"
                      : "bg-accent text-accent-foreground"
                  }`}
                >
                  {setupState.hasMembers ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    "2"
                  )}
                </span>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">
                    Quick data migration
                  </h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Bulk import your members, membership dates, and opening balances via CSV or Excel (.xlsx).
                  </p>
                  {!setupState.hasPlans ? (
                    <p className="text-[11px] font-medium text-warning-foreground leading-relaxed">
                      Create at least one active membership plan in Step 1 before migrating members.
                    </p>
                  ) : (
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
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
                        triggerLabel="Bulk import members"
                        triggerClassName="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary-hover transition-colors cursor-pointer"
                      />
                    );
                  })()}
                  {capabilities.canManageMembers && (
                    <button
                      type="button"
                      onClick={() => setQuickEnrollOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-card text-foreground border border-border hover:bg-hover transition-colors cursor-pointer"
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
          <div className="rounded-lg border border-border bg-surface-subtle p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <Upload className="w-4 h-4 text-accent shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-foreground">
                  Let us help you migrate
                </p>
                <p className="text-xs text-muted-foreground">
                  Our team can help you prepare your existing Excel files, paper registers and member records in the required GymApra format.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={COMPANY_CONTACT.callUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-card text-foreground border border-border hover:bg-hover transition-colors"
              >
                <PhoneCall className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Call {COMPANY_CONTACT.phone}</span>
              </a>
              <a
                href={COMPANY_CONTACT.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-success-bg text-success-foreground border border-success/25 hover:opacity-90 transition-opacity"
              >
                <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                <span>WhatsApp support</span>
              </a>
            </div>
          </div>
        </section>
      )}

      {/* Primary Two-Column Analytic & Action Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        {/* Financial Overview (hidden cleanly from unauthorized roles) */}
        {hasFinancialOverview && financialOverview && (
          <section
            aria-label="Financial overview"
            className="lg:col-span-7 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col justify-between gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-foreground">
                  Financial overview
                </h2>
                <p className="text-xs text-muted-foreground">
                  Recorded collections & outstanding balances
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Financial chart timeframe"
                  className="inline-flex rounded-lg bg-surface-inset p-0.5 border border-border"
                >
                  <button
                    type="button"
                    aria-pressed={financialRange === "week"}
                    onClick={() => setFinancialRange("week")}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      financialRange === "week"
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    7 days
                  </button>
                  <button
                    type="button"
                    aria-pressed={financialRange === "month"}
                    onClick={() => setFinancialRange("month")}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      financialRange === "month"
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    This month
                  </button>
                </div>

                <Link
                  href={
                    capabilities.canViewReports
                      ? `/app/${gymId}/reports`
                      : `/app/${gymId}/payments`
                  }
                  className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5"
                >
                  <span>{capabilities.canViewReports ? "Reports" : "Payments"}</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <div className="rounded-lg bg-card-elevated border border-border p-2.5 sm:p-3">
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  Collected (Month)
                </p>
                <p className="text-sm sm:text-base font-bold text-foreground tabular-nums mt-0.5">
                  {formatCurrency(financialOverview.collectedThisMonth)}
                </p>
              </div>

              <div className="rounded-lg bg-card-elevated border border-border p-2.5 sm:p-3">
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  Collected today
                </p>
                <p className="text-sm sm:text-base font-bold text-foreground tabular-nums mt-0.5">
                  {formatCurrency(financialOverview.collectedToday)}
                </p>
              </div>

              <div className="rounded-lg bg-card-elevated border border-border p-2.5 sm:p-3">
                <p className="text-[11px] font-medium text-muted-foreground truncate">
                  Pending dues
                </p>
                <p
                  className={`text-sm sm:text-base font-bold tabular-nums mt-0.5 ${
                    kpis.pendingDuesTotal !== null && kpis.pendingDuesTotal > 0
                      ? "text-warning-foreground"
                      : "text-foreground"
                  }`}
                >
                  {kpis.pendingDuesTotal === null ? (hasUnknownBalances ? "Not recorded" : "Unavailable") : formatCurrency(kpis.pendingDuesTotal)}
                </p>
              </div>
            </div>

            <InteractiveBarChart
              data={financialChartData}
              ariaLabel="Collections breakdown bar chart"
              emptyLabel="No payments recorded in this period"
              barColorVar="--chart-1"
            />
          </section>
        )}

        {/* Requires Attention */}
        <section
          aria-label="Requires attention"
          className={`${
            hasFinancialOverview ? "lg:col-span-5" : "lg:col-span-12"
          } rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col gap-3`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">
                Requires attention
              </h2>
              <p className="text-xs text-muted-foreground">
                Operational follow-ups needing action
              </p>
            </div>
            {attentionItems.length > 0 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-warning-bg text-warning-foreground border border-warning/25 tabular-nums">
                {attentionItems.reduce((sum, item) => sum + item.count, 0)}
              </span>
            )}
          </div>

          {attentionItems.length === 0 && showFinancials && kpis.pendingDuesTotal === null ? (
            <p className="text-sm text-muted-foreground">Payment follow-ups cannot be confirmed.</p>
          ) : attentionItems.length === 0 ? (
            <div className="flex-1 rounded-lg border border-dashed border-border bg-card-elevated/60 p-6 flex flex-col items-center justify-center text-center gap-2">
              <span className="w-9 h-9 rounded-full bg-success-bg text-success-foreground border border-success/25 inline-flex items-center justify-center">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              </span>
              <p className="text-sm font-semibold text-foreground">All caught up</p>
              <p className="text-xs text-muted-foreground max-w-xs">
                No urgent expiring memberships or follow-ups at the moment.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-divider">
              {attentionItems.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      className="flex items-center justify-between gap-3 py-2.5 px-2 -mx-2 rounded-lg hover:bg-hover transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 ${item.badgeClass}`}
                        >
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {item.title}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {item.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold text-foreground tabular-nums px-2 py-0.5 rounded-md bg-card-elevated border border-border">
                          {item.count}
                        </span>
                        <ChevronRight
                          className="w-4 h-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Members Overview (Segmented Active vs Expiring Soon bar) */}
        <section
          aria-label="Members overview"
          className="lg:col-span-12 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">
                Members overview
              </h2>
              <p className="text-xs text-muted-foreground">
                Active-plan breakdown across valid and upcoming renewals
              </p>
            </div>

            <Link
              href={`/app/${gymId}/members`}
              className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5"
            >
              <span>View all members</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {membersOverview.totalWithKnownStatus === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-card-elevated/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <p className="text-xs sm:text-sm text-muted-foreground">
                No active memberships in this branch yet.
              </p>
              <Link
                href={`/app/${gymId}/memberships`}
                className="text-xs font-semibold text-accent hover:underline shrink-0"
              >
                Assign or create a plan
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              <div
                role="group"
                aria-label="Active membership distribution"
                className="h-3.5 w-full rounded-full bg-surface-inset overflow-hidden flex gap-0.5 p-0.5 border border-border"
              >
                {membersOverview.segments
                  .filter((seg) => seg.count > 0)
                  .map((seg) => {
                    const widthPct = Math.max(
                      4,
                      Math.round(
                        (seg.count / membersOverview.totalWithKnownStatus) * 100
                      )
                    );
                    const toneColor =
                      seg.tone === "warning"
                        ? "var(--warning)"
                        : seg.tone === "danger"
                          ? "var(--destructive)"
                          : "var(--success)";

                    return (
                      <Link
                        key={seg.key}
                        href={seg.href}
                        aria-label={`${seg.label}: ${seg.count} members`}
                        title={`${seg.label}: ${seg.count}`}
                        className="h-full rounded-full transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: toneColor,
                        }}
                      />
                    );
                  })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  {membersOverview.segments.map((seg) => {
                    const pct = Math.round(
                      (seg.count / membersOverview.totalWithKnownStatus) * 100
                    );
                    const dotColor =
                      seg.tone === "warning"
                        ? "var(--warning)"
                        : seg.tone === "danger"
                          ? "var(--destructive)"
                          : "var(--success)";

                    return (
                      <Link
                        key={seg.key}
                        href={seg.href}
                        className="inline-flex items-center gap-2 text-xs hover:underline"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: dotColor }}
                          aria-hidden="true"
                        />
                        <span className="text-muted-foreground font-medium">
                          {seg.label}
                        </span>
                        <span className="font-bold text-foreground tabular-nums">
                          {seg.count}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          ({pct}%)
                        </span>
                      </Link>
                    );
                  })}
                </div>

                <span className="text-xs text-muted-foreground tabular-nums">
                  {membersOverview.totalWithKnownStatus} active total
                </span>
              </div>

              {membersOverview.hasOtherMembers && (
                <p className="text-xs text-muted-foreground">
                  Reflects active memberships only; members awaiting plan assignment or with past contracts are tracked in{" "}
                  <Link href={`/app/${gymId}/members`} className="text-accent hover:underline">
                    Members
                  </Link>
                  .
                </p>
              )}
            </div>
          )}
        </section>

        {/* Attendance Trend */}
        <section
          aria-label="Attendance trend"
          className="lg:col-span-7 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col justify-between gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">
                Attendance trend
              </h2>
              <p className="text-xs text-muted-foreground tabular-nums">
                {attendanceRange === "7d"
                  ? `${totalAttendanceInRange} total check-ins · ${attendanceTrend.uniqueMembers7D} unique ${
                      attendanceTrend.uniqueMembers7D === 1 ? "member" : "members"
                    }`
                  : `${totalAttendanceInRange} total check-ins in last 30 days`}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div
                role="group"
                aria-label="Attendance chart timeframe"
                className="inline-flex rounded-lg bg-surface-inset p-0.5 border border-border"
              >
                <button
                  type="button"
                  aria-pressed={attendanceRange === "7d"}
                  onClick={() => setAttendanceRange("7d")}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    attendanceRange === "7d"
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  7D
                </button>
                <button
                  type="button"
                  aria-pressed={attendanceRange === "30d"}
                  onClick={() => setAttendanceRange("30d")}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    attendanceRange === "30d"
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  30D
                </button>
              </div>

              <Link
                href={`/app/${gymId}/attendance`}
                className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5"
              >
                <span>Attendance</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <InteractiveBarChart
            data={attendanceChartData}
            ariaLabel="Daily member check-ins bar chart"
            emptyLabel="No check-ins recorded in this window"
            barColorVar="--chart-2"
            showEveryNthLabel={attendanceRange === "7d" ? 1 : 5}
          />
        </section>

        {/* Recent Activity */}
        <section
          aria-label="Recent activity"
          className="lg:col-span-5 rounded-xl bg-card border border-border p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">
                Recent activity
              </h2>
              <p className="text-xs text-muted-foreground">
                Latest check-ins, plans, and updates
              </p>
            </div>

            <Link
              href={
                capabilities.canRecordAttendance
                  ? `/app/${gymId}/attendance`
                  : `/app/${gymId}/members`
              }
              className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-0.5"
            >
              <span>View log</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {recentActivities.length === 0 ? (
            <div className="flex-1 rounded-lg border border-dashed border-border bg-card-elevated/60 p-6 flex flex-col items-center justify-center text-center gap-1.5">
              <Clock className="w-5 h-5 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm font-semibold text-foreground">
                No recent activity yet
              </p>
              <p className="text-xs text-muted-foreground">
                Member enrollments, payments, and check-ins will appear here.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-divider">
              {recentActivities.slice(0, 6).map((item) => {
                const { icon: Icon, badgeClass } = getActivityMeta(item.type);
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      className="flex items-center justify-between gap-3 py-2.5 px-2 -mx-2 rounded-lg hover:bg-hover transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 ${badgeClass}`}
                        >
                          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-medium text-foreground truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {formatRelativeTime(item.timestamp, generatedAtIso)}
                          </p>
                        </div>
                      </div>

                      <CheckInTimeBadge isoTime={item.timestamp} />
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
