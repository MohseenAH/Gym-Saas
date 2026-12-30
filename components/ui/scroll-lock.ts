"use client";

import { useEffect } from "react";

let lockCount = 0;
let savedOriginalOverflow: string | null = null;

/**
 * Reference-counted body scroll lock for nested overlays (`ResponsiveDialog` +
 * mobile `SelectField` / `DatePicker` sheets).
 *
 * - Captures exact original `document.body.style.overflow` on the first lock (0 -> 1).
 * - Returns an idempotent release function that decrements at most once.
 * - Restores the captured original overflow value ONLY when count reaches 0.
 *   Safe under both normal (inner-then-outer) and reverse-order (outer-then-inner) closes.
 */
export function acquireBodyScrollLock(): () => void {
  if (typeof document === "undefined" || !document.body) {
    return () => {};
  }

  if (lockCount === 0) {
    savedOriginalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  lockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (lockCount <= 0) return;

    lockCount -= 1;
    if (lockCount === 0 && typeof document !== "undefined" && document.body) {
      document.body.style.overflow = savedOriginalOverflow ?? "";
      savedOriginalOverflow = null;
    }
  };
}

/**
 * Test/diagnostic helper returning current active lock count.
 */
export function getActiveBodyScrollLockCount(): number {
  return lockCount;
}

/**
 * React hook wrapper around `acquireBodyScrollLock`.
 */
export function useBodyScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    return acquireBodyScrollLock();
  }, [active]);
}
