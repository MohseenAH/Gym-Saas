import { getTodayIST, normalizeIndianPhone } from "@/lib/utils";
import {
  addDaysIST,
  type MigrationFieldKey,
  parsePaymentStatusHint,
  parseSmartMigrationDate,
  parseSmartMigrationMoney,
  subtractDaysIST,
  triangulateOpeningFinancials,
  type ParsedMigrationRowInput,
} from "@/lib/migration/spreadsheet";
import {
  type ActiveBranchPlanRef,
  resolvePlanForRow,
} from "@/lib/migration/plan-intent";

export type RowValidationStatus = "VALID" | "ALREADY_EXISTS" | "INVALID";

export interface ValidatedMigrationRow {
  rowIndex: number;
  sourceRowNumber: number;
  rowId: string;
  raw: Record<MigrationFieldKey, string>;
  parsed: {
    fullName: string;
    phone: string;
    email: string | null;
    joiningDate: string | null;
    planId: string | null;
    planName: string | null;
    matchedPlanPrice: number | null;
    startDate: string | null;
    endDate: string | null;
    effectiveStatus: "active" | "expired" | "upcoming" | "unassigned";
    agreedFee: number | null;
    openingPaidAmount: number | null;
    openingDueAmount: number | null;
    isFinancialUnknown: boolean;
    notes: string | null;
  };
  status: RowValidationStatus;
  reasons: string[];
  autoNotes: string[];
  isInFileDuplicate: boolean;
  hasFeeMismatch: boolean;
}

const FEE_MISMATCH_PATTERN = /opening amounts do not reconcile|cannot exceed amount to pay/i;

export function isFeeMismatchReason(reasons: readonly string[]): boolean {
  return reasons.some((r) => FEE_MISMATCH_PATTERN.test(r));
}

export function isInFileDuplicateReason(reasons: readonly string[]): boolean {
  return reasons.some((r) => /duplicate phone number within this import file/i.test(r));
}

function formatCleanRupee(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "");
}

/**
 * Pure helper to auto-balance a row's opening fee fields so
 * `agreed_fee === opening_paid_amount + opening_due_amount`.
 */
export function autoBalanceRowFees(
  raw: Record<MigrationFieldKey, string>
): Record<MigrationFieldKey, string> {
  const feeParsed = parseSmartMigrationMoney(raw.agreed_fee);
  const paidParsed = parseSmartMigrationMoney(raw.opening_paid_amount);
  const dueParsed = parseSmartMigrationMoney(raw.opening_due_amount);

  const fee = feeParsed.valid ? feeParsed.amount : null;
  const paid = paidParsed.valid ? paidParsed.amount : null;
  const due = dueParsed.valid ? dueParsed.amount : null;

  if (fee !== null && paid !== null) {
    const safePaid = Math.min(paid, fee);
    const nextDue = Math.max(0, Math.round((fee - safePaid) * 100) / 100);
    return {
      ...raw,
      agreed_fee: formatCleanRupee(fee),
      opening_paid_amount: formatCleanRupee(safePaid),
      opening_due_amount: formatCleanRupee(nextDue),
    };
  }

  if (fee !== null && due !== null) {
    const safeDue = Math.min(due, fee);
    const nextPaid = Math.max(0, Math.round((fee - safeDue) * 100) / 100);
    return {
      ...raw,
      agreed_fee: formatCleanRupee(fee),
      opening_paid_amount: formatCleanRupee(nextPaid),
      opening_due_amount: formatCleanRupee(safeDue),
    };
  }

  if (paid !== null && due !== null) {
    const nextFee = Math.round((paid + due) * 100) / 100;
    return {
      ...raw,
      agreed_fee: formatCleanRupee(nextFee),
      opening_paid_amount: formatCleanRupee(paid),
      opening_due_amount: formatCleanRupee(due),
    };
  }

  return raw;
}

function scoreRowRichness(row: {
  raw: Record<MigrationFieldKey, string>;
  parsed?: { endDate?: string | null };
}): { expiry: string; completeness: number } {
  const parsedEnd =
    row.parsed?.endDate ||
    parseSmartMigrationDate(row.raw.expiry_date).isoDate ||
    "";
  let completeness = 0;
  for (const val of Object.values(row.raw)) {
    if (val && val.trim().length > 0) completeness += 1;
  }
  return { expiry: parsedEnd, completeness };
}

/**
 * For any normalized 10-digit phone appearing 2+ times among non-excluded rows,
 * keeps the single row with the latest expiry date (tie-broken by richest filled fields)
 * and returns the `rowId`s of older duplicate rows to exclude.
 */
