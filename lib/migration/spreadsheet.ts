import { Unzip, UnzipInflate, UnzipPassThrough, zipSync, strToU8 } from "fflate";
import { readSheet } from "read-excel-file/universal-single-thread";
import { normalizeIndianPhone } from "@/lib/utils";

export const OFFICIAL_TEMPLATE_HEADERS = [
  "Member Name",
  "Phone Number",
  "WhatsApp Number",
  "Membership Plan",
  "Start Date",
  "Paid",
  "Pending Dues",
] as const;

export type OfficialTemplateHeader = (typeof OFFICIAL_TEMPLATE_HEADERS)[number];

export const OFFICIAL_TEMPLATE_EXAMPLE_ROWS: ReadonlyArray<readonly string[]> = [
  ["Rahul Sharma", "9876543210", "", "1 Month Plan", "01-12-2026", "1500", "0"],
  ["Priya Patel", "9876543211", "9876543299", "3 Months Plan", "01-11-2026", "2500", "1500"],
  ["Amit Verma", "9876543212", "", "", "", "", ""],
] as const;

export const CANONICAL_MIGRATION_HEADERS = [
  "Full Name",
  "Phone",
  "Email",
  "Joining Date",
  "Membership Plan",
  "Start Date",
  "Expiry Date",
  "Amount to Pay",
  "Previously Paid",
  "Pending Dues",
  "Payment Status",
  "Notes",
] as const;

export const DIAGNOSTIC_MIGRATION_HEADERS = [
  "Import Status",
  "Reason",
  "Suggested Fix",
  "Reference ID",
] as const;

export const NOT_IMPORTED_WORKBOOK_HEADERS = [
  ...CANONICAL_MIGRATION_HEADERS,
  ...DIAGNOSTIC_MIGRATION_HEADERS,
] as const;

export const NOT_IMPORTED_WORKBOOK_FILENAME_BASE = "GymApra_Not_Imported_Members";

const IGNORED_DIAGNOSTIC_HEADERS = new Set([
  "import status",
  "reason",
  "suggested fix",
]);

// Silently accept both legacy `Row Ref` and new `Reference ID` strictly as idempotency rowId
const ROW_REF_HEADERS = new Set(["row ref", "reference id"]);

const WHATSAPP_HEADER_ALIASES = new Set([
  "whatsapp",
  "whatsapp number",
  "whatsapp no",
  "wa",
  "wa number",
]);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CanonicalMigrationHeader = (typeof CANONICAL_MIGRATION_HEADERS)[number];

export type MigrationFieldKey =
  | "full_name"
  | "phone"
  | "email"
  | "joining_date"
  | "plan_name"
  | "start_date"
  | "expiry_date"
  | "agreed_fee"
  | "opening_paid_amount"
  | "opening_due_amount"
  | "payment_status"
  | "notes";

export const HEADER_KEY_BY_FIELD: Record<MigrationFieldKey, CanonicalMigrationHeader> = {
  full_name: "Full Name",
  phone: "Phone",
  email: "Email",
  joining_date: "Joining Date",
  plan_name: "Membership Plan",
  start_date: "Start Date",
  expiry_date: "Expiry Date",
  agreed_fee: "Amount to Pay",
  opening_paid_amount: "Previously Paid",
  opening_due_amount: "Pending Dues",
  payment_status: "Payment Status",
  notes: "Notes",
};

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_DECOMPRESSED_WORKSHEET_BYTES = 8 * 1024 * 1024; // 8 MB zip safety limit
export const MAX_ZIP_ARCHIVE_ENTRIES = 64;
export const MAX_IMPORT_JSON_BYTES = 950_000; // Safe margin below quick_import_members_v1 1,000,000 byte limit

export const EXAMPLE_MIGRATION_ROWS: Array<Record<MigrationFieldKey, string>> = [
  {
    full_name: "Rahul Sharma",
    phone: "9876543210",
    email: "rahul@example.com",
    joining_date: "01-12-2026",
    plan_name: "1 Month Plan",
    start_date: "01-12-2026",
    expiry_date: "",
    agreed_fee: "1000",
    opening_paid_amount: "",
    opening_due_amount: "",
    payment_status: "Paid",
    notes: "Auto-expiry demo (morning batch)",
  },
  {
    full_name: "Priya Patel",
    phone: "+91 98765 43211",
    email: "priya@example.com",
    joining_date: "01-11-2026",
    plan_name: "3 Months Plan",
    start_date: "01-11-2026",
    expiry_date: "30-01-2027",
    agreed_fee: "2500",
    opening_paid_amount: "1500",
    opening_due_amount: "1000",
    payment_status: "Partial",
    notes: "Balance due 1000",
  },
  {
    full_name: "Amit Verma",
    phone: "09876543212",
    email: "amit@example.com",
    joining_date: "15-10-2026",
    plan_name: "6 Months Plan",
    start_date: "15-10-2026",
    expiry_date: "13-04-2027",
    agreed_fee: "4500",
    opening_paid_amount: "4500",
    opening_due_amount: "0",
    payment_status: "Paid",
    notes: "Full 6-month payment",
  },
  {
    full_name: "Sneha Kulkarni",
    phone: "9876543213",
    email: "",
    joining_date: "20-12-2026",
    plan_name: "1 Year Plan",
    start_date: "20-12-2026",
    expiry_date: "20-12-2027",
    agreed_fee: "8000",
    opening_paid_amount: "0",
    opening_due_amount: "8000",
    payment_status: "Unpaid",
    notes: "Pending annual renewal",
  },
];

