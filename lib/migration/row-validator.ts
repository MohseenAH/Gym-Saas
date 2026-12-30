import { getTodayIST, normalizeIndianPhone } from "@/lib/utils";
import {
  addDaysInclusiveIST,
  diffDaysInclusiveIST,
  type MigrationFieldKey,
  type MigrationRawRecord,
  parsePaymentStatusHint,
  parseSmartMigrationDate,
  parseSmartMigrationMoney,
  resolveEffectivePrimaryPhone,
  subtractDaysInclusiveIST,
  triangulateOpeningFinancials,
  type ParsedMigrationRowInput,
} from "@/lib/migration/spreadsheet";
import {
  type ActiveBranchPlanRef,
  getBucketForDuration,
  type PlanDurationBucket,
  resolvePlanForRow,
} from "@/lib/migration/plan-intent";

export type RowValidationStatus = "VALID" | "ALREADY_EXISTS" | "INVALID";

export interface ValidatedMigrationRow {
  rowIndex: number;
  sourceRowNumber: number;
  rowId: string;
  raw: MigrationRawRecord;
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
  warnings: string[];
  autoNotes: string[];
  isInFileDuplicate: boolean;
  hasFeeMismatch: boolean;
  durationBucketGroup: PlanDurationBucket | null;
}

export interface MigrationCounts {
  total: number;
  ready: number;
  warnings: number;
  notImported: number;
}

/**
 * Enforces non-exclusive migration summary invariants:
 * - `ready + notImported === total`
 * - `warnings` is strictly a subset of `ready` (`warnings <= ready`)
 */
export function computeMigrationCounts(
  rows: ReadonlyArray<{ status: RowValidationStatus; warnings: readonly string[] }>
): MigrationCounts {
  let ready = 0;
  let warnings = 0;
  let notImported = 0;

  for (const r of rows) {
    if (r.status === "VALID") {
      ready += 1;
      if (r.warnings.length > 0) {
        warnings += 1;
      }
    } else {
      notImported += 1;
    }
  }

  return {
    total: rows.length,
    ready,
    warnings,
    notImported,
  };
}

export type ReconciliationStatus =
  | "confirmed_imported"
  | "confirmed_duplicate"
  | "confirmed_absent"
  | "unverified"
  | "outcome_unknown";

export interface ReconciliationRowInput {
  rowId: string;
  normalizedPhone: string;
}

export interface ReconciliationRowResult {
  rowId: string;
  normalizedPhone: string;
  status: ReconciliationStatus;
  memberId?: string;
  reason: string;
}

/**
 * Pure 5-state reconciliation classifier for interrupted / network-error imports.
 * Never treats restricted manager RLS absence as proof a phone is absent gym-wide.
 */
export function classifyReconciliationRows(params: {
  rows: ReadonlyArray<ReconciliationRowInput>;
  isOwnerGymWide: boolean;
  dbError?: string | null;
  memberIdByMigrationRowId?: ReadonlyMap<string, string>;
  memberIdByNormalizedPhone?: ReadonlyMap<string, string>;
}): ReconciliationRowResult[] {
  const {
    rows,
    isOwnerGymWide,
    dbError,
    memberIdByMigrationRowId = new Map(),
    memberIdByNormalizedPhone = new Map(),
  } = params;

  if (dbError) {
    return rows.map((row) => ({
      rowId: row.rowId,
      normalizedPhone: row.normalizedPhone,
      status: "outcome_unknown",
      reason: `Could not verify status right now (${dbError}). Please check again before retrying.`,
    }));
  }

  return rows.map((row) => {
    const importedMemberId = memberIdByMigrationRowId.get(row.rowId);
    if (importedMemberId) {
      return {
        rowId: row.rowId,
        normalizedPhone: row.normalizedPhone,
        status: "confirmed_imported",
        memberId: importedMemberId,
        reason: "Found imported member record by migration row ID.",
      };
    }

    const dupMemberId = row.normalizedPhone
      ? memberIdByNormalizedPhone.get(row.normalizedPhone)
      : undefined;
    if (dupMemberId) {
      return {
        rowId: row.rowId,
        normalizedPhone: row.normalizedPhone,
        status: "confirmed_duplicate",
        memberId: dupMemberId,
        reason: "Phone number already exists on another accessible member record.",
      };
    }

    if (isOwnerGymWide) {
      return {
        rowId: row.rowId,
        normalizedPhone: row.normalizedPhone,
        status: "confirmed_absent",
        reason: "Not found anywhere in gym; safe to retry import.",
      };
    }

    return {
      rowId: row.rowId,
      normalizedPhone: row.normalizedPhone,
      status: "unverified",
      reason:
        "Not visible in your branch — safe to retry without duplicates.",
    };
  });
}