export function resolveInFileDuplicatesKeepLatest(
  rows: ReadonlyArray<{
    rowId: string;
    raw: Record<MigrationFieldKey, string>;
    parsed?: { phone?: string; endDate?: string | null };
  }>,
  alreadyExcludedIds: ReadonlySet<string> = new Set()
): { keptRowIds: string[]; newlyExcludedIds: string[] } {
  const groups = new Map<
    string,
    Array<{
      rowId: string;
      index: number;
      expiry: string;
      completeness: number;
    }>
  >();

  rows.forEach((row, index) => {
    if (alreadyExcludedIds.has(row.rowId)) return;
    const phoneRes = normalizeIndianPhone(row.raw.phone || row.parsed?.phone || "");
    if (!phoneRes.isValid) return;
    const key = phoneRes.phone;
    const { expiry, completeness } = scoreRowRichness(row);
    const list = groups.get(key) || [];
    list.push({ rowId: row.rowId, index, expiry, completeness });
    groups.set(key, list);
  });

  const keptRowIds: string[] = [];
  const newlyExcludedIds: string[] = [];

  for (const list of groups.values()) {
    if (list.length <= 1) continue;
    const sorted = [...list].sort((a, b) => {
      if (b.expiry !== a.expiry) return b.expiry.localeCompare(a.expiry);
      if (b.completeness !== a.completeness) return b.completeness - a.completeness;
      return b.index - a.index;
    });
    keptRowIds.push(sorted[0].rowId);
    for (let i = 1; i < sorted.length; i++) {
      newlyExcludedIds.push(sorted[i].rowId);
    }
  }

  return { keptRowIds, newlyExcludedIds };
}

/**
 * Pure batch validator shared by the inline client editor (instant feedback on edit)
 * and server validation logic. Preserves every row's original `rowId`.
 */