const HEADER_ALIAS_MAP: Record<string, MigrationFieldKey> = {
  "full name": "full_name",
  fullname: "full_name",
  full_name: "full_name",
  name: "full_name",
  "member name": "full_name",
  member: "full_name",
  student: "full_name",
  client: "full_name",
  "customer name": "full_name",
  phone: "phone",
  mobile: "phone",
  mob: "phone",
  "mob no": "phone",
  "mobile no": "phone",
  ph: "phone",
  "ph no": "phone",
  contact: "phone",
  "contact no": "phone",
  "phone number": "phone",
  "mobile number": "phone",
  email: "email",
  "email address": "email",
  "joining date": "joining_date",
  "join date": "joining_date",
  "joined date": "joining_date",
  "date of joining": "joining_date",
  "joined on": "joining_date",
  doj: "joining_date",
  join: "joining_date",
  "admission date": "joining_date",
  "reg date": "joining_date",
  "membership plan": "plan_name",
  plan: "plan_name",
  "plan name": "plan_name",
  package: "plan_name",
  duration: "plan_name",
  "plan type": "plan_name",
  membership: "plan_name",
  pack: "plan_name",
  validity: "plan_name",
  subscription: "plan_name",
  "start date": "start_date",
  "membership start date": "start_date",
  "plan start date": "start_date",
  "valid from": "start_date",
  from: "start_date",
  "from date": "start_date",
  start: "start_date",
  "renewal date": "start_date",
  "expiry date": "expiry_date",
  "end date": "expiry_date",
  "membership end date": "expiry_date",
  expiry: "expiry_date",
  "valid until": "expiry_date",
  "valid till": "expiry_date",
  "valid upto": "expiry_date",
  "exp date": "expiry_date",
  to: "expiry_date",
  "to date": "expiry_date",
  end: "expiry_date",
  "due date": "expiry_date",
  "amount to pay": "agreed_fee",
  "agreed fee": "agreed_fee",
  fee: "agreed_fee",
  fees: "agreed_fee",
  total: "agreed_fee",
  "total fee": "agreed_fee",
  "total amount": "agreed_fee",
  "package price": "agreed_fee",
  amount: "agreed_fee",
  bill: "agreed_fee",
  "payable amount": "agreed_fee",
  "net payable": "agreed_fee",
  "plan fee": "agreed_fee",
  "previously paid": "opening_paid_amount",
  "paid amount": "opening_paid_amount",
  "paid amt": "opening_paid_amount",
  "amount paid": "opening_paid_amount",
  "opening paid": "opening_paid_amount",
  paid: "opening_paid_amount",
  received: "opening_paid_amount",
  deposit: "opening_paid_amount",
  advance: "opening_paid_amount",
  collected: "opening_paid_amount",
  "pending dues": "opening_due_amount",
  "balance due": "opening_due_amount",
  "opening due": "opening_due_amount",
  "due amount": "opening_due_amount",
  "pending balance": "opening_due_amount",
  "pending amount": "opening_due_amount",
  "balance amt": "opening_due_amount",
  pending: "opening_due_amount",
  due: "opening_due_amount",
  dues: "opening_due_amount",
  remaining: "opening_due_amount",
  unpaid: "opening_due_amount",
  balance: "opening_due_amount",
  "payment status": "payment_status",
  status: "payment_status",
  "fee status": "payment_status",
  "paid status": "payment_status",
  notes: "notes",
  note: "notes",
  remarks: "notes",
};

const MONTH_INDEX_BY_NAME: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export type MigrationRawRecord = Record<MigrationFieldKey, string> & {
  whatsapp_number?: string;
};

export interface ParsedMigrationRowInput {
  rowId: string;
  sourceRowNumber: number;
  raw: MigrationRawRecord;
  dateErrors?: Partial<Record<"joining_date" | "start_date" | "expiry_date", string>>;
  amountErrors?: Partial<
    Record<"agreed_fee" | "opening_paid_amount" | "opening_due_amount", string>
  >;
}

export type ParseSpreadsheetResult =
  | {
      valid: true;
      fileType: "csv" | "xlsx";
      rows: ParsedMigrationRowInput[];
      detectedHeaders: string[];
    }
  | {
      valid: false;
      error: string;
      needsColumnMapping?: boolean;
      detectedHeaders?: string[];
    };

export function normalizeHeaderName(rawHeader: string): string {
  return rawHeader
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");
}

export function resolveMigrationHeaderField(rawHeader: string): MigrationFieldKey | null {
  const normalized = normalizeHeaderName(rawHeader);
  if (!normalized) return null;
  if (normalized in HEADER_ALIAS_MAP) {
    return HEADER_ALIAS_MAP[normalized];
  }
  const underscoreNormalized = normalized.replace(/\s+/g, "_");
  if (underscoreNormalized in HEADER_ALIAS_MAP) {
    return HEADER_ALIAS_MAP[underscoreNormalized];
  }
  return null;
}

/**
 * RFC 4180 CSV parser returning row/column matrix (preserving quoted headers cleanly).
 */
