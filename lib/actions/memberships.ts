"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { getTodayIST, calculateMembershipEndDate } from "@/lib/utils";
import { shiftISTDateString } from "@/lib/attendance-utils";
import { roundMoney } from "@/lib/utils/membership-dues";
import {
  assignMembershipSchema,
  bulkAssignMembershipsSchema,
  manageMembershipSchema,
  type AssignMembershipInput,
  type BulkAssignMembershipsInput,
  type ManageMembershipInput,
} from "@/lib/validations/memberships";

export type {
  AssignMembershipInput,
  BulkAssignMembershipsInput,
  ManageMembershipInput,
};

export interface SkippedBulkMember {
  memberId: string;
  fullName: string;
  reason: string;
}

export interface BulkAssignMembershipsResult {
  success: boolean;
  assignedCount: number;
  duplicateCount?: number;
  failedCount?: number;
  skippedMembers: SkippedBulkMember[];
  error?: string;
}

export type { MembershipLifecycleStatus } from "@/lib/utils/membership-status";

function revalidateMembershipWorkflowPaths(gymId: string, memberId?: string): void {
  revalidatePath(`/app/${gymId}/memberships`);
  revalidatePath(`/app/${gymId}/members`);
  revalidatePath(`/app/${gymId}/dashboard`);
  revalidatePath(`/app/${gymId}/attendance`);
  revalidatePath(`/app/${gymId}/follow-ups`);
  revalidatePath(`/app/${gymId}/payments`);
  revalidatePath(`/app/${gymId}/reports`);
  if (memberId) {
    revalidatePath(`/app/${gymId}/members/${memberId}`);
  }
}

// ============================================================================
// 3. Server Actions
// ============================================================================

/**
 * Assigns a membership plan to a member.
 * Strictly verifies `members:manage` capability, tenant isolation,
 * calculates non-overlapping contract validity dates, and records payment
 * with database-level idempotency protection.
 */
