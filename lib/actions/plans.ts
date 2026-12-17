"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import {
  createPlanSchema,
  updatePlanSchema,
  togglePlanSchema,
  deletePlanSchema,
  type CreatePlanInput,
  type UpdatePlanInput,
  type TogglePlanInput,
  type DeletePlanInput,
} from "@/lib/validations/plans";

export type {
  CreatePlanInput,
  UpdatePlanInput,
  TogglePlanInput,
  DeletePlanInput,
};

function revalidatePlanWorkflowPaths(gymId: string) {
  revalidatePath(`/app/${gymId}/memberships`);
  revalidatePath(`/app/${gymId}/settings`);
  revalidatePath(`/app/${gymId}/members`);
}

function hasPlanBranchAccess(
  context: { role: string; branchIds?: string[] },
  branchId: string | null | undefined
): boolean {
  if (context.role === "owner" || context.role === "partner") {
    return true;
  }
  const allowedBranchIds = Array.isArray(context.branchIds) ? context.branchIds : [];
  if (allowedBranchIds.length === 0) {
    return false;
  }
  return Boolean(branchId && allowedBranchIds.includes(branchId));
}

// ============================================================================
// 2. Server Actions
// ============================================================================

/**
 * Creates a new membership plan template.
 * Strictly verifies `plans:manage` capability and branch authorization.
 */