export function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  if (!clean.trim()) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField.trim());
      currentField = "";
    } else if (ch === "\r") {
      // Ignore CR
    } else if (ch === "\n") {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function isValidCalendarYmd(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export interface DateParseOutcome {
  valid: boolean;
  isoDate: string | null;
  error?: string;
}

/**
 * Parses explicit calendar dates cleanly and strictly rejects ambiguous formats
 * such as numeric `03/04/2026` (`DD/MM/YYYY` vs `MM/DD/YYYY`), 2-digit years, or impossible dates.
 */
export function parseStrictMigrationDate(value: unknown): DateParseOutcome {
  if (value === null || value === undefined || value === "") {
    return { valid: true, isoDate: null };
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return { valid: false, isoDate: null, error: "Invalid spreadsheet date cell" };
    }
    const y = value.getUTCFullYear();
    const m = value.getUTCMonth() + 1;
    const d = value.getUTCDate();
    if (!isValidCalendarYmd(y, m, d)) {
      return { valid: false, isoDate: null, error: "Spreadsheet date out of valid range" };
    }
    return { valid: true, isoDate: formatYmd(y, m, d) };
  }

  if (typeof value === "number") {
    return {
      valid: false,
      isoDate: null,
      error: "Ambiguous numeric date cell; format as Excel Date or YYYY-MM-DD",
    };
  }

  const trimmed = String(value).trim();
  if (!trimmed) {
    return { valid: true, isoDate: null };
  }

  // Unambiguous ISO: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (!isValidCalendarYmd(y, m, d)) {
      return { valid: false, isoDate: null, error: `Invalid calendar date '${trimmed}'` };
    }
    return { valid: true, isoDate: formatYmd(y, m, d) };
  }

  // Named month: "15 Dec 2026", "15-Dec-2026", "Dec 15, 2026"
  const dayMonthName = trimmed.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{4})$/);
  if (dayMonthName) {
    const d = Number(dayMonthName[1]);
    const m = MONTH_INDEX_BY_NAME[dayMonthName[2].toLowerCase()];
    const y = Number(dayMonthName[3]);
    if (!m || !isValidCalendarYmd(y, m, d)) {
      return { valid: false, isoDate: null, error: `Invalid calendar date '${trimmed}'` };
    }
    return { valid: true, isoDate: formatYmd(y, m, d) };
  }

  const monthNameDay = trimmed.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (monthNameDay) {
    const m = MONTH_INDEX_BY_NAME[monthNameDay[1].toLowerCase()];
    const d = Number(monthNameDay[2]);
    const y = Number(monthNameDay[3]);
    if (!m || !isValidCalendarYmd(y, m, d)) {
      return { valid: false, isoDate: null, error: `Invalid calendar date '${trimmed}'` };
    }
    return { valid: true, isoDate: formatYmd(y, m, d) };
  }

  // Numeric DMY/MDY with slash or dash -> reject ambiguous formats
  const slashMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const yearStr = slashMatch[3];
    if (yearStr.length !== 4) {
      return {
        valid: false,
        isoDate: null,
        error: `Ambiguous 2-digit year in date '${trimmed}'. Use YYYY-MM-DD.`,
      };
    }
    const y = Number(yearStr);
    // Reject MM/DD vs DD/MM ambiguity when both parts <= 12 and unequal, or when second > 12 (likely US MM/DD)
    if (p2 > 12) {
      return {
        valid: false,
        isoDate: null,
        error: `Ambiguous date '${trimmed}'. Use YYYY-MM-DD (e.g. ${y}-${String(p1).padStart(2, "0")}-${String(p2).padStart(2, "0")}).`,
      };
    }
    if (p1 <= 12 && p1 !== p2) {
      return {
        valid: false,
        isoDate: null,
        error: `Ambiguous date '${trimmed}' (DD/MM vs MM/DD). Use YYYY-MM-DD.`,
      };
    }
    // Either p1 === p2 (e.g. 05/05/2026) or unambiguous Indian DD/MM/YYYY (p1 > 12, p2 <= 12)
    if (!isValidCalendarYmd(y, p2, p1)) {
      return { valid: false, isoDate: null, error: `Invalid calendar date '${trimmed}'` };
    }
    return { valid: true, isoDate: formatYmd(y, p2, p1) };
  }

  return {
    valid: false,
    isoDate: null,
    error: `Unrecognized date format '${trimmed}'. Use YYYY-MM-DD.`,
  };
}

export interface MoneyParseOutcome {
  valid: boolean;
  amount: number | null;
  canonicalString: string | null;
  error?: string;
}

/**
 * Parses currency amount while strictly preserving blank values as `null` (NEVER zero).
 */
export function parseStrictMigrationMoney(value: unknown): MoneyParseOutcome {
  if (value === null || value === undefined || value === "") {
    return { valid: true, amount: null, canonicalString: null };
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return { valid: false, amount: null, canonicalString: null, error: "Invalid numeric amount" };
    }
    if (value < 0 || value > 99999999.99) {
      return {
        valid: false,
        amount: null,
        canonicalString: null,
        error: "Amount must be between 0 and 99,999,999.99",
      };
    }
    const rounded = Math.round(value * 100) / 100;
    if (Math.abs(rounded - value) > 0.0001) {
      return {
        valid: false,
        amount: null,
        canonicalString: null,
        error: "Amount can have at most 2 decimal places",
      };
    }
    const str = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "");
    return { valid: true, amount: rounded, canonicalString: str };
  }

  const trimmed = String(value).trim();
  if (!trimmed) {
    return { valid: true, amount: null, canonicalString: null };
  }

  // Strip valid Indian/international grouping commas (never arbitrary characters)
  const noCommas = trimmed.replace(/,/g, "");
  if (!/^[0-9]{1,8}(\.[0-9]{1,2})?$/.test(noCommas)) {
    return {
      valid: false,
      amount: null,
      canonicalString: null,
      error: `Invalid amount '${trimmed}'. Enter a non-negative number (up to 2 decimals) or leave blank.`,
    };
  }

  const num = Number(noCommas);
  if (!Number.isFinite(num) || num < 0 || num > 99999999.99) {
    return {
      valid: false,
      amount: null,
      canonicalString: null,
      error: `Amount '${trimmed}' is out of range`,
    };
  }

  return { valid: true, amount: num, canonicalString: noCommas };
}

// ============================================================================
// SMART QUICK MIGRATION V2 HELPERS (IST date math, forgiving parsers, triangulation)
// ============================================================================

export function addDaysIST(isoDate: string, days: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + Math.round(days));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function subtractDaysIST(isoDate: string, days: number): string {
  return addDaysIST(isoDate, -days);
}

/**
 * Inclusive membership end date helper matching `calculateMembershipEndDate` (`lib/utils.ts:241`)
 * and `computeMembershipEndDate` (`lib/member-form-utils.ts:70`):
 * end_date = start_date + (durationDays - 1).
 */
export function addDaysInclusiveIST(startIsoDate: string, durationDays: number): string {
  const safeDuration = Math.max(1, Math.round(durationDays));
  return addDaysIST(startIsoDate, safeDuration - 1);
}

/**
 * Inclusive membership start date back-calculation:
 * start_date = end_date - (durationDays - 1).
 */
export function subtractDaysInclusiveIST(endIsoDate: string, durationDays: number): string {
  const safeDuration = Math.max(1, Math.round(durationDays));
  return subtractDaysIST(endIsoDate, safeDuration - 1);
}

/**
 * Computes inclusive calendar day span between two YYYY-MM-DD dates (same day = 1).
 */
