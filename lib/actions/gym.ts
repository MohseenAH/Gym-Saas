"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";

const updateGymProfileSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  name: z
    .string()
    .trim()
    .min(2, "Gym name must be at least 2 characters")
    .max(120, "Gym name cannot exceed 120 characters"),
  phone: z.string().trim().max(30, "Phone number too long").optional().nullable(),
  email: z
    .string()
    .trim()
    .max(160, "Email address too long")
    .refine(
      (val) => val === "" || z.string().email().safeParse(val).success,
      "Enter a valid email address"
    )
    .optional()
    .nullable(),
  address: z
    .string()
    .trim()
    .max(300, "Address cannot exceed 300 characters")
    .optional()
    .nullable(),
});

export async function updateGymProfileAction(input: z.infer<typeof updateGymProfileSchema>) {
  try {
    const validated = updateGymProfileSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "settings:manage",
    });

    const supabase = await createClient();

    const updatePayload: {
      name: string;
      phone: string | null;
      updated_at: string;
      email?: string | null;
      address?: string | null;
    } = {
      name: validated.name.trim(),
      phone: validated.phone?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    if (validated.email !== undefined) {
      updatePayload.email = validated.email?.trim() || null;
    }
    if (validated.address !== undefined) {
      updatePayload.address = validated.address?.trim() || null;
    }

    const { data: updatedGym, error } = await supabase
      .from("gyms")
      .update(updatePayload)
      .eq("id", context.gymId)
      .select("id")
      .single();

    if (error || !updatedGym) {
      return {
        success: false,
        error: error?.message || "Gym workspace not found or update denied",
      };
    }

    revalidatePath(`/app/${context.gymId}/settings`);
    revalidatePath(`/app/${context.gymId}/dashboard`);
    revalidatePath(`/app/${context.gymId}/payments`);
    revalidatePath(`/app/${context.gymId}/notices`);

    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update gym profile";
    return { success: false, error: message };
  }
}

import {
  createPlanAction as baseCreatePlanAction,
  togglePlanAction as baseTogglePlanAction,
} from "@/lib/actions/plans";

const createPlanSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID").optional(),
  name: z.string().min(2, "Plan name must be at least 2 characters"),
  durationDays: z.number().int().min(1, "Duration must be at least 1 day"),
  price: z.number().min(0, "Price cannot be negative"),
});

export async function createPlanAction(input: z.infer<typeof createPlanSchema>) {
  try {
    const validated = createPlanSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "plans:manage",
      targetBranchId: validated.branchId,
    });

    const branchId =
      validated.branchId || context.accessibleBranches[0]?.id;

    if (!branchId) {
      return { success: false, error: "No active branch found to associate plan with" };
    }

    return await baseCreatePlanAction({
      gymId: context.gymId,
      branchId,
      name: validated.name,
      durationDays: validated.durationDays,
      price: validated.price,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create membership plan";
    return { success: false, error: message };
  }
}

export async function togglePlanAction(params: {
  gymId: string;
  planId: string;
  isActive: boolean;
}) {
  return await baseTogglePlanAction(params);
}

export async function redeemPilotCodeAction(params: {
  gymId: string;
  code: string;
}) {
  try {
    const context = await getAuthorizedActionContext({
      gymId: params.gymId,
      capability: "settings:manage",
    });

    const cleanCode = params.code.trim().toUpperCase();
    const VALID_PILOT_CODES = ["PILOT60", "GYMAPRA60", "PILOT-2026", "EARLY-ACCESS"];

    if (!VALID_PILOT_CODES.includes(cleanCode)) {
      return { success: false, error: "Invalid or expired pilot code. Please contact GymApra support." };
    }

    const supabase = await createClient();

    // Fetch gym's account ID
    const { data: gym, error: gymErr } = await supabase
      .from("gyms")
      .select("account_id")
      .eq("id", params.gymId)
      .single();

    if (gymErr || !gym?.account_id) {
      return { success: false, error: "Gym account not found" };
    }

    // Extend trial to 60 days from now
    const pilotEndsAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

    const { data: updatedAccount, error: accErr } = await supabase
      .from("accounts")
      .update({
        trial_ends_at: pilotEndsAt,
        subscription_tier: "pro",
      })
      .eq("id", gym.account_id)
      .select("id")
      .single();

    if (accErr || !updatedAccount) {
      return { success: false, error: accErr?.message || "Failed to update subscription tier" };
    }

    revalidatePath(`/app/${context.gymId}/settings`);
    revalidatePath(`/app/${context.gymId}/dashboard`);

    return {
      success: true,
      message: "Pilot access activated! Your gym now has 60 full days of Pro access.",
      trialEndsAt: pilotEndsAt,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to redeem pilot code";
    return { success: false, error: message };
  }
}
