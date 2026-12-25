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
      className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-5 animate-in fade-in duration-150 motion-reduce:animate-none"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) {
          onClose();
        }
      }}
    >
      <div className="relative w-full md:max-w-[440px] max-h-[90dvh] md:max-h-[calc(100dvh-40px)] bg-card text-foreground border-t border-border md:border md:border-border/90 rounded-t-[20px] md:rounded-[14px] shadow-[var(--shadow-popover)] overflow-hidden flex flex-col animate-in slide-in-from-bottom-4 md:slide-in-from-bottom-0 md:zoom-in-[0.98] duration-150 motion-reduce:animate-none">
        {/* Mobile bottom-sheet handle indicator */}
        <div
          aria-hidden="true"
          className="md:hidden w-9 h-1 rounded-full bg-border-strong/70 mx-auto mt-2 mb-0.5 shrink-0"
        />

        {/* Shared compact header */}
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-5 md:py-3.5 border-b border-border/80 bg-card shrink-0">
          <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-[10px] bg-destructive-bg text-destructive-foreground border border-destructive-border flex items-center justify-center shrink-0">
              <Link2Off className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3
                id="revoke-invitation-title"
                className="text-base sm:text-lg font-semibold tracking-tight text-foreground truncate"
              >
                Revoke Invitation?
              </h3>
              <p
                id="revoke-invitation-desc"
                className="text-sm font-normal text-muted-foreground truncate mt-0.5"
              >
                This invitation link will no longer work.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close revoke dialog"
            className="min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] md:h-[34px] md:w-[34px] -mr-1.5 md:-mr-1 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 md:px-5 md:py-4 space-y-3.5 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent]">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-[11px] bg-destructive-bg border border-destructive-border text-destructive-foreground text-xs font-medium flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Invitation Summary Card */}
          <div className="rounded-[11px] border border-border bg-card-elevated divide-y divide-border/70 text-sm">
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <Phone className="w-3.5 h-3.5 shrink-0" />
                Recipient
              </span>
              <span className="font-semibold text-foreground truncate text-right min-w-0">
                {invitation.recipientLabel}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                Assigned Role
              </span>
              <span className="font-semibold text-foreground text-right">
                {ROLE_LABELS[invitation.role] || invitation.role}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                Branch Access
              </span>
              <span className="font-semibold text-foreground truncate text-right min-w-0">
                {invitation.branchSummary}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Status
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-warning-bg text-warning-foreground border border-warning-border">
                {invitation.statusLabel}
              </span>
            </div>

            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 shrink-0">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                Expiry
              </span>
              <span className="font-semibold text-foreground tabular-nums text-right">
                {formatDate(invitation.expiresAt)}
              </span>
            </div>
          </div>

          <div className="rounded-[11px] border border-warning-border bg-warning-bg p-3 flex items-start gap-2.5 text-xs text-warning-foreground">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              The invited team member will not be able to accept this link after revocation. You can send a new invite anytime.
            </p>
          </div>
        </div>

        {/* Sticky Safe-Area Footer */}
        <div className="shrink-0 border-t border-border/80 bg-muted/35 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5 md:py-3 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            autoFocus
            disabled={loading}
            onClick={onClose}
            className="h-11 md:h-10 px-4 rounded-[10px] border border-border bg-card hover:bg-hover text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleConfirmRevoke}
            className="h-11 md:h-10 px-4 rounded-[10px] bg-destructive hover:bg-destructive/90 text-white text-sm font-semibold shadow-xs inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98] disabled:opacity-50 cursor-pointer"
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
