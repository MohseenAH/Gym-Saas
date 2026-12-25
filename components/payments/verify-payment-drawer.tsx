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
  if (method === "upi") return <QrCode className="w-3.5 h-3.5 text-primary shrink-0" />;
  if (method === "bank_transfer")
    return <Landmark className="w-3.5 h-3.5 text-info-foreground shrink-0" />;
  if (method === "card")
    return <CreditCard className="w-3.5 h-3.5 text-[var(--chart-4)] shrink-0" />;
  return <Banknote className="w-3.5 h-3.5 text-success-foreground shrink-0" />;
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
        className="fixed inset-0 bg-black/60 backdrop-blur-[2px] animate-in fade-in duration-150 motion-reduce:animate-none"
        onClick={() => {
          if (!isVerifying) onClose();
        }}
      />

      <div className="relative z-10 w-full h-[100dvh] sm:h-full sm:max-w-[460px] md:max-w-[480px] bg-card sm:border-l sm:border-border/90 shadow-[var(--shadow-popover)] flex flex-col text-foreground animate-in slide-in-from-right duration-200 motion-reduce:animate-none">
        {/* 1. Shared Adaptive Header (mobile back arrow + desktop icon & close) */}
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-5 md:py-3.5 border-b border-border/80 bg-card shrink-0">
          <div className="flex items-center gap-2.5 md:gap-3 min-w-0 flex-1">
            <button
              type="button"
              disabled={isVerifying}
              onClick={onClose}
              aria-label="Back to Payments"
              className="sm:hidden min-h-[44px] min-w-[44px] -ml-1.5 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex w-9 h-9 rounded-[10px] bg-accent text-accent-foreground border border-border/80 items-center justify-center shrink-0">
              <ShieldCheck className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <h2
                id="verify-payment-title"
                className="text-base sm:text-lg font-semibold leading-snug tracking-tight text-foreground truncate"
              >
                Verify Payment
              </h2>
              <p className="sm:hidden text-xs font-mono font-normal text-muted-foreground truncate mt-0.5">
                #{payment.id.slice(0, 8).toUpperCase()}
              </p>
              <p className="hidden sm:block text-sm font-normal leading-snug text-muted-foreground truncate mt-0.5">
                Review the payment details and approve or reject it.
              </p>
            </div>
          </div>
          <div className="sm:hidden w-11 shrink-0" aria-hidden="true" />
          <button
            type="button"
            disabled={isVerifying}
            onClick={onClose}
            aria-label="Close verification drawer"
            className="hidden sm:flex min-h-[34px] min-w-[34px] h-[34px] w-[34px] -mr-1 rounded-lg items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Independently Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 md:px-5 md:py-4 space-y-3.5 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border-strong/80 hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/50">
          {/* Conditional Duplicate UTR Warning */}
          {isDuplicateUtr && (
            <div
              role="alert"
              className="p-3.5 rounded-[11px] bg-destructive-bg border border-destructive-border text-destructive-foreground text-xs font-semibold space-y-1"
            >
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Duplicate UTR Detected!</span>
              </div>
              <p className="text-xs font-normal leading-relaxed">
                UTR <strong>{payment.utr}</strong> already exists on a confirmed
                payment. Verify your bank statement before approving.
              </p>
            </div>
          )}

          {/* 2. Member Identity Card */}
          <Link
            href={`/app/${gymId}/members/${payment.memberId}`}
            className="flex items-center justify-between gap-3 p-3.5 rounded-[11px] bg-card-elevated border border-border hover:border-border-strong transition-colors group"
          >
            <div className="flex items-center gap-3 min-w-0">
              {payment.memberAvatarUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={payment.memberAvatarUrl}
                  alt={payment.memberName}
                  className="w-10 h-10 rounded-full object-cover border border-border shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-accent text-accent-foreground border border-border/80 flex items-center justify-center font-bold text-sm shrink-0">
                  {getInitials(payment.memberName)}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-semibold text-foreground truncate group-hover:text-primary transition-colors">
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
            <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-0.5 transition-transform motion-reduce:transition-none shrink-0" />
          </Link>

          {/* 3. Payment Amount, Method & Status Summary */}
          <div className="rounded-[11px] bg-card-elevated border border-border p-3.5 grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_auto] gap-2.5 items-center">
            <div className="min-w-0">
              <div className="text-xs font-medium text-muted-foreground">
                Amount
              </div>
              <div className="text-base sm:text-lg font-bold text-foreground tabular-nums truncate mt-0.5">
                ₹{payment.amount.toLocaleString("en-IN")}
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-xs font-medium text-muted-foreground">
                Method
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground mt-1 max-w-full">
                {renderMethodIcon(payment.paymentMethod)}
                <span className="truncate">
                  {formatMethodLabel(payment.paymentMethod)}
                </span>
              </div>
            </div>

            <div className="min-w-0 text-right">
              <div className="text-xs font-medium text-muted-foreground">
                Status
              </div>
              <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-warning-bg text-warning-foreground border border-warning-border">
                <Clock className="w-3 h-3 shrink-0" />
                <span>Pending</span>
              </div>
            </div>
          </div>

          {/* 4, 5, 6. Membership, Date, and UTR Details List */}
          <div className="rounded-[11px] border border-border bg-card-elevated divide-y divide-divider text-xs">
            {/* 5. Payment Date */}
            <div className="px-3.5 py-3 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-muted-foreground font-medium">
                <Calendar className="w-4 h-4 shrink-0" />
                Payment date
              </span>
              <span className="font-semibold text-foreground text-right">
                {formattedDate}
                {istTime ? `, ${istTime}` : ""}
              </span>
            </div>

            {/* 6. Transaction Reference (UTR) */}
            {payment.utr && (
              <div className="px-3.5 py-3 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-muted-foreground font-medium shrink-0">
                  <CreditCard className="w-4 h-4 shrink-0" />
                  Transaction ref (UTR)
                </span>
                <div className="flex items-center gap-1.5 min-w-0 ml-auto">
                  <span className="font-mono font-bold text-foreground truncate">
                    {payment.utr}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyUtr(payment.utr!)}
                    aria-label="Copy UTR"
                    className="min-h-[44px] sm:min-h-[32px] sm:h-8 px-2.5 rounded-[8px] bg-card hover:bg-hover text-foreground font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 border border-border-strong transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {copiedUtr ? (
                      <Check className="w-3.5 h-3.5 text-success-foreground" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span className="text-xs">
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
            <div className="text-sm font-semibold text-foreground">
              Payment proof
            </div>
            {payment.proofUrl ? (
              <div className="rounded-[11px] border border-border overflow-hidden bg-card-elevated p-2 relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={payment.proofUrl}
                  alt="Member Payment Proof"
                  className="w-full max-h-60 object-contain mx-auto rounded-[8px] bg-muted/50"
                />
                <a
                  href={payment.proofUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="absolute bottom-3.5 right-3.5 min-h-[36px] sm:min-h-[32px] h-9 sm:h-8 px-3 rounded-[8px] bg-card/95 hover:bg-card text-foreground border border-border-strong shadow-[var(--shadow-card)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors backdrop-blur-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open
                </a>
              </div>
            ) : (
              <div className="p-3.5 rounded-[11px] border border-dashed border-border-strong bg-card-elevated text-xs text-muted-foreground">
                No screenshot attached with this UPI submission.
              </div>
            )}
          </div>

          {/* Notes / Remarks */}
          {payment.notes && (
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-foreground">
                Notes
              </div>
              <div className="p-3 rounded-[11px] border border-border bg-card-elevated text-xs text-foreground leading-relaxed break-words">
                {payment.notes}
              </div>
            </div>
          )}

          {/* 8. Verification Checklist */}
          <label className="flex items-start gap-2.5 p-3.5 rounded-[11px] border border-border bg-card-elevated cursor-pointer text-xs hover:bg-hover transition-colors">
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
            <div className="p-3.5 rounded-[11px] bg-destructive-bg border border-destructive-border space-y-2.5 text-xs">
              <label
                htmlFor="verify-rejection-reason"
                className="block text-sm font-medium text-destructive-foreground"
              >
                Rejection reason{" "}
                <span className="text-xs font-normal text-destructive-foreground/80">
                  (Optional)
                </span>
              </label>
              <input
                id="verify-rejection-reason"
                type="text"
                maxLength={300}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. UTR mismatch or not credited"
                className="w-full h-11 md:h-10 px-3 rounded-[10px] bg-input-bg border border-destructive-border text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring transition-colors"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => setShowRejectInput(false)}
                  className="min-h-[44px] md:min-h-[36px] md:h-9 px-3.5 rounded-[10px] font-semibold text-foreground bg-card border border-border-strong hover:bg-hover cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => onReject(rejectionReason.trim() || undefined)}
                  className="min-h-[44px] md:min-h-[36px] md:h-9 px-3.5 rounded-[10px] bg-destructive hover:opacity-90 text-white border border-destructive-border font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {isVerifying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Confirm Reject
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 9. Safe-Area-Aware Sticky Tinted Action Footer */}
        <div className="shrink-0 border-t border-border/80 bg-muted/35 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5 md:py-3 flex items-center gap-2.5">
          {!showRejectInput && (
            <button
              type="button"
              disabled={isVerifying}
              onClick={() => setShowRejectInput(true)}
              className="flex-1 h-11 md:h-10 rounded-[10px] border border-destructive-border bg-destructive-bg hover:opacity-90 text-destructive-foreground font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer transition-opacity disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <XCircle className="w-4 h-4 shrink-0" />
              Reject
            </button>
          )}
          <button
            type="button"
            disabled={isVerifying}
            onClick={onApprove}
            className="flex-[1.8] h-11 md:h-10 px-3 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-[var(--shadow-card)] transition-all disabled:opacity-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
