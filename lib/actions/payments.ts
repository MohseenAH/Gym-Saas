"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";

function revalidatePaymentWorkflowPaths(gymId: string, memberId?: string): void {
  revalidatePath(`/app/${gymId}/payments`);
  revalidatePath(`/app/${gymId}/members`);
  revalidatePath(`/app/${gymId}/memberships`);
  revalidatePath(`/app/${gymId}/follow-ups`);
  revalidatePath(`/app/${gymId}/dashboard`);
  revalidatePath(`/app/${gymId}/reports`);
  if (memberId) {
    revalidatePath(`/app/${gymId}/members/${memberId}`);
  }
}

const recordPaymentSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  memberId: z.string().uuid("Invalid member ID"),
  membershipId: z.string().uuid("Select a valid membership contract"),
  amount: z.number().positive("Amount must be greater than 0"),
  paymentMethod: z
    .enum(["cash", "upi", "card", "bank_transfer", "cheque", "other"])
    .default("cash"),
  paymentStatus: z
    .enum(["paid", "partial", "pending", "refunded", "rejected"])
    .default("paid"),
  paymentDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (YYYY-MM-DD)"),
  notes: z.string().max(500).optional().nullable(),
  idempotencyKey: z.string().min(1).max(255).optional().nullable(),
});

export function mapPaymentRpcErrorMessage(rawMessage: string): string {
  const msg = (rawMessage || "").trim();
  const lower = msg.toLowerCase();
  if (lower.includes("membership contract is required")) {
    return "A membership contract is required to record a payment.";
  }
  if (lower.includes("unknown opening balance")) {
    return "Cannot record payment against a contract with an unknown opening balance. Confirm the opening balance first.";
  }
  if (lower.includes("cancelled membership contract")) {
    return "Cannot record payment against a cancelled membership contract.";
  }
  if (lower.includes("exceeds known outstanding dues")) {
    return msg;
  }
  if (lower.includes("does not belong to member and branch")) {
    return "Selected membership contract does not belong to this member and branch.";
  }
  return msg || "Failed to record payment.";
}

export type RecordPaymentInput = z.input<typeof recordPaymentSchema>;

export async function recordPaymentAction(input: RecordPaymentInput) {
  try {
    const validated = recordPaymentSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "payments:record",
      targetBranchId: validated.branchId,
    });

    const supabase = await createClient();

    // 1. Fetch member details & gym/branch boundary check
    const { data: member, error: memberErr } = await supabase
      .from("members")
      .select("id, branch_id, full_name, phone, imported_at, branches!inner(gym_id)")
      .eq("id", validated.memberId)
      .eq("branches.gym_id", context.gymId)
      .maybeSingle();

    if (memberErr || !member) {
      return { success: false, error: "Target member record not found" };
    }

    if (member.branch_id && member.branch_id !== validated.branchId) {
      return { success: false, error: "Selected member does not belong to this branch" };
    }

    const normalizedIdempotencyKey = validated.idempotencyKey?.trim() || null;

    if (typeof supabase.rpc !== "function") {
      return {
        success: false,
        error: "Payment recording service is temporarily unavailable.",
      };
    }

    const { data: rpcRes, error: rpcErr } = await supabase.rpc("record_payment_v1", {
      p_gym_id: context.gymId,
      p_branch_id: validated.branchId,
      p_member_id: validated.memberId,
      p_membership_id: validated.membershipId,
      p_amount: validated.amount,
      p_payment_method: validated.paymentMethod,
      p_payment_status: validated.paymentStatus,
      p_payment_date: validated.paymentDate,
      p_notes: validated.notes || null,
      p_idempotency_key: normalizedIdempotencyKey,
    });

    if (rpcErr) {
      return { success: false, error: mapPaymentRpcErrorMessage(rpcErr.message) };
    }

    if (!rpcRes || typeof rpcRes !== "object") {
      return {
        success: false,
        error: "Payment service returned an unexpected response.",
      };
    }

    const resObj = rpcRes as {
      success?: boolean;
      error?: string;
      payment_id?: string;
      is_duplicate?: boolean;
    };

    if (resObj.success !== true || typeof resObj.payment_id !== "string" || !resObj.payment_id) {
      return {
        success: false,
        error: mapPaymentRpcErrorMessage(resObj.error || "Failed to record payment."),
      };
    }

    revalidatePaymentWorkflowPaths(context.gymId, validated.memberId);
    return JSON.parse(
      JSON.stringify({
        success: true,
        paymentId: resObj.payment_id,
        isDuplicate: Boolean(resObj.is_duplicate),
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}

const submitMemberUpiPaymentSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  memberId: z.string().uuid("Invalid member ID"),
  membershipId: z.string().uuid().optional().nullable(),
  amount: z.number().positive("Amount must be greater than 0"),
  utrRef: z.string().max(100).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  idempotencyKey: z.string().min(1).max(255).optional().nullable(),
});

