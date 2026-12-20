import { createClient, getCachedUser } from "@/lib/supabase/server";
import { resolvePostLoginRedirect } from "@/lib/auth/redirect";
import { redirect } from "next/navigation";
import OnboardingForm from "./onboarding-form";
import { logoutAction } from "@/lib/actions/auth";
import { LogOut } from "lucide-react";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";

export default async function OnboardingPage() {
  const user = await getCachedUser();

  if (!user) {
    redirect("/login?redirect=/onboarding");
  }

  const supabase = await createClient();

  const destination = await resolvePostLoginRedirect(supabase, user);
  if (destination.type !== "onboarding") redirect(destination.path);

  // Preload profile if already saved
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, phone")
    .eq("id", user.id)
    .maybeSingle();

  const initialName =
    (profile?.full_name as string | undefined) ||
    (user.user_metadata?.full_name as string | undefined) ||
    (user.user_metadata?.name as string | undefined) ||
    "";
  const initialGymName =
    (user.user_metadata?.gym_name as string | undefined) || "";
  const initialPhone =
    (profile?.phone as string | undefined) ||
    (user.user_metadata?.phone as string | undefined) ||
    "";

  return (
    <AuthSplitLayout
      imageSrc="/images/auth-gym-dumbbells.jpg"
      imageAlt="Gym dumbbells rack"
      anchorText={"Finish setting up\nyour gym."}
      anchorSubtext="Configure your gym name, first branch, and owner details to launch your dashboard."
      title="Create Your Gym"
      subtitle={`Signed in as ${user.email || "your account"}. Confirm your gym details below.`}
      cardWidth="wide"
      compact
    >
      <div className="w-full space-y-3">
        <OnboardingForm
          initialName={initialName}
          initialGymName={initialGymName}
          initialPhone={initialPhone}
        />

        <div className="pt-1 flex justify-end">
          <form action={logoutAction}>
            <button
              type="submit"
              className="text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border hover:bg-hover transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" /> Sign out
            </button>
          </form>
        </div>
      </div>
    </AuthSplitLayout>
  );
}