const FEE_MISMATCH_PATTERN = /amounts don't add up|opening amounts do not reconcile|cannot exceed amount to pay/i;

export function isFeeMismatchReason(reasons: readonly string[]): boolean {
  return reasons.some((r) => FEE_MISMATCH_PATTERN.test(r));
}

export function isInFileDuplicateReason(reasons: readonly string[]): boolean {
  return reasons.some((r) => /duplicate phone number within this import file/i.test(r));
}

/**
 * Pure batch validator shared by client preview rendering and tests.
 * Preserves every row's original `rowId`.
 */
export function validateMigrationRows(params: {
  inputs: ReadonlyArray<ParsedMigrationRowInput>;
  activePlans: readonly ActiveBranchPlanRef[];
  planMappings?: Record<string, string>;
  excludedIds?: ReadonlySet<string>;
  existingDbPhones?: ReadonlySet<string>;
  todayIST?: string;
  useJoiningDateAsStart?: boolean;
}): ValidatedMigrationRow[] {
  const {
    inputs,
    activePlans,
    planMappings,
    excludedIds = new Set(),
    existingDbPhones = new Set(),
    todayIST = getTodayIST(),
    useJoiningDateAsStart = false,
  } = params;

  const seenPhones = new Map<string, number>();

  return inputs.map((input, i) => {
    const raw = input.raw;
    const isExcluded = excludedIds.has(input.rowId);
    const reasons: string[] = [];
    const warnings: string[] = [];
    const autoNotes: string[] = [];
    let isInFileDuplicate = false;
    let durationBucketGroup: PlanDurationBucket | null = null;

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

    // Only fall back to WhatsApp when Phone is blank (never override an invalid non-empty Phone)
    const effectivePhoneRaw = resolveEffectivePrimaryPhone(raw);
    const phoneRes = normalizeIndianPhone(effectivePhoneRaw);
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

        // Strict date priority (NO silent fallback to todayIST):
        // 1. Explicit Start Date -> use directly
        // 2. Start blank + Expiry present -> back-calculate inclusive Expiry - (durationDays - 1)
        // 3. Both blank + Joining Date present -> require opt-in useJoiningDateAsStart
        // 4. All blank -> Not Imported ("Missing start date for membership")
        if (!startDate) {
          if (endDate) {
            startDate = subtractDaysInclusiveIST(endDate, planRes.plan.duration_days);
            const msg = "Start date auto-calculated from expiry date";
            warnings.push(msg);
            autoNotes.push(`Start date back-calculated: ${startDate}`);
          } else if (joiningDate) {
            if (useJoiningDateAsStart) {
              startDate = joiningDate;
              warnings.push("Start date derived from joining date");
              autoNotes.push("Start date set from Joining Date");
            } else {
              reasons.push(
                "Needs confirmation: no Start or Expiry Date provided (confirm using Joining Date as Start Date)"
              );
            }
          } else {
            reasons.push("Missing start date for membership");
          }
        }
        if (!endDate && startDate) {
          endDate = addDaysInclusiveIST(startDate, planRes.plan.duration_days);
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
      Boolean(raw.opening_due_amount) ||
      Boolean(raw.payment_status)
    ) {
      if (startDate && endDate && endDate >= startDate) {
        const spanDays = diffDaysInclusiveIST(startDate, endDate);
        const inferredBucket = spanDays !== null ? getBucketForDuration(spanDays) : null;
        if (inferredBucket) {
          durationBucketGroup = inferredBucket;
          reasons.push(
            `Needs Plan: duration matches ${inferredBucket} (${spanDays} days) — map a plan before importing`
          );
        } else {
          reasons.push(
            "Membership Plan is required when membership dates or fee amounts are entered"
          );
        }
      } else {
        reasons.push(
          "Membership Plan is required when membership dates or fee amounts are entered"
        );
      }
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

    // Non-blocking warning when agreed/triangulated fee differs from plan price (allows discounts/custom fees)
    if (
      fin.errors.length === 0 &&
      fin.agreedFee !== null &&
      matchedPlanPrice !== null &&
      Math.round(fin.agreedFee * 100) !== Math.round(matchedPlanPrice * 100)
    ) {
      warnings.push(
        `Fee ₹${fin.agreedFee.toLocaleString("en-IN")} differs from plan price ₹${matchedPlanPrice.toLocaleString("en-IN")}`
      );
    }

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
      warnings: status === "VALID" ? warnings : [],
      autoNotes,
      isInFileDuplicate,
      hasFeeMismatch: isFeeMismatchReason(reasons),
      durationBucketGroup,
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