export function diffDaysInclusiveIST(startIsoDate: string, endIsoDate: string): number | null {
  const sm = startIsoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const em = endIsoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!sm || !em) return null;
  const startMs = Date.UTC(Number(sm[1]), Number(sm[2]) - 1, Number(sm[3]));
  const endMs = Date.UTC(Number(em[1]), Number(em[2]) - 1, Number(em[3]));
  const diff = Math.round((endMs - startMs) / 86400000);
  return diff + 1;
}

/**
 * Forgiving Indian gym spreadsheet date parser:
 * accepts YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY, DD-MM-YY,
 * DD Mon YYYY, Mon DD YYYY, Date objects, and Excel numeric serial dates.
 */
export function parseSmartMigrationDate(value: unknown): DateParseOutcome {
  if (value === null || value === undefined || value === "") {
    return { valid: true, isoDate: null };
  }

  if (value instanceof Date) {
    return parseStrictMigrationDate(value);
  }

  if (typeof value === "number") {
    // Excel serial date (days since 1899-12-30)
    if (Number.isFinite(value) && value >= 20000 && value <= 80000) {
      const epochMs = Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000;
      const dt = new Date(epochMs);
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth() + 1;
      const d = dt.getUTCDate();
      if (isValidCalendarYmd(y, m, d)) {
        return { valid: true, isoDate: formatYmd(y, m, d) };
      }
    }
    return {
      valid: false,
      isoDate: null,
      error: "Unrecognized numeric date cell",
    };
  }

  const trimmed = String(value).trim();
  if (!trimmed) return { valid: true, isoDate: null };

  // ISO YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (!isValidCalendarYmd(y, m, d)) {
      return { valid: false, isoDate: null, error: `Invalid calendar date '${trimmed}'` };
    }
    return { valid: true, isoDate: formatYmd(y, m, d) };
  }

  // Named month: "27 Dec 2026", "5 Jan 2027", "27-Dec-26"
  const dayMonthName = trimmed.match(/^(\d{1,2})[\s./-]+([A-Za-z]{3,9})[\s,./-]+(\d{2}|\d{4})$/);
  if (dayMonthName) {
    const d = Number(dayMonthName[1]);
    const m = MONTH_INDEX_BY_NAME[dayMonthName[2].toLowerCase()];
    const rawY = Number(dayMonthName[3]);
    const y = dayMonthName[3].length === 2 ? 2000 + rawY : rawY;
    if (!m || !isValidCalendarYmd(y, m, d)) {
      return { valid: false, isoDate: null, error: `Invalid calendar date '${trimmed}'` };
    }
    return { valid: true, isoDate: formatYmd(y, m, d) };
  }

  const monthNameDay = trimmed.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (monthNameDay) {
    const m = MONTH_INDEX_BY_NAME[monthNameDay[1].toLowerCase()];
    const d = Number(monthNameDay[2]);
    const y = Number(monthNameDay[3]);
    if (!m || !isValidCalendarYmd(y, m, d)) {
      return { valid: false, isoDate: null, error: `Invalid calendar date '${trimmed}'` };
    }
    return { valid: true, isoDate: formatYmd(y, m, d) };
  }

  // Indian-first DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY, DD-MM-YY
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const rawY = Number(dmyMatch[3]);
    const y = dmyMatch[3].length === 2 ? 2000 + rawY : rawY;
    if (isValidCalendarYmd(y, m, d)) {
      return { valid: true, isoDate: formatYmd(y, m, d) };
    }
    return { valid: false, isoDate: null, error: `Invalid calendar date '${trimmed}'` };
  }

  return {
    valid: false,
    isoDate: null,
    error: `Unrecognized date '${trimmed}'. Use DD-MM-YYYY or YYYY-MM-DD.`,
  };
}

/**
 * Forgiving money parser: strips `₹`, `Rs.`, `Rs`, `INR`, `/-`, commas, and spaces.
 * Strictly preserves blank values as `null` (never zero).
 */
export function parseSmartMigrationMoney(value: unknown): MoneyParseOutcome {
  if (value === null || value === undefined || value === "") {
    return { valid: true, amount: null, canonicalString: null };
  }
  if (typeof value === "number") {
    return parseStrictMigrationMoney(value);
  }
  const trimmed = String(value).trim();
  if (!trimmed) {
    return { valid: true, amount: null, canonicalString: null };
  }
  const cleaned = trimmed
    .replace(/(?:₹|rs\.?|inr)/gi, "")
    .replace(/\/-\s*$/g, "")
    .replace(/[\s,]+/g, "")
    .trim();
  if (!cleaned) {
    return { valid: true, amount: null, canonicalString: null };
  }
  return parseStrictMigrationMoney(cleaned);
}

export type NormalizedPaymentStatusHint = "paid" | "unpaid" | "partial" | null;

export function parsePaymentStatusHint(raw?: string | null): NormalizedPaymentStatusHint {
  const norm = (raw || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!norm) return null;
  if (["paid", "full", "fully paid", "settled", "clear", "cleared", "done", "complete", "completed"].includes(norm)) {
    return "paid";
  }
  if (["unpaid", "pending", "due", "not paid", "balance due"].includes(norm)) {
    return "unpaid";
  }
  if (["partial", "partially paid", "part paid", "part"].includes(norm)) {
    return "partial";
  }
  return null;
}

export interface FinancialTriangulationResult {
  agreedFee: number | null;
  openingPaidAmount: number | null;
  openingDueAmount: number | null;
  notes: string[];
  errors: string[];
}

