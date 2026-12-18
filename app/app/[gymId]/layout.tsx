import { cookies } from "next/headers";
import { getCachedUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { getAuthorizedActionContext, AuthorizationError } from "@/lib/auth/guard";
import { resolveSinglePrivateStorageUrl } from "@/lib/storage/private-urls";

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ gymId: string }>;
}

export default async function GymLayout({ children, params }: LayoutProps) {
  const { gymId } = await params;

  // 1. Check user authentication
  const [user, cookieStore] = await Promise.all([getCachedUser(), cookies()]);
  if (!user) {
    redirect(`/login?redirect=/app/${gymId}/dashboard`);
  }
  const initialBranchId =
    cookieStore.get(`gymapra_branch_${gymId}`)?.value || null;

  // 2. Resolve cached gym authorization (shared across layout and child page via React cache())
  let authContext;
  try {
    authContext = await getAuthorizedActionContext({ gymId });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      redirect("/select-workspace");
    }
    throw err;
  }

  const metadataName =
    typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name
      : undefined;

  const userName =
    authContext.profile?.full_name ||
    metadataName ||
    user.email?.split("@")[0] ||
    "User";

  const authorizedBranches =
    authContext.role === "owner" || authContext.role === "partner"
      ? authContext.branches
      : authContext.accessibleBranches;

  const tier = authContext.gym.accounts?.subscription_tier || "pro";
  const planLabel = authContext.trialStatus.isPilot
    ? tier === "starter"
      ? "Pilot"
      : "Pilot Pro"
    : tier.charAt(0).toUpperCase() + tier.slice(1);

  const userAvatarPath = authContext.profile?.avatar_url ?? null;
  const userAvatarUrl = await resolveSinglePrivateStorageUrl(
    "profile-avatars",
    userAvatarPath
  );

  return (
    <AppShell
      gymId={gymId}
      gymName={authContext.gym.name || "Gym Workspace"}
      role={authContext.role}
      branches={authorizedBranches}
      initialBranchId={initialBranchId}
      userId={user.id}
      userEmail={user.email || ""}
      userName={userName}
      userAvatarPath={userAvatarPath}
      userAvatarUrl={userAvatarUrl}
      planLabel={planLabel}
      trialStatus={{
        isPilot: authContext.trialStatus.isPilot,
        isActive: authContext.trialStatus.isActive,
        daysRemaining: authContext.trialStatus.daysRemaining,
      }}
    >
      {children}
    </AppShell>
  );
}
