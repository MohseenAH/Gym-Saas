import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import {
  RECOVERY_CONTEXT_COOKIE,
  evaluateRecoverySessionAccess,
} from "@/lib/auth/recovery";
import { ResetPasswordClient } from "./reset-password-client";

export const dynamic = "force-dynamic";

interface ResetPasswordPageProps {
  searchParams: Promise<{
    recovery?: string;
    error?: string;
  }>;
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const resolvedParams = await searchParams;
  const cookieStore = await cookies();
  const markerRaw = cookieStore.get(RECOVERY_CONTEXT_COOKIE)?.value ?? null;

  let userId: string | null = null;
  let claims: Record<string, unknown> | null = null;

  try {
    const supabase = await createClient();
    const [userRes, claimsRes] = await Promise.all([
      supabase.auth.getUser(),
      supabase.auth.getClaims(),
    ]);
    userId = userRes.data?.user?.id ?? null;
    claims = (claimsRes.data?.claims as Record<string, unknown>) ?? null;
  } catch {
    userId = null;
    claims = null;
  }

  const access = evaluateRecoverySessionAccess({
    recoveryParam: resolvedParams.recovery ?? null,
    errorParam: resolvedParams.error ?? null,
    markerCookieRaw: markerRaw,
    claims,
    userId,
  });

  return (
    <ResetPasswordClient
      initialStatus={access.status}
      invalidReason={access.status === "invalid" ? access.reason : undefined}
    />
  );
}
