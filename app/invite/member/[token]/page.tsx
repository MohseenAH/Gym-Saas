import { AlertTriangle } from "lucide-react";
import Link from "next/link";

export default async function MemberInvitePage() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-card text-card-foreground rounded-2xl border border-border p-8 text-center shadow-sm">
        <div className="p-3 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-2xl w-fit mx-auto mb-4">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-foreground mb-2">
          Member Portal Invites Unavailable
        </h1>
        <p className="text-sm text-muted-foreground mb-6 leading-relaxed">
          Member self-claim links are temporarily unavailable while we complete member portal upgrades. Please contact your gym front desk for assistance.
        </p>
        <Link
          href="/login"
          className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-primary text-primary-foreground font-medium text-sm hover:opacity-90 transition-opacity"
        >
          Go to Login
        </Link>
      </div>
    </div>
  );
}
