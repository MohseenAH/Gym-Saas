"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ShieldCheck,
  X,
  ArrowLeft,
  ChevronRight,
  Calendar,
  CreditCard,
  Banknote,
  QrCode,
  Landmark,
  Clock,
  Copy,
  Check,
  ExternalLink,
  AlertTriangle,
  XCircle,
  Loader2,
  FileText,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import type { PaymentLedgerItem } from "./payments-ledger-client";

interface VerifyPaymentDrawerProps {
  gymId: string;
  payment: PaymentLedgerItem | null;
  isDuplicateUtr: boolean;
  isVerifying: boolean;
  onClose: () => void;
  onApprove: () => void;
  onReject: (reason?: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatMethodLabel(method: string): string {
  switch (method) {
    case "upi":
      return "UPI";
    case "cash":
      return "Cash";
    case "bank_transfer":
      return "Bank Transfer";
    case "card":
      return "Card";
    case "cheque":
      return "Cheque";
    default:
      return "Other";
  }
}

function formatISTTime(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

function renderMethodIcon(method: string) {
  if (method === "upi") return <QrCode className="w-3.5 h-3.5 text-primary" />;
  if (method === "bank_transfer")
    return <Landmark className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />;
  if (method === "card")
    return <CreditCard className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />;
  return <Banknote className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
}

export function VerifyPaymentDrawer({
  gymId,
  payment,
  isDuplicateUtr,
  isVerifying,
  onClose,
  onApprove,
  onReject,
}: VerifyPaymentDrawerProps) {
  const [checklistVerified, setChecklistVerified] = useState(false);
  const [showRejectInput, setShowRejectInput] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [copiedUtr, setCopiedUtr] = useState(false);

  useEffect(() => {
    if (!payment) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isVerifying) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [payment, isVerifying, onClose]);

  if (!payment || typeof document === "undefined") return null;

  const formattedDate = formatDate(payment.paymentDate);
  const istTime = formatISTTime(payment.createdAt);
  const membershipPeriod =
    payment.membershipStartDate && payment.membershipEndDate
      ? `${formatDate(payment.membershipStartDate)} – ${formatDate(payment.membershipEndDate)}`
      : null;

  function handleCopyUtr(utrText: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(utrText);
      setCopiedUtr(true);
      setTimeout(() => setCopiedUtr(false), 2000);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[80] overflow-hidden flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-payment-title"
    >
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
        onClick={() => {
          if (!isVerifying) onClose();
        }}
      />

      <div className="relative z-10 w-full h-[100dvh] sm:h-full sm:w-[460px] max-w-full bg-background sm:bg-card sm:border-l sm:border-border shadow-2xl flex flex-col text-foreground animate-in slide-in-from-right duration-200">
        {/* 1. Mobile Sticky Header */}
        <div className="flex sm:hidden items-center justify-between px-4 py-3 border-b border-border bg-card/95 backdrop-blur-sm shrink-0">
          <button
            type="button"
            disabled={isVerifying}
            onClick={onClose}
            aria-label="Back to Payments"
            className="w-10 h-10 -ml-1.5 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer disabled:opacity-50"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="text-center min-w-0">
            <h2 className="text-base font-bold text-foreground truncate">
              Verify Payment
            </h2>
            <p className="text-[11px] font-mono text-muted-foreground">
              #{payment.id.slice(0, 8).toUpperCase()}
            </p>
          </div>
          <div className="w-10" aria-hidden="true" />
        </div>

        {/* 1. Desktop Header */}
        <div className="hidden sm:flex px-5 py-4 border-b border-border items-center justify-between bg-card shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/12 text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="verify-payment-title"
                className="text-base font-bold text-foreground truncate"
              >
                Verify Payment
              </h2>
              <p className="text-xs text-muted-foreground truncate">
                Review the payment details and approve or reject it.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isVerifying}
            onClick={onClose}
            aria-label="Close verification drawer"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Independently Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5 sm:py-5 space-y-4">
          {/* Conditional Duplicate UTR Warning */}
          {isDuplicateUtr && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-semibold space-y-1"
            >
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Duplicate UTR Detected!</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                UTR <strong>{payment.utr}</strong> already exists on a confirmed
                payment. Verify your bank statement before approving.
              </p>
            </div>
          )}

          {/* 2. Member Identity Card */}
          <Link
            href={`/app/${gymId}/members/${payment.memberId}`}
            className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-card border border-border hover:border-primary/40 transition-colors group"
          >
            <div className="flex items-center gap-3 min-w-0">
              {payment.memberAvatarUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={payment.memberAvatarUrl}
                  alt={payment.memberName}
                  className="w-11 h-11 rounded-full object-cover border border-border shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-primary/12 text-primary border border-primary/20 flex items-center justify-center font-bold text-sm shrink-0">
                  {getInitials(payment.memberName)}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-bold text-foreground truncate group-hover:text-primary transition-colors">
                  {payment.memberName}
                </div>
                <div className="text-xs text-muted-foreground truncate">
                  {payment.memberPhone
                    ? `${payment.memberPhone} • #${payment.memberId
                        .slice(0, 8)
                        .toUpperCase()}`
                    : `#${payment.memberId.slice(0, 8).toUpperCase()}`}
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-0.5 transition-transform shrink-0" />
          </Link>

          {/* 3. Payment Amount, Method & Status Summary */}
          <div className="rounded-2xl bg-primary/6 border border-primary/15 p-3.5 grid grid-cols-3 gap-2 items-center">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Amount
              </div>
              <div className="text-lg font-black text-foreground tabular-nums truncate mt-0.5">
                ₹{payment.amount.toLocaleString("en-IN")}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Method
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground mt-1">
                {renderMethodIcon(payment.paymentMethod)}
                <span className="truncate">
                  {formatMethodLabel(payment.paymentMethod)}
                </span>
              </div>
            </div>

            <div className="min-w-0 text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Status
              </div>
              <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/25">
                <Clock className="w-3 h-3 shrink-0" />
                <span>Pending</span>
              </div>
            </div>
          </div>

          {/* 4, 5, 6. Membership, Date, and UTR Details List */}
          <div className="rounded-2xl border border-border bg-card divide-y divide-border text-xs">
            {/* 5. Payment Date */}
            <div className="px-3.5 py-3 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-muted-foreground font-medium">
                <Calendar className="w-4 h-4 shrink-0" />
                Payment Date
              </span>
              <span className="font-semibold text-foreground text-right">
                {formattedDate}
                {istTime ? `, ${istTime}` : ""}
              </span>
            </div>

            {/* 6. Transaction Reference (UTR) */}
            {payment.utr && (
              <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-muted-foreground font-medium shrink-0">
                  <CreditCard className="w-4 h-4 shrink-0" />
                  Transaction Ref (UTR)
                </span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono font-bold text-foreground truncate">
                    {payment.utr}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyUtr(payment.utr!)}
                    aria-label="Copy UTR"
                    className="h-8 px-2 rounded-lg bg-muted hover:bg-muted/80 text-foreground font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedUtr ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span className="text-[11px]">
                      {copiedUtr ? "Copied" : "Copy"}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* 4. Membership / Plan Information */}
            <div className="px-3.5 py-3 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-muted-foreground font-medium shrink-0">
                <FileText className="w-4 h-4 shrink-0" />
                Membership
              </span>
              <span className="font-semibold text-foreground text-right truncate">
                {payment.planName || "Membership Fee"}
                {membershipPeriod ? ` (${membershipPeriod})` : ""}
              </span>
            </div>
          </div>

          {/* 7. Payment Proof Preview */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-foreground">
              Payment Proof
            </div>
            {payment.proofUrl ? (
              <div className="rounded-2xl border border-border overflow-hidden bg-muted/20 relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={payment.proofUrl}
                  alt="Member Payment Proof"
                  className="w-full max-h-60 object-contain mx-auto bg-black/5 dark:bg-white/5"
                />
                <a
                  href={payment.proofUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="absolute bottom-2.5 right-2.5 h-8 px-3 rounded-lg bg-black/75 hover:bg-black/90 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open
                </a>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl border border-dashed border-border bg-muted/20 text-xs text-muted-foreground">
                No screenshot attached with this UPI submission.
              </div>
            )}
          </div>

          {/* Notes / Remarks */}
          {payment.notes && (
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-foreground">
                Notes / Remarks
              </div>
              <div className="p-3 rounded-2xl border border-border bg-muted/30 text-xs text-foreground leading-relaxed break-words">
                {payment.notes}
              </div>
            </div>
          )}

          {/* 8. Verification Checklist */}
          <label className="flex items-start gap-2.5 p-3.5 rounded-2xl border border-border bg-card cursor-pointer text-xs hover:bg-muted/30 transition-colors">
            <input
              type="checkbox"
              checked={checklistVerified}
              onChange={(e) => setChecklistVerified(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-border accent-primary cursor-pointer shrink-0"
            />
            <span className="text-foreground leading-relaxed">
              I verified this UTR and ₹
              {payment.amount.toLocaleString("en-IN")} deposit in the gym
              bank/UPI account.
            </span>
          </label>

          {/* Optional Rejection Reason Form */}
          {showRejectInput && (
            <div className="p-3.5 rounded-2xl bg-rose-500/8 border border-rose-500/25 space-y-2.5 text-xs">
              <label
                htmlFor="verify-rejection-reason"
                className="block font-bold text-rose-600 dark:text-rose-400"
              >
                Rejection Reason (Optional)
              </label>
              <input
                id="verify-rejection-reason"
                type="text"
                maxLength={300}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. UTR mismatch or not credited"
                className="w-full h-10 px-3 rounded-xl bg-background border border-rose-500/30 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-rose-500/30"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => setShowRejectInput(false)}
                  className="h-9 px-3.5 rounded-xl font-semibold text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => onReject(rejectionReason.trim() || undefined)}
                  className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isVerifying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Confirm Reject
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 9. Safe-Area-Aware Sticky Action Footer */}
        <div className="shrink-0 border-t border-border bg-card/95 backdrop-blur-sm px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-4 flex items-center gap-2.5">
          {!showRejectInput && (
            <button
              type="button"
              disabled={isVerifying}
              onClick={() => setShowRejectInput(true)}
              className="flex-1 h-11 rounded-xl border border-rose-500/30 bg-rose-500/8 hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
            >
              <XCircle className="w-4 h-4 shrink-0" />
              Reject
            </button>
          )}
          <button
            type="button"
            disabled={isVerifying}
            onClick={onApprove}
            className="flex-[1.8] h-11 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-all disabled:opacity-50 active:scale-[0.98]"
          >
            {isVerifying ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Check className="w-4 h-4 shrink-0" />
            )}
            Approve &amp; Issue Receipt
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
