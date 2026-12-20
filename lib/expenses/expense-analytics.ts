/**
 * Shared Expense Reporting & Analytics Utilities (IST / Asia/Kolkata)
 * Pure calendar math, historical coverage boundary resolution,
 * trend bucketing (daily/weekly/monthly — never hourly), and category breakdown.
 */

import { EXPENSE_CATEGORIES } from "@/components/expenses/expense-modals";

export type ExpensePeriod =
  | "today"
  | "yesterday"
  | "last_7_days"
  | "this_month"
  | "last_month"
  | "last_3_months"
  | "last_6_months"
  | "this_year"
  | "all_time"
  | "custom";

export interface ExpenseAnalyticsRecord {
  id: string;
  amount: number;
  category: string;
  expense_date: string; // YYYY-MM-DD
  payment_method: string;
  branch_id: string;
  status?: string | null;
}

const EXCLUDED_EXPENSE_STATUSES = new Set([
  "voided",
  "cancelled",
  "canceled",
  "deleted",
  "archived",
]);

/**
 * Shared Batch 05-D / 05-F rule: only active ('recorded' or legacy null)
 * expenses with finite positive amounts contribute to totals and charts.
 */
export function isCountableExpenseStatus(status?: string | null): boolean {
  if (!status) return true;
  return !EXCLUDED_EXPENSE_STATUSES.has(status.trim().toLowerCase());
}

export function filterCountableExpenses<
  T extends Pick<ExpenseAnalyticsRecord, "id" | "amount"> & { status?: string | null }
