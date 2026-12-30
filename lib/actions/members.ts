"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { assertQuickMigrationBranchAccess } from "@/lib/auth/migration-access";
import {
  getTodayIST,
  normalizeIndianPhone,
} from "@/lib/utils";
import {
  isMissingMemberExtendedColumnError,
  isValidCalendarISODate,
} from "@/lib/member-form-utils";
import { roundMoney } from "@/lib/utils/membership-dues";
import {
  addDaysInclusiveIST,
  buildNotesWithSecondaryWhatsApp,
  diffDaysInclusiveIST,
  MAX_IMPORT_JSON_BYTES,
  MAX_IMPORT_ROWS,
  type MigrationFieldKey,
  type MigrationRawRecord,
  type ParsedMigrationRowInput,
  parsePaymentStatusHint,
  parseSmartMigrationDate,
  parseSmartMigrationMoney,
  resolveEffectivePrimaryPhone,
  resolveMigrationHeaderField,
  subtractDaysInclusiveIST,
  triangulateOpeningFinancials,
} from "@/lib/migration/spreadsheet";
import {
  type ActiveBranchPlanRef,
  detectPlanIntent,
  getBucketForDuration,
  inferDefaultPriceForBucket,
  normalizePlanKey,
  type PlanDurationBucket,
  type PlanResolutionSource,
  resolvePlanForRow,
  STANDARD_MIGRATION_PLANS,
} from "@/lib/migration/plan-intent";
import {
  classifyReconciliationRows,
  type ReconciliationRowInput,
  type ReconciliationRowResult,
} from "@/lib/migration/row-validator";

function revalidateGymWorkflowPaths(gymId: string, memberId?: string): void {
  const routes = [
    `/app/${gymId}/dashboard`,
    `/app/${gymId}/members`,
    `/app/${gymId}/memberships`,
    `/app/${gymId}/attendance`,
    `/app/${gymId}/payments`,
    `/app/${gymId}/follow-ups`,
    `/app/${gymId}/reports`,
  ];
  for (const route of routes) {
    revalidatePath(route);
  }
  if (memberId) {
    revalidatePath(`/app/${gymId}/members/${memberId}`);
  }
}

function normalizeStoredPhoneDigits(rawPhone: string | null | undefined): string {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits;
}

const quickEnrollMemberSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters"),
  phone: z.string().trim().min(10, "Phone must be at least 10 digits"),
  email: z.string().trim().email("Invalid email").optional().or(z.literal("")),
  notes: z.string().trim().max(500, "Notes too long").optional().nullable(),
  joiningDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid joining date format")
    .optional()
    .nullable()
    .or(z.literal("")),
  gender: z.enum(["male", "female", "other"]).optional().nullable(),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date of birth format")
    .optional()
    .nullable()
    .or(z.literal("")),
  address: z.string().trim().max(300, "Address cannot exceed 300 characters").optional().nullable(),
  emergencyContactName: z.string().trim().max(100, "Emergency contact name too long").optional().nullable(),
  emergencyContactPhone: z.string().trim().max(25, "Emergency contact phone too long").optional().nullable(),
  avatarUrl: z.string().trim().max(2048, "Invalid avatar URL").optional().nullable(),
  allowSharedPhone: z.boolean().optional().default(false),
  paymentIdempotencyKey: z.string().min(1).max(255).optional().nullable(),
  // Optional plan assignment during quick enroll
  planId: z.string().uuid("Invalid plan ID").optional().nullable(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid start date format").optional(),
  amountPaid: z.number().min(0, "Amount paid cannot be negative").optional(),
  discount: z.number().min(0, "Discount cannot be negative").optional().default(0),
  paymentMethod: z.enum(["cash", "upi", "card", "bank_transfer", "cheque", "other"]).default("cash"),
});

export type QuickEnrollMemberInput = z.input<typeof quickEnrollMemberSchema>;

