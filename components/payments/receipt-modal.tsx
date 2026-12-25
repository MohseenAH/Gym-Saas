"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  Receipt,
  X,
  ArrowLeft,
  Printer,
  Copy,
  Check,
  Dumbbell,
  MapPin,
  Phone,
  Mail,
  User,
  Calendar,
  CreditCard,
  Hash,
  Crown,
  CheckCircle2,
  Clock,
  XCircle,
  RotateCcw,
  FileText,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { GymApraLogo } from "@/components/ui/gymapra-logo";
import { formatDate, getISTDateString } from "@/lib/utils";

export interface ReceiptData {
  id: string;
  gymName: string;
  branchName: string;
  gymPhone?: string;
  gymEmail?: string;
  gymAddress?: string;
  gymSlogan?: string;
  gymLogoUrl?: string;
  memberId?: string;
  memberName: string;
  memberPhone: string;
  memberEmail?: string;
  memberAvatarUrl?: string;
  planName?: string;
  membershipStartDate?: string;
  membershipEndDate?: string;
  amount: number;
  paymentMethod: string;
  paymentStatus: string;
  paymentDate: string;
  createdAt?: string;
  utr?: string;
  notes?: string;
  outstandingDues?: number;
  recordedByName?: string;
  recordedByRole?: string;
  recordedAt?: string;
  verifiedByName?: string;
  verifiedByRole?: string;
  verifiedAt?: string;
}

