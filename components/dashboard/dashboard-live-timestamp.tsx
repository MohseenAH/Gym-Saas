"use client";

import { useMemo, useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export function DashboardHeaderDate({
  dateStr,
  fallback = "Today",
}: {
  dateStr: string;
  fallback?: string;
}) {
  const isMounted = useIsHydrated();
  const formatted = useMemo(() => {
    if (!isMounted) return "";
    try {
      const d = new Date(dateStr + "T00:00:00+05:30");
      return d.toLocaleDateString("en-IN", {
        weekday: "long",
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      });
    } catch {
      return fallback;
    }
  }, [isMounted, dateStr, fallback]);

  return (
    <span className="font-medium text-foreground" suppressHydrationWarning>
      {isMounted && formatted ? formatted : fallback}
    </span>
  );
}

export function CheckInTimeBadge({
  isoTime,
  fallback = "--:--",
}: {
  isoTime: string;
  fallback?: string;
}) {
  const isMounted = useIsHydrated();
  const formatted = useMemo(() => {
    if (!isMounted) return "";
    try {
      return new Date(isoTime).toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      });
    } catch {
      return fallback;
    }
  }, [isMounted, isoTime, fallback]);

  return (
    <span
      className="text-[11px] sm:text-xs font-semibold text-muted-foreground tabular-nums"
      suppressHydrationWarning
    >
      {isMounted && formatted ? formatted : fallback}
    </span>
  );
}