export async function quickEnrollMemberAction(input: QuickEnrollMemberInput) {
  try {
    const validated = quickEnrollMemberSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "members:manage",
      targetBranchId: validated.branchId,
    });

    const supabase = await createClient();

    const phoneRes = normalizeIndianPhone(validated.phone);
    if (!phoneRes.isValid) {
      return { success: false, error: phoneRes.error || "Please enter a valid phone number" };
    }
    const normalizedPhone = phoneRes.phone;

    const todayIST = getTodayIST();
    const resolvedJoiningDate = validated.joiningDate?.trim() || null;
    if (resolvedJoiningDate) {
      if (!isValidCalendarISODate(resolvedJoiningDate)) {
        return { success: false, error: "Invalid joining date" };
      }
      if (resolvedJoiningDate > todayIST) {
        return { success: false, error: "Joining date cannot be in the future" };
      }
    }

    const resolvedDob = validated.dateOfBirth?.trim() || null;
    if (resolvedDob) {
      if (!isValidCalendarISODate(resolvedDob)) {
        return { success: false, error: "Invalid date of birth" };
      }
      if (resolvedDob > todayIST) {
        return { success: false, error: "Date of birth cannot be in the future" };
      }
    }

    let normalizedEmergencyPhone: string | null = null;
    if (validated.emergencyContactPhone?.trim()) {
      const emPhoneRes = normalizeIndianPhone(validated.emergencyContactPhone.trim());
      if (!emPhoneRes.isValid) {
        return {
          success: false,
          error: emPhoneRes.error || "Please enter a valid emergency contact phone number",
        };
      }
      normalizedEmergencyPhone = emPhoneRes.phone;
    }

    const discount = roundMoney(validated.discount || 0);
    const amountPaid =
      validated.amountPaid !== undefined && validated.amountPaid !== null
        ? roundMoney(validated.amountPaid)
        : 0;
    if (amountPaid > 0 && !hasCapability(context.role, "payments:record")) {
      return { success: false, error: "Permission denied: Missing 'payments:record' capability" };
    }

    // Atomic transactional enrollment RPC sharing pg_advisory_xact_lock with quick_import_members_v1
    const { data: rpcRaw, error: rpcErr } = await supabase.rpc("quick_enroll_member_v1", {
      p_gym_id: context.gymId,
      p_branch_id: validated.branchId,
      p_full_name: validated.fullName,
      p_phone: normalizedPhone,
      p_email: validated.email || null,
      p_notes: validated.notes || null,
      p_joining_date: resolvedJoiningDate,
      p_plan_id: validated.planId || null,
      p_start_date: validated.startDate || null,
      p_discount: discount,
      p_amount_paid: amountPaid,
      p_payment_method: validated.paymentMethod,
      p_token_hash: null,
      p_allow_duplicate_phone: Boolean(validated.allowSharedPhone),
      p_payment_idempotency_key: validated.paymentIdempotencyKey?.trim() || null,
    });

    if (rpcErr) {
      return { success: false, error: `Failed to enroll member: ${rpcErr.message}` };
    }

    const rpcResult = (rpcRaw || {}) as {
      success?: boolean;
      code?: string;
      error?: string;
      is_duplicate?: boolean;
      member_id?: string | null;
      membership_id?: string | null;
      payment_id?: string | null;
      plan_name?: string | null;
      plan_price?: number | null;
      duration_days?: number | null;
      start_date?: string | null;
      end_date?: string | null;
      pending_dues?: number | null;
    };

    if (!rpcResult.success || !rpcResult.member_id) {
      return JSON.parse(
        JSON.stringify({
          success: false,
          code: rpcResult.code || null,
          error: rpcResult.error || "Failed to enroll member.",
        })
      );
    }

    const memberId = rpcResult.member_id;
    const membershipId = rpcResult.membership_id || null;
    const pendingDues = Number(rpcResult.pending_dues ?? 0);

    const isDuplicateRetry = Boolean(rpcResult.is_duplicate);

    let extendedFieldsPendingMigration = false;
    if (!isDuplicateRetry) {
      const extendedPayload: Record<string, string | null> = {};
      if (validated.gender) extendedPayload.gender = validated.gender;
      if (resolvedDob) extendedPayload.date_of_birth = resolvedDob;
      if (validated.address?.trim()) extendedPayload.address = validated.address.trim();
      if (validated.emergencyContactName?.trim()) {
        extendedPayload.emergency_contact_name = validated.emergencyContactName.trim();
      }
      if (normalizedEmergencyPhone) {
        extendedPayload.emergency_contact_phone = normalizedEmergencyPhone;
      }

      if (Object.keys(extendedPayload).length > 0) {
        const { error: extError } = await supabase
          .from("members")
          .update(extendedPayload)
          .eq("id", memberId);

        if (extError && isMissingMemberExtendedColumnError(extError)) {
          extendedFieldsPendingMigration = true;
        }
      }
    }

    const { data: gymData } = await supabase
      .from("gyms")
      .select("name")
      .eq("id", context.gymId)
      .single();
    const gymName = gymData?.name || "the gym";
    const inviteUrl = "";

    const waPhone = normalizedPhone.length === 10 ? `91${normalizedPhone}` : normalizedPhone;
    let waMessage =
      `👋 Hello ${validated.fullName.trim()}!\n\n` +
      `Welcome to *${gymName}*! 🎉\n` +
      `Your member profile has been registered successfully.\n`;

    if (rpcResult.plan_name && rpcResult.start_date && rpcResult.end_date) {
      waMessage +=
        `\n📋 *Membership Details:*\n` +
        `• Plan: ${rpcResult.plan_name}\n` +
        `• Validity: ${rpcResult.start_date} to ${rpcResult.end_date} (${rpcResult.duration_days ?? 30} days)\n` +
        `• Plan Fee: ₹${Number(rpcResult.plan_price ?? 0).toFixed(2)}\n`;

      if (discount > 0) {
        waMessage += `• Discount: -₹${discount.toFixed(2)}\n`;
      }
      if (amountPaid > 0) {
        waMessage += `• Amount Paid: ₹${amountPaid.toFixed(2)} (${validated.paymentMethod.toUpperCase()})\n`;
      }
      if (pendingDues > 0) {
        waMessage += `• Pending Dues: ₹${pendingDues.toFixed(2)}\n`;
      } else {
        waMessage += `• Payment Status: Paid in Full ✅\n`;
      }
    }

    if (inviteUrl) {
      waMessage +=
        `\n📲 *Member Portal & Digital Pass:*\n` +
        `Track workouts, check-in history, and receipts here:\n` +
        `${inviteUrl}\n`;
    }
    waMessage += `\nSee you at the gym! 💪`;

    const waShareUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(waMessage)}`;

    revalidateGymWorkflowPaths(context.gymId, memberId);

    return JSON.parse(
      JSON.stringify({
        success: true,
        isDuplicate: isDuplicateRetry,
        memberId,
        membershipId,
        paymentId: rpcResult.payment_id || null,
        inviteUrl: inviteUrl || null,
        waShareUrl: waShareUrl || null,
        pendingDues,
        extendedFieldsPendingMigration,
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}

const updateMemberSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  memberId: z.string().uuid("Invalid member ID"),
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters"),
  phone: z.string().trim().min(10, "Phone must be at least 10 digits"),
  email: z.string().trim().email("Invalid email").optional().or(z.literal("")),
  branchId: z.string().uuid("Invalid branch ID"),
  status: z.enum(["active", "inactive", "suspended"]).default("active"),
  notes: z.string().trim().max(500, "Notes too long").optional().nullable(),
  joiningDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid joining date format")
    .optional()
    .nullable()
    .or(z.literal("")),
  avatarUrl: z.string().trim().max(2048, "Invalid avatar URL").optional().nullable(),
  gender: z.enum(["male", "female", "other"]).optional().nullable(),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date of birth format")
    .optional()
    .nullable()
    .or(z.literal("")),
  address: z.string().trim().max(300, "Address cannot exceed 300 characters").optional().nullable(),
  emergencyContactName: z.string().trim().max(100, "Emergency contact name too long").optional().nullable(),
  emergencyContactPhone: z.string().trim().max(25, "Emergency contact phone too long").optional().nullable(),
});

export type UpdateMemberInput = z.input<typeof updateMemberSchema>;

export async function updateMemberAction(input: UpdateMemberInput) {
  try {
    const validated = updateMemberSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "members:manage",
      targetBranchId: validated.branchId,
    });

    const phoneRes = normalizeIndianPhone(validated.phone);
    if (!phoneRes.isValid) {
      return { success: false, error: phoneRes.error || "Please enter a valid phone number" };
    }

    const todayIST = getTodayIST();
    const resolvedJoiningDate =
      validated.joiningDate === undefined
        ? undefined
        : validated.joiningDate?.trim() || null;
    if (resolvedJoiningDate) {
      if (!isValidCalendarISODate(resolvedJoiningDate)) {
        return { success: false, error: "Invalid joining date" };
      }
      if (resolvedJoiningDate > todayIST) {
        return { success: false, error: "Joining date cannot be in the future" };
      }
    }

    const resolvedDob =
      validated.dateOfBirth === undefined
        ? undefined
        : validated.dateOfBirth?.trim() || null;
    if (resolvedDob) {
      if (!isValidCalendarISODate(resolvedDob)) {
        return { success: false, error: "Invalid date of birth" };
      }
      if (resolvedDob > todayIST) {
        return { success: false, error: "Date of birth cannot be in the future" };
      }
    }

    let resolvedEmergencyPhone: string | null | undefined =
      validated.emergencyContactPhone === undefined
        ? undefined
        : validated.emergencyContactPhone?.trim() || null;
    if (resolvedEmergencyPhone) {
      const emPhoneRes = normalizeIndianPhone(resolvedEmergencyPhone);
      if (!emPhoneRes.isValid) {
        return {
          success: false,
          error: emPhoneRes.error || "Please enter a valid emergency contact phone number",
        };
      }
      resolvedEmergencyPhone = emPhoneRes.phone;
    }

    const supabase = await createClient();

    // Check for phone collision with another member in this gym
    const { data: existingMember, error: existingErr } = await supabase
      .from("members")
      .select("id, full_name, branches!inner(gym_id)")
      .eq("branches.gym_id", context.gymId)
      .eq("phone", phoneRes.phone)
      .neq("id", validated.memberId)
      .maybeSingle();

    if (existingErr) {
      return { success: false, error: `Failed to verify member phone: ${existingErr.message}` };
    }

    if (existingMember) {
      return {
        success: false,
        error: `A member with phone number ${phoneRes.phone} already exists (${existingMember.full_name}).`,
      };
    }

    const coreUpdate: Record<string, string | null> = {
      full_name: validated.fullName,
      phone: phoneRes.phone,
      email: validated.email || null,
      branch_id: validated.branchId,
      status: validated.status,
      notes: validated.notes || null,
      updated_at: new Date().toISOString(),
    };
    if (resolvedJoiningDate !== undefined) {
      coreUpdate.joining_date = resolvedJoiningDate;
    }

    const extendedUpdate: Record<string, string | null> = {};
    if (validated.gender !== undefined) {
      extendedUpdate.gender = validated.gender ?? null;
    }
    if (resolvedDob !== undefined) {
      extendedUpdate.date_of_birth = resolvedDob;
    }
    if (validated.address !== undefined) {
      extendedUpdate.address = validated.address?.trim() || null;
    }
    if (validated.emergencyContactName !== undefined) {
      extendedUpdate.emergency_contact_name =
        validated.emergencyContactName?.trim() || null;
    }
    if (resolvedEmergencyPhone !== undefined) {
      extendedUpdate.emergency_contact_phone = resolvedEmergencyPhone;
    }

    const hasNonEmptyExtendedWrite = Object.values(extendedUpdate).some(
      (val) => val !== null && val !== ""
    );

    const { error } = await supabase
      .from("members")
      .update({ ...coreUpdate, ...extendedUpdate })
      .eq("id", validated.memberId);

    if (error) {
      if (
        Object.keys(extendedUpdate).length > 0 &&
        isMissingMemberExtendedColumnError(error)
      ) {
        if (hasNonEmptyExtendedWrite) {
          return {
            success: false,
            error:
              "Gender, Date of Birth, Address, and Emergency Contact require the pending Supabase column migration before saving.",
          };
        }

        const { error: fallbackErr } = await supabase
          .from("members")
          .update(coreUpdate)
          .eq("id", validated.memberId);

        if (fallbackErr) {
          return { success: false, error: fallbackErr.message };
        }
      } else {
        return { success: false, error: error.message };
      }
    }

    revalidateGymWorkflowPaths(context.gymId, validated.memberId);

    return JSON.parse(JSON.stringify({ success: true }));
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}

const renewMembershipSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  memberId: z.string().uuid("Invalid member ID"),
  planId: z.string().uuid("Invalid plan ID"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format").optional(),
  amountPaid: z.number().min(0, "Amount paid cannot be negative").default(0),
  discount: z.number().min(0, "Discount cannot be negative").optional().default(0),
  paymentMethod: z.enum(["cash", "upi", "card", "bank_transfer", "cheque", "other"]).default("cash"),
  notes: z.string().trim().max(500, "Notes too long").optional().nullable(),
  paymentIdempotencyKey: z.string().trim().min(1).max(255),
});

export type RenewMembershipInput = z.input<typeof renewMembershipSchema>;

export async function renewMembershipAction(input: RenewMembershipInput) {
  try {
    const validated = renewMembershipSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "members:manage",
      targetBranchId: validated.branchId,
    });

    const supabase = await createClient();

    // 0. Verify member belongs to destination branch & gym
    const { data: memberRow, error: memberErr } = await supabase
      .from("members")
      .select("id, branch_id, branches!inner(gym_id)")
      .eq("id", validated.memberId)
      .maybeSingle();

    if (memberErr || !memberRow) {
      return { success: false, error: "Member not found" };
    }
    const memberGymId = (memberRow.branches as unknown as { gym_id?: string } | null)?.gym_id;
    if (memberRow.branch_id !== validated.branchId || (memberGymId && memberGymId !== context.gymId)) {
      return { success: false, error: "Member does not belong to the selected branch" };
    }

    // 1. Fetch plan
    const { data: plan, error: planErr } = await supabase
      .from("membership_plans")
      .select("id, name, duration_days, price, is_active, branch_id")
      .eq("id", validated.planId)
      .single();

    if (planErr || !plan) {
      return { success: false, error: "Membership plan not found" };
    }

    if (!plan.is_active) {
      return { success: false, error: "Cannot renew with an inactive membership plan" };
    }

    if (plan.branch_id && plan.branch_id !== validated.branchId) {
      return { success: false, error: "Selected plan does not belong to the member branch" };
    }

    const planPrice = Number(plan.price);
    const discount = roundMoney(validated.discount || 0);
    if (discount > planPrice) {
      return { success: false, error: "Discount cannot exceed plan price" };
    }
    const agreedFee = Math.max(0, roundMoney(planPrice - discount));
    const amountPaid = roundMoney(validated.amountPaid || 0);
    if (amountPaid > 0 && !hasCapability(context.role, "payments:record")) {
      return { success: false, error: "Permission denied: Missing 'payments:record' capability" };
    }
    if (amountPaid > agreedFee) {
      return {
        success: false,
        error: `Amount paid (₹${amountPaid}) exceeds agreed renewal fee (₹${agreedFee})`,
      };
    }

    if (typeof supabase.rpc !== "function") {
      return {
        success: false,
        error: "Membership renewal service is temporarily unavailable.",
      };
    }

    const renewalNote = validated.notes?.trim()
      ? validated.notes.trim()
      : discount > 0
      ? `Renewed with ${plan.name} (Discount: ₹${discount})`
      : null;

    const { data: rpcRaw, error: rpcErr } = await supabase.rpc("renew_membership_v1", {
      p_gym_id: context.gymId,
      p_branch_id: validated.branchId,
      p_member_id: validated.memberId,
      p_plan_id: plan.id,
      p_start_date: validated.startDate || null,
      p_discount: discount,
      p_amount_paid: amountPaid,
      p_payment_method: validated.paymentMethod,
      p_payment_date: null, // Let the RPC resolve IST today on the first attempt only.
      p_notes: renewalNote,
      p_idempotency_key: validated.paymentIdempotencyKey,
    });

    if (rpcErr) {
      return { success: false, error: `Failed to renew membership: ${rpcErr.message}` };
    }

    if (!rpcRaw || typeof rpcRaw !== "object") {
      return {
        success: false,
        error: "Membership renewal service returned an unexpected response.",
      };
    }

    const rpcObj = rpcRaw as {
      success?: boolean;
      error?: string;
      is_duplicate?: boolean;
      membership_id?: string | null;
      payment_id?: string | null;
      payment_date?: string | null;
      start_date?: string | null;
      end_date?: string | null;
      agreed_fee?: number | null;
      plan_name?: string | null;
      stacked?: boolean | null;
    };

    if (
      rpcObj.success !== true ||
      typeof rpcObj.membership_id !== "string" ||
      !rpcObj.membership_id
    ) {
      return {
        success: false,
        error: rpcObj.error || "Failed to renew membership.",
      };
    }

    revalidateGymWorkflowPaths(context.gymId, validated.memberId);

    return JSON.parse(
      JSON.stringify({
        success: true,
        isDuplicate: Boolean(rpcObj.is_duplicate),
        membershipId: rpcObj.membership_id,
        paymentId: rpcObj.payment_id || null,
        paymentDate: rpcObj.payment_date || null,
        startDate: rpcObj.start_date || null,
        endDate: rpcObj.end_date || null,
        agreedFee:
          rpcObj.agreed_fee !== undefined && rpcObj.agreed_fee !== null
            ? Number(rpcObj.agreed_fee)
            : agreedFee,
        planName: rpcObj.plan_name || plan.name,
        stacked: Boolean(rpcObj.stacked),
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}

// ============================================================================
// Decision 04 / Batch QM-01: Quick Member Migration Actions
// ============================================================================

export type ImportRowStatus = "VALID" | "ALREADY_EXISTS" | "INVALID";

export interface PreviewImportRow {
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
  status: ImportRowStatus;
  reasons: string[];
  warnings?: string[];
  autoNotes?: string[];
  durationBucketGroup?: PlanDurationBucket | null;
}

export interface DetectedPlanSummary {
  normalizedKey: string;
  rawLabel: string;
  rowCount: number;
  source: PlanResolutionSource;
  matchedPlanId: string | null;
  matchedPlanName: string | null;
  suggestedBucket: PlanDurationBucket | null;
  suggestedPlanName: string | null;
  suggestedPrice: number | null;
}

export interface StandardPlanCreateInput {
  bucket: PlanDurationBucket;
  name: string;
  durationDays: number;
  price: number;
}

export interface BulkImportPreviewResult {
  success: boolean;
  requiresPlanCreation?: boolean;
  activePlans?: ActiveBranchPlanRef[];
  detectedPlans?: DetectedPlanSummary[];
  suggestedStandardPlans?: StandardPlanCreateInput[];
  summary: {
    totalRows: number;
    validCount: number;
    readyWithMembership: number;
    readyWithPendingDues: number;
    pendingDuesTotal: number;
    readyUnassigned: number;
    alreadyExistsCount: number;
    invalidCount: number;
    unmatchedPlanCount: number;
    expiredCount: number;
    upcomingCount: number;
    unknownFinancialCount: number;
    warningsCount?: number;
  };
  rows: PreviewImportRow[];
  canProceed: boolean;
  error?: string;
}

export interface BulkImportRowPayload {
  rowId: string;
  rowIndex: number;
  sourceRowNumber: number;
  raw: MigrationRawRecord;
  full_name: string;
  phone: string;
  email: string | null;
  notes: string | null;
  joining_date: string | null;
  plan_id: string | null;
  start_date: string | null;
  end_date: string | null;
  agreed_fee: number | null;
  opening_paid_amount: number | null;
  opening_due_amount: number | null;
}

export interface BulkImportRowExecutionOutcome {
  rowIndex: number;
  sourceRowNumber: number;
  rowId: string;
  status: "imported" | "already_imported" | "skipped" | "failed";
  memberId?: string;
  reason?: string;
  code?: string;
  raw: MigrationRawRecord;
}

export interface BulkImportExecutionResult {
  success: boolean;
  importedCount: number;
  alreadyImportedCount: number;
  skippedCount: number;
  failedCount: number;
  durationMs: number;
  payloadBytes?: number;
  rowResults: BulkImportRowExecutionOutcome[];
  failedRows: Array<{
    rowIndex: number;
    sourceRowNumber: number;
    rowId: string;
    phone: string;
    reason: string;
    raw: MigrationRawRecord;
  }>;
  errors?: Array<{ row: number; phone: string; error: string }>;
  error?: string;
}

function emptyPreviewSummary(): BulkImportPreviewResult["summary"] {
  return {
    totalRows: 0,
    validCount: 0,
    readyWithMembership: 0,
    readyWithPendingDues: 0,
    pendingDuesTotal: 0,
    readyUnassigned: 0,
    alreadyExistsCount: 0,
    invalidCount: 0,
    unmatchedPlanCount: 0,
    expiredCount: 0,
    upcomingCount: 0,
    unknownFinancialCount: 0,
  };
}

function normalizeIncomingPreviewInput(
  input: unknown,
  fallbackIndex: number
): ParsedMigrationRowInput {
  if (
    input &&
    typeof input === "object" &&
    "raw" in input &&
    "rowId" in input &&
    typeof (input as { raw: unknown }).raw === "object" &&
    (input as { raw: unknown }).raw !== null
  ) {
    const typed = input as ParsedMigrationRowInput;
    return {
      rowId:
        typeof typed.rowId === "string" && typed.rowId.trim()
          ? typed.rowId.trim()
          : crypto.randomUUID(),
      sourceRowNumber: Number(typed.sourceRowNumber) || fallbackIndex + 2,
      raw: {
        full_name: String(typed.raw.full_name ?? "").trim(),
        phone: String(typed.raw.phone ?? "").trim(),
        email: String(typed.raw.email ?? "").trim(),
        joining_date: String(typed.raw.joining_date ?? "").trim(),
        plan_name: String(typed.raw.plan_name ?? "").trim(),
        start_date: String(typed.raw.start_date ?? "").trim(),
        expiry_date: String(typed.raw.expiry_date ?? "").trim(),
        agreed_fee: String(typed.raw.agreed_fee ?? "").trim(),
        opening_paid_amount: String(typed.raw.opening_paid_amount ?? "").trim(),
        opening_due_amount: String(typed.raw.opening_due_amount ?? "").trim(),
        payment_status: String(typed.raw.payment_status ?? "").trim(),
        notes: String(typed.raw.notes ?? "").trim(),
        ...(typed.raw.whatsapp_number !== undefined
          ? { whatsapp_number: String(typed.raw.whatsapp_number ?? "").trim() }
          : {}),
      },
      dateErrors: typed.dateErrors,
      amountErrors: typed.amountErrors,
    };
  }

  // Fallback mapping for generic keyed records (e.g., direct server tests)
  const rawRecord =
    input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const mapped: Record<MigrationFieldKey, string> = {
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

  for (const [k, v] of Object.entries(rawRecord)) {
    const field = resolveMigrationHeaderField(k);
    if (!field) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === "number" && field === "phone") {
      mapped[field] = Number.isFinite(v) ? String(v) : "";
    } else if (!mapped[field]) {
      mapped[field] = String(v).trim();
    }
  }

  return {
    rowId: crypto.randomUUID(),
    sourceRowNumber: fallbackIndex + 2,
    raw: mapped,
  };
}

function formatPlanLookupKey(planName: string): string {
  return planName.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function createStandardMigrationPlansAction(
  gymId: string,
  branchId: string,
  plansToCreate: StandardPlanCreateInput[]
): Promise<{
  success: boolean;
  createdCount: number;
  activePlans: ActiveBranchPlanRef[];
  error?: string;
}> {
  try {
    if (!gymId || !branchId) {
      return { success: false, createdCount: 0, activePlans: [], error: "Gym ID and Branch ID are required." };
    }
    const context = await getAuthorizedActionContext({ gymId });
    assertQuickMigrationBranchAccess(context, branchId);

    if (!Array.isArray(plansToCreate) || plansToCreate.length === 0) {
      return { success: false, createdCount: 0, activePlans: [], error: "No plans specified." };
    }

    const supabase = await createClient();
    const { data: branchRow, error: branchErr } = await supabase
      .from("branches")
      .select("id, is_active")
      .eq("id", branchId)
      .eq("gym_id", context.gymId)
      .eq("is_active", true)
      .maybeSingle();

    if (branchErr || !branchRow) {
      return {
        success: false,
        createdCount: 0,
        activePlans: [],
        error: branchErr?.message || "Destination branch is inactive or not permitted.",
      };
    }

    const { data: existingData, error: existingErr } = await supabase
      .from("membership_plans")
      .select("id, name, price, duration_days, is_active")
      .eq("branch_id", branchId)
      .eq("is_active", true);

    if (existingErr) {
      return {
        success: false,
        createdCount: 0,
        activePlans: [],
        error: `Could not read existing plans: ${existingErr.message}`,
      };
    }

    const existing = (existingData || []).map((p) => ({
      id: p.id,
      name: p.name,
      price: Number(p.price),
      duration_days: Number(p.duration_days),
    }));
    const existingKeys = new Set(existing.map((p) => normalizePlanKey(p.name)));

    let createdCount = 0;
    for (const planInput of plansToCreate) {
      const def = STANDARD_MIGRATION_PLANS.find((s) => s.bucket === planInput.bucket);
      if (!def) continue;
      const safeName = (planInput.name || def.name).trim();
      const safePrice =
        Number.isFinite(planInput.price) && planInput.price >= 0
          ? roundMoney(planInput.price)
          : def.fallbackPrice;
      const safeDuration =
        Number.isInteger(planInput.durationDays) && planInput.durationDays > 0
          ? planInput.durationDays
          : def.durationDays;

      const normName = normalizePlanKey(safeName);
      const alreadyExists =
        existingKeys.has(normName) ||
        existing.some(
          (p) => p.duration_days >= def.minDays && p.duration_days <= def.maxDays
        );
      if (alreadyExists) continue;

      const { data: inserted, error: insertErr } = await supabase
        .from("membership_plans")
        .insert({
          branch_id: branchId,
          name: safeName,
          duration_days: safeDuration,
          price: safePrice,
          is_active: true,
        })
        .select("id, name, price, duration_days")
        .single();

      if (insertErr) {
        return {
          success: false,
          createdCount,
          activePlans: existing,
          error: `Failed creating '${safeName}': ${insertErr.message}`,
        };
      }
      if (inserted) {
        existingKeys.add(normName);
        existing.push({
          id: inserted.id,
          name: inserted.name,
          price: Number(inserted.price),
          duration_days: Number(inserted.duration_days),
        });
        createdCount += 1;
      }
    }

    revalidateGymWorkflowPaths(context.gymId);
    return { success: true, createdCount, activePlans: existing };
  } catch (err: unknown) {
    return {
      success: false,
      createdCount: 0,
      activePlans: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function previewBulkImportMembersAction(
  gymId: string,
  branchId: string,
  rawRows: Array<ParsedMigrationRowInput | Record<string, unknown>>,
  planMappings?: Record<string, string>,
  options?: { useJoiningDateAsStart?: boolean }
): Promise<BulkImportPreviewResult> {
  const useJoiningDateAsStart = options?.useJoiningDateAsStart === true;
  try {
    if (!gymId || !branchId) {
      return {
        success: false,
        summary: emptyPreviewSummary(),
        rows: [],
        canProceed: false,
        error: "Gym ID and destination Branch ID are required.",
      };
    }

    const context = await getAuthorizedActionContext({ gymId });
    assertQuickMigrationBranchAccess(context, branchId);

    if (!Array.isArray(rawRows) || rawRows.length === 0) {
      return {
        success: false,
        summary: emptyPreviewSummary(),
        rows: [],
        canProceed: false,
        error: "Upload a spreadsheet with at least one member record.",
      };
    }

    if (rawRows.length > MAX_IMPORT_ROWS) {
      return {
        success: false,
        summary: {
          ...emptyPreviewSummary(),
          totalRows: rawRows.length,
          invalidCount: rawRows.length,
        },
        rows: [],
        canProceed: false,
        error: `Maximum batch limit is ${MAX_IMPORT_ROWS} rows per import.`,
      };
    }

    const supabase = await createClient();

    // 1. Verify active destination branch and fetch active membership plans
    const [{ data: branchRow, error: branchErr }, { data: plansData, error: plansErr }] =
      await Promise.all([
        supabase
          .from("branches")
          .select("id, name, is_active")
          .eq("id", branchId)
          .eq("gym_id", context.gymId)
          .eq("is_active", true)
          .maybeSingle(),
        supabase
          .from("membership_plans")
          .select("id, name, price, duration_days, is_active")
          .eq("branch_id", branchId)
          .eq("is_active", true),
      ]);

    if (branchErr || !branchRow) {
      return {
        success: false,
        summary: emptyPreviewSummary(),
        rows: [],
        canProceed: false,
        error: branchErr?.message || "Destination branch is inactive or not permitted.",
      };
    }

    if (plansErr) {
      return {
        success: false,
        summary: emptyPreviewSummary(),
        rows: [],
        canProceed: false,
        error: `Failed to verify destination branch membership plans: ${plansErr.message}`,
      };
    }

    const activePlans: ActiveBranchPlanRef[] = (plansData || []).map((p) => ({
      id: p.id,
      name: p.name,
      price: Number(p.price),
      duration_days: Number(p.duration_days),
    }));
    const hasZeroActivePlans = activePlans.length === 0;

    // Normalize incoming user override keys
    const normalizedOverrides: Record<string, string> = {};
    if (planMappings) {
      for (const [k, v] of Object.entries(planMappings)) {
        if (k && v) normalizedOverrides[normalizePlanKey(k)] = v;
      }
    }

    // Pre-pass: normalize all inputs and gather observed prices per intent bucket
    const normalizedInputs = rawRows.map((row, idx) =>
      normalizeIncomingPreviewInput(row, idx)
    );
    const observedPricesByBucket = new Map<PlanDurationBucket, number[]>();
    for (const ni of normalizedInputs) {
      const intent = detectPlanIntent(ni.raw.plan_name);
      if (!intent.bucket) continue;
      const feeParsed = ni.raw.agreed_fee
        ? parseSmartMigrationMoney(ni.raw.agreed_fee)
        : null;
      const candidatePrice =
        feeParsed?.valid && feeParsed.amount && feeParsed.amount > 0
          ? feeParsed.amount
          : intent.extractedPriceHint;
      if (candidatePrice && candidatePrice > 0) {
        const arr = observedPricesByBucket.get(intent.bucket) || [];
        arr.push(candidatePrice);
        observedPricesByBucket.set(intent.bucket, arr);
      }
    }

    const detectedPlanMap = new Map<string, DetectedPlanSummary>();
    const todayIST = getTodayIST();
    const seenPhonesInFile = new Map<string, number>();
    const previewRows: PreviewImportRow[] = [];
    const validCandidatePhones: string[] = [];

    for (let i = 0; i < normalizedInputs.length; i++) {
      const normalizedInput = normalizedInputs[i];
      const raw = normalizedInput.raw;
      const reasons: string[] = [];
      const warnings: string[] = [];
      const autoNotes: string[] = [];
      let durationBucketGroup: PlanDurationBucket | null = null;

      const fullName = raw.full_name.trim();
      const email = raw.email.trim() ? raw.email.trim().toLowerCase() : null;
      const notes = raw.notes.trim() ? raw.notes.trim() : null;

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
        if (seenPhonesInFile.has(normalizedPhone)) {
          const prevRow = seenPhonesInFile.get(normalizedPhone);
          reasons.push(
            `Duplicate phone number within this import file (matches row ${prevRow})`
          );
        } else {
          seenPhonesInFile.set(normalizedPhone, i + 1);
        }
      }

      // Smart dates (accepts DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY, DD Mon YYYY, YYYY-MM-DD, Excel serial)
      let joiningDate: string | null = null;
      if (normalizedInput.dateErrors?.joining_date) {
        reasons.push(`Joining Date: ${normalizedInput.dateErrors.joining_date}`);
      } else if (raw.joining_date) {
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
      if (normalizedInput.dateErrors?.start_date) {
        reasons.push(`Start Date: ${normalizedInput.dateErrors.start_date}`);
      } else if (raw.start_date) {
        const sRes = parseSmartMigrationDate(raw.start_date);
        if (!sRes.valid) {
          reasons.push(`Start Date: ${sRes.error}`);
        } else {
          startDate = sRes.isoDate;
        }
      }

      let endDate: string | null = null;
      if (normalizedInput.dateErrors?.expiry_date) {
        reasons.push(`Expiry Date: ${normalizedInput.dateErrors.expiry_date}`);
      } else if (raw.expiry_date) {
        const eRes = parseSmartMigrationDate(raw.expiry_date);
        if (!eRes.valid) {
          reasons.push(`Expiry Date: ${eRes.error}`);
        } else {
          endDate = eRes.isoDate;
        }
      }

      // Smart plan resolution (override -> exact -> intent bucket -> needs_plan)
      const rawPlanName = raw.plan_name.trim();
      const planResolution = resolvePlanForRow(
        rawPlanName,
        activePlans,
        normalizedOverrides
      );
      let planId: string | null = null;
      let matchedPlanName: string | null = null;
      let matchedPlanPrice: number | null = null;
      let effectiveStatus: "active" | "expired" | "upcoming" | "unassigned" =
        "unassigned";

      if (rawPlanName) {
        const dKey = planResolution.intent.normalizedKey;
        const existingDet = detectedPlanMap.get(dKey);
        if (existingDet) {
          existingDet.rowCount += 1;
        } else {
          const suggestedBucket = planResolution.suggestedStandardPlan?.bucket || planResolution.intent.bucket || null;
          detectedPlanMap.set(dKey, {
            normalizedKey: dKey,
            rawLabel: rawPlanName,
            rowCount: 1,
            source: planResolution.source,
            matchedPlanId: planResolution.plan?.id || null,
            matchedPlanName: planResolution.plan?.name || null,
            suggestedBucket,
            suggestedPlanName: planResolution.suggestedStandardPlan?.name || null,
            suggestedPrice: suggestedBucket
              ? inferDefaultPriceForBucket(
                  observedPricesByBucket.get(suggestedBucket) || [],
                  suggestedBucket
                )
              : null,
          });
        }

        if (planResolution.plan) {
          planId = planResolution.plan.id;
          matchedPlanName = planResolution.plan.name;
          matchedPlanPrice = planResolution.plan.price;
          if (planResolution.source === "auto_matched") {
            autoNotes.push(`Matched '${rawPlanName}' → ${matchedPlanName}`);
          } else if (planResolution.source === "override") {
            autoNotes.push(`Mapped '${rawPlanName}' → ${matchedPlanName}`);
          }

          // Strict inclusive date priority (NO silent fallback to todayIST):
          // 1. Explicit Start Date -> use directly
          // 2. Start blank + Expiry present -> back-calculate inclusive Expiry - (durationDays - 1)
          // 3. Both blank + Joining Date present -> require opt-in useJoiningDateAsStart
          // 4. All blank -> Not Imported ("Missing start date for membership")
          if (!startDate && !normalizedInput.dateErrors?.start_date) {
            if (endDate && !normalizedInput.dateErrors?.expiry_date) {
              startDate = subtractDaysInclusiveIST(
                endDate,
                planResolution.plan.duration_days
              );
              warnings.push("Start date auto-calculated from expiry date");
              autoNotes.push(`Start date back-calculated: ${startDate}`);
            } else if (joiningDate && !normalizedInput.dateErrors?.joining_date) {
              if (useJoiningDateAsStart) {
                startDate = joiningDate;
                warnings.push("Start date derived from joining date");
                autoNotes.push("Start date set from Joining Date");
              } else {
                reasons.push(
                  "Needs confirmation: no Start or Expiry Date provided (confirm using Joining Date as Start Date)"
                );
              }
            } else if (!normalizedInput.dateErrors?.joining_date) {
              reasons.push("Missing start date for membership");
            }
          }
          if (!endDate && startDate && !normalizedInput.dateErrors?.expiry_date) {
            endDate = addDaysInclusiveIST(startDate, planResolution.plan.duration_days);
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
        } else if (planResolution.source === "unassigned") {
          // User explicitly mapped this label to "Leave unassigned"
          autoNotes.push(`Left unassigned ('${rawPlanName}')`);
        } else if (planResolution.ambiguousExactMatch) {
          reasons.push(
            `Multiple active plans match '${rawPlanName}' in this branch; pick one in Plan Mapping`
          );
        } else {
          reasons.push(
            planResolution.suggestedStandardPlan
              ? `No matching active plan for '${rawPlanName}' — create or map '${planResolution.suggestedStandardPlan.name}'`
              : `Membership Plan '${rawPlanName}' not found — map it to an active plan above`
          );
        }
      } else {
        const hasMembershipDataWithoutPlan =
          Boolean(raw.start_date) ||
          Boolean(raw.expiry_date) ||
          Boolean(raw.agreed_fee) ||
          Boolean(raw.opening_paid_amount) ||
          Boolean(raw.opening_due_amount) ||
          Boolean(raw.payment_status);
        if (hasMembershipDataWithoutPlan) {
          if (startDate && endDate && endDate >= startDate) {
            const spanDays = diffDaysInclusiveIST(startDate, endDate);
            const inferredBucket =
              spanDays !== null ? getBucketForDuration(spanDays) : null;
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
      }

      // Smart money parsing (strips ₹, Rs., INR, /-, commas, spaces; blank stays null)
      let parsedFee: number | null = null;
      if (normalizedInput.amountErrors?.agreed_fee) {
        reasons.push(`Amount to Pay: ${normalizedInput.amountErrors.agreed_fee}`);
      } else if (raw.agreed_fee) {
        const feeRes = parseSmartMigrationMoney(raw.agreed_fee);
        if (!feeRes.valid) {
          reasons.push(`Amount to Pay: ${feeRes.error}`);
        } else {
          parsedFee = feeRes.amount;
        }
      }

      let parsedPaid: number | null = null;
      if (normalizedInput.amountErrors?.opening_paid_amount) {
        reasons.push(`Previously Paid: ${normalizedInput.amountErrors.opening_paid_amount}`);
      } else if (raw.opening_paid_amount) {
        const paidRes = parseSmartMigrationMoney(raw.opening_paid_amount);
        if (!paidRes.valid) {
          reasons.push(`Previously Paid: ${paidRes.error}`);
        } else {
          parsedPaid = paidRes.amount;
        }
      }

      let parsedDue: number | null = null;
      if (normalizedInput.amountErrors?.opening_due_amount) {
        reasons.push(`Pending Dues: ${normalizedInput.amountErrors.opening_due_amount}`);
      } else if (raw.opening_due_amount) {
        const dueRes = parseSmartMigrationMoney(raw.opening_due_amount);
        if (!dueRes.valid) {
          reasons.push(`Pending Dues: ${dueRes.error}`);
        } else {
          parsedDue = dueRes.amount;
        }
      }

      // Triangulate opening balances strictly matching quick_import_members_v1
      const statusHint = parsePaymentStatusHint(raw.payment_status);
      const fin = triangulateOpeningFinancials({
        agreedFee: parsedFee,
        openingPaidAmount: parsedPaid,
        openingDueAmount: parsedDue,
        paymentStatusHint: statusHint,
        priceHint: planResolution.intent.extractedPriceHint,
        fallbackPlanPrice: matchedPlanPrice,
      });
      const agreedFee = fin.agreedFee;
      const openingPaidAmount = fin.openingPaidAmount;
      const openingDueAmount = fin.openingDueAmount;
      reasons.push(...fin.errors);
      autoNotes.push(...fin.notes);

      if (
        fin.errors.length === 0 &&
        agreedFee !== null &&
        matchedPlanPrice !== null &&
        Math.round(agreedFee * 100) !== Math.round(matchedPlanPrice * 100)
      ) {
        warnings.push(
          `Fee ₹${agreedFee.toLocaleString("en-IN")} differs from plan price ₹${matchedPlanPrice.toLocaleString("en-IN")}`
        );
      }

      const isFinancialUnknown =
        Boolean(planId) &&
        openingDueAmount === null &&
        (agreedFee === null || openingPaidAmount === null);

      const status: ImportRowStatus = reasons.length > 0 ? "INVALID" : "VALID";
      if (status === "VALID") {
        validCandidatePhones.push(normalizedPhone);
      }

      previewRows.push({
        rowIndex: i + 1,
        sourceRowNumber: normalizedInput.sourceRowNumber,
        rowId: normalizedInput.rowId,
        raw,
        parsed: {
          fullName,
          phone: normalizedPhone,
          email,
          joiningDate,
          planId,
          planName:
            planResolution.source === "unassigned"
              ? null
              : matchedPlanName || (rawPlanName || null),
          matchedPlanPrice,
          startDate,
          endDate,
          effectiveStatus,
          agreedFee,
          openingPaidAmount,
          openingDueAmount,
          isFinancialUnknown,
          notes,
        },
        status,
        reasons,
        warnings: status === "VALID" ? warnings : [],
        autoNotes,
        durationBucketGroup,
      });
    }

    // 2. Non-disclosing database duplicate check (never ignore dbErr, never expose sibling branch details)
    if (validCandidatePhones.length > 0) {
      const candidateSet = new Set(validCandidatePhones);
      const { data: existingMembers, error: dbErr } = await supabase
        .from("members")
        .select("phone, branch_id, branches!inner(gym_id)")
        .eq("branches.gym_id", context.gymId);

      if (dbErr) {
        return {
          success: false,
          summary: emptyPreviewSummary(),
          rows: [],
          canProceed: false,
          error: `Could not verify existing member phones: ${dbErr.message}`,
        };
      }

      const existingBranchByPhone = new Map<string, string>();
      for (const m of existingMembers || []) {
        const norm = normalizeStoredPhoneDigits(m.phone);
        if (candidateSet.has(norm)) {
          existingBranchByPhone.set(norm, m.branch_id);
        }
      }

      for (const row of previewRows) {
        if (row.status === "VALID" && existingBranchByPhone.has(row.parsed.phone)) {
          const matchedBranchId = existingBranchByPhone.get(row.parsed.phone);
          row.status = "ALREADY_EXISTS";
          row.reasons.push(
            matchedBranchId === branchId
              ? "Member with this phone number already exists in this branch"
              : "Possible duplicate in gym; review manually"
          );
        }
      }
    }

    const validRows = previewRows.filter((r) => r.status === "VALID");
    const alreadyExistsRows = previewRows.filter((r) => r.status === "ALREADY_EXISTS");
    const invalidRows = previewRows.filter((r) => r.status === "INVALID");
    const readyWithMembership = validRows.filter((r) => Boolean(r.parsed.planId)).length;
    const readyUnassigned = validRows.filter((r) => !r.parsed.planId).length;
    const readyWithPendingDuesRows = validRows.filter(
      (r) => (r.parsed.openingDueAmount ?? 0) > 0
    );
    const pendingDuesTotal = roundMoney(
      readyWithPendingDuesRows.reduce(
        (sum, r) => sum + (r.parsed.openingDueAmount ?? 0),
        0
      )
    );
    const detectedPlans = Array.from(detectedPlanMap.values()).sort(
      (a, b) => b.rowCount - a.rowCount
    );
    const needsPlanBuckets = new Set<PlanDurationBucket>();
    for (const dp of detectedPlans) {
      if (dp.source === "needs_plan" && dp.suggestedBucket) {
        needsPlanBuckets.add(dp.suggestedBucket);
      }
    }
    const suggestedStandardPlans: StandardPlanCreateInput[] =
      hasZeroActivePlans && needsPlanBuckets.size === 0
        ? STANDARD_MIGRATION_PLANS.map((def) => ({
            bucket: def.bucket,
            name: def.name,
            durationDays: def.durationDays,
            price: inferDefaultPriceForBucket(
              observedPricesByBucket.get(def.bucket) || [],
              def.bucket
            ),
          }))
        : STANDARD_MIGRATION_PLANS.filter((def) => needsPlanBuckets.has(def.bucket)).map(
            (def) => ({
              bucket: def.bucket,
              name: def.name,
              durationDays: def.durationDays,
              price: inferDefaultPriceForBucket(
                observedPricesByBucket.get(def.bucket) || [],
                def.bucket
              ),
            })
          );

    const unmatchedPlanCount = invalidRows.filter((r) =>
      r.reasons.some(
        (msg) =>
          msg.includes("Membership Plan") || msg.includes("No matching active plan")
      )
    ).length;

    const summary = {
      totalRows: previewRows.length,
      validCount: validRows.length,
      readyWithMembership,
      readyWithPendingDues: readyWithPendingDuesRows.length,
      pendingDuesTotal,
      readyUnassigned,
      alreadyExistsCount: alreadyExistsRows.length,
      invalidCount: invalidRows.length,
      unmatchedPlanCount,
      expiredCount: validRows.filter((r) => r.parsed.effectiveStatus === "expired").length,
      upcomingCount: validRows.filter((r) => r.parsed.effectiveStatus === "upcoming").length,
      unknownFinancialCount: validRows.filter((r) => r.parsed.isFinancialUnknown).length,
      warningsCount: validRows.filter((r) => (r.warnings?.length ?? 0) > 0).length,
    };

    return JSON.parse(
      JSON.stringify({
        success: true,
        requiresPlanCreation: hasZeroActivePlans,
        activePlans,
        detectedPlans,
        suggestedStandardPlans,
        summary,
        rows: previewRows,
        canProceed: !hasZeroActivePlans && validRows.length > 0,
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      summary: emptyPreviewSummary(),
      rows: [],
      canProceed: false,
      error: message,
    };
  }
}

export async function bulkImportMembersAction(
  gymId: string,
  branchId: string,
  rowsToImport: BulkImportRowPayload[]
): Promise<BulkImportExecutionResult> {
  const startedAt = Date.now();
  try {
    if (!gymId || !branchId) {
      return {
        success: false,
        importedCount: 0,
        alreadyImportedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        durationMs: Date.now() - startedAt,
        rowResults: [],
        failedRows: [],
        error: "Gym ID and destination Branch ID are required.",
      };
    }

    const context = await getAuthorizedActionContext({ gymId });
    assertQuickMigrationBranchAccess(context, branchId);

    if (!Array.isArray(rowsToImport) || rowsToImport.length === 0) {
      return {
        success: false,
        importedCount: 0,
        alreadyImportedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        durationMs: Date.now() - startedAt,
        rowResults: [],
        failedRows: [],
        error: "No valid rows provided for import.",
      };
    }

    if (rowsToImport.length > MAX_IMPORT_ROWS) {
      return {
        success: false,
        importedCount: 0,
        alreadyImportedCount: 0,
        skippedCount: 0,
        failedCount: rowsToImport.length,
        durationMs: Date.now() - startedAt,
        rowResults: [],
        failedRows: [],
        error: `Cannot import more than ${MAX_IMPORT_ROWS} rows at once.`,
      };
    }

    const supabase = await createClient();

    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    const canonicalInputRows = rowsToImport.map((item, idx) => {
      const stableRowId =
        typeof item.rowId === "string" && uuidRegex.test(item.rowId.trim())
          ? item.rowId.trim()
          : crypto.randomUUID();
      const phoneRes = normalizeIndianPhone(
        item.phone || resolveEffectivePrimaryPhone(item.raw)
      );
      // Build a fresh RPC notes string without mutating item.raw.notes or item.raw.whatsapp_number
      const mergedNotes = buildNotesWithSecondaryWhatsApp({
        notes: item.notes,
        primaryPhoneRaw: phoneRes.isValid ? phoneRes.phone : item.phone || item.raw.phone,
        whatsappNumberRaw: item.raw?.whatsapp_number,
      });
      return {
        original: item,
        rpcPayload: {
          row_id: stableRowId,
          full_name: String(item.full_name || "").trim(),
          phone: phoneRes.isValid ? phoneRes.phone : String(item.phone || "").trim(),
          email: item.email ? item.email.trim().toLowerCase() : null,
          notes: mergedNotes,
          joining_date: item.joining_date || null,
          plan_id: item.plan_id || null,
          start_date: item.start_date || null,
          end_date: item.end_date || null,
          agreed_fee:
            item.agreed_fee !== null && item.agreed_fee !== undefined
              ? String(item.agreed_fee)
              : null,
          opening_paid_amount:
            item.opening_paid_amount !== null && item.opening_paid_amount !== undefined
              ? String(item.opening_paid_amount)
              : null,
          opening_due_amount:
            item.opening_due_amount !== null && item.opening_due_amount !== undefined
              ? String(item.opening_due_amount)
              : null,
        },
        fallbackIndex: idx + 1,
      };
    });

    const rpcRows = canonicalInputRows.map((entry) => entry.rpcPayload);
    const payloadBytes = new TextEncoder().encode(JSON.stringify(rpcRows)).byteLength;
    if (payloadBytes > MAX_IMPORT_JSON_BYTES) {
      return {
        success: false,
        importedCount: 0,
        alreadyImportedCount: 0,
        skippedCount: 0,
        failedCount: rowsToImport.length,
        durationMs: Date.now() - startedAt,
        payloadBytes,
        rowResults: [],
        failedRows: [],
        error: "Serialized import payload exceeds the 950 KB safety limit. Split the file into smaller batches.",
      };
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "quick_import_members_v1",
      {
        p_gym_id: context.gymId,
        p_branch_id: branchId,
        p_rows: rpcRows,
      }
    );

    if (rpcError) {
      const rpcMessage = rpcError.message || "Quick migration database RPC failed.";
      return {
        success: false,
        importedCount: 0,
        alreadyImportedCount: 0,
        skippedCount: 0,
        failedCount: rowsToImport.length,
        durationMs: Date.now() - startedAt,
        payloadBytes,
        rowResults: [],
        failedRows: [],
        error:
          rpcMessage === "Create an active membership plan for this branch first"
            ? "Create an active membership plan for this branch first."
            : rpcMessage,
      };
    }

    const outcomesRaw = Array.isArray(rpcData)
      ? (rpcData as Array<{
          row_index?: number;
          row_id?: string;
          status?: string;
          member_id?: string;
          reason?: string;
          code?: string;
        }>)
      : [];

    let importedCount = 0;
    let alreadyImportedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    const rowResults: BulkImportRowExecutionOutcome[] = [];
    const failedRows: BulkImportExecutionResult["failedRows"] = [];
    const errors: Array<{ row: number; phone: string; error: string }> = [];

    for (const outcome of outcomesRaw) {
      const oneBasedIdx = Number(outcome.row_index) || 0;
      const sourceItem =
        oneBasedIdx >= 1 && oneBasedIdx <= canonicalInputRows.length
          ? canonicalInputRows[oneBasedIdx - 1]
          : null;

      const rowId =
        outcome.row_id ||
        sourceItem?.rpcPayload.row_id ||
        crypto.randomUUID();
      const rowIndex = sourceItem?.original.rowIndex ?? oneBasedIdx;
      const sourceRowNumber =
        sourceItem?.original.sourceRowNumber ?? oneBasedIdx + 1;
      const raw =
        sourceItem?.original.raw || {
          full_name: sourceItem?.rpcPayload.full_name || "",
          phone: sourceItem?.rpcPayload.phone || "",
          email: sourceItem?.rpcPayload.email || "",
          joining_date: sourceItem?.rpcPayload.joining_date || "",
          plan_name: "",
          start_date: sourceItem?.rpcPayload.start_date || "",
          expiry_date: sourceItem?.rpcPayload.end_date || "",
          agreed_fee: sourceItem?.rpcPayload.agreed_fee || "",
          opening_paid_amount: sourceItem?.rpcPayload.opening_paid_amount || "",
          opening_due_amount: sourceItem?.rpcPayload.opening_due_amount || "",
          payment_status: "",
          notes: sourceItem?.rpcPayload.notes || "",
        };

      const st = outcome.status;
      if (st === "imported") {
        importedCount++;
        rowResults.push({
          rowIndex,
          sourceRowNumber,
          rowId,
          status: "imported",
          memberId: outcome.member_id,
          raw,
        });
      } else if (st === "already_imported") {
        alreadyImportedCount++;
        rowResults.push({
          rowIndex,
          sourceRowNumber,
          rowId,
          status: "already_imported",
          memberId: outcome.member_id,
          reason: "Already imported in previous attempt",
          raw,
        });
      } else if (st === "skipped") {
        skippedCount++;
        rowResults.push({
          rowIndex,
          sourceRowNumber,
          rowId,
          status: "skipped",
          reason: outcome.reason || "Skipped during import",
          raw,
        });
      } else {
        failedCount++;
        const reason = outcome.reason || "Row could not be imported";
        rowResults.push({
          rowIndex,
          sourceRowNumber,
          rowId,
          status: "failed",
          reason,
          code: outcome.code,
          raw,
        });
        failedRows.push({
          rowIndex,
          sourceRowNumber,
          rowId,
          phone: raw.phone || sourceItem?.rpcPayload.phone || "",
          reason,
          raw,
        });
        errors.push({
          row: sourceRowNumber,
          phone: raw.phone || sourceItem?.rpcPayload.phone || "",
          error: reason,
        });
      }
    }

    if (importedCount > 0 || alreadyImportedCount > 0) {
      revalidateGymWorkflowPaths(context.gymId);
      revalidatePath(`/app/${context.gymId}`, "layout");
    }

    return JSON.parse(
      JSON.stringify({
        success: true,
        importedCount,
        alreadyImportedCount,
        skippedCount,
        failedCount,
        durationMs: Date.now() - startedAt,
        payloadBytes,
        rowResults,
        failedRows,
        ...(errors.length > 0 ? { errors } : {}),
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(
      JSON.stringify({
        success: false,
        importedCount: 0,
        alreadyImportedCount: 0,
        skippedCount: 0,
        failedCount: Array.isArray(rowsToImport) ? rowsToImport.length : 0,
        durationMs: Date.now() - startedAt,
        rowResults: [],
        failedRows: [],
        error: message,
      })
    );
  }
}

export interface ReconcileBulkImportResult {
  success: boolean;
  isOwnerGymWide: boolean;
  results: ReconciliationRowResult[];
  error?: string;
}

/**
 * Read-only reconciliation for interrupted / network-error Quick Migration runs.
 * Uses the authenticated RLS client ONLY (never service_role).
 *
 * Visibility contract (`members_select` in `20261226000001_perf_rls_initplan_and_indexes.sql:335-343`):
 * - Owners have gym-wide SELECT visibility -> absent rows return `confirmed_absent`.
 * - Restricted managers only see branches in `user_branch_access` -> absent rows return
 *   `unverified` (never treating hidden sibling-branch members as proof a phone is new).
 */
export async function reconcileBulkImportRowsAction(
  gymId: string,
  branchId: string,
  rows: ReconciliationRowInput[]
): Promise<ReconcileBulkImportResult> {
  try {
    if (!gymId || !branchId) {
      return {
        success: false,
        isOwnerGymWide: false,
        results: [],
        error: "Gym ID and destination Branch ID are required.",
      };
    }

    const context = await getAuthorizedActionContext({ gymId });
    assertQuickMigrationBranchAccess(context, branchId);

    if (!Array.isArray(rows) || rows.length === 0) {
      return {
        success: true,
        isOwnerGymWide:
          context.role === "owner" || context.gymUser?.role === "owner",
        results: [],
      };
    }

    if (rows.length > MAX_IMPORT_ROWS) {
      return {
        success: false,
        isOwnerGymWide:
          context.role === "owner" || context.gymUser?.role === "owner",
        results: [],
        error: `Maximum reconciliation limit is ${MAX_IMPORT_ROWS} rows per batch.`,
      };
    }

    const isOwnerGymWide =
      context.role === "owner" || context.gymUser?.role === "owner";

    const normalizedInputs: ReconciliationRowInput[] = rows.map((r) => {
      const phoneRes = normalizeIndianPhone(r.normalizedPhone || "");
      return {
        rowId: String(r.rowId || "").trim(),
        normalizedPhone: phoneRes.isValid
          ? phoneRes.phone
          : normalizeStoredPhoneDigits(r.normalizedPhone),
      };
    });

    const rowIds = normalizedInputs.map((r) => r.rowId).filter(Boolean);
    const candidatePhones = new Set(
      normalizedInputs.map((r) => r.normalizedPhone).filter(Boolean)
    );

    const supabase = await createClient();

    const [{ data: byRowId, error: rowIdErr }, { data: byGymMembers, error: phoneErr }] =
      await Promise.all([
        rowIds.length > 0
          ? supabase
              .from("members")
              .select("id, migration_row_id")
              .eq("gym_id", context.gymId)
              .in("migration_row_id", rowIds)
          : Promise.resolve({ data: [], error: null }),
        candidatePhones.size > 0
          ? supabase
              .from("members")
              .select("id, phone, branches!inner(gym_id)")
              .eq("branches.gym_id", context.gymId)
          : Promise.resolve({ data: [], error: null }),
      ]);

    const lookupError = rowIdErr?.message || phoneErr?.message || null;
    if (lookupError) {
      return {
        success: false,
        isOwnerGymWide,
        results: classifyReconciliationRows({
          rows: normalizedInputs,
          isOwnerGymWide,
          dbError: lookupError,
        }),
        error: lookupError,
      };
    }

    const memberIdByMigrationRowId = new Map<string, string>();
    for (const m of byRowId || []) {
      if (m.migration_row_id && m.id) {
        memberIdByMigrationRowId.set(String(m.migration_row_id), String(m.id));
      }
    }

    const memberIdByNormalizedPhone = new Map<string, string>();
    for (const m of byGymMembers || []) {
      const norm = normalizeStoredPhoneDigits(m.phone);
      if (norm && candidatePhones.has(norm) && m.id) {
        memberIdByNormalizedPhone.set(norm, String(m.id));
      }
    }

    return {
      success: true,
      isOwnerGymWide,
      results: classifyReconciliationRows({
        rows: normalizedInputs,
        isOwnerGymWide,
        memberIdByMigrationRowId,
        memberIdByNormalizedPhone,
      }),
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      isOwnerGymWide: false,
      results: classifyReconciliationRows({
        rows: Array.isArray(rows) ? rows : [],
        isOwnerGymWide: false,
        dbError: message,
      }),
      error: message,
    };
  }
}
