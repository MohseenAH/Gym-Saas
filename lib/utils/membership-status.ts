import { getTodayIST } from "@/lib/utils";

export interface MembershipLifecycleStatus {
  status: "active" | "expired" | "upcoming" | "frozen" | "cancelled";
  daysRemaining: number;
  isExpiringSoon: boolean;
  isUpcoming: boolean;
}

function parseCalendarUTC(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/**
 * Computes membership lifecycle status, days remaining, and expiry flags
 * relative to a given reference date in IST (defaults to current IST date).
 */
export async function computeMembershipStatus(
  startDateStr: string,
  endDateStr: string,
  rawStatus: "active" | "expired" | "frozen" | "cancelled" | "renewed" | "completed",
  referenceDate: Date = new Date()
): Promise<MembershipLifecycleStatus> {
  const refStr = getTodayIST() && referenceDate
    ? new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(referenceDate)
    : getTodayIST();

  const refMs = parseCalendarUTC(refStr);
  const startMs = parseCalendarUTC(startDateStr);
  const endMs = parseCalendarUTC(endDateStr);
  const daysRemaining = Math.round((endMs - refMs) / 86400000);

  const isUpcoming = startDateStr > refStr || startMs > refMs;
  const isPast = endDateStr < refStr || endMs < refMs;

  if (rawStatus === "frozen" || rawStatus === "cancelled") {
    return {
      status: rawStatus,
      daysRemaining,
      isExpiringSoon: false,
      isUpcoming,
    };
  }

  if (rawStatus === "renewed" || rawStatus === "completed" || rawStatus === "expired" || isPast) {
    return {
      status: "expired",
      daysRemaining,
      isExpiringSoon: false,
      isUpcoming: false,
    };
  }

  if (isUpcoming) {
    return {
      status: "upcoming",
      daysRemaining,
      isExpiringSoon: false,
      isUpcoming: true,
    };
  }

  // Active status
  const isExpiringSoon = daysRemaining >= 0 && daysRemaining <= 7;
  return {
    status: "active",
    daysRemaining,
    isExpiringSoon,
    isUpcoming: false,
  };
}