>(expenses: ReadonlyArray<T>): T[] {
  const seenIds = new Set<string>();
  const result: T[] = [];
  for (const exp of expenses) {
    if (!exp.id || seenIds.has(exp.id)) continue;
    seenIds.add(exp.id);
    if (!isCountableExpenseStatus(exp.status)) continue;
    const amt = Number(exp.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    result.push(exp);
  }
  return result;
}

export interface ExpensePeriodOption {
  value: ExpensePeriod;
  label: string;
  shortLabel: string;
  startDate: string | null; // YYYY-MM-DD, null for all_time
  endDate: string; // YYYY-MM-DD
  priorStartDate: string | null;
  priorEndDate: string | null;
  priorLabel: string;
  hasCoverage: boolean;
  hasPriorCoverage: boolean;
}

export interface ExpenseTrendBucket {
  key: string;
  label: string;
  fullLabel: string;
  amount: number;
  count: number;
}

export interface ExpenseCategoryBreakdownItem {
  category: string;
  label: string;
  amount: number;
  count: number;
  pct: number;
  stroke: string;
  dot: string;
  iconBg: string;
}

export const CATEGORY_VISUALS: Record<
  string,
  { stroke: string; dot: string; iconBg: string }
> = {
  rent: {
    stroke: "#3b82f6",
    dot: "bg-blue-500",
    iconBg: "bg-blue-500/12 text-blue-600 dark:text-blue-400",
  },
  salaries: {
    stroke: "#eab308",
    dot: "bg-amber-500",
    iconBg: "bg-amber-500/12 text-amber-600 dark:text-amber-400",
  },
  electricity: {
    stroke: "#10b981",
    dot: "bg-emerald-500",
    iconBg: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  },
  equipment: {
    stroke: "#8b5cf6",
    dot: "bg-violet-500",
    iconBg: "bg-violet-500/12 text-violet-600 dark:text-violet-400",
  },
  maintenance: {
    stroke: "#f97316",
    dot: "bg-orange-500",
    iconBg: "bg-orange-500/12 text-orange-600 dark:text-orange-400",
  },
  marketing: {
    stroke: "#ec4899",
    dot: "bg-pink-500",
    iconBg: "bg-pink-500/12 text-pink-600 dark:text-pink-400",
  },
  miscellaneous: {
    stroke: "#64748b",
    dot: "bg-slate-500",
    iconBg: "bg-slate-500/12 text-slate-600 dark:text-slate-400",
  },
  other: {
    stroke: "#06b6d4",
    dot: "bg-cyan-500",
    iconBg: "bg-cyan-500/12 text-cyan-600 dark:text-cyan-400",
  },
};

function addDaysUtc(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function getMonthRange(year: number, monthIndex0: number): { start: string; end: string } {
  const d = new Date(Date.UTC(year, monthIndex0, 1));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const start = `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const end = `${y}-${String(m + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { start, end };
}

function formatMonthShort(dateStr: string): string {
  const [y, m] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function formatDayShort(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatINR(amount: number, showDecimals = false): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(amount);
}

export function formatCompactINR(amount: number): string {
  if (amount >= 10000000) {
    return `₹${(amount / 10000000).toFixed(amount % 10000000 === 0 ? 0 : 1)}Cr`;
  }
  if (amount >= 100000) {
    return `₹${(amount / 100000).toFixed(amount % 100000 === 0 ? 0 : 1)}L`;
  }
  if (amount >= 1000) {
    return `₹${(amount / 1000).toFixed(amount % 1000 === 0 ? 0 : 1)}K`;
  }
  return `₹${Math.round(amount)}`;
}

/**
 * Resolves the gym's earliest established coverage date from stored expenses
 * and workspace creation date, preserving any valid pre-signup historical entries.
 */
export function resolveCoverageStartDate(
  expenses: ReadonlyArray<Pick<ExpenseAnalyticsRecord, "expense_date"> & { status?: string | null }>,
  gymCreatedDate: string | null | undefined,
  todayStr: string
): string | null {
  let earliestExpense: string | null = null;
  for (const e of expenses) {
    if (!e.expense_date || !isCountableExpenseStatus(e.status)) continue;
    if (!earliestExpense || e.expense_date < earliestExpense) {
      earliestExpense = e.expense_date;
    }
  }

  const normalizedCreated =
    gymCreatedDate && /^\d{4}-\d{2}-\d{2}/.test(gymCreatedDate)
      ? gymCreatedDate.slice(0, 10)
      : null;

  if (earliestExpense && normalizedCreated) {
    return earliestExpense < normalizedCreated ? earliestExpense : normalizedCreated;
  }
  if (earliestExpense) return earliestExpense;
  if (normalizedCreated) return normalizedCreated <= todayStr ? normalizedCreated : todayStr;
  return null;
}

/**
 * Builds predefined reporting period options with historical coverage checks.
 * Periods strictly before coverageStartDate (with zero records) are marked hasCoverage=false
 * so pre-onboarding empty months (e.g. November for a December gym) are not shown as zero spend.
 */
export function getExpensePeriodOptions(
  todayStr: string,
  coverageStartDate: string | null,
  expenses: ReadonlyArray<Pick<ExpenseAnalyticsRecord, "expense_date"> & { status?: string | null }> = [],
  customRange?: { startDate?: string | null; endDate?: string | null }
): ExpensePeriodOption[] {
  const [y, m] = todayStr.split("-").map(Number);
  const yesterdayStr = addDaysUtc(todayStr, -1);
  const dayBeforeYesterdayStr = addDaysUtc(todayStr, -2);
  const last7Start = addDaysUtc(todayStr, -6);
  const prior7Start = addDaysUtc(todayStr, -13);
  const prior7End = addDaysUtc(todayStr, -7);
  const thisMonthStart = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastMonth = getMonthRange(y, m - 2);
  const twoMonthsAgo = getMonthRange(y, m - 3);
  const threeMonthsStart = getMonthRange(y, m - 3).start;
  const sixMonthsStart = getMonthRange(y, m - 6).start;
  const thisYearStart = `${y}-01-01`;

  const hasValidStart =
    customRange?.startDate && /^\d{4}-\d{2}-\d{2}$/.test(customRange.startDate)
      ? customRange.startDate
      : thisMonthStart;
  const hasValidEnd =
    customRange?.endDate && /^\d{4}-\d{2}-\d{2}$/.test(customRange.endDate)
      ? customRange.endDate
      : todayStr;
  const customStart = hasValidStart <= hasValidEnd ? hasValidStart : hasValidEnd;
  const customEnd = hasValidStart <= hasValidEnd ? hasValidEnd : hasValidStart;

  const hasRecordsInRange = (start: string | null, end: string) =>
    expenses.some(
      (e) =>
        isCountableExpenseStatus(e.status) &&
        (!start || e.expense_date >= start) &&
        e.expense_date <= end
    );

  const checkCoverage = (start: string | null, end: string): boolean => {
    if (hasRecordsInRange(start, end)) return true;
    if (!coverageStartDate) return true;
    return end >= coverageStartDate;
  };

  const checkPriorCoverage = (priorStart: string | null, priorEnd: string | null): boolean => {
    if (!priorStart || !priorEnd) return false;
    if (hasRecordsInRange(priorStart, priorEnd)) return true;
    if (!coverageStartDate) return false;
    // Prior period comparison is only meaningful if coverage started on or before prior period start
    return coverageStartDate <= priorStart;
  };

  const raw: Array<Omit<ExpensePeriodOption, "hasCoverage" | "hasPriorCoverage">> = [
    {
      value: "this_month",
      label: `This Month (${formatMonthShort(thisMonthStart)})`,
      shortLabel: "This Month",
      startDate: thisMonthStart,
      endDate: todayStr,
      priorStartDate: lastMonth.start,
      priorEndDate: lastMonth.end,
      priorLabel: "vs last month",
    },
    {
      value: "today",
      label: "Today",
      shortLabel: "Today",
      startDate: todayStr,
      endDate: todayStr,
      priorStartDate: yesterdayStr,
      priorEndDate: yesterdayStr,
      priorLabel: "vs yesterday",
    },
    {
      value: "yesterday",
      label: "Yesterday",
      shortLabel: "Yesterday",
      startDate: yesterdayStr,
      endDate: yesterdayStr,
      priorStartDate: dayBeforeYesterdayStr,
      priorEndDate: dayBeforeYesterdayStr,
      priorLabel: "vs prior day",
    },
    {
      value: "last_7_days",
      label: "Last 7 Days",
      shortLabel: "Last 7D",
      startDate: last7Start,
      endDate: todayStr,
      priorStartDate: prior7Start,
      priorEndDate: prior7End,
      priorLabel: "vs prior 7d",
    },
    {
      value: "last_month",
      label: `Last Month (${formatMonthShort(lastMonth.start)})`,
      shortLabel: "Last Month",
      startDate: lastMonth.start,
      endDate: lastMonth.end,
      priorStartDate: twoMonthsAgo.start,
      priorEndDate: twoMonthsAgo.end,
      priorLabel: "vs prior month",
    },
    {
      value: "last_3_months",
      label: "Last 3 Months",
      shortLabel: "Last 3M",
      startDate: threeMonthsStart,
      endDate: todayStr,
      priorStartDate: null,
      priorEndDate: null,
      priorLabel: "",
    },
    {
      value: "last_6_months",
      label: "Last 6 Months",
      shortLabel: "Last 6M",
      startDate: sixMonthsStart,
      endDate: todayStr,
      priorStartDate: null,
      priorEndDate: null,
      priorLabel: "",
    },
    {
      value: "this_year",
      label: `This Year (${y})`,
      shortLabel: `This Year`,
      startDate: thisYearStart,
      endDate: todayStr,
      priorStartDate: null,
      priorEndDate: null,
      priorLabel: "",
    },
    {
      value: "all_time",
      label: "All Time",
      shortLabel: "All Time",
      startDate: null,
      endDate: todayStr,
      priorStartDate: null,
      priorEndDate: null,
      priorLabel: "",
    },
    {
      value: "custom",
      label: `Custom (${formatDayShort(customStart)} – ${formatDayShort(customEnd)})`,
      shortLabel: "Custom",
      startDate: customStart,
      endDate: customEnd,
      priorStartDate: null,
      priorEndDate: null,
      priorLabel: "",
    },
  ];

  return raw.map((opt) => {
    // Always keep Today, Last 7 Days, This Month, This Year, All Time, Custom accessible; hide pre-coverage options
    const alwaysKeep =
      opt.value === "this_month" ||
      opt.value === "today" ||
      opt.value === "last_7_days" ||
      opt.value === "this_year" ||
      opt.value === "all_time" ||
      opt.value === "custom";

    // Multi-month windows are only distinct/useful when coverage extends prior to current month
    const isMultiMonthWindow =
      opt.value === "last_3_months" || opt.value === "last_6_months";
    const multiMonthUseful =
      !coverageStartDate ||
      coverageStartDate < thisMonthStart ||
      hasRecordsInRange(opt.startDate, addDaysUtc(thisMonthStart, -1));

    const hasCoverage = alwaysKeep
      ? true
      : isMultiMonthWindow
      ? multiMonthUseful && checkCoverage(opt.startDate, opt.endDate)
      : checkCoverage(opt.startDate, opt.endDate);

    return {
      ...opt,
      hasCoverage,
      hasPriorCoverage: checkPriorCoverage(opt.priorStartDate, opt.priorEndDate),
    };
  });
}

export function isValidExpensePeriod(val: string | null | undefined): val is ExpensePeriod {
  return (
    val === "today" ||
    val === "yesterday" ||
    val === "last_7_days" ||
    val === "this_month" ||
    val === "last_month" ||
    val === "last_3_months" ||
    val === "last_6_months" ||
    val === "this_year" ||
    val === "all_time" ||
    val === "custom"
  );
}

export function filterExpensesByPeriod<
  T extends Pick<ExpenseAnalyticsRecord, "id" | "amount" | "expense_date"> & {
    status?: string | null;
  }
>(
  expenses: ReadonlyArray<T>,
  periodOption: Pick<ExpensePeriodOption, "startDate" | "endDate">
): T[] {
  return filterCountableExpenses(expenses).filter((e) => {
    if (periodOption.startDate && e.expense_date < periodOption.startDate) return false;
    if (e.expense_date > periodOption.endDate) return false;
    return true;
  });
}

/**
 * Computes safe trend buckets for the selected reporting period.
 * - today / yesterday: single business-date bucket (never fabricates hourly points)
 * - last_7_days / this_month / last_month: daily grouping bounded by coverageStartDate
 * - last_3_months: weekly grouping bounded by coverageStartDate
 * - last_6_months / this_year / all_time: monthly grouping bounded by coverageStartDate
 * - custom: daily (<=35d), weekly (<=120d), or monthly
 */
export function buildExpenseTrendBuckets(
  expenses: ReadonlyArray<
    Pick<ExpenseAnalyticsRecord, "id" | "expense_date" | "amount"> & {
      status?: string | null;
    }
  >,
  periodOption: Pick<ExpensePeriodOption, "value" | "startDate" | "endDate">,
  coverageStartDate: string | null
): ExpenseTrendBucket[] {
  const countable = filterCountableExpenses(expenses);
  if (countable.length === 0) return [];

  // Map date -> { amount, count }
  const byDate = new Map<string, { amount: number; count: number }>();
  let minDateInSet = countable[0].expense_date;
  let maxDateInSet = countable[0].expense_date;

  for (const exp of countable) {
    const cur = byDate.get(exp.expense_date) || { amount: 0, count: 0 };
    cur.amount += Number(exp.amount);
    cur.count += 1;
    byDate.set(exp.expense_date, cur);
    if (exp.expense_date < minDateInSet) minDateInSet = exp.expense_date;
    if (exp.expense_date > maxDateInSet) maxDateInSet = exp.expense_date;
  }

  // 1. Single-day periods: date-only records must not fabricate hourly series
  if (
    periodOption.value === "today" ||
    periodOption.value === "yesterday" ||
    (periodOption.value === "custom" && periodOption.startDate === periodOption.endDate)
  ) {
    const targetDate = periodOption.startDate || periodOption.endDate;
    const entry = byDate.get(targetDate) || { amount: 0, count: 0 };
    return [
      {
        key: targetDate,
        label: formatDayShort(targetDate),
        fullLabel: formatDayShort(targetDate),
        amount: Math.round(entry.amount * 100) / 100,
        count: entry.count,
      },
    ];
  }

  // Determine effective bounded start (never before coverageStartDate unless an expense exists earlier)
  const periodStart = periodOption.startDate || minDateInSet;
  const boundedStart =
    coverageStartDate && coverageStartDate > periodStart
      ? coverageStartDate < minDateInSet
        ? coverageStartDate
        : minDateInSet
      : periodStart;
  const boundedEnd = periodOption.endDate > maxDateInSet ? periodOption.endDate : maxDateInSet;

  const spanDays =
    Math.round(
      (new Date(`${boundedEnd}T00:00:00Z`).getTime() -
        new Date(`${boundedStart}T00:00:00Z`).getTime()) /
        86400000
    ) + 1;

  // 2. Short windows (last_7_days, this_month, last_month, or <=35d custom): daily buckets
  if (
    periodOption.value === "last_7_days" ||
    periodOption.value === "this_month" ||
    periodOption.value === "last_month" ||
    (periodOption.value === "custom" && spanDays <= 35)
  ) {
    const buckets: ExpenseTrendBucket[] = [];
    let cursor = boundedStart;
    let guard = 0;
    while (cursor <= boundedEnd && guard < 36) {
      const entry = byDate.get(cursor) || { amount: 0, count: 0 };
      const dayNum = Number(cursor.slice(8, 10));
      buckets.push({
        key: cursor,
        label:
          periodOption.value === "last_7_days" || periodOption.value === "custom"
            ? formatDayShort(cursor)
            : String(dayNum),
        fullLabel: formatDayShort(cursor),
        amount: Math.round(entry.amount * 100) / 100,
        count: entry.count,
      });
      cursor = addDaysUtc(cursor, 1);
      guard++;
    }
    return buckets;
  }

  // 3. Last 3 Months or medium custom range: weekly buckets
  if (
    periodOption.value === "last_3_months" ||
    (periodOption.value === "custom" && spanDays <= 120)
  ) {
    const buckets: ExpenseTrendBucket[] = [];
    let cursor = boundedStart;
    let guard = 0;
    while (cursor <= boundedEnd && guard < 20) {
      const weekEndCandidate = addDaysUtc(cursor, 6);
      const weekEnd = weekEndCandidate <= boundedEnd ? weekEndCandidate : boundedEnd;
      let sum = 0;
      let cnt = 0;
      for (const [d, val] of byDate.entries()) {
        if (d >= cursor && d <= weekEnd) {
          sum += val.amount;
          cnt += val.count;
        }
      }
      buckets.push({
        key: cursor,
        label: formatDayShort(cursor),
        fullLabel: `${formatDayShort(cursor)} – ${formatDayShort(weekEnd)}`,
        amount: Math.round(sum * 100) / 100,
        count: cnt,
      });
      cursor = addDaysUtc(weekEnd, 1);
      guard++;
    }
    return buckets;
  }

  // 4. Longer periods (last_6_months, this_year, all_time): monthly buckets
  const startMonth = boundedStart.slice(0, 7);
  const endMonth = boundedEnd.slice(0, 7);
  const [sy, sm] = startMonth.split("-").map(Number);
  const [ey, em] = endMonth.split("-").map(Number);

  const monthTotals = new Map<string, { amount: number; count: number }>();
  for (const [d, val] of byDate.entries()) {
    const mk = d.slice(0, 7);
    const cur = monthTotals.get(mk) || { amount: 0, count: 0 };
    cur.amount += val.amount;
    cur.count += val.count;
    monthTotals.set(mk, cur);
  }

  const buckets: ExpenseTrendBucket[] = [];
  let curY = sy;
  let curM = sm;
  let guard = 0;
  while ((curY < ey || (curY === ey && curM <= em)) && guard < 60) {
    const mk = `${curY}-${String(curM).padStart(2, "0")}`;
    const entry = monthTotals.get(mk) || { amount: 0, count: 0 };
    const monthLabel = formatMonthShort(`${mk}-01`);
    buckets.push({
      key: mk,
      label: monthLabel.split(" ")[0],
      fullLabel: monthLabel,
      amount: Math.round(entry.amount * 100) / 100,
      count: entry.count,
    });
    curM += 1;
    if (curM > 12) {
      curM = 1;
      curY += 1;
    }
    guard++;
  }
  return buckets;
}

export function buildCategoryBreakdown(
  expenses: ReadonlyArray<
    Pick<ExpenseAnalyticsRecord, "category" | "amount"> & {
      id?: string;
      status?: string | null;
    }
  >
): {
  total: number;
  items: ExpenseCategoryBreakdownItem[];
} {
  const map = new Map<string, { amount: number; count: number }>();
  const seenIds = new Set<string>();
  let total = 0;

  for (const e of expenses) {
    if (e.id) {
      if (seenIds.has(e.id)) continue;
      seenIds.add(e.id);
    }
    if (!isCountableExpenseStatus(e.status)) continue;
    const amt = Number(e.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    total += amt;
    const cur = map.get(e.category) || { amount: 0, count: 0 };
    cur.amount += amt;
    cur.count += 1;
    map.set(e.category, cur);
  }

  const roundedTotal = Math.round(total * 100) / 100;
  const items: ExpenseCategoryBreakdownItem[] = Array.from(map.entries())
    .map(([category, stats]) => {
      const visuals = CATEGORY_VISUALS[category] || CATEGORY_VISUALS.other;
      const label = EXPENSE_CATEGORIES.find((c) => c.value === category)?.label || category;
      const amount = Math.round(stats.amount * 100) / 100;
      const pct = roundedTotal > 0 ? Math.round((amount / roundedTotal) * 1000) / 10 : 0;
      return {
        category,
        label,
        amount,
        count: stats.count,
        pct,
        stroke: visuals.stroke,
        dot: visuals.dot,
        iconBg: visuals.iconBg,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return { total: roundedTotal, items };
}
