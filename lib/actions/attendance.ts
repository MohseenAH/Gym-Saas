"use server";

import { z } from "zod";
import { createClient, getCachedUser } from "@/lib/supabase/server";
import { AuthorizationError, getAuthorizedActionContext } from "@/lib/auth/guard";

type QuickManualRpcPayload = {
  success?: boolean;
  error?: string;
  already_checked_in?: boolean;
  check_in_id?: string;
  check_in_time?: string;
  message?: string;
  is_expired?: boolean;
  is_upcoming?: boolean;
  plan_start_date?: string;
  needs_manager_override?: boolean;
};

const staffCheckInSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  memberId: z.string().uuid("Invalid member ID"),
  isOverride: z.boolean().optional(),
  overrideReason: z.string().max(300).optional(),
});

const memberSelfCheckInSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  memberId: z.string().uuid("Invalid member ID").optional(),
});

export async function staffCheckInAction(params: {
  gymId: string;
  branchId: string;
  memberId: string;
  isOverride?: boolean;
  overrideReason?: string;
}) {
  try {
    const parseResult = staffCheckInSchema.safeParse(params);
    if (!parseResult.success) {
      return {
        success: false,
        error: parseResult.error.issues[0]?.message || "Invalid input parameters",
      };
    }

    const [user, supabase] = await Promise.all([getCachedUser(), createClient()]);
    if (!user) {
      return { success: false, error: "Authentication required" };
    }

    // Require dedicated atomic quick_manual_checkin_v1 RPC (fail-closed)
    if (typeof (supabase as { rpc?: unknown }).rpc !== "function") {
      return {
        success: false,
        error: "Check-in service is temporarily unavailable. Please try again.",
      };
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "quick_manual_checkin_v1",
      {
        p_gym_id: params.gymId,
        p_branch_id: params.branchId,
        p_member_id: params.memberId,
        p_is_override: Boolean(params.isOverride),
        p_override_reason: params.isOverride ? params.overrideReason?.trim() || null : null,
      }
    );

    if (rpcError) {
      return { success: false, error: rpcError.code === "PGRST202"
        ? "Check-in service unavailable (quick_manual_checkin_v1)."
        : rpcError.code === "42501" ? "Check-in is not permitted for this member or branch."
        : "Unable to confirm attendance. Check attendance history before retrying." };
    }

    if (!rpcData || typeof rpcData !== "object") {
      return {
        success: false,
        error: "Check-in service returned an unexpected response.",
      };
    }

    const payload = rpcData as QuickManualRpcPayload;
    if (payload.success === true) {
      return {
        success: true,
        alreadyCheckedIn: Boolean(payload.already_checked_in),
        checkInId: payload.check_in_id,
        checkInTime: payload.check_in_time,
        message: payload.message,
      };
    }

    return {
      success: false,
      error: payload.error || "Unable to complete check-in",
      isExpired: Boolean(payload.is_expired),
      isUpcoming: Boolean(payload.is_upcoming),
      planStartDate: payload.plan_start_date,
      needsManagerOverride: Boolean(payload.needs_manager_override),
    };
  } catch {
    const message = "Failed to record attendance";
    return { success: false, error: message };
  }
}

const undoCheckInSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  attendanceId: z.string().uuid("Invalid attendance ID"),
  branchId: z.string().uuid("Invalid branch ID").optional(),
});

export async function undoCheckInAction(params: {
  gymId: string;
  attendanceId: string;
  branchId?: string;
}) {
  try {
    const parseResult = undoCheckInSchema.safeParse(params);
    if (!parseResult.success) {
      return {
        success: false,
        error: parseResult.error.issues[0]?.message || "Invalid input parameters",
      };
    }

    const context = await getAuthorizedActionContext({
      gymId: params.gymId,
      capability: "attendance:override",
      targetBranchId: params.branchId,
    });

    const supabase = await createClient();

    if (context.branchIds.length === 0) {
      return { success: false, error: "Permission denied: No access to this branch" };
    }

    const { data: rpcResult, error: rpcError } = await supabase.rpc(
      "undo_attendance_checkin_v1",
      {
        p_gym_id: params.gymId,
        p_attendance_id: params.attendanceId,
      }
    );

    if (rpcError) {
      return { success: false, error: "Unable to confirm attendance removal." };
    }

    const result = (rpcResult || {}) as { success?: boolean; error?: string };
    if (!result.success) {
      return {
        success: false,
        error: result.error || "Attendance record not found or unauthorized",
      };
    }

    return { success: true };
  } catch (error) {
    const message = error instanceof AuthorizationError ? error.message : "Failed to void attendance check-in";
    return { success: false, error: message };
  }
}

export async function memberSelfCheckInAction(params: {
  gymId: string;
  memberId?: string;
}) {
  try {
    const parseResult = memberSelfCheckInSchema.safeParse(params);
    if (!parseResult.success) {
      return {
        success: false,
        error: parseResult.error.issues[0]?.message || "Invalid input parameters",
      };
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return { success: false, error: "Authentication required to check in" };
    }

    const { data: rpcResult, error: rpcError } = await supabase.rpc(
      "member_self_checkin_v1",
      {
        p_gym_id: params.gymId,
        p_member_id: params.memberId ?? null,
      }
    );

    if (rpcError) {
      return { success: false, error: "Unable to confirm self check-in." };
    }

    const result = (rpcResult || {}) as {
      success?: boolean;
      already_checked_in?: boolean;
      check_in_id?: string;
      check_in_time?: string;
      message?: string;
      error?: string;
      is_expired?: boolean;
      is_upcoming?: boolean;
    };

    if (!result.success) {
      return {
        success: false,
        error: result.error || "Unable to check in",
        isExpired: Boolean(result.is_expired),
        isUpcoming: Boolean(result.is_upcoming),
      };
    }

    return {
      success: true,
      alreadyCheckedIn: Boolean(result.already_checked_in),
      checkInId: result.check_in_id,
      checkInTime: result.check_in_time,
      message: result.message || "Checked in successfully! Enjoy your workout 💪",
    };
  } catch {
    const message = "Failed to self check in";
    return { success: false, error: message };
  }
}