export type SubmitMemberUpiPaymentInput = z.input<typeof submitMemberUpiPaymentSchema>;

export async function submitMemberUpiPaymentAction(input: SubmitMemberUpiPaymentInput) {
  try {
    submitMemberUpiPaymentSchema.parse(input);
    return JSON.parse(
      JSON.stringify({
        success: false,
        disabled: true,
        error:
          "Online UPI payment claims are temporarily unavailable. Please pay at the gym front desk.",
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, disabled: true, error: message }));
  }
}

const verifyPaymentSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  paymentId: z.string().uuid("Invalid payment ID"),
  action: z.enum(["approve", "reject"]).default("approve"),
  rejectionReason: z.string().max(300).optional().nullable(),
});

export type VerifyPaymentInput = z.input<typeof verifyPaymentSchema>;

export async function verifyPaymentAction(input: VerifyPaymentInput) {
  try {
    const validated = verifyPaymentSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "payments:manage",
    });

    const supabase = await createClient();

    if (typeof supabase.rpc !== "function") {
      return {
        success: false,
        error: "Payment verification service is temporarily unavailable.",
      };
    }

    const { data: rpcVerify, error: rpcVerifyErr } = await supabase.rpc(
      "verify_or_reject_payment_v1",
      {
        p_gym_id: context.gymId,
        p_payment_id: validated.paymentId,
        p_action: validated.action,
        p_rejection_reason: validated.rejectionReason || null,
      }
    );

    if (rpcVerifyErr) {
      return { success: false, error: mapPaymentRpcErrorMessage(rpcVerifyErr.message) };
    }

    if (!rpcVerify || typeof rpcVerify !== "object") {
      return {
        success: false,
        error: "Payment verification service returned an unexpected response.",
      };
    }

    const verifyObj = rpcVerify as {
      success?: boolean;
      error?: string;
      already_paid?: boolean;
      approved?: boolean;
      rejected?: boolean;
      member_id?: string;
    };

    if (verifyObj.success !== true) {
      return {
        success: false,
        error: mapPaymentRpcErrorMessage(verifyObj.error || "Failed to verify payment."),
      };
    }

    if (verifyObj.member_id) {
      revalidatePaymentWorkflowPaths(context.gymId, verifyObj.member_id);
    } else {
      revalidatePaymentWorkflowPaths(context.gymId);
    }

    return JSON.parse(
      JSON.stringify({
        success: true,
        alreadyPaid: Boolean(verifyObj.already_paid),
        approved: Boolean(verifyObj.approved),
        rejected: Boolean(verifyObj.rejected),
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}

export async function rejectPaymentAction(params: {
  gymId: string;
  paymentId: string;
  reason?: string;
}) {
  return verifyPaymentAction({
    gymId: params.gymId,
    paymentId: params.paymentId,
    action: "reject",
    rejectionReason: params.reason,
  });
}
