"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  Clock,
  Loader2,
  MapPin,
  QrCode,
  ShieldAlert,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { formatDisplayDate, formatMemberCode, getInitials } from "@/lib/member-form-utils";
import {
  formatAttendanceTimeIST,
  formatShortWeekdayDateIST,
} from "@/lib/attendance-utils";

export interface UndoCheckInTarget {
  id: string;
  memberId: string;
  memberName: string;
  checkInDate: string;
  checkInTime: string;
  branchName: string;
  verifiedByName: string;
}

export interface GraceOverrideTarget {
  id: string;
  fullName: string;
  status: string;
  planName?: string;
  planEndDate?: string;
  daysLeft?: number;
  isExpired?: boolean;
}

const OVERRIDE_PRESET_REASONS = [
  "Member renewing payment shortly",
  "Grace period approved by manager",
  "Other",
] as const;

/**
 * 04-C: Compact confirmation alertdialog before permanently deleting an attendance record.
 */
export function UndoCheckInDialog({
  target,
  isSubmitting,
  error,
  onClose,
  onConfirm,
}: {
  target: UndoCheckInTarget | null;
  isSubmitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!target) return;
    cancelBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target, isSubmitting, onClose]);

  if (!target) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="undo-checkin-title"
        aria-describedby="undo-checkin-description"
        className="w-full sm:max-w-md bg-card text-card-foreground border border-border rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/25 text-rose-600 [.dark_&]:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2
                  id="undo-checkin-title"
                  className="text-base font-bold text-foreground"
                >
                  Undo Check-In
                </h2>
                <p
                  id="undo-checkin-description"
                  className="text-xs text-muted-foreground mt-0.5"
                >
                  Are you sure you want to undo this check-in?
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              aria-label="Close dialog"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-xl border border-border bg-muted/35 p-3.5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-primary/15 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                {getInitials(target.memberName)}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-foreground truncate">
                  {target.memberName}
                </p>
                <p className="text-[11px] font-mono text-muted-foreground">
                  {formatMemberCode(target.memberId)}
                </p>
              </div>
            </div>

            <div className="pt-2.5 border-t border-border/80 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Calendar className="w-3.5 h-3.5" />
                  Check-In Date
                </span>
                <span className="font-semibold text-foreground">
                  {formatShortWeekdayDateIST(target.checkInDate)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Clock className="w-3.5 h-3.5" />
                  Check-In Time
                </span>
                <span className="font-semibold text-foreground tabular-nums">
                  {formatAttendanceTimeIST(target.checkInTime)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <MapPin className="w-3.5 h-3.5" />
                  Branch
                </span>
                <span className="font-semibold text-foreground truncate">
                  {target.branchName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <UserCheck className="w-3.5 h-3.5" />
                  Recorded By
                </span>
                <span className="font-semibold text-foreground truncate">
                  {target.verifiedByName}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 flex items-start gap-2.5 text-xs text-rose-700 [.dark_&]:text-rose-300">
            <Trash2 className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              This will permanently remove the attendance record for{" "}
              <span className="font-bold">{target.memberName}</span> on{" "}
              <span className="font-semibold">
                {formatDisplayDate(target.checkInDate)}
              </span>
              .
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-700 [.dark_&]:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              ref={cancelBtnRef}
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[44px] px-4 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={isSubmitting}
              className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
              <span>{isSubmitting ? "Removing..." : "Undo Check-In"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * 04-D: Simple Dynamic QR Attendance Coming Soon modal.
 */
export function QrComingSoonDialog({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-coming-soon-title"
        className="w-full sm:max-w-md bg-card text-card-foreground border border-border rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="p-6 text-center space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="w-14 h-14 mx-auto rounded-2xl bg-primary/15 border border-primary/25 text-primary flex items-center justify-center">
            <QrCode className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-primary/15 text-primary border border-primary/25">
              Coming Soon
            </span>
            <h2
              id="qr-coming-soon-title"
              className="text-lg font-bold text-foreground"
            >
              Dynamic QR Attendance
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-xs mx-auto">
              QR-based attendance will be available with the future GymApra
              member portal app.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground font-bold text-sm hover:opacity-90 transition-opacity cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * 04-F: Grace Period Override dialog preserving existing manager/owner/partner override workflow.
 */
export function GraceOverrideDialog({
  member,
  isSubmitting,
  error,
  onClose,
  onConfirm,
}: {
  member: GraceOverrideTarget | null;
  isSubmitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [selectedReason, setSelectedReason] = useState<string>(
    OVERRIDE_PRESET_REASONS[0]
  );
  const [note, setNote] = useState("");

  if (!member) return null;

  const isExpiredWithDate = Boolean(member.isExpired && member.planEndDate);
  const overdueDays =
    typeof member.daysLeft === "number" && member.daysLeft < 0
      ? Math.abs(member.daysLeft)
      : null;

  const composedReason = [selectedReason, note.trim()]
    .filter(Boolean)
    .join(" — ")
    .slice(0, 290);

  return (
    <ResponsiveMemberDialog
      isOpen={Boolean(member)}
      onRequestClose={() => {
        if (!isSubmitting) onClose();
      }}
      title="Grace Period Override"
      subtitle="Allow check-in for a member with an expired or inactive membership."
      icon={<ShieldAlert className="w-4 h-4" />}
      maxWidthClass="md:max-w-[520px]"
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="min-h-[44px] px-4 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(composedReason)}
            disabled={isSubmitting}
            className="min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-sm font-bold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldAlert className="w-4 h-4" />
            )}
            <span>{isSubmitting ? "Authorizing..." : "Confirm Override"}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-amber-600 [.dark_&]:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-amber-800 [.dark_&]:text-amber-300">
              {isExpiredWithDate
                ? "Membership is Expired"
                : "No Active Membership"}
            </p>
            <p className="text-amber-700/90 [.dark_&]:text-amber-200/80">
              {isExpiredWithDate && member.planEndDate
                ? `This member's membership ended on ${formatDisplayDate(member.planEndDate)}${
                    overdueDays ? ` (${overdueDays} day${overdueDays === 1 ? "" : "s"} ago)` : ""
                  }.`
                : `Account status: ${member.status}. No active plan covers today's visit.`}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-muted/35 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-primary/15 text-primary font-bold text-xs flex items-center justify-center shrink-0">
              {getInitials(member.fullName)}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground truncate">
                {member.fullName}
              </p>
              <p className="text-[11px] font-mono text-muted-foreground">
                {formatMemberCode(member.id)}
              </p>
            </div>
          </div>

          <div className="space-y-1 sm:border-l sm:border-border/80 sm:pl-3">
            <p className="text-foreground font-semibold truncate">
              {member.planName || "No active plan"}
            </p>
            <p className="text-muted-foreground">
              {member.planEndDate
                ? `Ended: ${formatDisplayDate(member.planEndDate)}`
                : "Validity unavailable"}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="override-reason-select"
            className="block text-xs font-bold text-foreground"
          >
            Override Reason
          </label>
          <select
            id="override-reason-select"
            value={selectedReason}
            onChange={(e) => setSelectedReason(e.target.value)}
            className="w-full h-11 px-3 rounded-xl border border-border bg-card text-foreground text-sm font-medium focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            {OVERRIDE_PRESET_REASONS.map((reason) => (
              <option key={reason} value={reason}>
                {reason}
              </option>
            ))}
          </select>

          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 200))}
            rows={3}
            maxLength={200}
            placeholder="Add a short note (optional)"
            className="w-full rounded-xl border border-border bg-card px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
          />
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              Confirms today&apos;s override check-in for reception staff. Reason is not stored in attendance history.
            </span>
            <span className="tabular-nums shrink-0">{note.length} / 200</span>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-700 [.dark_&]:text-rose-300">
            {error}
          </div>
        )}
      </div>
    </ResponsiveMemberDialog>
  );
}
