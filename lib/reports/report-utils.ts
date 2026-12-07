/**
 * Shared Reporting Utilities for GymApra V2
 * Pure calendar math in gym-local timezone (Asia/Kolkata), CSV export with UTF-8 BOM
 * and CSV formula-injection protection, safe period comparisons, and formatting.
 */

import { APP_TIMEZONE } from "@/lib/config/timezone";

export type ReportPeriod = "today" | "weekly" | "monthly" | "last_month" | "all_time";

export interface PeriodDateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  priorStartDate: string | null; // YYYY-MM-DD
  priorEndDate: string | null; // YYYY-MM-DD
  label: string;
  comparisonLabel: string;
}

/**
 * Returns gym-local date (default Asia/Kolkata) as YYYY-MM-DD.
 * Never uses .toISOString() on local midnight to prevent off-by-one shifts.
 */
export function getLocalTodayDateString(timeZone = APP_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Computes deterministic date ranges for the 5 supported report periods.
 */
export function getPeriodDateRange(period: ReportPeriod, timeZone = APP_TIMEZONE): PeriodDateRange {
  const todayStr = getLocalTodayDateString(timeZone);
  const [y, m, d] = todayStr.split("-").map(Number);

  if (period === "today") {
    const yesterdayDate = new Date(Date.UTC(y, m - 1, d - 1));
    const yesterdayStr = yesterdayDate.toISOString().slice(0, 10);
    return {
      startDate: todayStr,
      endDate: todayStr,
      priorStartDate: yesterdayStr,
      priorEndDate: yesterdayStr,
      label: "Today",
      comparisonLabel: "vs yesterday",
    };
  }

  if (period === "weekly") {
    const curUtc = new Date(Date.UTC(y, m - 1, d));
    const day = curUtc.getUTCDay();
    const diffToMon = (day === 0 ? -6 : 1) - day;
    const monUtc = new Date(Date.UTC(y, m - 1, d + diffToMon));
    const weekStartStr = monUtc.toISOString().slice(0, 10);

    const prevMonUtc = new Date(Date.UTC(y, m - 1, d + diffToMon - 7));
    const prevSunUtc = new Date(Date.UTC(y, m - 1, d + diffToMon - 1));
    const prevWeekStartStr = prevMonUtc.toISOString().slice(0, 10);
    const prevWeekEndStr = prevSunUtc.toISOString().slice(0, 10);

    return {
      startDate: weekStartStr,
      endDate: todayStr,
      priorStartDate: prevWeekStartStr,
      priorEndDate: prevWeekEndStr,
      label: "Weekly",
      comparisonLabel: "vs last week",
    };
  }

  if (period === "last_month") {
    const prevM = m === 1 ? 12 : m - 1;
    const prevY = m === 1 ? y - 1 : y;
    const startStr = `${prevY}-${String(prevM).padStart(2, "0")}-01`;
    const lastDayPrevMonth = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
    const endStr = `${prevY}-${String(prevM).padStart(2, "0")}-${String(lastDayPrevMonth).padStart(2, "0")}`;

    const twoM = prevM === 1 ? 12 : prevM - 1;
    const twoY = prevM === 1 ? prevY - 1 : prevY;
    const priorStartStr = `${twoY}-${String(twoM).padStart(2, "0")}-01`;
    const lastDayTwoMonth = new Date(Date.UTC(prevY, prevM - 1, 0)).getUTCDate();
    const priorEndStr = `${twoY}-${String(twoM).padStart(2, "0")}-${String(lastDayTwoMonth).padStart(2, "0")}`;

    return {
      startDate: startStr,
      endDate: endStr,
      priorStartDate: priorStartStr,
      priorEndDate: priorEndStr,
      label: "Last Month",
      comparisonLabel: "vs prior month",
    };
  }

  if (period === "all_time") {
    return {
      startDate: "2020-01-01",
      endDate: todayStr,
      priorStartDate: null,
      priorEndDate: null,
      label: "All Time",
      comparisonLabel: "",
    };
  }

  // Default: "monthly" (current month from day 1 to today)
  const monthStartStr = `${y}-${String(m).padStart(2, "0")}-01`;
  const prevM = m === 1 ? 12 : m - 1;
  const prevY = m === 1 ? y - 1 : y;
  const priorMonthStartStr = `${prevY}-${String(prevM).padStart(2, "0")}-01`;
  const lastDayPrevMonth = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const priorMonthEndStr = `${prevY}-${String(prevM).padStart(2, "0")}-${String(lastDayPrevMonth).padStart(2, "0")}`;

  return {
    startDate: monthStartStr,
    endDate: todayStr,
    priorStartDate: priorMonthStartStr,
    priorEndDate: priorMonthEndStr,
    label: "Monthly",
    comparisonLabel: "vs last month",
  };
}

/**
 * Safe percentage comparison helper.
 * If prior is 0 or null, returns "—" or "New", never Infinity% or NaN%.
 */
export function computeSafeComparison(
  current: number,
  prior: number | null | undefined
): {
  diff: number;
  pct: number | null;
  label: string;
  isUp: boolean;
  isDown: boolean;
  isNeutral: boolean;
} {
  if (prior === null || prior === undefined) {
    return { diff: current, pct: null, label: "—", isUp: false, isDown: false, isNeutral: true };
  }
  if (prior === 0) {
    if (current === 0) {
      return { diff: 0, pct: 0, label: "0%", isUp: false, isDown: false, isNeutral: true };
    }
    return { diff: current, pct: null, label: "New", isUp: true, isDown: false, isNeutral: false };
  }

  const diff = current - prior;
  const pct = Math.round((diff / prior) * 100);
  return {
    diff,
    pct,
    label: `${diff >= 0 ? "+" : ""}${pct}%`,
    isUp: diff > 0,
    isDown: diff < 0,
    isNeutral: diff === 0,
  };
}

/**
 * Sanitizes CSV cell with formula-injection protection (RFC 4180 + security guard).
 * Prepends a single quote if string begins with =, +, -, @, \t, or \r.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Downloads a CSV file in browser with UTF-8 BOM (\uFEFF) for Excel compatibility.
 */
export function downloadCSV(
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): void {
  const csvContent = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(",")),
  ].join("\r\n");

  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename.endsWith(".csv") ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Format currency in Indian Rupees.
 */