function roundInr(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Smartly triangulates opening balance fields while strictly preserving:
 * - Blank + no payment status => all three stay `null`
 * - `agreed_fee === opening_paid_amount + opening_due_amount` whenever all 3 are set
 */
export function triangulateOpeningFinancials(input: {
  agreedFee: number | null;
  openingPaidAmount: number | null;
  openingDueAmount: number | null;
  paymentStatusHint: NormalizedPaymentStatusHint;
  priceHint?: number | null;
  fallbackPlanPrice?: number | null;
}): FinancialTriangulationResult {
  let agreed = input.agreedFee;
  let paid = input.openingPaidAmount;
  let due = input.openingDueAmount;
  const notes: string[] = [];
  const errors: string[] = [];

  const allBlank = agreed === null && paid === null && due === null;
  if (allBlank && !input.paymentStatusHint) {
    return {
      agreedFee: null,
      openingPaidAmount: null,
      openingDueAmount: null,
      notes,
      errors,
    };
  }

  // Derive agreed_fee if missing but some financial intent exists
  if (agreed === null) {
    if (paid !== null && due !== null) {
      agreed = roundInr(paid + due);
      notes.push(`Total fee derived: ₹${agreed.toLocaleString("en-IN")}`);
    } else if (input.priceHint !== null && input.priceHint !== undefined && input.priceHint > 0) {
      agreed = roundInr(input.priceHint);
      notes.push(`Total fee from plan hint: ₹${agreed.toLocaleString("en-IN")}`);
    } else if (
      input.paymentStatusHint &&
      input.fallbackPlanPrice !== null &&
      input.fallbackPlanPrice !== undefined &&
      input.fallbackPlanPrice > 0
    ) {
      agreed = roundInr(input.fallbackPlanPrice);
      notes.push(`Total fee from plan price: ₹${agreed.toLocaleString("en-IN")}`);
    }
  }

  // Apply Payment Status shorthand when paid & due are both blank
  if (agreed !== null && paid === null && due === null) {
    if (input.paymentStatusHint === "paid") {
      paid = agreed;
      due = 0;
      notes.push("Marked paid in full from Payment Status");
    } else if (input.paymentStatusHint === "unpaid") {
      paid = 0;
      due = agreed;
      notes.push(`Pending due set to ₹${due.toLocaleString("en-IN")} from Payment Status`);
    }
  }

  // Triangulate missing 3rd value when 2 are known
  if (agreed !== null && paid !== null && due === null) {
    if (paid > agreed) {
      errors.push("Previously Paid cannot exceed Amount to Pay");
    } else {
      due = roundInr(agreed - paid);
      notes.push(`Pending due calculated: ₹${due.toLocaleString("en-IN")}`);
    }
  } else if (agreed !== null && due !== null && paid === null) {
    if (due > agreed) {
      errors.push("Pending Dues cannot exceed Amount to Pay");
    } else {
      paid = roundInr(agreed - due);
      notes.push(`Previously paid calculated: ₹${paid.toLocaleString("en-IN")}`);
    }
  } else if (agreed !== null && paid !== null && due !== null) {
    if (paid > agreed) {
      errors.push("Previously Paid cannot exceed Amount to Pay");
    } else if (due > agreed) {
      errors.push("Pending Dues cannot exceed Amount to Pay");
    } else if (roundInr(agreed) !== roundInr(paid + due)) {
      errors.push(
        `Amounts don't add up (Total ₹${agreed} must equal Paid ₹${paid} + Pending ₹${due})`
      );
    }
  }

  return {
    agreedFee: agreed,
    openingPaidAmount: paid,
    openingDueAmount: due,
    notes,
    errors,
  };
}

export function resolveEffectivePrimaryPhone(
  raw: Pick<MigrationRawRecord, "phone" | "whatsapp_number">
): string {
  const primary = (raw.phone || "").trim();
  // Never silently override a non-empty (even invalid) Phone value
  if (primary.length > 0) {
    return primary;
  }
  const wa = (raw.whatsapp_number || "").trim();
  return wa;
}

/**
 * Builds the final notes string for the RPC payload without mutating source `raw`.
 * Appends `WhatsApp: <original value>` only when non-empty, distinct from the effective
 * primary phone after normalization, and not already represented in `notes`.
 */
export function buildNotesWithSecondaryWhatsApp(params: {
  notes?: string | null;
  primaryPhoneRaw?: string | null;
  whatsappNumberRaw?: string | null;
}): string | null {
  const existingNotes = (params.notes || "").trim();
  const waTrimmed = (params.whatsappNumberRaw || "").trim();
  if (!waTrimmed) {
    return existingNotes || null;
  }

  const primaryTrimmed = (params.primaryPhoneRaw || "").trim();
  const primaryNorm = normalizeIndianPhone(primaryTrimmed);
  const waNorm = normalizeIndianPhone(waTrimmed);

  const primaryComparable = primaryNorm.isValid
    ? primaryNorm.phone
    : primaryTrimmed.replace(/\D/g, "");
  const waComparable = waNorm.isValid
    ? waNorm.phone
    : waTrimmed.replace(/\D/g, "");

  if (primaryComparable && waComparable && primaryComparable === waComparable) {
    return existingNotes || null;
  }

  // Prevent duplicate `WhatsApp: ...` notes across parse -> export -> re-upload cycles
  const lowerNotes = existingNotes.toLowerCase();
  const notesDigits = existingNotes.replace(/\D/g, "");
  if (
    lowerNotes.includes(`whatsapp: ${waTrimmed.toLowerCase()}`) ||
    (waComparable.length >= 10 && notesDigits.includes(waComparable))
  ) {
    return existingNotes || null;
  }

  const waTag = `WhatsApp: ${waTrimmed}`;
  return existingNotes ? `${existingNotes} · ${waTag}` : waTag;
}

function cellToString(cell: unknown, field: MigrationFieldKey | "whatsapp_number"): {
  rawText: string;
  dateError?: string;
  amountError?: string;
} {
  if (cell === null || cell === undefined) {
    return { rawText: "" };
  }

  // Strip spreadsheet-export single-quote escape ONLY if guarding a phone/number string safely
  if (field === "phone" || field === "whatsapp_number") {
    if (typeof cell === "number" && Number.isFinite(cell)) {
      const text = Number.isInteger(cell) ? String(cell) : cell.toFixed(0);
      return { rawText: text };
    }
    const s = String(cell).trim();
    const unquotedPhone =
      s.startsWith("'") && /^\+\d/.test(s.slice(1)) ? s.slice(1).trim() : s;
    return { rawText: unquotedPhone };
  }

  if (
    field === "joining_date" ||
    field === "start_date" ||
    field === "expiry_date"
  ) {
    const parsed = parseSmartMigrationDate(cell);
    if (!parsed.valid) {
      return {
        rawText: typeof cell === "string" ? cell.trim() : String(cell),
        dateError: parsed.error,
      };
    }
    return { rawText: parsed.isoDate || "" };
  }

  if (
    field === "agreed_fee" ||
    field === "opening_paid_amount" ||
    field === "opening_due_amount"
  ) {
    const parsed = parseSmartMigrationMoney(cell);
    if (!parsed.valid) {
      return {
        rawText: typeof cell === "string" ? cell.trim() : String(cell),
        amountError: parsed.error,
      };
    }
    return { rawText: parsed.canonicalString ?? "" };
  }

  if (cell instanceof Date) {
    const parsed = parseSmartMigrationDate(cell);
    return { rawText: parsed.isoDate || "" };
  }

  return { rawText: String(cell).trim() };
}

function createEmptyRawRecord(): Record<MigrationFieldKey, string> {
  return {
    full_name: "",
    phone: "",
    email: "",
    joining_date: "",
    plan_name: "",
    start_date: "",
    expiry_date: "",
    agreed_fee: "",
    opening_paid_amount: "",
    opening_due_amount: "",
    payment_status: "",
    notes: "",
  };
}

/**
 * Verifies ZIP headers & bounded decompressed entry bytes before calling read-excel-file
 * to mitigate ZIP bomb / oversized worksheet XML attacks.
 */
async function assertSafeXlsxZipBounds(bytes: Uint8Array): Promise<void> {
  if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error("The uploaded .xlsx file could not be opened. Please re-save it and try again.");
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let totalBytes = 0;
    let entryCount = 0;

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      reject(new Error(message));
    };

    try {
      const unzip = new Unzip((file) => {
        if (settled) return;
        entryCount += 1;
        if (entryCount > MAX_ZIP_ARCHIVE_ENTRIES) {
          file.terminate();
          fail("This .xlsx file has too many internal sections. Try re-saving it as a clean spreadsheet.");
          return;
        }
        if (
          typeof file.originalSize === "number" &&
          file.originalSize > MAX_DECOMPRESSED_WORKSHEET_BYTES
        ) {
          file.terminate();
          fail("Decompressed spreadsheet content exceeds the 8 MB limit.");
          return;
        }

        const isXml =
          file.name.endsWith(".xml") || file.name.endsWith(".xml.rels");
        if (!isXml) {
          return;
        }

        file.ondata = (err, chunk) => {
          if (err) {
            file.terminate();
            fail("Failed to read compressed .xlsx worksheet data.");
            return;
          }
          totalBytes += chunk.byteLength;
          if (totalBytes > MAX_DECOMPRESSED_WORKSHEET_BYTES) {
            file.terminate();
            fail("Decompressed spreadsheet content exceeds the 8 MB limit.");
          }
        };
        file.start();
      });

      unzip.register(UnzipPassThrough);
      unzip.register(UnzipInflate);
      unzip.push(bytes, true);

      if (!settled) {
        settled = true;
        resolve();
      }
    } catch {
      fail("The uploaded .xlsx file could not be read cleanly.");
    }
  });
}

