"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { AuthorizationError, getAuthorizedActionContext } from "@/lib/auth/guard";
import { isValidCalendarISODate } from "@/lib/member-form-utils";
import { roundMoney } from "@/lib/utils/membership-dues";
import { isCountableExpenseStatus } from "@/lib/expenses/expense-analytics";

const expenseFailure = "Unable to confirm this expense change. Check the ledger before retrying.";

function expenseActionError(error: unknown) {
  if (error instanceof AuthorizationError) return error.message;
  if (error instanceof z.ZodError) return error.issues[0]?.message || "Invalid expense details.";
  return expenseFailure;
}

const EXPENSE_CATEGORY_VALUES = [
  "rent",
  "electricity",
  "salaries",
  "equipment",
  "maintenance",
  "marketing",
  "miscellaneous",
  "other",
] as const;

const PAYMENT_METHOD_VALUES = [
  "cash",
  "bank_transfer",
  "upi",
  "card",
  "cheque",
  "other",
] as const;

const createExpenseSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  category: z.enum(EXPENSE_CATEGORY_VALUES),
  amount: z
    .number({ message: "Amount must be a valid number" })
    .finite("Amount must be a finite number")
    .positive("Amount must be greater than 0")
    .max(99999999.99, "Amount exceeds maximum allowed"),
  expenseDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)"),
  paymentMethod: z.enum(PAYMENT_METHOD_VALUES).default("cash"),
  description: z.string().trim().max(500).optional().nullable(),
  receiptUrl: z
    .string()
    .url("Invalid receipt URL")
    .refine((val) => val.startsWith("https://"), "Receipt URL must use HTTPS")
    .optional()
    .nullable(),
  idempotencyKey: z.string().trim().min(1).max(160).optional().nullable(),
});

export type CreateExpenseInput = z.input<typeof createExpenseSchema>;

const updateExpenseSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  expenseId: z.string().uuid("Invalid expense ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  category: z.enum(EXPENSE_CATEGORY_VALUES),
  amount: z
    .number({ message: "Amount must be a valid number" })
    .finite("Amount must be a finite number")
    .positive("Amount must be greater than 0")
    .max(99999999.99, "Amount exceeds maximum allowed"),
  expenseDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)"),
  paymentMethod: z.enum(PAYMENT_METHOD_VALUES).default("cash"),
  description: z.string().trim().max(500).optional().nullable(),
  receiptUrl: z
    .string()
    .url("Invalid receipt URL")
    .refine((val) => val.startsWith("https://"), "Receipt URL must use HTTPS")
    .optional()
    .nullable(),
});

export type UpdateExpenseInput = z.input<typeof updateExpenseSchema>;

const deleteExpenseSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  expenseId: z.string().uuid("Invalid expense ID"),
  branchId: z.string().uuid("Invalid branch ID"),
});

export async function createExpenseAction(input: CreateExpenseInput) {
  try {
    const validated = createExpenseSchema.parse(input);

    if (!isValidCalendarISODate(validated.expenseDate)) {
      return { success: false, error: "Please provide a valid calendar expense date." };
    }

    const roundedAmount = roundMoney(validated.amount);
    if (!Number.isFinite(roundedAmount) || roundedAmount <= 0) {
      return { success: false, error: "Amount must be greater than 0." };
    }

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "expenses:manage",
      targetBranchId: validated.branchId,
    });

    const cleanDescription = validated.description?.trim() || null;
    const supabase = await createClient();

    // Verify target branch exists cleanly under this gym and is active
    const { data: branchRow, error: branchErr } = await supabase
      .from("branches")
      .select("id, gym_id, is_active")
      .eq("id", validated.branchId)
      .eq("gym_id", context.gymId)
      .maybeSingle();

    if (branchErr || !branchRow) {
      return { success: false, error: "Target branch not found in this gym." };
    }
    if (branchRow.is_active === false) {
      return { success: false, error: "Cannot record expenses against an inactive branch." };
    }

    if (typeof supabase.rpc !== "function") {
      return {
        success: false,
        error: "Expense recording service is temporarily unavailable.",
      };
    }

    const { data: rpcExp, error: rpcExpErr } = await supabase.rpc("create_expense_v1", {
      p_gym_id: context.gymId,
      p_branch_id: validated.branchId,
      p_category: validated.category,
      p_amount: roundedAmount,
      p_expense_date: validated.expenseDate,
      p_payment_method: validated.paymentMethod,
      p_description: cleanDescription,
      p_receipt_url: validated.receiptUrl || null,
      p_idempotency_key: validated.idempotencyKey?.trim() || null,
    });

    if (rpcExpErr) {
      return {
        success: false,
        error: rpcExpErr.code === "23505" && rpcExpErr.message?.startsWith("Idempotency key conflict")
          ? "Duplicate submission key. Check the original expense before retrying."
          : expenseFailure,
      };
    }

    if (!rpcExp || typeof rpcExp !== "object") {
      return {
        success: false,
        error: "Expense service returned an unexpected response.",
      };
    }

    const expObj = rpcExp as {
      success?: boolean;
      error?: string;
      expense_id?: string;
      is_duplicate?: boolean;
    };

    if (expObj.success !== true || typeof expObj.expense_id !== "string" || !expObj.expense_id) {
      return {
        success: false,
        error: expenseFailure,
      };
    }

    revalidatePath(`/app/${context.gymId}/expenses`);
    revalidatePath(`/app/${context.gymId}/expenses/all`);
    revalidatePath(`/app/${context.gymId}/reports`);
    revalidatePath(`/app/${context.gymId}`);
    return JSON.parse(
      JSON.stringify({
        success: true,
        expenseId: expObj.expense_id,
        isDuplicate: Boolean(expObj.is_duplicate),
      })
    );
  } catch (err: unknown) {
    return { success: false, error: expenseActionError(err) };
  }
}