export function formatRupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

/**
 * Format date for reports display (e.g. 19 Nov 2026).
 */
export function formatDisplayDate(dateStr: string): string {
  try {
    const [y, m, d] = dateStr.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return dateStr;
  }
}

export type UnifiedReportPeriod =
  | "today"
  | "last_7_days"
  | "this_month"
  | "last_month"
  | "this_quarter"
  | "this_year"
  | "custom";

export interface UnifiedPeriodRange extends PeriodDateRange {
  period: UnifiedReportPeriod;
  dayCount: number;
}

export interface CustomRangeValidation {
  valid: boolean;
  error?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EARLIEST_REPORT_DATE = "2020-01-01";

export function parseIsoDateUTC(dateStr: string): number {
  return Date.parse(`${dateStr}T00:00:00Z`);
}

export function addDaysToIsoDate(dateStr: string, deltaDays: number): string {
  const ms = parseIsoDateUTC(dateStr) + deltaDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function countInclusiveDays(startDate: string, endDate: string): number {
  return Math.max(
    1,
    Math.round((parseIsoDateUTC(endDate) - parseIsoDateUTC(startDate)) / 86_400_000) + 1
  );
}

export function isoTimestampToISTDate(isoTimestamp: string): string {
  if (!isoTimestamp) return "";
  if (ISO_DATE_RE.test(isoTimestamp)) return isoTimestamp;
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return isoTimestamp.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
}

export function validateCustomDateRange(
  startDate: string,
  endDate: string,
  maxDateStr: string
): CustomRangeValidation {
  if (!ISO_DATE_RE.test(startDate) || !ISO_DATE_RE.test(endDate)) {
    return { valid: false, error: "Select both start and end dates." };
  }
  const startMs = parseIsoDateUTC(startDate);
  const endMs = parseIsoDateUTC(endDate);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { valid: false, error: "Invalid date format." };
  }
  if (startDate > endDate) {
    return { valid: false, error: "Start date must be on or before end date." };
  }
  if (startDate < EARLIEST_REPORT_DATE) {
    return { valid: false, error: "Start date cannot be earlier than Jan 2020." };
  }
  if (endDate > maxDateStr) {
    return { valid: false, error: "End date cannot be in the future." };
  }
  return { valid: true };
}

export function getUnifiedPeriodRange(
  period: UnifiedReportPeriod,
  customStart?: string,
  customEnd?: string,
  todayOverride?: string,
  timeZone = APP_TIMEZONE
): UnifiedPeriodRange {
  const todayStr = todayOverride || getLocalTodayDateString(timeZone);
  const [y, m] = todayStr.split("-").map(Number);

  let startDate = todayStr;
  let endDate = todayStr;
  let label = "This Month";

  if (period === "today") {
    startDate = todayStr;
    endDate = todayStr;
    label = "Today";
  } else if (period === "last_7_days") {
    startDate = addDaysToIsoDate(todayStr, -6);
    endDate = todayStr;
    label = "Last 7 Days";
  } else if (period === "this_month") {
    startDate = `${y}-${String(m).padStart(2, "0")}-01`;
    endDate = todayStr;
    label = "This Month";
  } else if (period === "last_month") {
    const prevM = m === 1 ? 12 : m - 1;
    const prevY = m === 1 ? y - 1 : y;
    const lastDayPrevMonth = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
    startDate = `${prevY}-${String(prevM).padStart(2, "0")}-01`;
    endDate = `${prevY}-${String(prevM).padStart(2, "0")}-${String(lastDayPrevMonth).padStart(2, "0")}`;
    label = "Last Month";
  } else if (period === "this_quarter") {
    const quarterStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
    startDate = `${y}-${String(quarterStartMonth).padStart(2, "0")}-01`;
    endDate = todayStr;
    label = "This Quarter";
  } else if (period === "this_year") {
    startDate = `${y}-01-01`;
    endDate = todayStr;
    label = "This Year";
  } else if (period === "custom") {
    const check = validateCustomDateRange(
      customStart || "",
      customEnd || "",
      todayStr
    );
    if (check.valid && customStart && customEnd) {
      startDate = customStart;
      endDate = customEnd;
    } else {
      startDate = `${y}-${String(m).padStart(2, "0")}-01`;
      endDate = todayStr;
    }
    label = "Custom Range";
  }

  const dayCount = countInclusiveDays(startDate, endDate);
  const priorEndDate = addDaysToIsoDate(startDate, -1);
  const priorStartDate = addDaysToIsoDate(startDate, -dayCount);

  return {
    period,
    startDate,
    endDate,
    dayCount,
    priorStartDate,
    priorEndDate,
    label,
    comparisonLabel:
      period === "today"
        ? "vs yesterday"
        : `vs prior ${dayCount} ${dayCount === 1 ? "day" : "days"}`,
  };
}

export interface ReportDateBucket {
  key: string;
  start: string;
  end: string;
  label: string;
}

export function enumerateReportBuckets(
  startDate: string,
  endDate: string,
  preferDaily = false
): ReportDateBucket[] {
  const totalDays = countInclusiveDays(startDate, endDate);
  const spans: Array<[string, string]> = [];

  if (totalDays <= 1) {
    spans.push([startDate, endDate]);
  } else if (totalDays <= 10 || (preferDaily && totalDays <= 31)) {
    for (let d = startDate; d <= endDate; d = addDaysToIsoDate(d, 1)) {
      spans.push([d, d]);
    }
  } else if (totalDays <= 62) {
    for (let d = startDate; d <= endDate; ) {
      const candidateEnd = addDaysToIsoDate(d, 6);
      const boundedEnd = candidateEnd > endDate ? endDate : candidateEnd;
      spans.push([d, boundedEnd]);
      d = addDaysToIsoDate(boundedEnd, 1);
    }
  } else {
    for (let d = startDate; d <= endDate; ) {
      const dt = new Date(parseIsoDateUTC(d));
      const monthEnd = new Date(
        Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)
      )
        .toISOString()
        .slice(0, 10);
      const boundedEnd = monthEnd > endDate ? endDate : monthEnd;
      spans.push([d, boundedEnd]);
      d = addDaysToIsoDate(boundedEnd, 1);
    }
  }

  return spans.map(([start, end]) => {
    let label: string;
    if (totalDays <= 10) {
      label = new Date(parseIsoDateUTC(start)).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      });
    } else if (preferDaily && totalDays <= 31) {
      label = String(Number(start.slice(8, 10)));
    } else if (totalDays <= 62) {
      label =
        start.slice(5, 7) === end.slice(5, 7)
          ? `${Number(start.slice(8, 10))}–${Number(end.slice(8, 10))}`
          : new Date(parseIsoDateUTC(start)).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              timeZone: "UTC",
            });
    } else {
      label = new Date(parseIsoDateUTC(start)).toLocaleDateString("en-IN", {
        month: "short",
        ...(totalDays > 365 ? { year: "2-digit" } : {}),
        timeZone: "UTC",
      });
    }

    return {
      key: `${start}_${end}`,
      start,
      end,
      label,
    };
  });
}