export async function createPlanAction(input: CreatePlanInput) {
  try {
    const validated = createPlanSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "plans:manage",
      targetBranchId: validated.branchId,
    });

    const supabase = await createClient();

    // Verify active branch belongs to gym
    const { data: branch, error: branchErr } = await supabase
      .from("branches")
      .select("id, gym_id, is_active")
      .eq("id", validated.branchId)
      .eq("gym_id", context.gymId)
      .single();

    if (branchErr || !branch) {
      return { success: false, error: "Target branch not found or unauthorized" };
    }
    if ((branch as { is_active?: boolean }).is_active === false) {
      return { success: false, error: "Cannot create a plan on an archived branch" };
    }

    const { data: newPlan, error } = await supabase
      .from("membership_plans")
      .insert({
        branch_id: validated.branchId,
        name: validated.name.trim(),
        description: validated.description?.trim() || null,
        duration_days: validated.durationDays,
        price: validated.price,
        is_active: validated.isActive !== undefined ? validated.isActive : true,
      })
      .select("id, name, price, duration_days, is_active")
      .single();

    if (error || !newPlan) {
      return { success: false, error: error?.message || "Failed to create plan" };
    }

    revalidatePlanWorkflowPaths(context.gymId);

    return JSON.parse(
      JSON.stringify({
        success: true,
        planId: newPlan.id,
        plan: newPlan,
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}

/**
 * Updates an existing membership plan.
 * Historical Integrity Rule:
 * If the plan is already referenced by existing memberships and the price or duration is changed,
 * we do NOT mutate existing contracts retroactively. Instead, we deactivate the old plan row
 * and create a new plan version so active and historical contracts keep their original terms.
 */
export async function updatePlanAction(input: UpdatePlanInput) {
  try {
    const validated = updatePlanSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "plans:manage",
      targetBranchId: validated.branchId,
    });

    const supabase = await createClient();

    // 1. Fetch current plan with branch check
    const { data: existingPlan, error: fetchErr } = await supabase
      .from("membership_plans")
      .select("id, branch_id, name, description, duration_days, price, is_active, branches!inner(gym_id)")
      .eq("id", validated.planId)
      .single();

    if (fetchErr || !existingPlan) {
      return { success: false, error: "Membership plan not found" };
    }

    // Verify gym & branch isolation
    const planGymId = (existingPlan.branches as unknown as { gym_id: string })?.gym_id;
    if (planGymId && planGymId !== context.gymId) {
      return { success: false, error: "Unauthorized: plan belongs to another gym" };
    }
    if (existingPlan.branch_id && existingPlan.branch_id !== validated.branchId) {
      return { success: false, error: "Unauthorized: plan belongs to another branch" };
    }

    // 2. Check if plan is referenced by any existing memberships
    const { count: membershipCount, error: countErr } = await supabase
      .from("memberships")
      .select("id", { count: "exact", head: true })
      .eq("plan_id", validated.planId);

    if (countErr) {
      return { success: false, error: `Failed to check plan usage: ${countErr.message}` };
    }

    const hasMemberships = (membershipCount ?? 0) > 0;
    const priceChanged = Number(existingPlan.price) !== Number(validated.price);
    const durationChanged = Number(existingPlan.duration_days) !== Number(validated.durationDays);

    // 3. Historical Integrity Branching:
    // If price or duration changed AND memberships already reference it, preserve history!
    if (hasMemberships && (priceChanged || durationChanged)) {
      // Step A: Deactivate previous plan version so no new memberships pick it up
      const { error: deactivateErr } = await supabase
        .from("membership_plans")
        .update({
          is_active: false,
          updated_at: new Date().toISOString(),
        })
        .eq("id", validated.planId);

      if (deactivateErr) {
        return { success: false, error: `Failed to archive previous plan version: ${deactivateErr.message}` };
      }

      // Step B: Insert the new plan version with the updated terms
      const { data: newVersion, error: insertErr } = await supabase
        .from("membership_plans")
        .insert({
          branch_id: validated.branchId,
          name: validated.name.trim(),
          description: validated.description?.trim() || null,
          duration_days: validated.durationDays,
          price: validated.price,
          is_active: validated.isActive !== undefined ? validated.isActive : true,
        })
        .select("id")
        .single();

      if (insertErr || !newVersion) {
        return { success: false, error: `Failed to create new plan version: ${insertErr?.message}` };
      }

      revalidatePlanWorkflowPaths(context.gymId);

      return JSON.parse(
        JSON.stringify({
          success: true,
          planId: newVersion.id,
          versioned: true,
          message: "Plan updated with historical terms preserved for existing members.",
        })
      );
    }

    // 4. In-place update: either no memberships reference it yet, or terms (price/duration) did not change
    const { error: updateErr } = await supabase
      .from("membership_plans")
      .update({
        branch_id: validated.branchId,
        name: validated.name.trim(),
        description: validated.description?.trim() || null,
        duration_days: validated.durationDays,
        price: validated.price,
        is_active: validated.isActive !== undefined ? validated.isActive : existingPlan.is_active,
        updated_at: new Date().toISOString(),
      })
      .eq("id", validated.planId);

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    revalidatePlanWorkflowPaths(context.gymId);

    return JSON.parse(
      JSON.stringify({
        success: true,
        planId: validated.planId,
        versioned: false,
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}

/**
 * Toggles a plan active/inactive status.
 */
export async function togglePlanAction(input: TogglePlanInput) {
  try {
    const validated = togglePlanSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "plans:manage",
    });

    const supabase = await createClient();

    // Verify tenant
    const { data: plan, error: fetchErr } = await supabase
      .from("membership_plans")
      .select("id, branch_id, branches!inner(gym_id)")
      .eq("id", validated.planId)
      .single();

    if (fetchErr || !plan) {
      return { success: false, error: "Membership plan not found" };
    }

    const planGymId = (plan.branches as unknown as { gym_id: string })?.gym_id;
    if (planGymId && planGymId !== context.gymId) {
      return { success: false, error: "Unauthorized plan modification" };
    }
    if (!hasPlanBranchAccess(context, plan.branch_id)) {
      return { success: false, error: "Permission denied: No branch access for this plan" };
    }

    const { error: updateErr } = await supabase
      .from("membership_plans")
      .update({
        is_active: validated.isActive,
        updated_at: new Date().toISOString(),
      })
      .eq("id", validated.planId);

    if (updateErr) {
      return { success: false, error: updateErr.message };
    }

    revalidatePlanWorkflowPaths(context.gymId);

    return JSON.parse(
      JSON.stringify({
        success: true,
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}

/**
 * Safely archives a membership plan (`is_active = false`) to preserve historical membership & payment records.
 */
export async function deletePlanAction(input: DeletePlanInput) {
  try {
    const validated = deletePlanSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "plans:manage",
    });

    const supabase = await createClient();

    // 1. Verify tenant isolation
    const { data: plan, error: fetchErr } = await supabase
      .from("membership_plans")
      .select("id, name, is_active, branch_id, branches!inner(gym_id)")
      .eq("id", validated.planId)
      .single();

    if (fetchErr || !plan) {
      return { success: false, error: "Membership plan not found" };
    }

    const planGymId = (plan.branches as unknown as { gym_id: string })?.gym_id;
    if (planGymId && planGymId !== context.gymId) {
      return { success: false, error: "Unauthorized plan archival" };
    }
    if (!hasPlanBranchAccess(context, plan.branch_id)) {
      return { success: false, error: "Permission denied: No branch access for this plan" };
    }

    if (!plan.is_active) {
      return JSON.parse(
        JSON.stringify({
          success: true,
          archived: true,
          alreadyArchived: true,
          message: `Plan "${plan.name}" is already archived.`,
        })
      );
    }

    // 2. Archive plan explicitly instead of hard deletion to protect referential integrity
    const { error: archiveErr } = await supabase
      .from("membership_plans")
      .update({ is_active: false })
      .eq("id", validated.planId);

    if (archiveErr) {
      return { success: false, error: archiveErr.message };
    }

    revalidatePlanWorkflowPaths(context.gymId);

    return JSON.parse(
      JSON.stringify({
        success: true,
        archived: true,
        message: `Plan "${plan.name}" has been archived.`,
      })
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return JSON.parse(JSON.stringify({ success: false, error: message }));
  }
}
