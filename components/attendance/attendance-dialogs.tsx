"use client";

import { useState } from "react";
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
} from "lucide-react";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { FormField } from "@/components/ui/form-field";
import { formatDisplayDate, formatMemberCode, getInitials } from "@/lib/member-form-utils";
import {
  formatAttendanceTimeIST,
  formatShortWeekdayDateIST,
} from "@/lib/attendance-utils";

export interface UndoCheckInTarget {
  id: string;
  memberId: string;
  branchId?: string;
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
 * 04-C: Compact confirmation dialog before permanently removing an attendance record.
 * Uses ResponsiveMemberDialog (body portal + z-[80] + scrollable body + safe-area sticky footer)
 * so action buttons remain visible above MobileBottomNav on small screens.
 */
export function UndoCheckInDialog({
  target,
  isSubmitting,
  error,
  onClose,
  onConfirm,
  showBranch = false,
}: {
  target: UndoCheckInTarget | null;
  isSubmitting: boolean;
  error: string | null;
  showBranch?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!target) return null;

  return (
    <ResponsiveMemberDialog
      isOpen={Boolean(target)}
      onRequestClose={() => {
        if (!isSubmitting) onClose();
      }}
      preventClose={isSubmitting}
      title="Undo Check-In"
      subtitle="Are you sure you want to undo this check-in?"
      icon={<AlertTriangle className="w-4 h-4 text-destructive-foreground" />}
      maxWidthClass="md:max-w-[460px]"
      footer={
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="h-11 md:h-10 px-4 rounded-[10px] border border-border bg-card hover:bg-hover text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isSubmitting}
            className="h-11 md:h-10 px-4 rounded-[10px] bg-destructive hover:bg-destructive/90 text-white text-sm font-semibold shadow-xs inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Trash2 className="w-4 h-4" />
            )}
            <span>{isSubmitting ? "Removing..." : "Undo Check-In"}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-3.5">
        <div className="rounded-[11px] border border-border bg-card-elevated divide-y divide-border/70 overflow-hidden">
          <div className="px-3.5 py-3 flex items-center gap-3 bg-muted/35">
            <div className="w-9 h-9 rounded-[9px] bg-accent text-accent-foreground border border-border/80 font-bold text-xs flex items-center justify-center shrink-0">
              {getInitials(target.memberName)}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground truncate">
                {target.memberName}
              </p>
              <p className="text-xs text-muted-foreground">
                Checked-in member
              </p>
            </div>
          </div>

          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium shrink-0">
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              Check-in date
            </span>
            <span className="font-semibold text-foreground text-right tabular-nums">
              {formatShortWeekdayDateIST(target.checkInDate)}
            </span>
          </div>
          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium shrink-0">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              Check-in time
            </span>
            <span className="font-semibold text-foreground text-right tabular-nums">
              {formatAttendanceTimeIST(target.checkInTime)}
            </span>
          </div>
          {showBranch && target.branchName && (
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium shrink-0">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                Branch
              </span>
              <span className="font-semibold text-foreground text-right truncate min-w-0">
                {target.branchName}
              </span>
            </div>
          )}
          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium shrink-0">
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              Recorded by
            </span>
            <span className="font-semibold text-foreground text-right truncate min-w-0">
              {target.verifiedByName}
            </span>
          </div>
        </div>

        <div className="rounded-[11px] border border-destructive-border bg-destructive-bg p-3 flex items-start gap-2.5 text-xs text-destructive-foreground">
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
          <div
            role="alert"
            className="rounded-[11px] border border-destructive-border bg-destructive-bg px-3.5 py-2.5 text-xs font-medium text-destructive-foreground"
          >
            {error}
          </div>
        )}
      </div>
    </ResponsiveMemberDialog>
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
  if (!isOpen) return null;

  return (
    <ResponsiveMemberDialog
      isOpen={isOpen}
      onRequestClose={onClose}
      title="Dynamic QR Attendance"
      subtitle="Upcoming member self check-in"
      icon={<QrCode className="w-4 h-4" />}
      maxWidthClass="md:max-w-[440px]"
      footer={
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto h-11 md:h-10 px-5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-sm shadow-xs transition-colors cursor-pointer"
          >
            Got It
          </button>
        </div>
      }
    >
      <div className="py-2 text-center space-y-3.5">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-info-bg border border-info-border text-info-foreground flex items-center justify-center">
          <QrCode className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-[0.04em] bg-info-bg text-info-foreground border border-info-border">
            Coming Soon
          </span>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-xs mx-auto">
            QR-based attendance will be available with the future GymApra
            member portal app.
          </p>
        </div>

        <div className="rounded-[11px] border border-border bg-card-elevated divide-y divide-border/70 text-left text-sm">
          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
            <span className="text-muted-foreground font-medium">Current flow</span>
            <span className="font-semibold text-foreground">Reception Check-In</span>
          </div>
          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
            <span className="text-muted-foreground font-medium">Availability</span>
            <span className="font-semibold text-foreground">Member Portal Release</span>
          </div>
        </div>
      </div>
    </ResponsiveMemberDialog>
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
      subtitle="Record a reason to allow an active member to check in after their membership expires."
      icon={<ShieldAlert className="w-4 h-4" />}
      maxWidthClass="md:max-w-[520px]"
      footer={
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="h-11 md:h-10 px-4 rounded-[10px] border border-border bg-card hover:bg-hover text-foreground text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(composedReason)}
            disabled={isSubmitting}
            className="h-11 md:h-10 px-4 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold shadow-xs inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer disabled:opacity-60"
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
      <div className="space-y-3.5">
        <div className="rounded-[11px] border border-warning-border bg-warning-bg p-3.5 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-warning-foreground shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold text-warning-foreground">
              {member.isExpired
                ? "Membership expired"
                : "No Active Membership"}
            </p>
            <p className="text-warning-foreground/90 leading-relaxed">
              {isExpiredWithDate && member.planEndDate
                ? `This member's membership ended on ${formatDisplayDate(member.planEndDate)}${
                    overdueDays ? ` (${overdueDays} day${overdueDays === 1 ? "" : "s"} ago)` : ""
                  }.`
                : `Account status: ${member.status}. No active plan covers today's visit.`}
            </p>
          </div>
        </div>

        <div className="rounded-[11px] border border-border bg-card-elevated divide-y divide-border/70 overflow-hidden">
          <div className="px-3.5 py-3 flex items-center gap-3 bg-muted/35">
            <div className="w-9 h-9 rounded-[9px] bg-accent text-accent-foreground border border-border/80 font-bold text-xs flex items-center justify-center shrink-0">
              {getInitials(member.fullName)}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground truncate">
                {member.fullName}
              </p>
              <p className="text-xs font-mono text-muted-foreground">
                {formatMemberCode(member.id)}
              </p>
            </div>
          </div>

          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground font-medium shrink-0">
              Current plan
            </span>
            <span className="font-semibold text-foreground text-right truncate min-w-0">
              {member.planName || "No active plan"}
            </span>
          </div>
          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground font-medium shrink-0">
              Validity
            </span>
            <span className="font-semibold text-foreground text-right tabular-nums">
              {member.planEndDate
                ? `Ended ${formatDisplayDate(member.planEndDate)}`
                : "Validity unavailable"}
            </span>
          </div>
          <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground font-medium shrink-0">
              Status
            </span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                member.isExpired || overdueDays
                  ? "bg-warning-bg text-warning-foreground border-warning-border"
                  : "bg-muted text-foreground border-border"
              }`}
            >
              {overdueDays
                ? `${overdueDays} day${overdueDays === 1 ? "" : "s"} overdue`
                : member.status}
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <FormField label="Override reason" htmlFor="override-reason-select">
            <select
              id="override-reason-select"
              value={selectedReason}
              onChange={(e) => setSelectedReason(e.target.value)}
              aria-label="Override reason"
              className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              {OVERRIDE_PRESET_REASONS.map((reason) => (
                <option key={reason} value={reason} className="bg-popover text-popover-foreground">
                  {reason}
                </option>
              ))}
            </select>
          </FormField>

          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 200))}
            rows={3}
            maxLength={200}
            placeholder="Add a short note (optional)"
            className="w-full rounded-[10px] border border-input bg-input-bg px-3 py-2.5 text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring transition-colors resize-none"
          />
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              Confirms today&apos;s override check-in for reception staff. The reason is saved with this check-in.
            </span>
            <span className="tabular-nums shrink-0">{note.length} / 200</span>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[11px] border border-destructive-border bg-destructive-bg px-3.5 py-2.5 text-xs font-medium text-destructive-foreground"
          >
            {error}
          </div>
        )}
      </div>
    </ResponsiveMemberDialog>
  );
}
