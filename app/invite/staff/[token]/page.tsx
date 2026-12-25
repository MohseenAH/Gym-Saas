import { verifyInvitationTokenAction } from "@/lib/actions/invitations";
import { getCachedUser } from "@/lib/supabase/server";
import { StaffAcceptanceClient } from "./client";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import Link from "next/link";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";
import { AuthIconBadge } from "@/components/auth/auth-primitives";

interface PageProps {
  params: Promise<{ token: string }>;
}

function getRealInviteEmail(email?: string | null): string | undefined {
  if (!email) return undefined;
  const trimmed = email.trim();
  if (
    !trimmed ||
    trimmed.endsWith("@wa.invite") ||
    trimmed.endsWith("@invite.local")
  ) {
    return undefined;
  }
  return trimmed;
}

function getResolvedInvitePhone(
  phone?: string | null,
  email?: string | null
): string | undefined {
  if (phone && phone.trim()) return phone.trim();
  if (email && email.endsWith("@wa.invite")) {
    const raw = email.replace("@wa.invite", "").trim();
    return raw || undefined;
  }
  return undefined;
}

export default async function StaffInvitePage({ params }: PageProps) {
  const { token } = await params;
  const [verification, currentUser] = await Promise.all([
    verifyInvitationTokenAction(token),
    getCachedUser(),
  ]);

  if (!verification || !verification.valid || verification.type !== "staff") {
    return (
      <AuthSplitLayout
        imageSrc="/images/auth-gym-kettlebells.jpg"
        anchorText="Build a connected gym team."
        anchorSubtext="Role-based staff invitations keep front-desk access secure."
        title="Invalid or Expired Invitation"
        subtitle="This staff invitation link has expired or has already been used."
      >
        <AuthIconBadge tone="warning">
          <AlertTriangle className="w-5 h-5" aria-hidden="true" />
        </AuthIconBadge>

        <p className="text-[13px] text-muted-foreground leading-relaxed mb-5">
          Ask your gym owner or manager to send you a fresh staff invitation
          link, or sign in if you have already accepted it.
        </p>

        <Link
          href="/login"
          className="h-[44px] w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Return to Login</span>
        </Link>
      </AuthSplitLayout>
    );
  }

  return (
    <AuthSplitLayout
      imageSrc="/images/auth-gym-kettlebells.jpg"
      anchorText={`Welcome to ${verification.gym_name}.`}
      anchorSubtext="Accept your invitation to start managing daily operations."
      title={`Join ${verification.gym_name}`}
      subtitle={`You’ve been invited to join as ${
        verification.role.charAt(0).toUpperCase() + verification.role.slice(1)
      }.`}
      backLink={{ href: "/login", label: "Back to login" }}
    >
      <StaffAcceptanceClient
        token={token}
        gymName={verification.gym_name}
        role={verification.role}
        invitedEmail={getRealInviteEmail(verification.email)}
        invitedPhone={getResolvedInvitePhone(
          verification.phone,
          verification.email
        )}
        signedInEmail={currentUser?.email || undefined}
        signedInName={
          typeof currentUser?.user_metadata?.full_name === "string"
            ? currentUser.user_metadata.full_name
            : undefined
        }
      />
    </AuthSplitLayout>
  );
}