function buildRowsFromMatrix(
  matrix: unknown[][],
  fileType: "csv" | "xlsx"
): ParseSpreadsheetResult {
  if (matrix.length === 0) {
    return { valid: false, error: "The uploaded file is empty." };
  }

  const headerRow = matrix[0] || [];
  if (headerRow.length === 0) {
    return { valid: false, error: "The uploaded file has no header row." };
  }

  const columnBindings: Array<{ colIndex: number; field: MigrationFieldKey | "whatsapp_number" }> = [];
  const seenFields = new Set<MigrationFieldKey | "whatsapp_number">();
  const detectedHeaders: string[] = [];
  let rowRefColIndex: number | null = null;
  let whatsappFallbackColIndex: number | null = null;

  // Detect whether an explicit Phone column exists so WhatsApp can stay separate without collision
  const hasExplicitPhoneColumn = headerRow.some((cell) => {
    const rawH = cell == null ? "" : String(cell).trim();
    if (!rawH) return false;
    return resolveMigrationHeaderField(rawH) === "phone";
  });

  for (let c = 0; c < headerRow.length; c++) {
    const rawHeader = headerRow[c] == null ? "" : String(headerRow[c]).trim();
    if (!rawHeader) continue;
    detectedHeaders.push(rawHeader);
    const normalized = normalizeHeaderName(rawHeader);
    // Silently ignore exported diagnostic columns on re-upload
    if (IGNORED_DIAGNOSTIC_HEADERS.has(normalized)) {
      continue;
    }
    if (ROW_REF_HEADERS.has(normalized)) {
      rowRefColIndex = c;
      continue;
    }
    if (WHATSAPP_HEADER_ALIASES.has(normalized)) {
      if (hasExplicitPhoneColumn) {
        if (!seenFields.has("whatsapp_number")) {
          seenFields.add("whatsapp_number");
          columnBindings.push({ colIndex: c, field: "whatsapp_number" });
        }
      } else if (whatsappFallbackColIndex === null) {
        whatsappFallbackColIndex = c;
        seenFields.add("phone");
        columnBindings.push({ colIndex: c, field: "phone" });
      }
      continue;
    }
    const field = resolveMigrationHeaderField(rawHeader);
    if (!field) continue;
    if (seenFields.has(field)) {
      return {
        valid: false,
        error: `Duplicate '${HEADER_KEY_BY_FIELD[field]}' column found in headers (${rawHeader}). Keep one column per field.`,
      };
    }
    seenFields.add(field);
    columnBindings.push({ colIndex: c, field });
  }

  if (!seenFields.has("full_name") || !seenFields.has("phone")) {
    return {
      valid: false,
      error:
        "Missing required headers 'Full Name' and 'Phone'. Download the GymApra CSV or XLSX migration template.",
      needsColumnMapping: true,
      detectedHeaders,
    };
  }

  const nonEmptyDataRows: Array<{ sourceRowNumber: number; rowCells: unknown[] }> = [];
  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r] || [];
    const hasContent = cells.some(
      (cell) => cell !== null && cell !== undefined && String(cell).trim().length > 0
    );
    if (hasContent) {
      nonEmptyDataRows.push({ sourceRowNumber: r + 1, rowCells: cells });
    }
  }

  if (nonEmptyDataRows.length === 0) {
    return {
      valid: false,
      error: "No member records found below the header row.",
    };
  }

  if (nonEmptyDataRows.length > MAX_IMPORT_ROWS) {
    return {
      valid: false,
      error: `File contains ${nonEmptyDataRows.length} rows. Maximum limit is ${MAX_IMPORT_ROWS} rows per batch.`,
    };
  }

  const rows: ParsedMigrationRowInput[] = nonEmptyDataRows.map(
    ({ sourceRowNumber, rowCells }) => {
      const raw: MigrationRawRecord = createEmptyRawRecord();
      const dateErrors: ParsedMigrationRowInput["dateErrors"] = {};
      const amountErrors: ParsedMigrationRowInput["amountErrors"] = {};

      for (const { colIndex, field } of columnBindings) {
        const res = cellToString(rowCells[colIndex], field);
        if (field === "whatsapp_number") {
          raw.whatsapp_number = res.rawText;
        } else {
          raw[field] = res.rawText;
        }
        if (
          res.dateError &&
          (field === "joining_date" || field === "start_date" || field === "expiry_date")
        ) {
          dateErrors[field] = res.dateError;
        }
        if (
          res.amountError &&
          (field === "agreed_fee" ||
            field === "opening_paid_amount" ||
            field === "opening_due_amount")
        ) {
          amountErrors[field] = res.amountError;
        }
      }

      // Reuse a valid UUID from `Row Ref` strictly as the idempotency rowId (never as ownership proof)
      const rawRowRef =
        rowRefColIndex !== null && rowCells[rowRefColIndex] != null
          ? String(rowCells[rowRefColIndex]).trim()
          : "";
      const rowId = UUID_PATTERN.test(rawRowRef)
        ? rawRowRef
        : typeof globalThis.crypto?.randomUUID === "function"
          ? globalThis.crypto.randomUUID()
          : `${Date.now()}-${sourceRowNumber}`;

      return {
        rowId,
        sourceRowNumber,
        raw,
        ...(Object.keys(dateErrors).length > 0 ? { dateErrors } : {}),
        ...(Object.keys(amountErrors).length > 0 ? { amountErrors } : {}),
      };
    }
  );

  // Enforce serialized request payload limit upfront before hitting Server Action / RPC boundaries
  const serializedBytes = new TextEncoder().encode(JSON.stringify(rows)).byteLength;
  if (serializedBytes > MAX_IMPORT_JSON_BYTES) {
    return {
      valid: false,
      error:
        "This file is too large to import at once. Split it into smaller files.",
    };
  }

  return {
    valid: true,
    fileType,
    rows,
    detectedHeaders,
  };
}

