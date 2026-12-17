import { getTodayIST } from "@/lib/utils";

export const COUNTRY_CODE_OPTIONS = [
  { code: "+91", label: "+91 (IN)" },
  { code: "+1", label: "+1 (US)" },
  { code: "+44", label: "+44 (UK)" },
  { code: "+971", label: "+971 (AE)" },
  { code: "+65", label: "+65 (SG)" },
  { code: "+61", label: "+61 (AU)" },
] as const;

export type MemberAccountStatus = "active" | "inactive" | "suspended";

/**
 * Splits a stored phone string (e.g. "+91 9167619164", "+919167619164", "9167619164")
 * into country dialing prefix and local subscriber number for dual-part phone inputs.
 */
export function splitPhoneNumber(rawPhone: string | null | undefined): {
  countryCode: string;
  localNumber: string;
} {
  const trimmed = (rawPhone ?? "").trim();
  if (!trimmed) {
    return { countryCode: "+91", localNumber: "" };
  }

  for (const opt of COUNTRY_CODE_OPTIONS) {
    if (trimmed.startsWith(opt.code)) {
      const rest = trimmed.slice(opt.code.length).trim();
      return { countryCode: opt.code, localNumber: rest };
    }
  }

  if (trimmed.startsWith("+")) {
    const match = trimmed.match(/^(\+\d{1,4})\s*(.*)$/);
    if (match) {
      return { countryCode: match[1], localNumber: match[2].trim() };
    }
  }

  return { countryCode: "+91", localNumber: trimmed };
}

/**
 * Recombines country code and local number without duplicating prefixes when pasted whole.
 */
export function formatCombinedPhone(countryCode: string, localNumber: string): string {
  const cleanedLocal = localNumber.trim();
  if (!cleanedLocal) return "";
  if (cleanedLocal.startsWith("+")) return cleanedLocal;
  return `${countryCode} ${cleanedLocal}`.trim();
}

/**
 * Extracts digits-only form suitable for tel:/wa.me links.
 * Defaults bare 10-digit Indian numbers to prefix 91 when appropriate for WhatsApp links.
 */
export function getPhoneDigitsForWhatsApp(rawPhone: string | null | undefined): string {
  const digits = (rawPhone ?? "").replace(/\D/g, "");
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

/**
 * Computes inclusive membership end date string (YYYY-MM-DD) matching backend calculation:
 * start_date + (durationDays - 1) days.
 */
export function computeMembershipEndDate(
  startDateStr: string,
  durationDays: number
): string {
  if (!startDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) {
    return "";
  }
  const safeDuration = Math.max(1, Number(durationDays) || 1);
  const [y, m, d] = startDateStr.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + safeDuration - 1));
  return utc.toISOString().split("T")[0];
}

/**
 * Formats YYYY-MM-DD or ISO date string as "02 Dec 2026" in IST.
 */
export function formatDisplayDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const parsed =
    /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? new Date(`${dateStr}T00:00:00+05:30`)
      : new Date(dateStr);
  if (isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

/**
 * Computes whole days between today (IST) and a target YYYY-MM-DD end date.
 * Positive = days remaining (inclusive of today when > 0), 0 = expires today, negative = days overdue.
 */
export function getDaysDeltaFromTodayIST(endDateStr: string | null | undefined): number | null {
  if (!endDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(endDateStr)) return null;
  const todayStr = getTodayIST();
  const [ty, tm, td] = todayStr.split("-").map(Number);
  const [ey, em, ed] = endDateStr.split("-").map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((endUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

/**
 * Returns consistent compact display identifier for member headers & summary chips.
 */
export function formatMemberCode(memberId: string): string {
  if (!memberId) return "#—";
  return `#${memberId.slice(0, 8).toUpperCase()}`;
}

export function getInitials(fullName: string | null | undefined): string {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getMemberAccountStatusMeta(status: string | null | undefined): {
  label: string;
  badgeClass: string;
  dotClass: string;
} {
  switch (status) {
    case "active":
      return {
        label: "Active",
        badgeClass:
          "bg-emerald-500/15 text-emerald-700 [.dark_&]:text-emerald-300 border-emerald-500/30",
        dotClass: "bg-emerald-500",
      };
    case "suspended":
      return {
        label: "Suspended",
        badgeClass:
          "bg-rose-500/15 text-rose-700 [.dark_&]:text-rose-300 border-rose-500/30",
        dotClass: "bg-rose-500",
      };
    case "inactive":
    default:
      return {
        label: "Inactive",
        badgeClass:
          "bg-amber-500/15 text-amber-700 [.dark_&]:text-amber-300 border-amber-500/30",
        dotClass: "bg-amber-500",
      };
  }
}

export type MemberGender = "male" | "female" | "other";

export const MEMBER_GENDER_OPTIONS: readonly {
  value: MemberGender;
  label: string;
}[] = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
];

export function formatGenderLabel(gender: string | null | undefined): string {
  switch (gender) {
    case "male":
      return "Male";
    case "female":
      return "Female";
    case "other":
      return "Other";
    default:
      return "Not provided";
  }
}

export function isValidCalendarISODate(dateStr: string | null | undefined): boolean {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const utc = new Date(Date.UTC(y, m - 1, d));
  return (
    utc.getUTCFullYear() === y &&
    utc.getUTCMonth() === m - 1 &&
    utc.getUTCDate() === d
  );
}

/**
 * Calculates whole years from an ISO YYYY-MM-DD date of birth against IST today
 * (or optional referenceDateIST). Never persists age separately.
 */
export function calculateAgeFromDOB(
  dobStr: string | null | undefined,
  referenceDateIST?: string
): number | null {
  if (!isValidCalendarISODate(dobStr)) return null;
  const refStr =
    referenceDateIST && isValidCalendarISODate(referenceDateIST)
      ? referenceDateIST
      : getTodayIST();

  const [by, bm, bd] = (dobStr as string).split("-").map(Number);
  const [ry, rm, rd] = refStr.split("-").map(Number);

  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) {
    age -= 1;
  }

  if (age < 0 || age > 120) return null;
  return age;
}

const MISSING_EXTENDED_MEMBER_COLUMNS = [
  "gender",
  "date_of_birth",
  "address",
  "emergency_contact_name",
  "emergency_contact_phone",
] as const;

export function isMissingMemberExtendedColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = String(error.message || "").toLowerCase();
  const code = String(error.code || "").toUpperCase();
  const looksLikeMissingCol =
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache");
  if (!looksLikeMissingCol) return false;
  return MISSING_EXTENDED_MEMBER_COLUMNS.some((col) => msg.includes(col));
}