export function validateMigrationRows(params: {
  inputs: ReadonlyArray<ParsedMigrationRowInput>;
  activePlans: readonly ActiveBranchPlanRef[];
  planMappings?: Record<string, string>;
  excludedIds?: ReadonlySet<string>;
  existingDbPhones?: ReadonlySet<string>;
  todayIST?: string;
}): ValidatedMigrationRow[] {
  const {
    inputs,
    activePlans,
    planMappings,
    excludedIds = new Set(),
    existingDbPhones = new Set(),
    todayIST = getTodayIST(),
  } = params;

  const seenPhones = new Map<string, number>();

  return inputs.map((input, i) => {
    const raw = input.raw;
    const isExcluded = excludedIds.has(input.rowId);
    const reasons: string[] = [];
    const autoNotes: string[] = [];
    let isInFileDuplicate = false;

    const fullName = (raw.full_name || "").trim();
    const email = (raw.email || "").trim() ? raw.email.trim().toLowerCase() : null;
    const notes = (raw.notes || "").trim() ? raw.notes.trim() : null;

    if (!fullName || fullName.length < 2) {
      reasons.push("Full Name must be at least 2 characters");
    } else if (fullName.length > 100) {
      reasons.push("Full Name cannot exceed 100 characters");
    }

    if (email) {
      if (email.length > 254) {
        reasons.push("Email address cannot exceed 254 characters");
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        reasons.push("Invalid email address format");
      }
    }

    if (notes && notes.length > 500) {
      reasons.push("Notes cannot exceed 500 characters");
    }

    const phoneRes = normalizeIndianPhone(raw.phone);
    let normalizedPhone = "";
    if (!phoneRes.isValid) {
      reasons.push(phoneRes.error || "Invalid phone number format");
    } else {
      normalizedPhone = phoneRes.phone;
      if (!isExcluded) {
        if (seenPhones.has(normalizedPhone)) {
          isInFileDuplicate = true;
          reasons.push(
            `Duplicate phone number within this import file (matches row ${seenPhones.get(normalizedPhone)})`
          );
        } else {
          seenPhones.set(normalizedPhone, i + 1);
        }
      }
    }

    let joiningDate: string | null = null;
    if (raw.joining_date) {
      const jRes = parseSmartMigrationDate(raw.joining_date);
      if (!jRes.valid) {
        reasons.push(`Joining Date: ${jRes.error}`);
      } else {
        joiningDate = jRes.isoDate;
        if (joiningDate && joiningDate > todayIST) {
          reasons.push("Joining Date cannot be in the future");
        }
      }
    }

    let startDate: string | null = null;
    if (raw.start_date) {
      const sRes = parseSmartMigrationDate(raw.start_date);
      if (!sRes.valid) {
        reasons.push(`Start Date: ${sRes.error}`);
      } else {
        startDate = sRes.isoDate;
      }
    }

    let endDate: string | null = null;
    if (raw.expiry_date) {
      const eRes = parseSmartMigrationDate(raw.expiry_date);
      if (!eRes.valid) {
        reasons.push(`Expiry Date: ${eRes.error}`);
      } else {
        endDate = eRes.isoDate;
      }
    }

    const rawPlanName = (raw.plan_name || "").trim();
    const planRes = resolvePlanForRow(rawPlanName, activePlans, planMappings);
    let planId: string | null = null;
    let matchedPlanName: string | null = null;
    let matchedPlanPrice: number | null = null;
    let effectiveStatus: "active" | "expired" | "upcoming" | "unassigned" =
      "unassigned";

    if (rawPlanName) {
      if (planRes.plan) {
        planId = planRes.plan.id;
        matchedPlanName = planRes.plan.name;
        matchedPlanPrice = planRes.plan.price;
        if (planRes.source === "auto_matched") {
          autoNotes.push(`Matched '${rawPlanName}' → ${matchedPlanName}`);
        } else if (planRes.source === "override") {
          autoNotes.push(`Mapped '${rawPlanName}' → ${matchedPlanName}`);
        }

        if (!startDate) {
          if (endDate) {
            startDate = subtractDaysIST(endDate, planRes.plan.duration_days);
            autoNotes.push(`Start date back-calculated: ${startDate}`);
          } else {
            startDate = joiningDate || todayIST;
            autoNotes.push(
              joiningDate
                ? "Start date set from Joining Date"
                : "Start date defaulted to today"
            );
          }
        }
        if (!endDate && startDate) {
          endDate = addDaysIST(startDate, planRes.plan.duration_days);
          autoNotes.push(`Expiry auto-set to ${endDate}`);
        }

        if (startDate && endDate) {
          if (endDate < startDate) {
            reasons.push("Expiry Date cannot be earlier than Start Date");
          } else {
            effectiveStatus =
              endDate < todayIST
                ? "expired"
                : startDate > todayIST
                  ? "upcoming"
                  : "active";
          }
        }
      } else if (planRes.source === "unassigned") {
        autoNotes.push(`Left unassigned ('${rawPlanName}')`);
      } else {
        reasons.push(
          planRes.suggestedStandardPlan
            ? `No matching active plan for '${rawPlanName}' — create or map '${planRes.suggestedStandardPlan.name}'`
            : `Membership Plan '${rawPlanName}' not found — map it to an active plan above`
        );
      }
    } else if (
      Boolean(raw.start_date) ||
      Boolean(raw.expiry_date) ||
      Boolean(raw.agreed_fee) ||
      Boolean(raw.opening_paid_amount) ||
      Boolean(raw.opening_due_amount)
    ) {
      reasons.push(
        "Membership Plan is required when membership dates or fee amounts are entered"
      );
    }

    let parsedFee: number | null = null;
    if (raw.agreed_fee) {
      const feeRes = parseSmartMigrationMoney(raw.agreed_fee);
      if (!feeRes.valid) reasons.push(`Amount to Pay: ${feeRes.error}`);
      else parsedFee = feeRes.amount;
    }

    let parsedPaid: number | null = null;
    if (raw.opening_paid_amount) {
      const paidRes = parseSmartMigrationMoney(raw.opening_paid_amount);
      if (!paidRes.valid) reasons.push(`Previously Paid: ${paidRes.error}`);
      else parsedPaid = paidRes.amount;
    }

    let parsedDue: number | null = null;
    if (raw.opening_due_amount) {
      const dueRes = parseSmartMigrationMoney(raw.opening_due_amount);
      if (!dueRes.valid) reasons.push(`Pending Dues: ${dueRes.error}`);
      else parsedDue = dueRes.amount;
    }

    const fin = triangulateOpeningFinancials({
      agreedFee: parsedFee,
      openingPaidAmount: parsedPaid,
      openingDueAmount: parsedDue,
      paymentStatusHint: parsePaymentStatusHint(raw.payment_status),
      priceHint: planRes.intent.extractedPriceHint,
      fallbackPlanPrice: matchedPlanPrice,
    });
    reasons.push(...fin.errors);
    autoNotes.push(...fin.notes);

    const isFinancialUnknown =
      Boolean(planId) &&
      fin.openingDueAmount === null &&
      (fin.agreedFee === null || fin.openingPaidAmount === null);

    let status: RowValidationStatus = reasons.length > 0 ? "INVALID" : "VALID";
    if (status === "VALID" && existingDbPhones.has(normalizedPhone)) {
      status = "ALREADY_EXISTS";
      reasons.push("Possible duplicate in gym; review manually");
    }

    return {
      rowIndex: i + 1,
      sourceRowNumber: input.sourceRowNumber,
      rowId: input.rowId,
      raw,
      parsed: {
        fullName,
        phone: normalizedPhone,
        email,
        joiningDate,
        planId,
        planName:
          planRes.source === "unassigned"
            ? null
            : matchedPlanName || (rawPlanName || null),
        matchedPlanPrice,
        startDate,
        endDate,
        effectiveStatus,
        agreedFee: fin.agreedFee,
        openingPaidAmount: fin.openingPaidAmount,
        openingDueAmount: fin.openingDueAmount,
        isFinancialUnknown,
        notes,
      },
      status,
      reasons,
      autoNotes,
      isInFileDuplicate,
      hasFeeMismatch: isFeeMismatchReason(reasons),
    };
  });
}

/**
 * Builds final import payloads omitting any excluded row IDs while preserving
 * every remaining row's original stable `rowId` UUID.
 */
export function buildFinalImportPayloads<T extends { rowId: string }>(
  rows: readonly T[],
  excludedIds: ReadonlySet<string>
): T[] {
  return rows.filter((row) => !excludedIds.has(row.rowId));
}
