import { createClient as createBrowserSupabaseClient } from "@/lib/supabase/client";
import { staffCheckInAction } from "@/lib/actions/attendance";

export interface ManualCheckInRequest {
  gymId: string;
  branchId: string;
  memberId: string;
  isOverride?: boolean;
  overrideReason?: string;
}

export interface ManualCheckInResult {
  success: boolean;
  error?: string;
  alreadyCheckedIn?: boolean;
  checkInId?: string;
  checkInTime?: string;
  message?: string;
  isExpired?: boolean;
  isUpcoming?: boolean;
  planStartDate?: string;
  needsManagerOverride?: boolean;
}

interface RawCheckInRpcPayload {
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
}

/**
 * Executes manual check-in in a single Browser -> Supabase RPC hop when
 * quick_manual_checkin_v1 is available, and falls back to staffCheckInAction
 * (which also strictly invokes quick_manual_checkin_v1 on the server) on
 * transient client errors.
 */
export async function performManualCheckIn(
  params: ManualCheckInRequest
): Promise<ManualCheckInResult> {
  const canTryBrowserRpc =
    typeof window !== "undefined" &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    );

  if (canTryBrowserRpc) {
    try {
      const supabase = createBrowserSupabaseClient();
      if (supabase && typeof supabase.rpc === "function") {
        const { data, error } = await supabase.rpc("quick_manual_checkin_v1", {
          p_gym_id: params.gymId,
          p_branch_id: params.branchId,
          p_member_id: params.memberId,
          p_is_override: Boolean(params.isOverride),
          p_override_reason: params.isOverride ? params.overrideReason?.trim() || null : null,
        });

        if (error) {
          const code = (error.code || "").toUpperCase();
          if (code === "42501" || code === "22023") {
            return { success: false, error: "Check-in is not permitted for this member or branch." };
          }
          // Fall through to staffCheckInAction for server-side RPC execution
        } else if (data && typeof data === "object") {
          const payload = data as RawCheckInRpcPayload;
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
        }
      }
    } catch {
      // Fallback to staffCheckInAction (server RPC path)
    }
  }

  return await staffCheckInAction(params);
}

export function resetManualCheckInClientCacheForTests(): void {
  // No-op retained for test compatibility after cooldown cache removal
}
