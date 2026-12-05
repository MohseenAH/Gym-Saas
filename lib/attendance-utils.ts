import { formatDisplayDate } from "@/lib/member-form-utils";

export type VisitPeriod = "Morning" | "Afternoon" | "Evening";

export interface UsualVisitPeriodSummary {
  status: "dominant" | "tied" | "insufficient" | "empty";
  period?: VisitPeriod;
  dominantCount?: number;
  totalCount: number;
  timeWindow?: string;
}

const VISIT_PERIOD_WINDOWS: Record<VisitPeriod, string> = {
  Morning: "Before 12:00 PM",
  Afternoon: "12:00 PM – 4:59 PM",
  Evening: "5:00 PM onwards",
};

/**
 * Extracts the 24-hour (0-23) IST hour from an ISO timestamp.
 * Returns null if the timestamp is invalid or empty.
 */
export function getHourIST(isoTimestamp: string | null | undefined): number | null {
  if (!isoTimestamp) return null;
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return null;

  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hour12: false,
  }).format(parsed);

  const hourNum = Number.parseInt(formatted, 10);
  if (Number.isNaN(hourNum)) return null;
  return hourNum === 24 ? 0 : hourNum;
}

/**
 * Classifies a check-in timestamp into Morning (< 12 IST), Afternoon (12-16 IST),
 * or Evening (>= 17 IST).
 */
export function getVisitPeriodIST(
  isoTimestamp: string | null | undefined
): VisitPeriod | null {
  const hour = getHourIST(isoTimestamp);
  if (hour === null) return null;
  if (hour < 12) return "Morning";
  if (hour < 17) return "Afternoon";
  return "Evening";
}

/**
 * Formats an ISO check-in timestamp into compact IST clock time (e.g., "06:32 AM").
 */
export function formatAttendanceTimeIST(
  isoTimestamp: string | null | undefined
): string {
  if (!isoTimestamp) return "—";
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return "—";

  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(parsed);

  return formatted.replace(/\b(am|pm)\b/gi, (match) => match.toUpperCase());
}

/**
 * Computes the YYYY-MM-DD calendar date immediately preceding `dateStr`.
 */
export function getPreviousISTDateString(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d - 1));
  return utc.toISOString().split("T")[0];
}

/**
 * Shifts a YYYY-MM-DD date string by `deltaDays` (negative for past days).
 */
export function shiftISTDateString(dateStr: string, deltaDays: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return utc.toISOString().split("T")[0];
}

/**
 * Formats a YYYY-MM-DD header date with full weekday in IST (e.g. "Thursday, 03 December 2026").
 */
export function formatFullDateWithWeekdayIST(
  dateStr: string | null | undefined
): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "—";
  const parsed = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(parsed);
}

/**
 * Formats a YYYY-MM-DD date with short weekday in IST (e.g. "Thu, 03 Dec 2026").
 */
export function formatShortWeekdayDateIST(
  dateStr: string | null | undefined
): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "—";
  const parsed = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

/**
 * Formats a relative visit date badge for history rows:
 * "Today, 03 Dec", "Yesterday, 02 Dec", or "01 Dec 2026".
 */
export function formatRelativeVisitDateIST(
  dateStr: string | null | undefined,
  todayStr: string
): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "—";
  const parsed = new Date(`${dateStr}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return "—";

  const dayMonth = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  }).format(parsed);

  if (dateStr === todayStr) return `Today, ${dayMonth}`;
  if (dateStr === getPreviousISTDateString(todayStr)) return `Yesterday, ${dayMonth}`;
  return formatDisplayDate(dateStr);
}

/**
 * Formats attendance check-in method accurately without mislabeling Member Portal as QR.
 */
export function formatCheckInMethod(method: string | null | undefined): string {
  switch (method) {
    case "staff_manual":
      return "Manual";
    case "member_portal":
      return "Member Portal";
    case "kiosk_qr":
      return "QR";
    case "biometric":
      return "Biometric";
    default: {
      const cleaned = (method ?? "").trim();
      if (!cleaned) return "Manual";
      return cleaned
        .split("_")
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
    }
  }
}

/**
 * Computes the member's usual visit period honestly from recorded timestamps.
 * Returns neutral states when records are empty, < 2 visits, or tied across periods.
 */
export function computeUsualVisitPeriod(
  timestamps: readonly (string | null | undefined)[]
): UsualVisitPeriodSummary {
  const counts: Record<VisitPeriod, number> = {
    Morning: 0,
    Afternoon: 0,
    Evening: 0,
  };

  let totalCount = 0;
  for (const ts of timestamps) {
    const period = getVisitPeriodIST(ts);
    if (period) {
      counts[period] += 1;
      totalCount += 1;
    }
  }

  if (totalCount === 0) {
    return { status: "empty", totalCount: 0 };
  }

  if (totalCount < 2) {
    return { status: "insufficient", totalCount };
  }

  const entries = (Object.entries(counts) as [VisitPeriod, number][]).sort(
    (a, b) => b[1] - a[1]
  );
  const [topPeriod, topCount] = entries[0];
  const secondCount = entries[1][1];

  if (topCount === secondCount) {
    return { status: "tied", totalCount };
  }

  return {
    status: "dominant",
    period: topPeriod,
    dominantCount: topCount,
    totalCount,
    timeWindow: VISIT_PERIOD_WINDOWS[topPeriod],
  };
}

/**
 * Computes recent workout counts (this calendar week Mon-Sun IST, last 7 days, last 30 days)
 * from YYYY-MM-DD check-in dates.
 */
export function computeRecentWorkoutCounts(
  checkInDates: readonly string[],
  todayStr: string
): { thisWeek: number; last7Days: number; last30Days: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayStr)) {
    return { thisWeek: 0, last7Days: 0, last30Days: 0 };
  }

  const [ty, tm, td] = todayStr.split("-").map(Number);
  const todayUtc = new Date(Date.UTC(ty, tm - 1, td));
  const dayOfWeekMonStart = (todayUtc.getUTCDay() + 6) % 7; // Mon=0..Sun=6

  const weekStartStr = shiftISTDateString(todayStr, -dayOfWeekMonStart);
  const last7StartStr = shiftISTDateString(todayStr, -6);
  const last30StartStr = shiftISTDateString(todayStr, -29);

  let thisWeek = 0;
  let last7Days = 0;
  let last30Days = 0;

  for (const dateStr of checkInDates) {
    if (!dateStr || dateStr > todayStr) continue;
    if (dateStr >= weekStartStr) thisWeek += 1;
    if (dateStr >= last7StartStr) last7Days += 1;
    if (dateStr >= last30StartStr) last30Days += 1;
  }

  return { thisWeek, last7Days, last30Days };
}
