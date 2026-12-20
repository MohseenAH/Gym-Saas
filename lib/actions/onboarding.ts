"use server";

import { createClient, getCachedUser } from "@/lib/supabase/server";
import { resolvePostLoginRedirect } from "@/lib/auth/redirect";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const onboardingSchema = z.object({
  fullName: z.string().min(2, "Owner name must be at least 2 characters"),
  phone: z.string().min(8, "Phone number must be at least 8 digits"),
  gymName: z.string().min(2, "Gym / Business name must be at least 2 characters"),
  branchName: z.string().optional(),
  pilotCode: z.string().toUpperCase().regex(/^(?:[A-F0-9]{64})?$/, "Invalid pilot code"),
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

  const destination = await resolvePostLoginRedirect(supabase, user);
  if (destination.type !== "onboarding") redirect(destination.path);

  const { data, error } = await supabase.rpc("onboard_workspace_v1", {
    p_full_name: fullName,
    p_gym_name: gymName,
    p_phone: phone,
    p_branch_name: effectiveBranchName,
    p_code: validation.data.pilotCode || null,
  }).then(result => result, () => ({ data: null, error: { code: "unavailable" } }));
  if (error || !data?.gym_id || !data?.branch_id || !data?.account_id) {
    console.warn("Workspace provisioning failed", { reason: error?.code === "22023" ? "validation" : "unavailable" });
    return { success: false, error: error?.code === "22023"
      ? "Check the workspace details and pilot code."
      : "We couldn’t confirm gym setup. Refresh to check your access before trying again." };
  }
  revalidatePath("/select-workspace");
  redirect(`/app/${data.gym_id}/dashboard`);
}
