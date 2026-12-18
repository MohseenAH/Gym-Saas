import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCachedGymAuthContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { SettingsViewClient } from "@/components/settings/settings-view-client";
import { resolveSinglePrivateStorageUrl } from "@/lib/storage/private-urls";

interface SettingsPageProps {
  params: Promise<{ gymId: string }>;
  searchParams: Promise<{ section?: string }>;
}

export default async function SettingsPage({ params, searchParams }: SettingsPageProps) {
  const { gymId } = await params;
  const { section } = await searchParams;

  // Settings route lockdown: Only owner role possesses settings:manage
  const authContext = await getCachedGymAuthContext(gymId);
  if (!hasCapability(authContext.role, "settings:manage")) {
    redirect(`/app/${gymId}/dashboard`);
  }

  const supabase = await createClient();

  // Fetch plans and optional gym contact details concurrently
  const [{ data: plansData }, { data: gymDetails }] = await Promise.all([
    supabase
      .from("membership_plans")
      .select("id, name, duration_days, price, is_active, branch_id, branches!inner(gym_id)")
      .eq("branches.gym_id", gymId)
      .order("created_at", { ascending: true }),
    supabase
      .from("gyms")
      .select("email, address, logo_url")
      .eq("id", gymId)
      .maybeSingle(),
  ]);

  const gymLogoPath = (gymDetails as { logo_url?: string | null } | null)?.logo_url ?? null;
  const gymLogoUrl = await resolveSinglePrivateStorageUrl("gym-assets", gymLogoPath);

  const gym = authContext.gym;
  const branches = authContext.branches;
  const plans = plansData || [];
  const pilotStatus = authContext.trialStatus;
  const user = authContext.user;
  const terms = authContext.terms;

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      <SettingsViewClient
        gymId={gymId}
        gymName={gym?.name || "Gym Workspace"}
        gymPhone={gym?.phone}
        gymEmail={gymDetails?.email}
        gymAddress={gymDetails?.address}
        gymLogoPath={gymLogoPath}
        gymLogoUrl={gymLogoUrl}
        branches={(branches || []).map((b) => ({
          id: b.id,
          name: b.name,
          address: b.address,
          city: b.city,
          is_active: b.is_active,
        }))}
        plans={(plans || []).map((p) => ({
          id: p.id,
          name: p.name,
          duration_days: p.duration_days,
          price: Number(p.price),
          is_active: p.is_active,
        }))}
        account={{
          tier: terms?.tier || "Unavailable",
          trialEndsAt: terms?.ends_at,
          statusLabel: pilotStatus.badgeText,
          isPilot: pilotStatus.isPilot,
          daysRemaining: pilotStatus.daysRemaining,
        }}
        userEmail={user?.email || ""}
        userRole={authContext.role}
        initialSection={section}
      />
    </div>
  );
}
