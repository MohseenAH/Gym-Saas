import { z } from "zod";
import { getISTDateString, getTodayIST } from "@/lib/utils";

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(value: string): boolean {
  if (!DATE_ONLY_REGEX.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export const createNoticeSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID").optional().nullable(),
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters")
    .max(120, "Title cannot exceed 120 characters"),
  content: z
    .string()
    .trim()
    .min(5, "Content must be at least 5 characters")
    .max(2000, "Content cannot exceed 2,000 characters"),
  priority: z.enum(["normal", "important", "urgent"]).default("normal"),
  expiresAt: z.string().trim().optional().nullable(),
});

export const updateNoticeSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  noticeId: z.string().uuid("Invalid notice ID"),
  branchId: z.string().uuid("Invalid branch ID").optional().nullable(),
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters")
    .max(120, "Title cannot exceed 120 characters"),
  content: z
    .string()
    .trim()
    .min(5, "Content must be at least 5 characters")
    .max(2000, "Content cannot exceed 2,000 characters"),
  priority: z.enum(["normal", "important", "urgent"]).default("normal"),
  expiresAt: z.string().trim().optional().nullable(),
});

export const toggleNoticeSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  noticeId: z.string().uuid("Invalid notice ID"),
  isActive: z.boolean(),
});

export const deleteNoticeSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  noticeId: z.string().uuid("Invalid notice ID"),
});

export type CreateNoticeInput = z.infer<typeof createNoticeSchema>;
export type UpdateNoticeInput = z.infer<typeof updateNoticeSchema>;
export type ToggleNoticeInput = z.infer<typeof toggleNoticeSchema>;
export type DeleteNoticeInput = z.infer<typeof deleteNoticeSchema>;

/**
 * Checks whether the current actor may create/edit/archive/delete a notice
 * targeting `noticeBranchId` (`null` = gym-wide).
 * Owners & partners have gym-wide scope; branch-restricted roles cannot create
 * or mutate gym-wide notices or notices belonging to unassigned branches.
 */
export function hasNoticeBranchScope(
  context: { role: string; branchIds?: string[] },
  noticeBranchId: string | null | undefined
): boolean {
  if (context.role === "owner" || context.role === "partner") {
    return true;
  }
  const allowedBranchIds = Array.isArray(context.branchIds)
    ? context.branchIds
    : [];
  if (allowedBranchIds.length === 0) {
    return false;
  }
  if (!noticeBranchId) {
    return false;
  }
  return allowedBranchIds.includes(noticeBranchId);
}

/**
 * Converts a date-only (`YYYY-MM-DD`) or ISO timestamp notice expiry into a UTC
 * ISO timestamp corresponding to the end of the IST calendar day (`23:59:59+05:30`),
 * rejecting invalid dates or dates earlier than today in IST.
 */
export function resolveNoticeExpiryIso(
  rawExpiresAt?: string | null,
  todayIST: string = getTodayIST(),
  nowMs: number = Date.now()
): { ok: true; iso: string | null } | { ok: false; error: string } {
  const trimmed = rawExpiresAt?.trim();
  if (!trimmed) {
    return { ok: true, iso: null };
  }

  if (DATE_ONLY_REGEX.test(trimmed)) {
    if (!isValidCalendarDate(trimmed)) {
      return { ok: false, error: "Invalid expiry date" };
    }
    if (trimmed < todayIST) {
      return { ok: false, error: "Expiry date cannot be in the past" };
    }
    const endOfDayIST = new Date(`${trimmed}T23:59:59+05:30`);
    if (Number.isNaN(endOfDayIST.getTime())) {
      return { ok: false, error: "Invalid expiry date" };
    }
    return { ok: true, iso: endOfDayIST.toISOString() };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return { ok: false, error: "Invalid expiry timestamp" };
  }
  if (parsed.getTime() < nowMs - 60_000) {
    return { ok: false, error: "Expiry timestamp cannot be in the past" };
  }
  return { ok: true, iso: parsed.toISOString() };
}

export function isNoticeExpired(
  expiresAt?: string | null,
  nowMs: number = Date.now()
): boolean {
  if (!expiresAt) return false;
  const expiryMs = new Date(expiresAt).getTime();
  return !Number.isNaN(expiryMs) && expiryMs <= nowMs;
}

export function toNoticeDateInputValue(expiresAt?: string | null): string {
  if (!expiresAt) return "";
  if (DATE_ONLY_REGEX.test(expiresAt)) return expiresAt;
  return getISTDateString(expiresAt);
}
