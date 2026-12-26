import { redirect } from "next/navigation";
import { OFFERS_ENABLED } from "@/lib/navigation/app-nav";

interface OffersPageProps {
  params: Promise<{ gymId: string }>;
}

/**
 * Guarded route for Pilot #1 (`I-04` / `MS-14`).
 * Redirects direct `/app/[gymId]/offers` visits cleanly to Memberships
 * while `OFFERS_ENABLED` is `false`.
 */
export default async function OffersPage({ params }: OffersPageProps) {
  const { gymId } = await params;
  if (!OFFERS_ENABLED) {
    redirect(`/app/${gymId}/memberships`);
  }
  redirect(`/app/${gymId}/memberships?tab=plans`);
}