interface ReceiptModalProps {
  receipt: ReceiptData;
  isOpen: boolean;
  onClose: () => void;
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

function formatRoleLabel(role?: string): string {
  if (!role) return "Staff";
  return role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
}

function formatISTDateTime(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const datePart = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
  const timePart = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
  return `${datePart}, ${timePart}`;
}

function formatISTTimeOnly(iso?: string | null): string | null {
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

/**
 * Strip internal rejection tags, storage/proof URLs, and raw UTR prefixes
 * so internal staff/system metadata is never exposed on a member-facing receipt.
 */
function sanitizeReceiptRemarks(notes?: string | null): string | null {
  if (!notes) return null;
  let cleaned = notes
    .replace(/\[REJECTED:[^\]]*\]/gi, "")
    .replace(/https?:\/\/[^\s"',)]+/gi, "")
    .trim();
  // Remove trailing punctuation left after URL removal
  cleaned = cleaned.replace(/^[-–—•:\s]+|[-–—•:\s]+$/g, "").trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function ReceiptModal({ receipt, isOpen, onClose }: ReceiptModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === "undefined") return null;

  const receiptNo = `#${receipt.id.slice(0, 8).toUpperCase()}`;
  const istDateStr = getISTDateString(receipt.paymentDate);
  const formattedDate = formatDate(receipt.paymentDate);
  const paymentTimeStr = formatISTTimeOnly(receipt.createdAt);
  const methodLabel = formatMethodLabel(receipt.paymentMethod);

  const hasMembershipDates =
    Boolean(receipt.membershipStartDate) && Boolean(receipt.membershipEndDate);
  const membershipPeriodText = hasMembershipDates
    ? `${formatDate(receipt.membershipStartDate)} – ${formatDate(
        receipt.membershipEndDate
      )}`
    : null;

  const sanitizedRemarks = sanitizeReceiptRemarks(receipt.notes);

  const status = receipt.paymentStatus.toLowerCase();
  const isConfirmed = status === "paid" || status === "partial";
  const hasVerifierMetadata = Boolean(receipt.verifiedByName);
  const hasRecorderMetadata = Boolean(receipt.recordedByName);

  const statusBadge = (() => {
    if (status === "paid") {
      return {
        label: hasVerifierMetadata ? "Paid & Verified" : "Paid",
        className:
          "bg-success-bg text-success-foreground border-success-border print:bg-emerald-50 print:text-emerald-700 print:border-emerald-200",
        icon: CheckCircle2,
      };
    }
    if (status === "partial") {
      return {
        label: "Partial Payment",
        className:
          "bg-warning-bg text-warning-foreground border-warning-border print:bg-amber-50 print:text-amber-700 print:border-amber-200",
        icon: Clock,
      };
    }
    if (status === "pending") {
      return {
        label: "Pending Verification",
        className:
          "bg-warning-bg text-warning-foreground border-warning-border print:bg-amber-50 print:text-amber-700 print:border-amber-200",
        icon: Clock,
      };
    }
    if (status === "rejected") {
      return {
        label: "Rejected",
        className:
          "bg-destructive-bg text-destructive-foreground border-destructive-border print:bg-rose-50 print:text-rose-700 print:border-rose-200",
        icon: XCircle,
      };
    }
    if (status === "refunded") {
      return {
        label: "Refunded",
        className:
          "bg-muted text-text-secondary border-border print:bg-slate-100 print:text-slate-700 print:border-slate-200",
        icon: RotateCcw,
      };
    }
    return {
      label: receipt.paymentStatus,
      className:
        "bg-muted text-text-secondary border-border print:bg-slate-100 print:text-slate-700 print:border-slate-200",
      icon: Clock,
    };
  })();

  const StatusIcon = statusBadge.icon;

  const amountHeading =
    status === "pending"
      ? "Submitted Amount"
      : status === "rejected"
      ? "Declined Amount"
      : status === "refunded"
      ? "Refunded Amount"
      : "Total Amount Paid";

  const modalTitleText =
    status === "pending"
      ? "Payment Submission"
      : status === "rejected"
      ? "Declined Payment Notice"
      : status === "refunded"
      ? "Refund Record"
      : "Payment Receipt";

  const modalSubtitleText =
    status === "pending"
      ? "Payment claim awaiting front-desk verification."
      : status === "rejected"
      ? "Declined payment submission record."
      : status === "refunded"
      ? "Refunded transaction summary."
      : "Receipt for the recorded payment.";

  const shareDocumentTitle =
    status === "pending"
      ? "Payment Submission Summary (Pending Verification)"
      : status === "rejected"
      ? "Declined Payment Notice"
      : status === "refunded"
      ? "Refund Record"
      : "Official Payment Receipt";

  const footerNoticeText =
    status === "pending"
      ? "Pending verification summary — not a confirmed payment receipt."
      : status === "rejected"
      ? "Declined payment record — amount was not confirmed."
      : status === "refunded"
      ? "Recorded refund summary."
      : "This is a computer-generated payment receipt.";

  const cleanPhone = receipt.memberPhone.replace(/\D/g, "");
  const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const duesWaLine =
    receipt.outstandingDues !== undefined && receipt.outstandingDues !== null
      ? receipt.outstandingDues > 0
        ? `Remaining Balance: ₹${receipt.outstandingDues.toLocaleString("en-IN", {
            minimumFractionDigits: 2,
          })}\n`
        : "Remaining Balance: ₹0.00 (Cleared)\n"
      : "";

  const waShareUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
    `🧾 *${receipt.gymName} — ${shareDocumentTitle}*\n\n` +
      `${isConfirmed ? "Receipt No" : "Reference No"}: ${receiptNo}\n` +
      `Date: ${formattedDate}${paymentTimeStr ? `, ${paymentTimeStr}` : ""} (${istDateStr})\n` +
      `Member: ${receipt.memberName}\n` +
      `Phone: ${receipt.memberPhone}\n` +
      `Branch: ${receipt.branchName}\n` +
      `Item: ${receipt.planName || "Membership Fee"}\n` +
      (membershipPeriodText ? `Period: ${membershipPeriodText}\n` : "") +
      `${amountHeading}: ₹${receipt.amount.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
      })}\n` +
      `Payment Mode: ${methodLabel}\n` +
      (receipt.utr ? `UTR / Ref: ${receipt.utr}\n` : "") +
      `Status: ${statusBadge.label}\n` +
      duesWaLine +
      `\nThank you for choosing ${receipt.gymName}!`
  )}`;

  function handlePrint() {
    window.print();
  }

  function handleCopyDetails() {
    const text =
      `${modalTitleText} ${receiptNo}\n` +
      `Gym: ${receipt.gymName} (${receipt.branchName})\n` +
      `Member: ${receipt.memberName} (${receipt.memberPhone})\n` +
      `Item: ${receipt.planName || "Gym Membership Subscription"}\n` +
      (membershipPeriodText ? `Period: ${membershipPeriodText}\n` : "") +
      `${amountHeading}: ₹${receipt.amount.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
      })} (${methodLabel})\n` +
      (receipt.utr ? `UTR / Ref: ${receipt.utr}\n` : "") +
      `Date: ${formattedDate}${paymentTimeStr ? `, ${paymentTimeStr}` : ""} (${istDateStr})\n` +
      `Status: ${statusBadge.label}` +
      (receipt.outstandingDues !== undefined && receipt.outstandingDues !== null
        ? `\nRemaining Balance: ₹${receipt.outstandingDues.toLocaleString(
            "en-IN",
            { minimumFractionDigits: 2 }
          )}`
        : "");
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const verifiedAtText = formatISTDateTime(receipt.verifiedAt);
  const recordedAtText = formatISTDateTime(receipt.recordedAt);

  return createPortal(
    <div
      data-receipt-portal="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-receipt-modal-title"
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-stretch sm:items-center justify-center sm:p-4 animate-in fade-in duration-150 print:static print:bg-white print:p-0 print:block"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative w-full h-[100dvh] sm:h-auto sm:max-h-[94vh] sm:max-w-[620px] bg-background sm:bg-card text-foreground sm:border sm:border-border sm:rounded-3xl sm:shadow-2xl flex flex-col overflow-hidden print:h-auto print:max-h-none print:max-w-none print:border-0 print:shadow-none print:rounded-none print:bg-white">
        {/* Mobile Sticky Application Header */}
        <div className="flex sm:hidden items-center justify-between px-4 py-3 border-b border-border bg-card shrink-0 print:hidden">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="w-10 h-10 -ml-1.5 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="text-center min-w-0">
            <h2 className="text-base font-bold text-foreground truncate">
              {modalTitleText}
            </h2>
          </div>
          <div className="w-10" aria-hidden="true" />
        </div>

        {/* Desktop Application Header */}
        <div className="hidden sm:flex items-center justify-between px-6 py-4 border-b border-border bg-card shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/12 text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <Receipt className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="payment-receipt-modal-title"
                className="text-base font-bold text-foreground truncate"
              >
                {modalTitleText}
              </h2>
              <p className="text-xs text-muted-foreground truncate">
                {modalSubtitleText}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Payment Receipt"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Document Viewport */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-3.5 sm:p-5 bg-muted/70 print:bg-white print:p-0 print:overflow-visible">
          {/* V2 Theme-Native Receipt Preview on Screen, Crisp White Paper on Print */}
          <div
            id="printable-receipt"
            className="bg-card text-foreground rounded-2xl border border-border shadow-[var(--shadow-card)] p-4 sm:p-6 space-y-4 sm:space-y-5 print:bg-white print:text-black print:border-0 print:shadow-none print:rounded-none print:p-2"
          >
            {/* A & B: Gym Branding + Receipt Identification */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-border print:border-slate-200">
              {/* Gym Branding */}
              <div className="flex flex-col items-center sm:items-start text-center sm:text-left min-w-0 flex-1">
                <div className="flex items-center gap-3 max-w-full">
                  {receipt.gymLogoUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={receipt.gymLogoUrl}
                      alt={receipt.gymName}
                      className="h-11 w-auto max-w-[140px] object-contain shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-black text-sm shrink-0 print:bg-slate-900 print:text-white">
                      {receipt.gymName ? (
                        getInitials(receipt.gymName)
                      ) : (
                        <Dumbbell className="w-5 h-5" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-black text-foreground tracking-tight break-words print:text-black">
                      {receipt.gymName}
                    </h3>
                    {receipt.gymSlogan && (
                      <p className="text-[11px] italic text-muted-foreground mt-0.5 break-words print:text-slate-500">
                        {receipt.gymSlogan}
                      </p>
                    )}
                    <p className="text-xs font-semibold text-text-secondary print:text-slate-600">
                      {receipt.branchName}
                    </p>
                  </div>
                </div>

                {/* Business Contact Details (only if available) */}
                {(receipt.gymAddress || receipt.gymPhone || receipt.gymEmail) && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 text-[11px] text-text-secondary print:text-slate-600">
                    {receipt.gymAddress && (
                      <span className="inline-flex items-center gap-1 break-words">
                        <MapPin className="w-3 h-3 text-muted-foreground shrink-0 print:text-slate-400" />
                        <span>{receipt.gymAddress}</span>
                      </span>
                    )}
                    {receipt.gymPhone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3 h-3 text-muted-foreground shrink-0 print:text-slate-400" />
                        <span>{receipt.gymPhone}</span>
                      </span>
                    )}
                    {receipt.gymEmail && (
                      <span className="inline-flex items-center gap-1 break-all">
                        <Mail className="w-3 h-3 text-muted-foreground shrink-0 print:text-slate-400" />
                        <span>{receipt.gymEmail}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Receipt Identification */}
              <div className="flex flex-col items-center sm:items-end text-center sm:text-right shrink-0">
                <span className="inline-block px-3 py-1 rounded-lg bg-muted border border-border text-[11px] font-black tracking-wider text-foreground uppercase print:bg-slate-100 print:border-slate-200 print:text-slate-800">
                  PAYMENT RECEIPT
                </span>
                <div className="mt-1.5 text-xs text-text-secondary font-medium print:text-slate-600">
                  Receipt No.{" "}
                  <span className="font-mono font-bold text-foreground print:text-black">
                    {receiptNo}
                  </span>
                </div>
                <div
                  className={`mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${statusBadge.className}`}
                >
                  <StatusIcon className="w-3 h-3 shrink-0" />
                  <span>{statusBadge.label}</span>
                </div>
              </div>
            </div>

            {/* C & E: Member Info + Transaction Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* C. Received From */}
              <div className="flex items-start gap-3 p-3 rounded-xl bg-card-elevated border border-border min-w-0 print:bg-slate-50 print:border-slate-200">
                {receipt.memberAvatarUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={receipt.memberAvatarUrl}
                    alt={receipt.memberName}
                    className="w-10 h-10 rounded-full object-cover border border-border shrink-0 print:border-slate-200"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-muted text-foreground flex items-center justify-center font-bold text-xs shrink-0 border border-border print:bg-slate-200 print:text-slate-700 print:border-0">
                    {receipt.memberName ? (
                      getInitials(receipt.memberName)
                    ) : (
                      <User className="w-4 h-4" />
                    )}
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground print:text-slate-500">
                    Received From
                  </div>
                  <div className="text-sm font-bold text-foreground break-words print:text-black">
                    {receipt.memberName}
                  </div>
                  <div className="text-xs text-text-secondary flex items-center gap-1 print:text-slate-600">
                    <Phone className="w-3 h-3 text-muted-foreground shrink-0 print:text-slate-400" />
                    <span>{receipt.memberPhone}</span>
                  </div>
                  {receipt.memberEmail && (
                    <div className="text-[11px] text-muted-foreground break-all print:text-slate-500">
                      {receipt.memberEmail}
                    </div>
                  )}
                </div>
              </div>

              {/* E. Transaction Metadata */}
              <div className="space-y-2 text-xs justify-center flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium shrink-0 print:text-slate-500">
                    <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0 print:text-slate-400" />
                    {paymentTimeStr ? "Payment Date & Time" : "Payment Date"}
                  </span>
                  <span className="font-semibold text-foreground text-right print:text-black">
                    {formattedDate}
                    {paymentTimeStr ? `, ${paymentTimeStr}` : ""}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium shrink-0 print:text-slate-500">
                    <CreditCard className="w-3.5 h-3.5 text-muted-foreground shrink-0 print:text-slate-400" />
                    Payment Method
                  </span>
                  <span className="font-semibold text-foreground text-right print:text-black">
                    {methodLabel}
                  </span>
                </div>

                {receipt.utr && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground font-medium shrink-0 print:text-slate-500">
                      <Hash className="w-3.5 h-3.5 text-muted-foreground shrink-0 print:text-slate-400" />
                      Transaction Ref (UTR)
                    </span>
                    <span className="font-mono font-bold text-foreground text-right break-all print:text-black">
                      {receipt.utr}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* D. Membership Details */}
            <div className="rounded-xl border border-border overflow-hidden print:border-slate-200">
              <div className="px-3.5 py-2 bg-muted border-b border-border flex items-center gap-2 text-xs font-bold text-foreground print:bg-slate-100 print:border-slate-200 print:text-slate-800">
                <Crown className="w-3.5 h-3.5 text-text-secondary shrink-0 print:text-slate-600" />
                <span>Membership Details</span>
              </div>

              <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-card print:bg-white">
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground print:text-slate-500">
                    Plan / Membership
                  </div>
                  <div className="font-bold text-foreground mt-0.5 break-words print:text-black">
                    {receipt.planName || "Gym Membership Subscription"}
                  </div>
                </div>

                {membershipPeriodText && (
                  <div className="min-w-0 sm:text-right">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground print:text-slate-500">
                      Membership Period
                    </div>
                    <div className="font-semibold text-text-secondary mt-0.5 inline-flex items-center gap-1 print:text-slate-800">
                      <Calendar className="w-3 h-3 text-muted-foreground shrink-0 print:text-slate-400" />
                      <span>{membershipPeriodText}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* E. Total & Remaining Balance */}
            <div className="rounded-xl bg-card-elevated border border-border p-3.5 space-y-2 print:bg-slate-50 print:border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm sm:text-base font-black text-foreground print:text-black">
                  {amountHeading}
                </span>
                <span
                  className={`text-lg sm:text-xl font-black tabular-nums ${
                    isConfirmed
                      ? "text-success-foreground print:text-emerald-700"
                      : status === "rejected"
                      ? "text-destructive-foreground print:text-rose-700"
                      : status === "pending"
                      ? "text-warning-foreground print:text-amber-700"
                      : "text-foreground print:text-black"
                  }`}
                >
                  ₹
                  {receipt.amount.toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                  })}
                </span>
              </div>

              {receipt.outstandingDues !== undefined &&
                receipt.outstandingDues !== null && (
                  <div className="pt-2 border-t border-border flex items-center justify-between text-xs font-bold print:border-slate-200">
                    <span className="text-text-secondary print:text-slate-600">
                      Remaining Balance
                    </span>
                    <span
                      className={
                        receipt.outstandingDues > 0
                          ? "text-warning-foreground tabular-nums print:text-amber-700"
                          : "text-success-foreground tabular-nums print:text-emerald-700"
                      }
                    >
                      ₹
                      {receipt.outstandingDues.toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                )}
            </div>

            {/* Remarks (Sanitized) */}
            {sanitizedRemarks && (
              <div className="p-3 rounded-xl border border-border bg-card-elevated flex items-start gap-2.5 text-xs print:border-slate-200 print:bg-white">
                <FileText className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0 print:text-slate-400" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground print:text-slate-500">
                    Remarks
                  </div>
                  <p className="text-text-secondary mt-0.5 break-words print:text-slate-700">
                    {sanitizedRemarks}
                  </p>
                </div>
              </div>
            )}

            {/* F. Payment Recording / Verification Attribution (only when real metadata exists) */}
            {hasVerifierMetadata ? (
              <div className="p-3 rounded-xl bg-success-bg border border-success-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs print:bg-emerald-50 print:border-emerald-200">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-success-foreground shrink-0 print:text-emerald-600" />
                  <span className="font-semibold text-text-secondary print:text-slate-700">
                    Verified by
                  </span>
                  <span className="w-6 h-6 rounded-full bg-card text-success-foreground border border-success-border flex items-center justify-center font-bold text-[10px] shrink-0 print:bg-emerald-100 print:text-emerald-800 print:border-0">
                    {getInitials(receipt.verifiedByName!)}
                  </span>
                  <span className="font-bold text-foreground truncate print:text-black">
                    {receipt.verifiedByName}
                  </span>
                  {receipt.verifiedByRole && (
                    <span className="px-2 py-0.5 rounded-md bg-card border border-border text-[10px] font-bold text-text-secondary shrink-0 print:bg-white print:border-slate-200 print:text-slate-700">
                      {formatRoleLabel(receipt.verifiedByRole)}
                    </span>
                  )}
                </div>
                {verifiedAtText && (
                  <div className="inline-flex items-center gap-1.5 text-[11px] text-text-secondary shrink-0 print:text-slate-600">
                    <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0 print:text-slate-400" />
                    <span>Verified on {verifiedAtText}</span>
                  </div>
                )}
              </div>
            ) : hasRecorderMetadata ? (
              <div className="p-3 rounded-xl bg-card-elevated border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs print:bg-slate-50 print:border-slate-200">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-text-secondary shrink-0 print:text-slate-600" />
                  <span className="font-semibold text-text-secondary print:text-slate-700">
                    Recorded by
                  </span>
                  <span className="w-6 h-6 rounded-full bg-muted text-foreground flex items-center justify-center font-bold text-[10px] shrink-0 print:bg-slate-200 print:text-slate-800">
                    {getInitials(receipt.recordedByName!)}
                  </span>
                  <span className="font-bold text-foreground truncate print:text-black">
                    {receipt.recordedByName}
                  </span>
                  {receipt.recordedByRole && (
                    <span className="px-2 py-0.5 rounded-md bg-card border border-border text-[10px] font-bold text-text-secondary shrink-0 print:bg-white print:border-slate-200 print:text-slate-700">
                      {formatRoleLabel(receipt.recordedByRole)}
                    </span>
                  )}
                </div>
                {recordedAtText && (
                  <div className="inline-flex items-center gap-1.5 text-[11px] text-text-secondary shrink-0 print:text-slate-600">
                    <Calendar className="w-3.5 h-3.5 text-muted-foreground shrink-0 print:text-slate-400" />
                    <span>Recorded on {recordedAtText}</span>
                  </div>
                )}
              </div>
            ) : null}

            {/* G. Thank-You & Permanent Official GymApra Co-Branding */}
            <div className="pt-3 border-t border-dashed border-border-strong text-center space-y-2.5 print:border-slate-300">
              <div>
                <p className="text-xs font-bold italic text-foreground print:text-slate-800">
                  Thank you for being a part of our fitness community.
                </p>
                <p className="text-[10px] text-muted-foreground mt-0.5 print:text-slate-500">
                  {footerNoticeText}
                </p>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-[11px] text-muted-foreground print:text-slate-500">
                <span>Powered by</span>
                <span className="inline-flex items-center gap-1.5">
                  <GymApraLogo variant="symbol" size="xs" />
                  <span className="font-extrabold tracking-tight text-foreground print:text-black">
                    GymApra
                  </span>
                </span>
                <span className="hidden sm:inline text-border-strong print:text-slate-300">
                  |
                </span>
                <span className="text-[10px] sm:text-[11px] font-medium text-muted-foreground print:text-slate-500">
                  Gym Management Platform
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* H. Safe-Area-Aware Sticky Action Footer (Outside Printable Area) */}
        <div className="shrink-0 border-t border-border bg-card px-3.5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4 grid grid-cols-3 gap-2 sm:gap-3 print:hidden">
          <button
            type="button"
            onClick={handlePrint}
            className="h-11 px-2.5 sm:px-4 rounded-xl border border-border bg-card-elevated hover:bg-hover text-foreground text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span className="truncate">Print</span>
          </button>

          <button
            type="button"
            onClick={handleCopyDetails}
            className="h-11 px-2.5 sm:px-4 rounded-xl border border-border bg-card-elevated hover:bg-hover text-foreground text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            {copied ? (
              <Check className="w-4 h-4 text-success-foreground shrink-0" />
            ) : (
              <Copy className="w-4 h-4 shrink-0" />
            )}
            <span className="hidden sm:inline">
              {copied ? "Copied" : "Copy Details"}
            </span>
            <span className="sm:hidden">{copied ? "Copied" : "Copy"}</span>
          </button>

          <a
            href={waShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-11 px-2.5 sm:px-4 rounded-xl bg-success-bg hover:opacity-90 border border-success-border text-success-foreground text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
          >
            <WhatsAppIcon className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline truncate">Share via WhatsApp</span>
            <span className="sm:hidden">Share</span>
          </a>
        </div>
      </div>
    </div>,
    document.body
  );
}
