import { AlertTriangle, ArrowLeft } from "lucide-react";
import Link from "next/link";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";
import { AuthIconBadge } from "@/components/auth/auth-primitives";

export default async function MemberInvitePage() {
  return (
    <AuthSplitLayout
      imageSrc="/images/auth-gym-interior.jpg"
      anchorText="Your gym. One connected workspace."
      anchorSubtext="Member portal upgrades are currently underway."
      title="Member Portal Invites Unavailable"
      subtitle="Member self-claim links are temporarily unavailable while we complete member portal upgrades."
    >
      <AuthIconBadge tone="warning">
        <AlertTriangle className="w-5 h-5" aria-hidden="true" />
      </AuthIconBadge>

      <p className="text-[13px] text-muted-foreground leading-relaxed mb-5">
        Please contact your gym front desk for assistance with your membership
        or payment receipts.
      </p>

      <Link
        href="/login"
        className="h-[44px] w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Go to Login</span>
      </Link>
    </AuthSplitLayout>
  );
}
