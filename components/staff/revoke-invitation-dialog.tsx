"use client";

import { useState, useEffect, startTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Link2Off,
  X,
  Phone,
  ShieldCheck,
  Building2,
  CheckCircle2,
  Calendar,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { revokeInvitationAction } from "@/lib/actions/invitations";
import { ROLE_LABELS, StaffRole } from "@/lib/auth/roles";
import { formatDate } from "@/lib/utils";

export interface RevokeTargetInvitation {
  id: string;
  recipientLabel: string;
  role: StaffRole;
  branchSummary: string;
  statusLabel: string;
  expiresAt: string;
}

interface RevokeInvitationDialogProps {
  gymId: string;
  invitation: RevokeTargetInvitation | null;
  onClose: () => void;
  onRevoked: (invitationId: string) => void;
}

export function RevokeInvitationDialog({
  gymId,
  invitation,
  onClose,
  onRevoked,
}: RevokeInvitationDialogProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!invitation) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [invitation, loading, onClose]);

  if (!invitation || typeof document === "undefined") return null;

  async function handleConfirmRevoke() {
    if (!invitation || loading) return;
    setLoading(true);
    setError(null);

    try {
      const res = await revokeInvitationAction({
        gymId,
        invitationId: invitation.id,
      });

      if (!res.success) {
        setError(res.error || "Failed to revoke invitation.");
        setLoading(false);
        return;
      }

      setLoading(false);
      onRevoked(invitation.id);
      onClose();
      startTransition(() => router.refresh());
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to revoke invitation."
      );
      setLoading(false);
    }
  }

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="revoke-invitation-title"
      aria-describedby="revoke-invitation-desc"
      className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) {
          onClose();
        }
      }}
    >
      <div className="w-full sm:max-w-[440px] bg-card text-card-foreground rounded-t-3xl sm:rounded-3xl border border-border shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] animate-in zoom-in-95 duration-150">
        {/* Top Mobile Sheet Handle + Desktop Close */}
        <div className="px-5 pt-3 sm:pt-4 pb-2 flex items-center justify-between">
          <div className="w-9" aria-hidden="true" />
          <div className="w-10 h-1 rounded-full bg-border sm:hidden" />
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close revoke dialog"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 pb-4 overflow-y-auto space-y-4">
          {/* Icon + Heading */}
          <div className="text-center space-y-2">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-destructive/12 text-destructive border border-destructive/20 flex items-center justify-center">
              <Link2Off className="w-5 h-5" />
            </div>
            <h3
              id="revoke-invitation-title"
              className="text-lg font-bold text-foreground"
            >
              Revoke Invitation?
            </h3>
            <p
              id="revoke-invitation-desc"
              className="text-xs sm:text-sm text-muted-foreground"
            >
              This invitation link will no longer work.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Invitation Summary Card */}
          <div className="rounded-2xl border border-border bg-muted/30 divide-y divide-border text-xs">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <Phone className="w-3.5 h-3.5 shrink-0" />
                Recipient
              </span>
              <span className="font-semibold text-foreground truncate text-right">
                {invitation.recipientLabel}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                Assigned Role
              </span>
              <span className="font-semibold text-foreground">
                {ROLE_LABELS[invitation.role] || invitation.role}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                Branch Access
              </span>
              <span className="font-semibold text-foreground truncate text-right">
                {invitation.branchSummary}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Status
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25">
                {invitation.statusLabel}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                Expiry
              </span>
              <span className="font-semibold text-foreground">
                {formatDate(invitation.expiresAt)}
              </span>
            </div>
          </div>
        </div>

        {/* Sticky Safe-Area Footer */}
        <div className="px-5 py-3.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] border-t border-border bg-card flex items-center gap-3 shrink-0">
          <button
            type="button"
            autoFocus
            disabled={loading}
            onClick={onClose}
            className="flex-1 h-11 px-4 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleConfirmRevoke}
            className="flex-[1.3] h-11 px-4 rounded-xl bg-destructive hover:bg-destructive/90 text-white text-sm font-bold shadow-xs inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Link2Off className="w-4 h-4" />
            )}
            <span>Revoke Invitation</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
