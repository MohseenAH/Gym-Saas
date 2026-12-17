"use server";

import { createClient, getCachedUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const onboardingSchema = z.object({
  fullName: z.string().min(2, "Owner name must be at least 2 characters"),
  phone: z.string().min(8, "Phone number must be at least 8 digits"),
  gymName: z.string().min(2, "Gym / Business name must be at least 2 characters"),
  branchName: z.string().optional(),
  pilotCode: z.string().optional(),
});

export async function completeOnboardingAction(formData: FormData) {
  const rawData = {
    fullName: (formData.get("fullName") as string)?.trim() || "",
    phone: (formData.get("phone") as string)?.trim() || "",
    gymName: (formData.get("gymName") as string)?.trim() || "",
    branchName: (formData.get("branchName") as string)?.trim() || "Main Branch",
    pilotCode: (formData.get("pilotCode") as string)?.trim() || "",
  };

  const validation = onboardingSchema.safeParse(rawData);
  if (!validation.success) {
    return {
      success: false,
      error: validation.error.issues[0]?.message || "Invalid form data",
    };
  }

  const { fullName, phone, gymName, branchName } = validation.data;
  const effectiveBranchName = branchName?.trim() || "Main Branch";

  const supabase = await createClient();
  const user = await getCachedUser();

  if (!user) {
    return {
      success: false,
      error: "Authentication required. Please sign in first.",
    };
  }

  let gymId: string | null = null;

  // Provision workspace atomically via authorized SECURITY DEFINER onboarding RPC
  try {
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      "create_owner_account_v2",
      {
        p_full_name: fullName,
        p_gym_name: gymName,
        p_phone: phone,
      }
    );

    if (rpcError || !rpcData) {
      const msg = rpcError?.message || "Unable to set up gym workspace";
      return { success: false, error: msg };
    }

    const data = rpcData as { gym_id?: string; branch_id?: string };
    gymId = data.gym_id || null;

    if (gymId && data.branch_id && effectiveBranchName !== "Main Branch") {
      await supabase
        .from("branches")
        .update({ name: effectiveBranchName })
        .eq("id", data.branch_id)
        .eq("gym_id", gymId);
    }
  } catch (err: unknown) {
    console.error("Onboarding error:", err);
    const msg = err instanceof Error ? err.message : "Unable to set up gym workspace";
    return { success: false, error: msg };
  }

  if (!gymId) {
    const { data: latestMembership } = await supabase
      .from("gym_users")
      .select("gym_id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestMembership?.gym_id) {
      gymId = latestMembership.gym_id;
    }
  }

  if (gymId) {
    revalidatePath("/select-workspace");
    revalidatePath("/dashboard");
    revalidatePath(`/app/${gymId}/dashboard`);
    redirect(`/app/${gymId}/dashboard`);
  }

  redirect("/dashboard");
}