export async function assignMembershipAction(input: AssignMembershipInput) {
  try {
    const validated = assignMembershipSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "members:manage",
      targetBranchId: validated.branchId,
    });

    const supabase = await createClient();

    // 1. Verify member belongs to this branch and gym
    const { data: member, error: memberErr } = await supabase
      .from("members")
      .select("id, full_name, phone, branch_id, branches!inner(gym_id)")
      .eq("id", validated.memberId)
      .single();

    if (memberErr || !member) {
      return { success: false, error: "Member not found" };
    }

    const memberGymId = (member.branches as unknown as { gym_id: string })?.gym_id;
    if (memberGymId !== context.gymId) {
      return { success: false, error: "Unauthorized member access across gym boundary" };
    }
    if (member.branch_id && member.branch_id !== validated.branchId) {
      return { success: false, error: "Member does not belong to the selected branch" };
    }
    if (validated.amountPaid > 0 && !hasCapability(context.role, "payments:record")) {
      return { success: false, error: "Permission denied: Missing 'payments:record' capability" };
    }

    // 2. Fetch selected membership plan
    const { data: plan, error: planErr } = await supabase
      .from("membership_plans")
      .select("id, name, duration_days, price, is_active, branch_id")
      .eq("id", validated.planId)
      .single();

    if (planErr || !plan) {
      return { success: false, error: "Membership plan not found" };
    }

    if (!plan.is_active) {
      return { success: false, error: "Cannot assign an inactive membership plan" };
    }

    if (plan.branch_id && plan.branch_id !== validated.branchId) {
      return { success: false, error: "Selected plan does not belong to this branch" };
    }

    const planPrice = roundMoney(Number(plan.price));
    if (validated.amountPaid > planPrice) {
      return {
        success: false,
        error: `Amount paid (₹${validated.amountPaid}) cannot exceed plan fee (₹${planPrice})`,
      };
    }

    // 3. Compute fallback display dates in IST and invoke atomic assign_membership_v1 RPC
    const startDateStr = validated.startDate;
    const endDateStr = calculateMembershipEndDate(startDateStr, plan.duration_days);
    const todayIST = getTodayIST();
    const actualPaymentDate = validated.paymentDate || todayIST;
    const normalizedIdemKey = validated.paymentIdempotencyKey?.trim() || null;

    if (typeof supabase.rpc !== "function") {
      return {
        success: false,
        error: "Membership assignment service is temporarily unavailable.",
      };
    }

    const { data: rpcAssign, error: rpcAssignErr } = await supabase.rpc(
      "assign_membership_v1",
      {
        p_gym_id: context.gymId,
        p_branch_id: validated.branchId,
        p_member_id: validated.memberId,
        p_plan_id: plan.id,
        p_start_date: startDateStr,
        p_amount_paid: validated.amountPaid,
        p_payment_method: validated.paymentMethod,
        p_payment_date: actualPaymentDate,
        p_notes: validated.notes || null,
        p_idempotency_key: normalizedIdemKey,
      }
    );

    if (rpcAssignErr) {
      return { success: false, error: rpcAssignErr.message };
    }

    if (!rpcAssign || typeof rpcAssign !== "object") {
      return {
        success: false,
        error: "Membership assignment service returned an unexpected response.",
      };
    }

    const assignObj = rpcAssign as {
      success?: boolean;
      error?: string;
      is_duplicate?: boolean;
      membership_id?: string;
      payment_id?: string | null;
      start_date?: string;
      end_date?: string;
      plan_name?: string;
    };

    if (
      assignObj.success !== true ||
      typeof assignObj.membership_id !== "string" ||
      !assignObj.membership_id
    ) {
      return {
        success: false,
        error: assignObj.error || "Failed to assign membership contract.",
      };
    }

    revalidateMembershipWorkflowPaths(context.gymId, validated.memberId);
    return JSON.parse(
      JSON.stringify({
        success: true,
        isDuplicate: Boolean(assignObj.is_duplicate),
        membershipId: assignObj.membership_id,
        paymentId: assignObj.payment_id || null,
        startDate: assignObj.start_date || startDateStr,
        endDate: assignObj.end_date || endDateStr,
        planName: assignObj.plan_name || plan.name,
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}

/**
 * Bulk assigns a membership plan to multiple members.
 * Atomic, branch-isolated, date-overlap protected, and preserves payment invariants (zero payment rows).
 */
export async function bulkAssignMembershipsAction(
  input: BulkAssignMembershipsInput
): Promise<BulkAssignMembershipsResult> {
  try {
    const validated = bulkAssignMembershipsSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "members:manage",
      targetBranchId: validated.branchId,
    });

    const supabase = await createClient();

    // 1. Fetch and verify membership plan
    const { data: plan, error: planErr } = await supabase
      .from("membership_plans")
      .select("id, name, duration_days, price, is_active, branch_id, branches!inner(gym_id)")
      .eq("id", validated.planId)
      .single();

    if (planErr || !plan) {
      return {
        success: false,
        assignedCount: 0,
        skippedMembers: [],
        error: "Membership plan not found",
      };
    }

    const planGymId = (plan.branches as unknown as { gym_id: string })?.gym_id;
    if (planGymId && planGymId !== context.gymId) {
      return {
        success: false,
        assignedCount: 0,
        skippedMembers: [],
        error: "Unauthorized plan access across gym boundary",
      };
    }

    if (!plan.is_active) {
      return {
        success: false,
        assignedCount: 0,
        skippedMembers: [],
        error: "Cannot assign an inactive membership plan",
      };
    }

    if (plan.branch_id && plan.branch_id !== validated.branchId) {
      return {
        success: false,
        assignedCount: 0,
        skippedMembers: [],
        error: "Plan belongs to a different branch than the target assignment branch",
      };
    }

    // 2. Fetch target members belonging to this gym and branch
    const { data: members, error: membersErr } = await supabase
      .from("members")
      .select("id, full_name, branch_id, branches!inner(gym_id)")
      .in("id", validated.memberIds)
      .eq("branches.gym_id", context.gymId);

    if (membersErr) {
      return {
        success: false,
        assignedCount: 0,
        skippedMembers: [],
        error: `Failed to fetch target members: ${membersErr.message}`,
      };
    }

    const membersMap = new Map((members || []).map((m) => [m.id, m]));
    const skippedMembers: SkippedBulkMember[] = [];
    const eligibleMembers: Array<{ id: string; full_name: string }> = [];

    // Verify each member belongs to this gym and branch
    for (const memberId of validated.memberIds) {
      const member = membersMap.get(memberId);
      if (!member) {
        skippedMembers.push({
          memberId,
          fullName: "Unknown Member",
          reason: "Member not found or unauthorized across gym boundary",
        });
        continue;
      }

      if (member.branch_id !== validated.branchId) {
        skippedMembers.push({
          memberId,
          fullName: member.full_name,
          reason: "Member belongs to a different branch than the target assignment branch",
        });
        continue;
      }

      eligibleMembers.push({ id: member.id, full_name: member.full_name });
    }

    if (eligibleMembers.length === 0) {
      return {
        success: true,
        assignedCount: 0,
        skippedMembers,
      };
    }

    // 3. Compute contract validity dates
    const startDateStr = validated.startDate;
    const endDateStr = calculateMembershipEndDate(startDateStr, plan.duration_days);
    const todayIST = getTodayIST();

    // 4. Overlap Safeguards: Query existing contracts for eligible members
    const eligibleIds = eligibleMembers.map((m) => m.id);
    const { data: existingContracts, error: contractsErr } = await supabase
      .from("memberships")
      .select("id, member_id, start_date, end_date, status")
      .in("member_id", eligibleIds)
      .lte("start_date", endDateStr)
      .gte("end_date", startDateStr);

    if (contractsErr) {
      return {
        success: false,
        assignedCount: 0,
        skippedMembers,
        error: `Failed to check contract overlaps: ${contractsErr.message}`,
      };
    }

    const overlapMap = new Map<string, { start: string; end: string }>();
    (existingContracts || []).forEach((c) => {
      if (c.status !== "cancelled") {
        overlapMap.set(c.member_id, { start: c.start_date, end: c.end_date });
      }
    });

    const membersToAssign: Array<{ id: string; full_name: string }> = [];
    for (const member of eligibleMembers) {
      if (overlapMap.has(member.id)) {
        const o = overlapMap.get(member.id)!;
        skippedMembers.push({
          memberId: member.id,
          fullName: member.full_name,
          reason: `Overlaps with existing contract (${o.start} to ${o.end})`,
        });
      } else {
        membersToAssign.push(member);
      }
    }

    if (membersToAssign.length === 0) {
      return {
        success: true,
        assignedCount: 0,
        duplicateCount: 0,
        failedCount: 0,
        skippedMembers,
      };
    }

    if (typeof supabase.rpc !== "function") {
      return {
        success: false,
        assignedCount: 0,
        duplicateCount: 0,
        failedCount: membersToAssign.length,
        skippedMembers,
        error: "Membership assignment service is temporarily unavailable.",
      };
    }

    // 5. Assign via atomic assign_membership_v1 RPC in bounded batches with deterministic idempotency keys
    // Invariant: Zero payment rows inserted (p_amount_paid = 0).
    let assignedCount = 0;
    let duplicateCount = 0;
    let failedCount = 0;
    let firstFailureError: string | null = null;
    const BATCH_SIZE = 5;

    for (let i = 0; i < membersToAssign.length; i += BATCH_SIZE) {
      const batch = membersToAssign.slice(i, i + BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map(async (member) => {
          const idemKey = `bulk:${context.gymId}:${validated.branchId}:${plan.id}:${startDateStr}:${member.id}`;
          const { data: rpcAssign, error: rpcErr } = await supabase.rpc(
            "assign_membership_v1",
            {
              p_gym_id: context.gymId,
              p_branch_id: validated.branchId,
              p_member_id: member.id,
              p_plan_id: plan.id,
              p_start_date: startDateStr,
              p_amount_paid: 0,
              p_payment_method: "cash",
              p_payment_date: todayIST,
              p_notes: `Bulk assigned: ${plan.name}`,
              p_idempotency_key: idemKey,
            }
          );

          if (rpcErr) {
            return {
              member,
              status: "failed" as const,
              reason: rpcErr.message || "Failed to assign membership",
            };
          }
          if (!rpcAssign || typeof rpcAssign !== "object") {
            return {
              member,
              status: "failed" as const,
              reason: "Unexpected assignment service response",
            };
          }
          const assignObj = rpcAssign as {
            success?: boolean;
            error?: string;
            is_duplicate?: boolean;
            membership_id?: string;
          };
          if (
            assignObj.success !== true ||
            typeof assignObj.membership_id !== "string" ||
            !assignObj.membership_id
          ) {
            return {
              member,
              status: "failed" as const,
              reason: assignObj.error || "Failed to assign membership",
            };
          }
          return {
            member,
            status: assignObj.is_duplicate ? ("duplicate" as const) : ("assigned" as const),
          };
        })
      );

      for (const outcome of batchResults) {
        if (outcome.status === "assigned") {
          assignedCount += 1;
        } else if (outcome.status === "duplicate") {
          duplicateCount += 1;
          skippedMembers.push({
            memberId: outcome.member.id,
            fullName: outcome.member.full_name,
            reason: "Already assigned (idempotent retry)",
          });
        } else {
          const failureReason =
            "reason" in outcome && outcome.reason
              ? outcome.reason
              : "Failed to assign membership";
          failedCount += 1;
          if (!firstFailureError) firstFailureError = failureReason;
          skippedMembers.push({
            memberId: outcome.member.id,
            fullName: outcome.member.full_name,
            reason: failureReason,
          });
        }
      }
    }

    if (assignedCount > 0) {
      revalidateMembershipWorkflowPaths(context.gymId);
    }

    if (assignedCount === 0 && duplicateCount === 0 && failedCount > 0) {
      return {
        success: false,
        assignedCount: 0,
        duplicateCount: 0,
        failedCount,
        skippedMembers,
        error: firstFailureError || "Failed to assign memberships.",
      };
    }

    return JSON.parse(
      JSON.stringify({
        success: true,
        assignedCount,
        duplicateCount,
        failedCount,
        skippedMembers,
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(
      JSON.stringify({
        success: false,
        assignedCount: 0,
        duplicateCount: 0,
        failedCount: 0,
        skippedMembers: [],
        error: message,
      })
    );
  }
}

/**
 * Safely manages membership lifecycle updates: adjust dates / freeze days,
 * upgrade / change plan, or cancel membership without silent cash payments.
 */
export async function manageMembershipAction(input: ManageMembershipInput) {
  try {
    const validated = manageMembershipSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "memberships:manage",
    });

    const supabase = await createClient();

    // 1. Fetch current membership with member and branch validation
    const { data: membership, error: memErr } = await supabase
      .from("memberships")
      .select("id, member_id, plan_id, start_date, end_date, status, notes, members!inner(id, full_name, branch_id, branches!inner(gym_id)), membership_plans(id, name, duration_days, price)")
      .eq("id", validated.membershipId)
      .single();

    if (memErr || !membership) {
      return { success: false, error: "Membership contract not found" };
    }

    const memberInfo = membership.members as unknown as {
      branch_id?: string;
      branches?: { gym_id: string };
    } | null;
    const memberGymId = memberInfo?.branches?.gym_id;
    const memberBranchId = memberInfo?.branch_id;
    if (memberGymId !== context.gymId) {
      return { success: false, error: "Unauthorized access across gym boundary" };
    }

    if (
      context.role !== "owner" &&
      context.role !== "partner" &&
      memberBranchId &&
      !context.branchIds.includes(memberBranchId)
    ) {
      return { success: false, error: "Permission denied: No access to this member's branch" };
    }

    if (membership.member_id !== validated.memberId) {
      return { success: false, error: "Contract does not belong to specified member" };
    }

    if (!["owner", "partner", "manager"].includes(context.role)) {
      return {
        success: false,
        error: "Owner, partner, or manager authorization required for membership plan or lifecycle changes",
      };
    }

    if (validated.operation === "cancel_membership") {
      if (typeof supabase.rpc !== "function") {
        return {
          success: false,
          error: "Membership cancellation service is temporarily unavailable.",
        };
      }

      const { data: rpcLifecycle, error: rpcLifecycleErr } = await supabase.rpc(
        "manage_membership_v1",
        {
          p_gym_id: context.gymId,
          p_membership_id: validated.membershipId,
          p_action: "cancel",
          p_reason: validated.reason?.trim() || null,
        }
      );

      if (rpcLifecycleErr) {
        return { success: false, error: rpcLifecycleErr.message };
      }

      if (!rpcLifecycle || typeof rpcLifecycle !== "object") {
        return {
          success: false,
          error: "Membership cancellation service returned an unexpected response.",
        };
      }

      const lifecycleObj = rpcLifecycle as {
        success?: boolean;
        error?: string;
        status?: string;
      };
      if (lifecycleObj.success !== true) {
        return {
          success: false,
          error: lifecycleObj.error || "Failed to cancel membership.",
        };
      }

      revalidateMembershipWorkflowPaths(context.gymId, validated.memberId);
      return JSON.parse(
        JSON.stringify({
          success: true,
          operation: "cancel_membership",
          status: lifecycleObj.status || "cancelled",
        })
      );
    }

    const todayIST = getTodayIST();

    if (validated.operation === "adjust_dates") {
      if (
        membership.status === "cancelled" ||
        membership.status === "renewed" ||
        membership.status === "completed"
      ) {
        return {
          success: false,
          error: `Cannot adjust validity of a ${membership.status} membership contract`,
        };
      }

      const newStartDate = validated.startDate || membership.start_date;
      let newEndDate = validated.endDate || membership.end_date;

      if (validated.freezeDays || validated.extensionDays) {
        const addedDays = (validated.freezeDays || 0) + (validated.extensionDays || 0);
        newEndDate = shiftISTDateString(newEndDate, addedDays);
      }

      if (newEndDate < newStartDate) {
        return { success: false, error: "End date cannot precede start date" };
      }

      const { data: siblingContracts } = await supabase
        .from("memberships")
        .select("id, start_date, end_date, status")
        .eq("member_id", validated.memberId)
        .neq("id", validated.membershipId)
        .eq("status", "active")
        .lte("start_date", newEndDate)
        .gte("end_date", newStartDate)
        .limit(1);

      if (siblingContracts && siblingContracts.length > 0) {
        const c = siblingContracts[0];
        return {
          success: false,
          error: `Adjusted dates overlap with another active contract (${c.start_date} to ${c.end_date})`,
        };
      }

      const newStatus = newEndDate >= todayIST ? "active" : "expired";
      const noteAppend = validated.reason
        ? `Validity adjusted: ${validated.reason}`
        : validated.freezeDays
        ? `Freeze applied: +${validated.freezeDays} days`
        : `Validity updated (${newStartDate} to ${newEndDate})`;

      const updatedNotes = membership.notes
        ? `${membership.notes}\n• ${noteAppend}`
        : noteAppend;

      if (typeof supabase.rpc !== "function") {
        return {
          success: false,
          error: "Membership update service is temporarily unavailable.",
        };
      }

      const { data: rpcUpdMs, error: rpcUpdMsErr } = await supabase.rpc(
        "update_membership_v1",
        {
          p_gym_id: context.gymId,
          p_membership_id: validated.membershipId,
          p_operation: "adjust_dates",
          p_start_date: newStartDate,
          p_end_date: newEndDate,
          p_new_plan_id: null,
          p_notes: updatedNotes,
        }
      );

      if (rpcUpdMsErr) {
        return { success: false, error: `Failed to adjust dates: ${rpcUpdMsErr.message}` };
      }

      if (!rpcUpdMs || typeof rpcUpdMs !== "object") {
        return {
          success: false,
          error: "Membership update service returned an unexpected response.",
        };
      }

      const updObj = rpcUpdMs as {
        success?: boolean;
        error?: string;
        start_date?: string;
        end_date?: string;
        status?: string;
      };
      if (updObj.success !== true) {
        return {
          success: false,
          error: updObj.error || "Failed to adjust dates.",
        };
      }

      revalidateMembershipWorkflowPaths(context.gymId, validated.memberId);
      return JSON.parse(
        JSON.stringify({
          success: true,
          operation: "adjust_dates",
          startDate: updObj.start_date || newStartDate,
          endDate: updObj.end_date || newEndDate,
          status: updObj.status || newStatus,
        })
      );
    } else if (validated.operation === "change_plan") {
      if (
        membership.status === "cancelled" ||
        membership.status === "renewed" ||
        membership.status === "completed"
      ) {
        return {
          success: false,
          error: `Cannot change plan on a ${membership.status} membership contract`,
        };
      }

      if (!validated.newPlanId) {
        return { success: false, error: "Please select a new membership plan" };
      }

      const { data: newPlan, error: planErr } = await supabase
        .from("membership_plans")
        .select("id, name, duration_days, price, is_active, branch_id, branches!inner(gym_id)")
        .eq("id", validated.newPlanId)
        .single();

      if (planErr || !newPlan) {
        return { success: false, error: "Selected plan not found" };
      }

      const newPlanGymId = (newPlan.branches as unknown as { gym_id?: string } | null)?.gym_id;
      if (newPlanGymId && newPlanGymId !== context.gymId) {
        return { success: false, error: "Unauthorized plan access across gym boundary" };
      }

      if (newPlan.branch_id && memberBranchId && newPlan.branch_id !== memberBranchId) {
        return { success: false, error: "Selected plan does not belong to the member's branch" };
      }

      if (!newPlan.is_active) {
        return { success: false, error: "Cannot switch to an inactive membership plan" };
      }

      // Compute new end date cleanly in IST calendar arithmetic
      const newEndDate = calculateMembershipEndDate(
        membership.start_date,
        newPlan.duration_days
      );

      const { data: siblingContracts } = await supabase
        .from("memberships")
        .select("id, start_date, end_date, status")
        .eq("member_id", validated.memberId)
        .neq("id", validated.membershipId)
        .eq("status", "active")
        .lte("start_date", newEndDate)
        .gte("end_date", membership.start_date)
        .limit(1);

      if (siblingContracts && siblingContracts.length > 0) {
        const c = siblingContracts[0];
        return {
          success: false,
          error: `New plan dates overlap with another active contract (${c.start_date} to ${c.end_date})`,
        };
      }

      const newStatus = newEndDate >= todayIST ? "active" : "expired";

      const noteAppend = `Plan changed to ${newPlan.name} (₹${newPlan.price}, ${newPlan.duration_days}d). Unpaid balance remains for ledger.` +
        (validated.reason?.trim() ? " Reason: " + validated.reason.trim() : "");
      const updatedNotes = membership.notes
        ? `${membership.notes}\n• ${noteAppend}`
        : noteAppend;

      if (typeof supabase.rpc !== "function") {
        return {
          success: false,
          error: "Membership plan update service is temporarily unavailable.",
        };
      }

      const { data: rpcPlanMs, error: rpcPlanMsErr } = await supabase.rpc(
        "update_membership_v1",
        {
          p_gym_id: context.gymId,
          p_membership_id: validated.membershipId,
          p_operation: "change_plan",
          p_start_date: null,
          p_end_date: null,
          p_new_plan_id: newPlan.id,
          p_notes: updatedNotes,
        }
      );

      if (rpcPlanMsErr) {
        return { success: false, error: `Failed to change plan: ${rpcPlanMsErr.message}` };
      }

      if (!rpcPlanMs || typeof rpcPlanMs !== "object") {
        return {
          success: false,
          error: "Membership plan update service returned an unexpected response.",
        };
      }

      const planMsObj = rpcPlanMs as {
        success?: boolean;
        error?: string;
        start_date?: string;
        end_date?: string;
        status?: string;
      };
      if (planMsObj.success !== true) {
        return {
          success: false,
          error: planMsObj.error || "Failed to change plan.",
        };
      }

      revalidateMembershipWorkflowPaths(context.gymId, validated.memberId);
      return JSON.parse(
        JSON.stringify({
          success: true,
          operation: "change_plan",
          planId: newPlan.id,
          planName: newPlan.name,
          newPlanName: newPlan.name,
          startDate: planMsObj.start_date || membership.start_date,
          endDate: planMsObj.end_date || newEndDate,
          status: planMsObj.status || newStatus,
        })
      );
    }

    return { success: false, error: "Invalid lifecycle operation" };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(
      JSON.stringify({
        success: false,
        error: message,
      })
    );
  }
}

