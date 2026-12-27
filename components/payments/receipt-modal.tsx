"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Receipt,
  X,
  ArrowLeft,
  Download,
  Copy,
  Check,
  Dumbbell,
  MapPin,
  Phone,
  Mail,
  User,
  Calendar,
  Layers,
  Hash,
  CheckCircle2,
  Clock,
  XCircle,
  RotateCcw,
  FileText,
  CreditCard,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { GymApraLogo } from "@/components/ui/gymapra-logo";
import { formatDate, getISTDateString } from "@/lib/utils";
import { downloadReceiptPdf } from "@/lib/payments/receipt-pdf";

export interface ReceiptData {
  id: string;
  receiptNumber?: string;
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
  showBranch?: boolean;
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

function formatINR(amount: number): string {
  return `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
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
 * Strip internal rejection tags and storage/proof URLs so staff/system
 * metadata is never exposed on a member-facing receipt.
 */
function sanitizeReceiptText(value?: string | null): string | null {
  if (!value) return null;
  let cleaned = value
    .replace(/\[REJECTED:[^\]]*\]/gi, "")
    .replace(/https?:\/\/[^\s"',)]+/gi, "")
    .trim();
  cleaned = cleaned.replace(/^[-–—•:\s]+|[-–—•:\s]+$/g, "").trim();
  return cleaned.length > 0 ? cleaned : null;
}

async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for restricted/non-HTTPS contexts
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function ReceiptModal({
  receipt,
  isOpen,
  onClose,
  showBranch = false,
}: ReceiptModalProps) {
  const [copiedUtr, setCopiedUtr] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    if (dialogRef.current && !dialogRef.current.contains(document.activeElement)) {
      dialogRef.current.focus({ preventScroll: true });
    }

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
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === "undefined") return null;

  const receiptNo =
    receipt.receiptNumber?.trim() || `#${receipt.id.slice(0, 8).toUpperCase()}`;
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

  const sanitizedPlanName =
    sanitizeReceiptText(receipt.planName) || "Gym Membership Subscription";
  const sanitizedRemarks = sanitizeReceiptText(receipt.notes);

  const status = receipt.paymentStatus.toLowerCase();
  const isConfirmed = status === "paid" || status === "partial";
  const hasVerifierMetadata = Boolean(receipt.verifiedByName);
  const hasRecorderMetadata = Boolean(receipt.recordedByName);
  const hasOutstandingDues =
    receipt.outstandingDues !== undefined && receipt.outstandingDues !== null;
  const duesAmount = hasOutstandingDues ? receipt.outstandingDues! : 0;

  const statusMeta = (() => {
    if (status === "paid") {
      return {
        pillLabel: hasVerifierMetadata ? "Paid & Verified" : "Payment Received",
        docLabel: "PAYMENT RECEIPT",
        modalTitle: "Payment Receipt",
        modalSubtitle: "Payment recorded and receipt ready to print or share.",
        shareTitle: "Payment Receipt",
        amountLabel: "Amount Received",
        breakdownAmountLabel: "Amount Paid",
        footerNotice: "Computer-generated receipt.",
        thankYou: "Thank you for your payment.",
        methodPrefix: "Paid via",
        pillClass:
          "bg-emerald-50 text-emerald-700 border-emerald-200",
        amountClass: "text-slate-900",
        icon: CheckCircle2,
      };
    }
    if (status === "partial") {
      return {
        pillLabel: "Partial Payment",
        docLabel: "PAYMENT RECEIPT",
        modalTitle: "Payment Receipt",
        modalSubtitle: "Partial payment recorded against this membership.",
        shareTitle: "Partial Payment Receipt",
        amountLabel: "Amount Received",
        breakdownAmountLabel: "Amount Paid",
        footerNotice: "Computer-generated partial payment receipt.",
        thankYou: "Thank you for your payment.",
        methodPrefix: "Paid via",
        pillClass: "bg-amber-50 text-amber-800 border-amber-200",
        amountClass: "text-slate-900",
        icon: Clock,
      };
    }
    if (status === "pending") {
      return {
        pillLabel: "Pending Verification",
        docLabel: "PAYMENT SUBMISSION",
        modalTitle: "Payment Submission",
        modalSubtitle: "Awaiting front-desk verification. Not yet a confirmed receipt.",
        shareTitle: "Payment Submission (Pending Verification)",
        amountLabel: "Submitted Amount",
        breakdownAmountLabel: "Submitted Amount",
        footerNotice: "Pending verification summary — not a confirmed payment receipt.",
        thankYou: "We have received your payment submission.",
        methodPrefix: "Submitted via",
        pillClass: "bg-amber-50 text-amber-800 border-amber-200",
        amountClass: "text-amber-800",
        icon: Clock,
      };
    }
    if (status === "rejected") {
      return {
        pillLabel: "Declined",
        docLabel: "DECLINED PAYMENT NOTICE",
        modalTitle: "Declined Payment Notice",
        modalSubtitle: "This payment submission was not confirmed.",
        shareTitle: "Declined Payment Notice",
        amountLabel: "Declined Amount",
        breakdownAmountLabel: "Declined Amount",
        footerNotice: "Declined payment record — amount was not received.",
        thankYou: "Please contact the front desk for assistance.",
        methodPrefix: "Attempted via",
        pillClass: "bg-rose-50 text-rose-700 border-rose-200",
        amountClass: "text-rose-700",
        icon: XCircle,
      };
    }
    if (status === "refunded") {
      return {
        pillLabel: "Refunded",
        docLabel: "REFUND RECORD",
        modalTitle: "Refund Record",
        modalSubtitle: "Summary of the refunded payment.",
        shareTitle: "Refund Record",
        amountLabel: "Refunded Amount",
        breakdownAmountLabel: "Refunded Amount",
        footerNotice: "Computer-generated refund record.",
        thankYou: "Refund record retained for your reference.",
        methodPrefix: "Refunded via",
        pillClass: "bg-slate-100 text-slate-700 border-slate-200",
        amountClass: "text-slate-900",
        icon: RotateCcw,
      };
    }
    return {
      pillLabel: receipt.paymentStatus,
      docLabel: "PAYMENT RECORD",
      modalTitle: "Payment Record",
      modalSubtitle: "Recorded payment summary.",
      shareTitle: "Payment Record",
      amountLabel: "Amount",
      breakdownAmountLabel: "Amount",
      footerNotice: "Computer-generated payment record.",
      thankYou: "Thank you.",
      methodPrefix: "Via",
      pillClass: "bg-slate-100 text-slate-700 border-slate-200",
      amountClass: "text-slate-900",
      icon: Clock,
    };
  })();

  const StatusIcon = statusMeta.icon;

  // Dialable phone check (avoid generating blank https://wa.me/?text= links)
  const cleanPhone = (receipt.memberPhone || "").replace(/\D/g, "");
  const canShareWhatsApp = cleanPhone.length >= 7;
  const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

  const visibleBranchName = showBranch ? receipt.branchName : "";
  const branchLocationText = visibleBranchName
    ? [visibleBranchName, receipt.gymAddress].filter(Boolean).join(" · ")
    : "";

  const duesWaLine = hasOutstandingDues
    ? duesAmount > 0
      ? `Current Balance Due: ${formatINR(duesAmount)}\n`
      : "Current Balance Due: ₹0.00 (Settled)\n"
    : "";

  const summaryText =
    `${receipt.gymName} — ${statusMeta.shareTitle}\n` +
    `${isConfirmed ? "Receipt No" : "Reference No"}: ${receiptNo}\n` +
    `Issued: ${formattedDate}${paymentTimeStr ? `, ${paymentTimeStr}` : ""} (${istDateStr})\n` +
    `Member: ${receipt.memberName}\n` +
    (receipt.memberPhone ? `Phone: ${receipt.memberPhone}\n` : "") +
    (visibleBranchName ? `Branch: ${visibleBranchName}\n` : "") +
    `Membership: ${sanitizedPlanName}\n` +
    (membershipPeriodText ? `Validity: ${membershipPeriodText}\n` : "") +
    `${statusMeta.amountLabel}: ${formatINR(receipt.amount)}\n` +
    `Method: ${methodLabel}\n` +
    (receipt.utr ? `Transaction Ref: ${receipt.utr}\n` : "") +
    `Status: ${statusMeta.pillLabel}\n` +
    duesWaLine;

  const waShareUrl = canShareWhatsApp
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(
        `${summaryText}\n${statusMeta.thankYou}`
      )}`
    : null;

  function handleDownloadPdf() {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      downloadReceiptPdf({
        gymName: receipt.gymName,
        gymPhone: receipt.gymPhone,
        branchName: visibleBranchName || undefined,
        showBranch,
        receiptNo,
        docLabel: statusMeta.docLabel,
        statusLabel: statusMeta.pillLabel,
        issuedDate: `${formattedDate}${paymentTimeStr ? `, ${paymentTimeStr}` : ""}`,
        amountLabel: statusMeta.amountLabel,
        amount: receipt.amount,
        memberName: receipt.memberName,
        memberEmail: receipt.memberEmail,
        memberPhone: receipt.memberPhone,
        planName: sanitizedPlanName,
        membershipPeriodText,
        methodLabel,
        utr: receipt.utr,
        hasOutstandingDues,
        duesAmount,
      });
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleShareFallback() {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${receipt.gymName} — ${statusMeta.shareTitle}`,
          text: `${summaryText}\n${statusMeta.thankYou}`,
        });
        return;
      } catch {
        // User cancelled or share unavailable — ignore silently
      }
    }
    await copyTextSafely(`${summaryText}\n${statusMeta.thankYou}`.trim());
  }

  async function handleCopyUtr() {
    if (!receipt.utr) return;
    const ok = await copyTextSafely(receipt.utr);
    if (ok) {
      setCopiedUtr(true);
      setTimeout(() => setCopiedUtr(false), 2000);
    }
  }

  const verifiedAtText = formatISTDateTime(receipt.verifiedAt);
  const recordedAtText = formatISTDateTime(receipt.recordedAt);

  // Theme-tinted accents softened & darkened against white paper so all 4 themes
  // (including light gold Obsidian Champagne and bright orange Obsidian Ember)
  // maintain crisp contrast on white paper and print cleanly.
  const accentSweepColor = "var(--primary)";
  const accentInkColor = "color-mix(in srgb, var(--primary) 70%, #0f172a)";
  const accentSoftBg = "color-mix(in srgb, var(--primary) 8%, #ffffff)";
  const accentSoftBorder = "color-mix(in srgb, var(--primary) 22%, #cbd5e1)";
  const accentIconBg = "color-mix(in srgb, var(--primary) 12%, #ffffff)";

  return createPortal(
    <div
      data-receipt-portal="true"
      role="dialog"
      aria-modal="true"
      aria-label={statusMeta.modalTitle}
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-[2px] flex items-stretch sm:items-center justify-center sm:p-4 animate-in fade-in duration-150 motion-reduce:animate-none print:static print:bg-white print:p-0 print:block"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="relative w-full h-[100dvh] sm:h-auto sm:max-h-[94dvh] sm:max-w-[560px] bg-background sm:bg-card text-foreground sm:border sm:border-border sm:rounded-[16px] sm:shadow-[var(--shadow-popover)] flex flex-col overflow-hidden focus:outline-none print:h-auto print:max-h-none print:max-w-none print:border-0 print:shadow-none print:rounded-none print:bg-white"
      >
        {/* Mobile Sticky Header (Outside Printable Area) */}
        <div className="flex sm:hidden items-center justify-between px-4 py-3 border-b border-border bg-card shrink-0 print:hidden">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="w-10 h-10 -ml-1.5 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <h2 className="text-[15px] font-bold text-foreground truncate">
            {statusMeta.modalTitle}
          </h2>
          <div className="w-10" aria-hidden="true" />
        </div>

        {/* Desktop Header (Outside Printable Area) */}
        <div className="hidden sm:flex items-center justify-between px-5 py-3.5 border-b border-border bg-card shrink-0 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[10px] bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
              <Receipt className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-foreground truncate leading-snug">
                {statusMeta.modalTitle}
              </h2>
              <p className="text-[12px] text-muted-foreground truncate">
                {statusMeta.modalSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${statusMeta.modalTitle}`}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Preview Surface */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 bg-muted/60 print:bg-white print:p-0 print:overflow-visible">
          {/* Always-White Print-Friendly Receipt Paper (Gym-branded header, Powered by GymApra footer) */}
          <article
            id="printable-receipt"
            className="relative overflow-hidden mx-auto max-w-[490px] bg-white text-slate-900 rounded-[18px] border border-slate-200/90 shadow-[0_8px_30px_rgba(15,23,42,0.08)] p-5 sm:p-6 space-y-4 sm:space-y-5 print:max-w-[680px] print:rounded-none print:border print:border-slate-200 print:shadow-none print:p-7"
          >
            {/* Subtle top-right decorative corner sweep (theme-tinted on screen, muted on print) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 120 120"
              className="pointer-events-none absolute top-0 right-0 w-20 h-20 sm:w-24 sm:h-24 print:hidden"
            >
              <path
                d="M18,0 L120,0 L120,102 C82,78 46,42 18,0 Z"
                style={{ fill: accentSweepColor, opacity: 0.92 }}
              />
              <path
                d="M0,0 L18,0 C46,42 82,78 120,102 L120,118 C74,90 30,46 0,0 Z"
                style={{ fill: accentSweepColor, opacity: 0.22 }}
              />
            </svg>

            {/* A. Gym-Specific Branding Header (NO GymApra logo or name) */}
            <header className="relative pr-10 sm:pr-14 space-y-2.5 pb-4 border-b border-slate-200">
              <div className="flex items-center gap-3 min-w-0">
                {receipt.gymLogoUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={receipt.gymLogoUrl}
                    alt={receipt.gymName}
                    className="h-11 w-auto max-w-[116px] object-contain shrink-0"
                  />
                ) : (
                  <div
                    className="w-11 h-11 rounded-[12px] border flex items-center justify-center shrink-0 print:bg-slate-900 print:text-white print:border-slate-900"
                    style={{
                      backgroundColor: accentIconBg,
                      borderColor: accentSoftBorder,
                      color: accentInkColor,
                    }}
                    aria-hidden="true"
                  >
                    {receipt.gymName ? (
                      <Dumbbell className="w-5 h-5" />
                    ) : (
                      <span className="text-[13px] font-extrabold">
                        {getInitials(receipt.gymName)}
                      </span>
                    )}
                  </div>
                )}

                <span
                  aria-hidden="true"
                  className="w-px h-9 bg-slate-200 shrink-0"
                />

                <div className="min-w-0 flex-1">
                  <h3 className="text-[18px] sm:text-[20px] font-extrabold tracking-[-0.025em] text-slate-900 leading-tight break-words">
                    {receipt.gymName}
                  </h3>
                  {receipt.gymSlogan && (
                    <p className="text-[12px] italic text-slate-500 mt-0.5 break-words">
                      {receipt.gymSlogan}
                    </p>
                  )}
                  {branchLocationText && (
                    <p className="text-[12.5px] text-slate-500 mt-0.5 leading-snug break-words">
                      {branchLocationText}
                    </p>
                  )}
                </div>
              </div>

              {(receipt.gymPhone || receipt.gymEmail) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-600">
                  {receipt.gymPhone && (
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Phone
                        className="w-3.5 h-3.5 text-slate-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{receipt.gymPhone}</span>
                    </span>
                  )}
                  {receipt.gymPhone && receipt.gymEmail && (
                    <span className="text-slate-300" aria-hidden="true">
                      |
                    </span>
                  )}
                  {receipt.gymEmail && (
                    <span className="inline-flex items-center gap-1.5 break-all">
                      <Mail
                        className="w-3.5 h-3.5 text-slate-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{receipt.gymEmail}</span>
                    </span>
                  )}
                </div>
              )}

              {!visibleBranchName && receipt.gymAddress && (
                <div className="flex items-start gap-1.5 text-[12px] text-slate-600">
                  <MapPin
                    className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="break-words">{receipt.gymAddress}</span>
                </div>
              )}
            </header>

            {/* B. Receipt Identification & Issued Date */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-slate-500">
                  {statusMeta.docLabel}
                </p>
                <p className="text-[20px] sm:text-[22px] font-extrabold tracking-[-0.025em] text-slate-900 font-mono leading-tight mt-0.5 break-all">
                  {receiptNo}
                </p>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <span
                  className="w-8 h-8 rounded-[9px] border flex items-center justify-center shrink-0 print:bg-slate-100 print:text-slate-700 print:border-slate-200"
                  style={{
                    backgroundColor: accentIconBg,
                    borderColor: accentSoftBorder,
                    color: accentInkColor,
                  }}
                  aria-hidden="true"
                >
                  <Calendar className="w-4 h-4" />
                </span>
                <div className="leading-tight">
                  <p className="text-[11.5px] text-slate-500 font-medium">
                    Issued on
                  </p>
                  <p className="text-[13px] font-bold text-slate-900 tabular-nums whitespace-nowrap">
                    {formattedDate}
                  </p>
                  {paymentTimeStr && (
                    <p className="text-[11.5px] text-slate-500 tabular-nums whitespace-nowrap">
                      {paymentTimeStr} IST
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* C. Prominent Amount Received & Status Summary Box */}
            <div
              className="rounded-[14px] border p-3.5 sm:p-4 grid grid-cols-1 min-[420px]:grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 min-[420px]:gap-4 print:bg-slate-50 print:border-slate-200"
              style={{
                backgroundColor: accentSoftBg,
                borderColor: accentSoftBorder,
              }}
            >
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-slate-600">
                  {statusMeta.amountLabel}
                </p>
                <p
                  className={`text-[26px] sm:text-[30px] font-extrabold tracking-[-0.03em] tabular-nums leading-tight mt-0.5 ${statusMeta.amountClass}`}
                >
                  {formatINR(receipt.amount)}
                </p>
              </div>

              <span
                aria-hidden="true"
                className="hidden min-[420px]:block w-px h-11 bg-slate-200/90"
              />

              <div className="flex flex-col items-start min-[420px]:items-center gap-1 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[12px] font-bold whitespace-nowrap ${statusMeta.pillClass}`}
                >
                  <StatusIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{statusMeta.pillLabel}</span>
                </span>
                <span className="text-[12px] font-medium text-slate-600 whitespace-nowrap">
                  {statusMeta.methodPrefix} {methodLabel}
                </span>
              </div>
            </div>

            {/* D. Member, Membership Validity & Transaction Reference Rows */}
            <dl className="space-y-2.5 text-[13px]">
              <div className="flex items-start gap-3">
                <span
                  className="w-8 h-8 rounded-[9px] border flex items-center justify-center shrink-0 mt-0.5 print:bg-slate-100 print:text-slate-700 print:border-slate-200"
                  style={{
                    backgroundColor: accentIconBg,
                    borderColor: accentSoftBorder,
                    color: accentInkColor,
                  }}
                  aria-hidden="true"
                >
                  <User className="w-4 h-4" />
                </span>
                <div className="flex-1 min-w-0 grid grid-cols-1 min-[380px]:grid-cols-[118px_minmax(0,1fr)] gap-x-3 gap-y-0.5 items-baseline py-1">
                  <dt className="text-[12.5px] font-medium text-slate-500">
                    Member
                  </dt>
                  <dd className="min-w-0">
                    <span className="block font-bold text-slate-900 break-words">
                      {receipt.memberName}
                    </span>
                    {receipt.memberEmail && (
                      <span className="block text-[12px] text-slate-500 break-all">
                        {receipt.memberEmail}
                      </span>
                    )}
                  </dd>
                </div>
              </div>

              {receipt.memberPhone && (
                <div className="flex items-center gap-3">
                  <span
                    className="w-8 h-8 rounded-[9px] border flex items-center justify-center shrink-0 print:bg-slate-100 print:text-slate-700 print:border-slate-200"
                    style={{
                      backgroundColor: accentIconBg,
                      borderColor: accentSoftBorder,
                      color: accentInkColor,
                    }}
                    aria-hidden="true"
                  >
                    <Phone className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0 grid grid-cols-1 min-[380px]:grid-cols-[118px_minmax(0,1fr)] gap-x-3 gap-y-0.5 items-baseline">
                    <dt className="text-[12.5px] font-medium text-slate-500">
                      Phone
                    </dt>
                    <dd className="font-bold text-slate-900 tabular-nums break-words">
                      {receipt.memberPhone}
                    </dd>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3">
                <span
                  className="w-8 h-8 rounded-[9px] border flex items-center justify-center shrink-0 print:bg-slate-100 print:text-slate-700 print:border-slate-200"
                  style={{
                    backgroundColor: accentIconBg,
                    borderColor: accentSoftBorder,
                    color: accentInkColor,
                  }}
                  aria-hidden="true"
                >
                  <Layers className="w-4 h-4" />
                </span>
                <div className="flex-1 min-w-0 grid grid-cols-1 min-[380px]:grid-cols-[118px_minmax(0,1fr)] gap-x-3 gap-y-0.5 items-baseline">
                  <dt className="text-[12.5px] font-medium text-slate-500">
                    Membership
                  </dt>
                  <dd className="font-bold text-slate-900 break-words">
                    {sanitizedPlanName}
                  </dd>
                </div>
              </div>

              {membershipPeriodText && (
                <div className="flex items-center gap-3">
                  <span
                    className="w-8 h-8 rounded-[9px] border flex items-center justify-center shrink-0 print:bg-slate-100 print:text-slate-700 print:border-slate-200"
                    style={{
                      backgroundColor: accentIconBg,
                      borderColor: accentSoftBorder,
                      color: accentInkColor,
                    }}
                    aria-hidden="true"
                  >
                    <Calendar className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0 grid grid-cols-1 min-[380px]:grid-cols-[118px_minmax(0,1fr)] gap-x-3 gap-y-0.5 items-baseline">
                    <dt className="text-[12.5px] font-medium text-slate-500">
                      Validity
                    </dt>
                    <dd className="font-bold text-slate-900 tabular-nums break-words">
                      {membershipPeriodText}
                    </dd>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3">
                <span
                  className="w-8 h-8 rounded-[9px] border flex items-center justify-center shrink-0 print:bg-slate-100 print:text-slate-700 print:border-slate-200"
                  style={{
                    backgroundColor: accentIconBg,
                    borderColor: accentSoftBorder,
                    color: accentInkColor,
                  }}
                  aria-hidden="true"
                >
                  <CreditCard className="w-4 h-4" />
                </span>
                <div className="flex-1 min-w-0 grid grid-cols-1 min-[380px]:grid-cols-[118px_minmax(0,1fr)] gap-x-3 gap-y-0.5 items-baseline">
                  <dt className="text-[12.5px] font-medium text-slate-500">
                    Payment Mode
                  </dt>
                  <dd className="font-bold text-slate-900">{methodLabel}</dd>
                </div>
              </div>

              {receipt.utr && (
                <div className="flex items-center gap-3">
                  <span
                    className="w-8 h-8 rounded-[9px] border flex items-center justify-center shrink-0 print:bg-slate-100 print:text-slate-700 print:border-slate-200"
                    style={{
                      backgroundColor: accentIconBg,
                      borderColor: accentSoftBorder,
                      color: accentInkColor,
                    }}
                    aria-hidden="true"
                  >
                    <Hash className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0 grid grid-cols-1 min-[380px]:grid-cols-[118px_minmax(0,1fr)] gap-x-3 gap-y-0.5 items-center">
                    <dt className="text-[12.5px] font-medium text-slate-500">
                      Reference (UTR)
                    </dt>
                    <dd className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono font-bold text-slate-900 break-all">
                        {receipt.utr}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyUtr}
                        aria-label="Copy transaction reference"
                        className="print:hidden w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                      >
                        {copiedUtr ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </dd>
                  </div>
                </div>
              )}
            </dl>

            {/* E. Financial Breakdown (Real values only — distinguishes payment received vs. current balance) */}
            <div className="pt-3.5 border-t border-slate-200 space-y-2 text-[13px]">
              <div className="flex items-center justify-between gap-3">
                <span className="font-bold text-slate-900">
                  {statusMeta.breakdownAmountLabel}
                </span>
                <span className="font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatINR(receipt.amount)}
                </span>
              </div>

              {hasOutstandingDues && (
                <>
                  <div
                    className={`rounded-[10px] border px-3 py-2 flex items-center justify-between gap-3 font-bold ${
                      duesAmount > 0
                        ? "bg-amber-50 border-amber-200 text-amber-900"
                        : "bg-emerald-50 border-emerald-200 text-emerald-800"
                    }`}
                  >
                    <span className="text-[12.5px]">
                      {duesAmount > 0
                        ? "Current Balance Due"
                        : "Current Balance (Settled)"}
                    </span>
                    <span className="tabular-nums whitespace-nowrap">
                      {formatINR(duesAmount)}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-slate-500 leading-snug">
                    Current balance reflects this membership&apos;s live status and is not a historical balance snapshot.
                  </p>
                </>
              )}
            </div>

            {/* Sanitized Remarks (when present) */}
            {sanitizedRemarks && (
              <div className="rounded-[10px] border border-slate-200 bg-slate-50 px-3 py-2.5 flex items-start gap-2 text-[12px]">
                <FileText
                  className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <span className="font-semibold text-slate-700">Remarks: </span>
                  <span className="text-slate-600 break-words">
                    {sanitizedRemarks}
                  </span>
                </div>
              </div>
            )}

            {/* Verification / Recording Attribution (only when real staff metadata exists) */}
            {hasVerifierMetadata ? (
              <div className="rounded-[10px] bg-emerald-50/70 border border-emerald-200/80 px-3 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px]">
                <span className="inline-flex items-center gap-1.5 min-w-0 text-emerald-900">
                  <CheckCircle2
                    className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Verified by <strong>{receipt.verifiedByName}</strong>
                    {receipt.verifiedByRole
                      ? ` (${formatRoleLabel(receipt.verifiedByRole)})`
                      : ""}
                  </span>
                </span>
                {verifiedAtText && (
                  <span className="text-[11.5px] text-emerald-800/80 tabular-nums">
                    {verifiedAtText}
                  </span>
                )}
              </div>
            ) : hasRecorderMetadata ? (
              <div className="rounded-[10px] bg-slate-50 border border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] text-slate-700">
                <span className="min-w-0">
                  Recorded by <strong className="text-slate-900">{receipt.recordedByName}</strong>
                  {receipt.recordedByRole
                    ? ` (${formatRoleLabel(receipt.recordedByRole)})`
                    : ""}
                </span>
                {recordedAtText && (
                  <span className="text-[11.5px] text-slate-500 tabular-nums">
                    {recordedAtText}
                  </span>
                )}
              </div>
            ) : null}

            {/* F. Thank You & Small "Powered by GymApra" Footer */}
            <footer className="pt-3.5 border-t border-slate-200 text-center space-y-2.5">
              <div>
                <p className="text-[13.5px] font-bold text-slate-900">
                  {statusMeta.thankYou}
                </p>
                <p className="text-[12px] text-slate-500 mt-0.5">
                  {statusMeta.footerNotice}
                </p>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-500 shrink-0">
                  <span>Powered by</span>
                  <GymApraLogo variant="symbol" size="xs" />
                  <span className="font-bold text-slate-900">
                    GymApra
                  </span>
                </span>
                <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
              </div>
            </footer>
          </article>
        </div>

        {/* G. Action Controls Outside Printable Area (2 buttons only: Download PDF & Share) */}
        <div className="shrink-0 border-t border-border bg-card px-3.5 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3.5 grid grid-cols-2 gap-2.5 print:hidden">
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={handleDownloadPdf}
            className="h-11 px-3 sm:px-4 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-foreground text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{downloadingPdf ? "Generating..." : "Download PDF"}</span>
          </button>

          {waShareUrl ? (
            <a
              href={waShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-11 px-3 sm:px-4 rounded-[10px] border border-success-border bg-success-bg hover:opacity-90 text-success-foreground text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-opacity cursor-pointer whitespace-nowrap"
            >
              <WhatsAppIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Share</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={handleShareFallback}
              className="h-11 px-3 sm:px-4 rounded-[10px] border border-success-border bg-success-bg hover:opacity-90 text-success-foreground text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-opacity cursor-pointer whitespace-nowrap"
            >
              <WhatsAppIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Share</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
