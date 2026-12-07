import { redirect } from "next/navigation";
import { getCachedGymAuthContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";

interface FinancialReportsPageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{ branchId?: string }>;
}

/**
 * Legacy Financial Reports route consolidated into the Unified Reports experience.
 * Preserves existing bookmarks and links while strictly enforcing `financial:view`.
 */
export default async function FinancialReportsPage({
  params,
  searchParams,
}: FinancialReportsPageProps) {
  const { gymId } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};

  const authContext = await getCachedGymAuthContext(gymId);
  if (!hasCapability(authContext.role, "reports:view")) {
    redirect(`/app/${gymId}/attendance`);
  }

  if (!hasCapability(authContext.role, "financial:view")) {
    redirect(`/app/${gymId}/reports`);
  }

  const branchParam = resolvedSearchParams.branchId
    ? `&branchId=${encodeURIComponent(resolvedSearchParams.branchId)}`
    : "";

  redirect(`/app/${gymId}/reports?tab=financial${branchParam}`);
}