/**
 * Parses a `.csv` or `.xlsx` member migration file uniformly.
 */
export async function parseMigrationSpreadsheet(params: {
  fileName: string;
  bytes: Uint8Array | ArrayBuffer;
}): Promise<ParseSpreadsheetResult> {
  const lowerName = (params.fileName || "").trim().toLowerCase();
  const byteView =
    params.bytes instanceof Uint8Array
      ? params.bytes
      : new Uint8Array(params.bytes);

  if (byteView.byteLength === 0) {
    return { valid: false, error: "The uploaded file is empty." };
  }

  if (byteView.byteLength > MAX_IMPORT_FILE_BYTES) {
    return {
      valid: false,
      error: `File exceeds the 2 MB upload limit. Split the file into batches of up to ${MAX_IMPORT_ROWS} rows.`,
    };
  }

  if (lowerName.endsWith(".csv")) {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(byteView);
    } catch {
      return {
        valid: false,
        error: "CSV file must be valid UTF-8 text.",
      };
    }
    const matrix = parseCsvMatrix(text);
    return buildRowsFromMatrix(matrix, "csv");
  }

  if (lowerName.endsWith(".xlsx")) {
    try {
      await assertSafeXlsxZipBounds(byteView);
      const sheetMatrix = await readSheet(byteView, 1);
      return buildRowsFromMatrix(sheetMatrix, "xlsx");
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Could not read the uploaded .xlsx file. Please re-save it and try again.";
      return { valid: false, error: msg };
    }
  }

  return {
    valid: false,
    error:
      "Unsupported file format. Upload a .csv or .xlsx spreadsheet matching the GymApra migration template.",
  };
}

/**
 * Formats one cell safely for re-uploadable CSV files.
 * Preserves canonical `+91 ...` phone strings cleanly while blocking Excel formula injection.
 */
