"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";

const createBranchSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  name: z.string().min(2, "Branch name must be at least 2 characters"),
  code: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
});

export async function createBranchAction(input: z.infer<typeof createBranchSchema>) {
  try {
    const validated = createBranchSchema.parse(input);

    await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "branches:manage",
    });

    const supabase = await createClient();

    const { data: branch, error } = await supabase
      .from("branches")
      .insert({
        gym_id: validated.gymId,
        name: validated.name.trim(),
        code: validated.code?.trim() || null,
        address: validated.address?.trim() || null,
        city: validated.city?.trim() || null,
        is_active: true,
      })
      .select("id, name")
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath(`/app/${validated.gymId}/branches`);
    revalidatePath(`/app/${validated.gymId}`, "layout");

    return { success: true, branchId: branch.id };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create branch";
    return { success: false, error: message };
  }
}

const updateBranchSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  name: z.string().min(2, "Branch name must be at least 2 characters"),
  code: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  city: z.string().optional().nullable(),
  isActive: z.boolean().default(true),
});

export async function updateBranchAction(input: z.infer<typeof updateBranchSchema>) {
  try {
    const validated = updateBranchSchema.parse(input);

    await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "branches:manage",
    });

    const supabase = await createClient();

    const { data: existingBranch, error: fetchError } = await supabase
      .from("branches")
      .select("id, gym_id, is_active")
      .eq("id", validated.branchId)
      .eq("gym_id", validated.gymId)
      .maybeSingle();

    if (fetchError) {
      return { success: false, error: fetchError.message };
    }

    if (!existingBranch) {
      return { success: false, error: "Branch not found in this gym workspace" };
    }

    if (existingBranch.is_active && !validated.isActive) {
      const { data: activeBranches, error: activeError } = await supabase
        .from("branches")
        .select("id")
        .eq("gym_id", validated.gymId)
        .eq("is_active", true);

      if (activeError) {
        return { success: false, error: activeError.message };
      }

      if ((activeBranches?.length || 0) <= 1) {
        return {
          success: false,
          error: "At least one active branch is required for this gym workspace.",
        };
      }
    }

    const updatePayload: {
      name: string;
      address: string | null;
      city: string | null;
      is_active: boolean;
      updated_at: string;
      code?: string | null;
    } = {
      name: validated.name.trim(),
      address: validated.address?.trim() || null,
      city: validated.city?.trim() || null,
      is_active: validated.isActive,
      updated_at: new Date().toISOString(),
    };

    if (validated.code !== undefined) {
      updatePayload.code = validated.code?.trim() || null;
    }

    const { data: updatedBranch, error } = await supabase
      .from("branches")
      .update(updatePayload)
      .eq("id", validated.branchId)
      .eq("gym_id", validated.gymId)
      .select("id")
      .maybeSingle();

    if (error) {
      return { success: false, error: error.message };
    }

    if (!updatedBranch) {
      return { success: false, error: "Branch update was rejected or not found" };
    }

    revalidatePath(`/app/${validated.gymId}/branches`);
    revalidatePath(`/app/${validated.gymId}`, "layout");

    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update branch";
    return { success: false, error: message };
  }
}