export async function updateExpenseAction(input: UpdateExpenseInput) {
  try {
    const validated = updateExpenseSchema.parse(input);

    if (!isValidCalendarISODate(validated.expenseDate)) {
      return { success: false, error: "Please provide a valid calendar expense date." };
    }

    const roundedAmount = roundMoney(validated.amount);
    if (!Number.isFinite(roundedAmount) || roundedAmount <= 0) {
      return { success: false, error: "Amount must be greater than 0." };
    }

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "expenses:manage",
      targetBranchId: validated.branchId,
    });

    const supabase = await createClient();

    // Fetch existing record strictly to prevent cross-branch hijacking or editing voided entries
    const { data: existing, error: fetchErr } = await supabase
      .from("expenses")
      .select("id, branch_id, status, receipt_url")
      .eq("id", validated.expenseId)
      .eq("gym_id", context.gymId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return { success: false, error: "Expense record not found in this gym." };
    }

    if (existing.branch_id !== validated.branchId) {
      return {
        success: false,
        error: "Expense branch mismatch: cannot modify expense across branches.",
      };
    }

    if (!isCountableExpenseStatus((existing as { status?: string | null }).status)) {
      return {
        success: false,
        error: "Voided or cancelled expense records cannot be edited.",
      };
    }

    if (typeof supabase.rpc !== "function") {
      return {
        success: false,
        error: "Expense update service is temporarily unavailable.",
      };
    }

    const { data: rpcUpd, error: rpcUpdErr } = await supabase.rpc("update_expense_v1", {
      p_gym_id: context.gymId,
      p_expense_id: validated.expenseId,
      p_branch_id: existing.branch_id,
      p_category: validated.category,
      p_amount: roundedAmount,
      p_expense_date: validated.expenseDate,
      p_payment_method: validated.paymentMethod,
      p_description: validated.description?.trim() || null,
      p_receipt_url: (existing as { receipt_url?: string | null }).receipt_url ?? null,
    });

    if (rpcUpdErr) {
      return {
        success: false,
        error: expenseFailure,
      };
    }

    if (!rpcUpd || typeof rpcUpd !== "object") {
      return {
        success: false,
        error: "Expense update service returned an unexpected response.",
      };
    }

    const updObj = rpcUpd as { success?: boolean; error?: string };
    if (updObj.success !== true) {
      return {
        success: false,
        error: expenseFailure,
      };
    }

    revalidatePath(`/app/${context.gymId}/expenses`);
    revalidatePath(`/app/${context.gymId}/expenses/all`);
    revalidatePath(`/app/${context.gymId}/reports`);
    revalidatePath(`/app/${context.gymId}`);

    return JSON.parse(JSON.stringify({ success: true }));
  } catch (err: unknown) {
    return { success: false, error: expenseActionError(err) };
  }
}

export async function deleteExpenseAction(params: {
  gymId: string;
  expenseId: string;
  branchId: string;
}) {
  try {
    const validated = deleteExpenseSchema.parse(params);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "expenses:manage",
      targetBranchId: validated.branchId,
    });

    if (
      context.role !== "owner" &&
      context.role !== "partner" &&
      context.role !== "manager"
    ) {
      return {
        success: false,
        error: "Only owners and managers can delete expense records",
      };
    }

    const supabase = await createClient();

    const { data: existing, error: fetchErr } = await supabase
      .from("expenses")
      .select("id, branch_id")
      .eq("id", validated.expenseId)
      .eq("gym_id", context.gymId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return { success: false, error: "Expense record not found in this gym." };
    }

    if (existing.branch_id !== validated.branchId) {
      return {
        success: false,
        error: "Expense branch mismatch: cannot delete expense outside target branch.",
      };
    }

    if (typeof supabase.rpc !== "function") {
      return {
        success: false,
        error: "Expense voiding service is temporarily unavailable.",
      };
    }

    const { data: rpcVoid, error: rpcVoidErr } = await supabase.rpc("void_expense_v1", {
      p_gym_id: context.gymId,
      p_expense_id: validated.expenseId,
      p_reason: "Voided by administrator",
    });

    if (rpcVoidErr) {
      return { success: false, error: expenseFailure };
    }

    if (!rpcVoid || typeof rpcVoid !== "object") {
      return {
        success: false,
        error: "Expense voiding service returned an unexpected response.",
      };
    }

    const voidObj = rpcVoid as { success?: boolean; error?: string };
    if (voidObj.success !== true) {
      return {
        success: false,
        error: expenseFailure,
      };
    }

    revalidatePath(`/app/${context.gymId}/expenses`);
    revalidatePath(`/app/${context.gymId}/expenses/all`);
    revalidatePath(`/app/${context.gymId}/reports`);
    revalidatePath(`/app/${context.gymId}`);

    return JSON.parse(JSON.stringify({ success: true, voided: true }));
  } catch (err: unknown) {
    return { success: false, error: expenseActionError(err) };
  }
}
