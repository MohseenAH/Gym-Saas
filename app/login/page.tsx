import { LoginClient } from "./login-client";

export const dynamic = "force-dynamic";

interface LoginPageProps {
  searchParams: Promise<{
    redirect?: string;
    notice?: string;
    error?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  return (
    <LoginClient
      redirectParam={params.redirect || ""}
      noticeParam={params.notice ?? null}
      errorParam={params.error ?? null}
    />
  );
}