export function sanitizeMigrationCsvCell(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  const isSafePlusPhone = /^\+[\d\s\-().]+$/.test(str) && normalizeIndianPhone(str).isValid;
  if (!isSafePlusPhone && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function serializeMigrationCsv(
  headers: readonly string[],
  rows: Array<Array<string | number | null | undefined>>
): string {
  return [
    headers.map(sanitizeMigrationCsvCell).join(","),
    ...rows.map((row) => row.map(sanitizeMigrationCsvCell).join(",")),
  ].join("\r\n");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function columnLetters(zeroBasedIndex: number): string {
  let n = zeroBasedIndex + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/**
 * Builds a clean OOXML `.xlsx` workbook buffer without vulnerable third-party ZIP dependencies.
 * Strings are stored as `t="inlineStr"` so Excel preserves phone digits and leading zeros verbatim
 * and never evaluates injected formula strings.
 */
export function buildMigrationXlsxBytes(params: {
  headers: readonly string[];
  rows: Array<Array<string | number | null | undefined>>;
  sheetName?: string;
}): Uint8Array {
  const safeSheetName = (params.sheetName || "Quick Migration")
    .replace(/[\\/?*[\]:]/g, " ")
    .trim()
    .slice(0, 31) || "Sheet1";

  const allRows: Array<Array<string | number | null | undefined>> = [
    [...params.headers],
    ...params.rows,
  ];

  const colCount = params.headers.length;
  const colsXml = Array.from({ length: colCount }, (_, i) => {
    const header = params.headers[i] || "";
    const width = Math.max(16, Math.min(34, header.length + 6));
    return `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`;
  }).join("");

  const sheetRowsXml = allRows
    .map((row, rowIdx) => {
      const rNum = rowIdx + 1;
      const cellsXml = row
        .map((cell, colIdx) => {
          if (cell === null || cell === undefined || cell === "") return "";
          const ref = `${columnLetters(colIdx)}${rNum}`;
          if (typeof cell === "number" && Number.isFinite(cell)) {
            return `<c r="${ref}" t="n"><v>${cell}</v></c>`;
          }
          const str = String(cell);
          const styleAttr = rowIdx === 0 ? ' s="1"' : "";
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(str)}</t></is></c>`;
        })
        .filter(Boolean)
        .join("");
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join("");

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${escapeXml(safeSheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;

  const worksheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${sheetRowsXml}</sheetData>
</worksheet>`;

  return zipSync(
    {
      "[Content_Types].xml": strToU8(contentTypesXml),
      "_rels/.rels": strToU8(rootRelsXml),
      "xl/workbook.xml": strToU8(workbookXml),
      "xl/_rels/workbook.xml.rels": strToU8(workbookRelsXml),
      "xl/styles.xml": strToU8(stylesXml),
      "xl/worksheets/sheet1.xml": strToU8(worksheetXml),
    },
    { level: 6 }
  );
}

function rowsToMatrix(
  rows:
    | Array<Array<string | number | null | undefined>>
    | Array<Record<MigrationFieldKey, string>>
): Array<Array<string | number | null | undefined>> {
  const orderedKeys = Object.keys(HEADER_KEY_BY_FIELD) as MigrationFieldKey[];
  return rows.map((row) => {
    if (Array.isArray(row)) return row;
    return orderedKeys.map((k) => row[k] ?? "");
  });
}

export interface NotImportedDiagnosticRow {
  rowId: string;
  raw: MigrationRawRecord;
  importStatus: string;
  reason: string;
  suggestedFix: string;
}

const OPTIONAL_EXPORT_COLUMNS: ReadonlyArray<{
  key: keyof MigrationRawRecord;
  header: string;
}> = [
  { key: "email", header: "Email" },
  { key: "whatsapp_number", header: "WhatsApp Number" },
  { key: "notes", header: "Notes" },
  { key: "joining_date", header: "Joining Date" },
  { key: "agreed_fee", header: "Amount to Pay" },
  { key: "payment_status", header: "Payment Status" },
];

const CORE_EXPORT_COLUMNS: ReadonlyArray<{
  key: MigrationFieldKey;
  header: string;
}> = [
  { key: "full_name", header: "Member Name" },
  { key: "phone", header: "Phone" },
  { key: "plan_name", header: "Plan" },
  { key: "start_date", header: "Start Date" },
  { key: "expiry_date", header: "End Date" },
  { key: "opening_paid_amount", header: "Paid Amount" },
  { key: "opening_due_amount", header: "Pending Dues" },
];

/**
 * Builds headers + rows for `GymApra_Not_Imported_Members.xlsx` / `.csv`:
 * - 7 core columns (unmutated original `raw` values)
 * - Any optional columns (`Email`, `WhatsApp Number`, `Notes`, `Joining Date`, `Amount to Pay`, `Payment Status`)
 *   that contain data in at least one exported row
 * - 4 diagnostic columns (`Import Status`, `Reason`, `Suggested Fix`, `Reference ID`)
 */
export function buildNotImportedWorkbookData(
  rows: ReadonlyArray<NotImportedDiagnosticRow>
): { headers: string[]; matrix: string[][] } {
  const includedOptional = OPTIONAL_EXPORT_COLUMNS.filter((col) =>
    rows.some((r) => Boolean((r.raw[col.key] ?? "").trim()))
  );
  const headers = [
    ...CORE_EXPORT_COLUMNS.map((c) => c.header),
    ...includedOptional.map((c) => c.header),
    ...DIAGNOSTIC_MIGRATION_HEADERS,
  ];
  const matrix = rows.map((row) => [
    ...CORE_EXPORT_COLUMNS.map((c) => row.raw[c.key] ?? ""),
    ...includedOptional.map((c) => row.raw[c.key] ?? ""),
    row.importStatus,
    row.reason,
    row.suggestedFix,
    row.rowId,
  ]);
  return { headers, matrix };
}

export function buildNotImportedWorkbookMatrix(
  rows: ReadonlyArray<NotImportedDiagnosticRow>
): Array<Array<string>> {
  return buildNotImportedWorkbookData(rows).matrix;
}

export function buildNotImportedXlsxBytes(
  rows: ReadonlyArray<NotImportedDiagnosticRow>
): Uint8Array {
  const { headers, matrix } = buildNotImportedWorkbookData(rows);
  return buildMigrationXlsxBytes({
    headers,
    rows: matrix,
    sheetName: "Not Imported",
  });
}

export function buildNotImportedCsvText(
  rows: ReadonlyArray<NotImportedDiagnosticRow>
): string {
  const { headers, matrix } = buildNotImportedWorkbookData(rows);
  return serializeMigrationCsv(headers, matrix);
}

export function triggerMigrationDownload(params: {
  format: "csv" | "xlsx";
  filenameBase: string;
  headers?: readonly string[];
  rows:
    | Array<Array<string | number | null | undefined>>
    | Array<Record<MigrationFieldKey, string>>;
  sheetName?: string;
}): void {
  const headers = params.headers || CANONICAL_MIGRATION_HEADERS;
  const matrixRows = rowsToMatrix(params.rows);
  const blob =
    params.format === "xlsx"
      ? new Blob(
          [
            buildMigrationXlsxBytes({
              headers,
              rows: matrixRows,
              sheetName: params.sheetName,
            }) as unknown as BlobPart,
          ],
          {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          }
        )
      : new Blob(["\uFEFF" + serializeMigrationCsv(headers, matrixRows)], {
          type: "text/csv;charset=utf-8;",
        });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute(
    "download",
    `${params.filenameBase}.${params.format}`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
