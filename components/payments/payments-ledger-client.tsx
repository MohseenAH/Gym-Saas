"use client";

import { useState, useMemo, startTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Banknote,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  FileText,
  Landmark,
  MoreVertical,
  Plus,
  QrCode,
  Receipt,
  Search,
  ShieldCheck,
  User,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import { ReceiptModal, ReceiptData } from "@/components/payments/receipt-modal";
import {
  RecordPaymentModal,
  RecordPaymentMemberOption,
} from "@/components/payments/record-payment-modal";
import { VerifyPaymentDrawer } from "@/components/payments/verify-payment-drawer";
import {
  verifyPaymentAction,
  rejectPaymentAction,
} from "@/lib/actions/payments";
import { shiftISTDateString } from "@/lib/attendance-utils";
import { formatDisplayDate } from "@/lib/member-form-utils";

export interface PaymentLedgerItem {
  id: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  memberEmail?: string | null;
  memberAvatarUrl?: string | null;
  branchName: string;
  planName?: string | null;
  membershipId?: string | null;
  membershipStartDate?: string | null;
  membershipEndDate?: string | null;
  outstandingDues?: number;
  amount: number;
  paymentMethod: string;
  paymentStatus: string;
  paymentDate: string;
  createdAt?: string;
  notes?: string | null;
  utr?: string | null;
  proofUrl?: string | null;
  verifiedByName?: string;
  verifiedByRole?: string;
  verifiedAt?: string;
  recordedByName?: string | null;
  recordedByRole?: string | null;
  recordedAt?: string | null;
}

interface PaymentsLedgerClientProps {
  gymId: string;
  gymName: string;
  gymPhone?: string | null;
  gymEmail?: string | null;
  gymAddress?: string | null;
  gymLogoUrl?: string | null;
  todayStr: string;
  payments: PaymentLedgerItem[] | null;
  members: RecordPaymentMemberOption[];
  branches: { id: string; name: string }[];
}

export type TabType = "all" | "confirmed" | "pending" | "rejected";
export type MethodFilterType =
  | "all"
  | "cash"
  | "digital"
  | "upi"
  | "bank_transfer"
  | "card"
  | "cheque";
export type DateFilterType =
  | "today"
  | "7d"
  | "this_month"
  | "last_month"
  | "this_year"
  | "custom"
  | "all";

const METHOD_DONUT_BUCKETS: {
  id: MethodFilterType;
  label: string;
  color: string;
  match: (m: string) => boolean;
}[] = [
  { id: "upi", label: "UPI", color: "var(--chart-1)", match: (m) => m === "upi" },
  {
    id: "cash",
    label: "Cash",
    color: "var(--chart-2)",
    match: (m) => m === "cash",
  },
  {
    id: "card",
    label: "Card",
    color: "var(--chart-4)",
    match: (m) => m === "card",
  },
  {
    id: "bank_transfer",
    label: "Bank transfer",
    color: "var(--chart-5)",
    match: (m) => m === "bank_transfer",
  },
];

function formatMethodLabel(method: string): string {
  switch (method) {
    case "upi":
      return "UPI";
    case "cash":
      return "Cash";
    case "bank_transfer":
      return "Bank transfer";
    case "card":
      return "Card";
    case "cheque":
      return "Cheque";
    default:
      return "Other";
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getDateBounds(
  period: DateFilterType,
  todayStr: string,
  customFrom: string,
  customTo: string
): { start: string | null; end: string | null; label: string } {
  const [yStr, mStr] = todayStr.split("-");
  const year = Number.parseInt(yStr, 10) || 2026;
  const month = Number.parseInt(mStr, 10) || 1;

  if (period === "today") {
    return { start: todayStr, end: todayStr, label: "Today" };
  }
  if (period === "7d") {
    return {
      start: shiftISTDateString(todayStr, -6),
      end: todayStr,
      label: "Last 7 days",
    };
  }
  if (period === "this_month") {
    const start = `${yStr}-${mStr}-01`;
    return { start, end: todayStr, label: "This month" };
  }
  if (period === "last_month") {
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const pmStr = String(prevMonth).padStart(2, "0");
    const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    return {
      start: `${prevYear}-${pmStr}-01`,
      end: `${prevYear}-${pmStr}-${String(lastDay).padStart(2, "0")}`,
      label: "Last month",
    };
  }
  if (period === "this_year") {
    return { start: `${yStr}-01-01`, end: todayStr, label: "This year" };
  }
  if (period === "custom") {
    return {
      start: customFrom || null,
      end: customTo || todayStr,
      label: "Custom range",
    };
  }
  return { start: null, end: null, label: "All time" };
}

export function PaymentsLedgerClient({
  gymId,
  gymName,
  gymPhone,
  gymEmail,
  gymAddress,
  gymLogoUrl,
  todayStr,
  payments: initialPayments,
  members,
  branches,
}: PaymentsLedgerClientProps) {
  const router = useRouter();
  const isMultiBranch = branches.length > 1;

  const [statusOverrides, setStatusOverrides] = useState<
    Record<string, { paymentStatus: string; notes?: string | null }>
  >({});

  const paymentsList = useMemo(() => {
    return (initialPayments ?? []).map((p) => {
      const ov = statusOverrides[p.id];
      return ov ? { ...p, ...ov } : p;
    });
  }, [initialPayments, statusOverrides]);

  const [activeTab, setActiveTab] = useState<TabType>("all");
  const [search, setSearch] = useState("");
  const [methodFilter, setMethodFilter] = useState<MethodFilterType>("all");
  const [dateFilter, setDateFilter] = useState<DateFilterType>("this_month");
  const [customFrom, setCustomFrom] = useState(() => `${todayStr.slice(0, 8)}01`);
  const [customTo, setCustomTo] = useState(todayStr);
  const [appliedFrom, setAppliedFrom] = useState(() => `${todayStr.slice(0, 8)}01`);
  const [appliedTo, setAppliedTo] = useState(todayStr);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [selectedBarIndex, setSelectedBarIndex] = useState<number | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [drawerPayment, setDrawerPayment] = useState<PaymentLedgerItem | null>(
    null
  );
  const [isVerifying, setIsVerifying] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<ReceiptData | null>(
    null
  );
  const [actionMessage, setActionMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const confirmedUtrSet = useMemo(() => {
    const set = new Set<string>();
    paymentsList.forEach((p) => {
      if ((p.paymentStatus === "paid" || p.paymentStatus === "partial") && p.utr) {
        set.add(p.utr.toLowerCase().trim());
      }
    });
    return set;
  }, [paymentsList]);

  const dateBounds = useMemo(
    () => getDateBounds(dateFilter, todayStr, appliedFrom, appliedTo),
    [dateFilter, todayStr, appliedFrom, appliedTo]
  );

  const dateFilteredPayments = useMemo(() => {
    return paymentsList.filter((p) => {
      if (dateBounds.start && p.paymentDate < dateBounds.start) return false;
      if (dateBounds.end && p.paymentDate > dateBounds.end) return false;
      return true;
    });
  }, [paymentsList, dateBounds]);

  // Confirmed payments only for financial totals and charts
  const confirmedInPeriod = useMemo(
    () =>
      dateFilteredPayments.filter(
        (p) => p.paymentStatus === "paid" || p.paymentStatus === "partial"
      ),
    [dateFilteredPayments]
  );

  const kpiData = useMemo(() => {
    const pending = dateFilteredPayments.filter(
      (p) => p.paymentStatus === "pending"
    );

    let confirmedRevenue = 0;
    let cashTotal = 0;
    let digitalTotal = 0;

    confirmedInPeriod.forEach((p) => {
      confirmedRevenue += p.amount;
      if (p.paymentMethod === "cash") {
        cashTotal += p.amount;
      } else {
        digitalTotal += p.amount;
      }
    });

    const pendingAmount = pending.reduce((sum, p) => sum + p.amount, 0);

    return {
      confirmedRevenue: Math.round(confirmedRevenue * 100) / 100,
      confirmedCount: confirmedInPeriod.length,
      cashTotal: Math.round(cashTotal * 100) / 100,
      cashCount: confirmedInPeriod.filter((p) => p.paymentMethod === "cash").length,
      digitalTotal: Math.round(digitalTotal * 100) / 100,
      digitalCount: confirmedInPeriod.filter((p) => p.paymentMethod !== "cash")
        .length,
      pendingAmount: Math.round(pendingAmount * 100) / 100,
      pendingCount: pending.length,
    };
  }, [dateFilteredPayments, confirmedInPeriod]);

  const tabCounts = useMemo(() => {
    return {
      all: dateFilteredPayments.length,
      confirmed: confirmedInPeriod.length,
      pending: dateFilteredPayments.filter((p) => p.paymentStatus === "pending")
        .length,
      rejected: dateFilteredPayments.filter(
        (p) => p.paymentStatus === "rejected"
      ).length,
    };
  }, [dateFilteredPayments, confirmedInPeriod]);

  const tabFilteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dateFilteredPayments.filter((p) => {
      if (activeTab === "confirmed") {
        if (p.paymentStatus !== "paid" && p.paymentStatus !== "partial")
          return false;
      } else if (activeTab === "pending") {
        if (p.paymentStatus !== "pending") return false;
      } else if (activeTab === "rejected") {
        if (p.paymentStatus !== "rejected") return false;
      }

      if (methodFilter === "cash" && p.paymentMethod !== "cash") return false;
      if (methodFilter === "digital" && p.paymentMethod === "cash") return false;
      if (
        methodFilter !== "all" &&
        methodFilter !== "cash" &&
        methodFilter !== "digital" &&
        p.paymentMethod !== methodFilter
      ) {
        return false;
      }

      if (!q) return true;
      return (
        p.memberName.toLowerCase().includes(q) ||
        p.memberPhone.includes(q) ||
        (p.utr ? p.utr.toLowerCase().includes(q) : false) ||
        (p.notes ? p.notes.toLowerCase().includes(q) : false)
      );
    });
  }, [dateFilteredPayments, activeTab, methodFilter, search]);

  const totalPages = Math.max(
    1,
    Math.ceil(tabFilteredPayments.length / rowsPerPage)
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedPayments = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return tabFilteredPayments.slice(start, start + rowsPerPage);
  }, [tabFilteredPayments, safePage, rowsPerPage]);

  // Collection Trend Bar Chart Buckets (up to 7 buckets in selected period)
  const trendBuckets = useMemo(() => {
    const startStr =
      dateBounds.start ||
      (confirmedInPeriod.length > 0
        ? confirmedInPeriod.reduce(
            (min, p) => (p.paymentDate < min ? p.paymentDate : min),
            confirmedInPeriod[0].paymentDate
          )
        : shiftISTDateString(todayStr, -29));
    const endStr = dateBounds.end || todayStr;
    const startMs = Date.parse(`${startStr}T00:00:00Z`);
    const endMs = Date.parse(`${endStr}T00:00:00Z`);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
      return [];
    }
    const dayCount = Math.round((endMs - startMs) / 86400000) + 1;
    const bucketCount = dayCount <= 7 ? dayCount : Math.min(6, Math.ceil(dayCount / 7));
    const bucketSize = Math.max(1, Math.ceil(dayCount / bucketCount));

    const buckets: { start: string; end: string; value: number; shortLabel: string }[] = [];
    for (let i = 0; i < bucketCount; i++) {
      const bStart = shiftISTDateString(startStr, i * bucketSize);
      if (bStart > endStr) break;
      const candidateEnd = shiftISTDateString(bStart, bucketSize - 1);
      const bEnd = candidateEnd > endStr ? endStr : candidateEnd;
      const value = confirmedInPeriod
        .filter((p) => p.paymentDate >= bStart && p.paymentDate <= bEnd)
        .reduce((s, p) => s + p.amount, 0);
      const shortLabel = formatDisplayDate(bStart).slice(0, 6);
      buckets.push({
        start: bStart,
        end: bEnd,
        value: Math.round(value * 100) / 100,
        shortLabel,
      });
    }
    return buckets;
  }, [dateBounds, confirmedInPeriod, todayStr]);

  const maxBucketValue = useMemo(
    () => Math.max(1, ...trendBuckets.map((b) => b.value)),
    [trendBuckets]
  );

  // Method breakdown donut segments (confirmed payments)
  const methodSegments = useMemo(() => {
    const total = kpiData.confirmedRevenue;
    const radius = 52;
    const circumference = 2 * Math.PI * radius;

    return METHOD_DONUT_BUCKETS.reduce<
      {
        items: (typeof METHOD_DONUT_BUCKETS[number] & {
          amount: number;
          dasharray: string;
          dashoffset: number;
        })[];
        offset: number;
      }
    >(
      (acc, b) => {
        const amount = confirmedInPeriod
          .filter((p) => b.match(p.paymentMethod))
          .reduce((s, p) => s + p.amount, 0);
        const rounded = Math.round(amount * 100) / 100;
        const frac = total > 0 ? rounded / total : 0;
        const len = frac * circumference;
        acc.items.push({
          ...b,
          amount: rounded,
          dasharray: `${len} ${circumference - len}`,
          dashoffset: -acc.offset,
        });
        acc.offset += len;
        return acc;
      },
      { items: [], offset: 0 }
    ).items;
  }, [confirmedInPeriod, kpiData.confirmedRevenue]);

  function handleApplyCustomRange() {
    if (!customFrom || !customTo) {
      setRangeError("Select both start and end dates.");
      return;
    }
    if (customFrom > customTo) {
      setRangeError("Start date cannot be after end date.");
      return;
    }
    setRangeError(null);
    setAppliedFrom(customFrom);
    setAppliedTo(customTo);
    setSelectedBarIndex(null);
    setCurrentPage(1);
  }

  async function handleApproveFromDrawer() {
    if (!drawerPayment) return;
    setIsVerifying(true);
    setActionMessage(null);

    try {
      const res = await verifyPaymentAction({
        gymId,
        paymentId: drawerPayment.id,
        action: "approve",
      });

      if (!res.success) {
        setActionMessage({
          type: "error",
          text: res.error || "Failed to verify payment.",
        });
        setIsVerifying(false);
        return;
      }

      setStatusOverrides((prev) => ({
        ...prev,
        [drawerPayment.id]: { paymentStatus: "paid" },
      }));

      setActionMessage({
        type: "success",
        text: `Payment of ₹${drawerPayment.amount.toLocaleString(
          "en-IN"
        )} for ${drawerPayment.memberName} approved.`,
      });

      const receiptData: ReceiptData = {
        id: drawerPayment.id,
        gymName,
        branchName: drawerPayment.branchName,
        gymPhone: gymPhone || undefined,
        gymEmail: gymEmail || undefined,
        gymAddress: gymAddress || undefined,
        gymLogoUrl: gymLogoUrl || undefined,
        memberId: drawerPayment.memberId,
        memberName: drawerPayment.memberName,
        memberPhone: drawerPayment.memberPhone,
        memberEmail: drawerPayment.memberEmail || undefined,
        memberAvatarUrl: drawerPayment.memberAvatarUrl || undefined,
        planName: drawerPayment.planName || "Membership Fee",
        membershipStartDate: drawerPayment.membershipStartDate || undefined,
        membershipEndDate: drawerPayment.membershipEndDate || undefined,
        amount: drawerPayment.amount,
        paymentMethod: drawerPayment.paymentMethod,
        paymentStatus: "paid",
        paymentDate: drawerPayment.paymentDate,
        createdAt: drawerPayment.createdAt,
        utr: drawerPayment.utr || undefined,
        notes: drawerPayment.notes || undefined,
        outstandingDues: drawerPayment.outstandingDues,
        verifiedByName: drawerPayment.verifiedByName,
        verifiedByRole: drawerPayment.verifiedByRole,
        verifiedAt: drawerPayment.verifiedAt,
        recordedByName: drawerPayment.recordedByName || undefined,
        recordedByRole: drawerPayment.recordedByRole || undefined,
        recordedAt: drawerPayment.recordedAt || undefined,
      };

      setDrawerPayment(null);
      setSelectedReceipt(receiptData);
      startTransition(() => router.refresh());
    } catch (err: unknown) {
      setActionMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Error verifying payment.",
      });
    } finally {
      setIsVerifying(false);
    }
  }

  async function handleRejectFromDrawer(reason?: string) {
    if (!drawerPayment) return;
    setIsVerifying(true);
    setActionMessage(null);

    try {
      const res = await rejectPaymentAction({
        gymId,
        paymentId: drawerPayment.id,
        reason: reason?.trim() || undefined,
      });

      if (!res.success) {
        setActionMessage({
          type: "error",
          text: res.error || "Failed to reject payment claim.",
        });
        setIsVerifying(false);
        return;
      }

      setStatusOverrides((prev) => ({
        ...prev,
        [drawerPayment.id]: {
          paymentStatus: "rejected",
          notes: `${drawerPayment.notes || ""} [REJECTED: ${
            reason?.trim() || "Declined by front desk"
          }]`.trim(),
        },
      }));

      setActionMessage({
        type: "success",
        text: "Payment submission declined.",
      });
      setDrawerPayment(null);
      startTransition(() => router.refresh());
    } catch (err: unknown) {
      setActionMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Error rejecting payment.",
      });
    } finally {
      setIsVerifying(false);
    }
  }

  function handleOpenReviewQueue() {
    setActiveTab("pending");
    setCurrentPage(1);
    const firstPending = dateFilteredPayments.find(
      (p) => p.paymentStatus === "pending"
    );
    if (firstPending) {
      setDrawerPayment(firstPending);
    }
  }

  function handleOpenReceipt(p: PaymentLedgerItem) {
    setSelectedReceipt({
      id: p.id,
      gymName,
      branchName: p.branchName,
      gymPhone: gymPhone || undefined,
      gymEmail: gymEmail || undefined,
      gymAddress: gymAddress || undefined,
      gymLogoUrl: gymLogoUrl || undefined,
      memberId: p.memberId,
      memberName: p.memberName,
      memberPhone: p.memberPhone,
      memberEmail: p.memberEmail || undefined,
      memberAvatarUrl: p.memberAvatarUrl || undefined,
      planName: p.planName || "Membership Fee",
      membershipStartDate: p.membershipStartDate || undefined,
      membershipEndDate: p.membershipEndDate || undefined,
      amount: p.amount,
      paymentMethod: p.paymentMethod,
      paymentStatus: p.paymentStatus,
      paymentDate: p.paymentDate,
      createdAt: p.createdAt,
      utr: p.utr || undefined,
      notes: p.notes || undefined,
      outstandingDues: p.outstandingDues,
      verifiedByName: p.verifiedByName,
      verifiedByRole: p.verifiedByRole,
      verifiedAt: p.verifiedAt,
      recordedByName: p.recordedByName || undefined,
      recordedByRole: p.recordedByRole || undefined,
      recordedAt: p.recordedAt || undefined,
    });
  }

  function handleCopyUtr(utrText: string) {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(utrText);
      setActionMessage({
        type: "success",
        text: `UTR ${utrText} copied to clipboard.`,
      });
    }
  }

  const isDuplicateUtrInDrawer = useMemo(() => {
    if (!drawerPayment || !drawerPayment.utr) return false;
    return confirmedUtrSet.has(drawerPayment.utr.toLowerCase().trim());
  }, [drawerPayment, confirmedUtrSet]);

  const startIndex =
    tabFilteredPayments.length === 0 ? 0 : (safePage - 1) * rowsPerPage + 1;
  const endIndex = Math.min(
    safePage * rowsPerPage,
    tabFilteredPayments.length
  );

  function renderStatusBadge(status: string) {
    if (status === "pending") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold bg-warning-bg text-warning-foreground border border-warning-border">
          <Clock className="w-3 h-3" />
          Pending
        </span>
      );
    }
    if (status === "rejected") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold bg-destructive-bg text-destructive-foreground border border-destructive-border">
          <XCircle className="w-3 h-3" />
          Rejected
        </span>
      );
    }
    if (status === "refunded") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold bg-muted text-muted-foreground border border-border">
          Refunded
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-semibold bg-success-bg text-success-foreground border border-success-border">
        <Check className="w-3 h-3" />
        {status === "partial" ? "Partial" : "Confirmed"}
      </span>
    );
  }

  function renderMethodIcon(method: string) {
    if (method === "upi") return <QrCode className="w-3.5 h-3.5 text-primary" />;
    if (method === "bank_transfer")
      return <Landmark className="w-3.5 h-3.5 text-info-foreground" />;
    if (method === "card")
      return <CreditCard className="w-3.5 h-3.5 text-[var(--chart-4)]" />;
    return <Banknote className="w-3.5 h-3.5 text-success-foreground" />;
  }

  const activeBar =
    selectedBarIndex !== null ? trendBuckets[selectedBarIndex] : null;

  return (
    <div className="space-y-4 text-foreground">
      {/* Option B Header: Title + Period Selector + Record Payment (+ Verification Queue if pending) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Wallet className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
            Payments
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {initialPayments !== null && <select
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value as DateFilterType);
              setSelectedBarIndex(null);
              setRangeError(null);
              setCurrentPage(1);
            }}
            aria-label="Payment period"
            className="min-h-[38px] px-2.5 rounded-lg border border-input bg-input-bg text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            <option value="today">Today</option>
            <option value="7d">Last 7 days</option>
            <option value="this_month">This month</option>
            <option value="last_month">Last month</option>
            <option value="this_year">This year</option>
            <option value="custom">Custom range</option>
            <option value="all">All time</option>
          </select>}

          {tabCounts.pending > 0 && (
            <button
              type="button"
              onClick={handleOpenReviewQueue}
              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-warning-border bg-warning-bg text-warning-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Verify ({tabCounts.pending})</span>
            </button>
          )}

          <RecordPaymentModal
            gymId={gymId}
            branches={branches}
            members={members}
            renderTrigger={(openModal) => (
              <button
                type="button"
                onClick={openModal}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Record payment</span>
              </button>
            )}
          />
        </div>
      </div>

      {initialPayments !== null && <>
      {/* Custom Date Range Panel */}
      {dateFilter === "custom" && (
        <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 shadow-[var(--shadow-card)] space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5 items-end">
            <label className="text-xs font-semibold text-foreground grid gap-1">
              <span>From</span>
              <input
                type="date"
                value={customFrom}
                max={todayStr}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="min-h-[38px] px-2.5 rounded-lg border border-input bg-input-bg text-xs text-foreground"
              />
            </label>
            <label className="text-xs font-semibold text-foreground grid gap-1">
              <span>To</span>
              <input
                type="date"
                value={customTo}
                max={todayStr}
                onChange={(e) => setCustomTo(e.target.value)}
                className="min-h-[38px] px-2.5 rounded-lg border border-input bg-input-bg text-xs text-foreground"
              />
            </label>
            <button
              type="button"
              onClick={handleApplyCustomRange}
              className="min-h-[38px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
            >
              Apply
            </button>
          </div>
          {rangeError && (
            <p role="alert" className="text-xs text-destructive-foreground font-semibold">
              {rangeError}
            </p>
          )}
        </section>
      )}

      {/* Global Action Banner */}
      {actionMessage && (
        <div
          role="status"
          className={`px-3.5 py-2.5 text-xs font-semibold rounded-[var(--radius)] flex items-center justify-between gap-2 border ${
            actionMessage.type === "success"
              ? "bg-success-bg text-success-foreground border-success-border"
              : "bg-destructive-bg text-destructive-foreground border-destructive-border"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {actionMessage.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{actionMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            aria-label="Dismiss notification"
            className="p-1 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Solid KPI Grid */}
      <KpiGrid ariaLabel="Payments summary metrics">
        <KpiCard
          solid
          density="responsive"
          label="Total collected"
          value={`₹${kpiData.confirmedRevenue.toLocaleString("en-IN")}`}
          variant="green"
          icon={<Wallet />}
          subtext={`${kpiData.confirmedCount} confirmed · ${dateBounds.label}`}
          active={activeTab === "confirmed" && methodFilter === "all"}
          onClick={() => {
            setActiveTab("confirmed");
            setMethodFilter("all");
            setCurrentPage(1);
          }}
        />
        <KpiCard
          solid
          density="responsive"
          label="Cash collected"
          value={`₹${kpiData.cashTotal.toLocaleString("en-IN")}`}
          variant="slate"
          icon={<Banknote />}
          subtext={`${kpiData.cashCount} records`}
          active={methodFilter === "cash"}
          onClick={() => {
            setActiveTab("confirmed");
            setMethodFilter((prev) => (prev === "cash" ? "all" : "cash"));
            setCurrentPage(1);
          }}
        />
        <KpiCard
          solid
          density="responsive"
          label="Digital collected"
          value={`₹${kpiData.digitalTotal.toLocaleString("en-IN")}`}
          variant="blue"
          icon={<QrCode />}
          subtext={`${kpiData.digitalCount} transfers`}
          active={methodFilter === "digital"}
          onClick={() => {
            setActiveTab("confirmed");
            setMethodFilter((prev) => (prev === "digital" ? "all" : "digital"));
            setCurrentPage(1);
          }}
        />
        {kpiData.pendingCount > 0 && (
          <KpiCard
            solid
            density="responsive"
            label="Pending verification"
            value={`₹${kpiData.pendingAmount.toLocaleString("en-IN")}`}
            variant="amber"
            icon={<Clock />}
            subtext={`${kpiData.pendingCount} awaiting review`}
            active={activeTab === "pending"}
            onClick={() => {
              setActiveTab((prev) => (prev === "pending" ? "all" : "pending"));
              setCurrentPage(1);
            }}
          />
        )}
      </KpiGrid>

      {/* Option B Charts Split: Collection Trend + Collection Methods Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3">
        {/* Collection Trend */}
        <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
              Collection trend
            </h2>
            <span className="text-xs text-muted-foreground">
              {dateBounds.label}
            </span>
          </div>

          {trendBuckets.length === 0 || kpiData.confirmedRevenue === 0 ? (
            <div className="h-[132px] flex items-center justify-center text-xs text-muted-foreground border border-dashed border-border rounded-lg">
              No confirmed collections in this period.
            </div>
          ) : (
            <div className="space-y-2">
              <div
                className="h-[132px] pt-2 border-b border-border grid gap-2 items-end"
                style={{
                  gridTemplateColumns: `repeat(${trendBuckets.length}, minmax(0, 1fr))`,
                }}
              >
                {trendBuckets.map((bucket, idx) => {
                  const pct =
                    bucket.value > 0
                      ? Math.max(8, Math.round((bucket.value / maxBucketValue) * 85))
                      : 2;
                  const isSelected = selectedBarIndex === idx;
                  return (
                    <button
                      key={bucket.start}
                      type="button"
                      onClick={() =>
                        setSelectedBarIndex((prev) =>
                          prev === idx ? null : idx
                        )
                      }
                      aria-label={`${formatDisplayDate(
                        bucket.start
                      )} – ${formatDisplayDate(
                        bucket.end
                      )}: ₹${bucket.value.toLocaleString("en-IN")}`}
                      className="h-full flex flex-col items-center justify-end gap-1 min-w-0 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                    >
                      <span
                        className={`w-full max-w-[34px] rounded-t-[5px] transition-opacity ${
                          isSelected ? "opacity-100 ring-2 ring-ring" : "opacity-90 group-hover:opacity-100"
                        }`}
                        style={{
                          height: `${pct}%`,
                          backgroundColor:
                            bucket.value > 0
                              ? "var(--chart-1)"
                              : "var(--muted)",
                        }}
                      />
                      <span className="text-[10px] text-muted-foreground truncate max-w-full">
                        {bucket.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {activeBar
                  ? `${formatDisplayDate(activeBar.start)}${
                      activeBar.end !== activeBar.start
                        ? ` – ${formatDisplayDate(activeBar.end)}`
                        : ""
                    }: ₹${activeBar.value.toLocaleString("en-IN")}`
                  : "Select a bar to inspect its collection total."}
              </p>
            </div>
          )}
        </section>

        {/* Collection Methods Donut */}
        <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col justify-between gap-3">
          <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
            Collection methods
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-[128px_minmax(0,1fr)] gap-3.5 items-center">
            <div
              className="relative w-[124px] h-[124px] mx-auto"
              role="img"
              aria-label={`Confirmed collections: ₹${kpiData.confirmedRevenue.toLocaleString(
                "en-IN"
              )}`}
            >
              <svg viewBox="0 0 128 128" className="w-full h-full -rotate-90">
                <circle
                  cx="64"
                  cy="64"
                  r="52"
                  fill="none"
                  stroke="var(--muted)"
                  strokeWidth="18"
                />
                {kpiData.confirmedRevenue > 0 &&
                  methodSegments.map((seg) => (
                    <circle
                      key={seg.id}
                      cx="64"
                      cy="64"
                      r="52"
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="18"
                      strokeDasharray={seg.dasharray}
                      strokeDashoffset={seg.dashoffset}
                    />
                  ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2 pointer-events-none">
                <span className="text-sm font-bold text-foreground tabular-nums truncate max-w-full">
                  ₹{kpiData.confirmedRevenue.toLocaleString("en-IN")}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  Collected
                </span>
              </div>
            </div>

            <div className="space-y-1.5 min-w-0">
              {methodSegments.map((seg) => {
                const isSelected = methodFilter === seg.id;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setActiveTab("confirmed");
                      setMethodFilter((prev) =>
                        prev === seg.id ? "all" : seg.id
                      );
                      setCurrentPage(1);
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? "border-primary bg-selected text-foreground"
                        : "border-border bg-card hover:bg-hover text-foreground"
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                      aria-hidden="true"
                    />
                    <span className="flex-1 text-left truncate">
                      {seg.label}
                    </span>
                    <strong className="tabular-nums shrink-0">
                      ₹{seg.amount.toLocaleString("en-IN")}
                    </strong>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Tap a method to filter payment history.
          </p>
        </section>
      </div>

      {/* Payment History Ledger */}
      <section className="rounded-[var(--radius)] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b border-border space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                Payment history
              </h2>
              <p className="text-xs text-muted-foreground">
                {tabFilteredPayments.length}{" "}
                {tabFilteredPayments.length === 1 ? "payment" : "payments"} ·{" "}
                {dateBounds.start && dateBounds.end
                  ? `${formatDisplayDate(dateBounds.start)} – ${formatDisplayDate(
                      dateBounds.end
                    )}`
                  : "All dates"}
              </p>
            </div>

            {(methodFilter !== "all" || activeTab !== "all" || search) && (
              <button
                type="button"
                onClick={() => {
                  setMethodFilter("all");
                  setActiveTab("all");
                  setSearch("");
                  setCurrentPage(1);
                }}
                className="text-xs font-semibold text-accent-foreground hover:underline cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>

          {/* Search + Status + Method Toolbar */}
          <div className="flex flex-col md:flex-row md:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search by member, phone, or UTR..."
                aria-label="Search payments"
                className="w-full min-h-[38px] pl-9 pr-8 rounded-lg bg-input-bg border border-input text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setCurrentPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={activeTab}
                onChange={(e) => {
                  setActiveTab(e.target.value as TabType);
                  setCurrentPage(1);
                }}
                aria-label="Payment status filter"
                className="min-h-[38px] px-2.5 rounded-lg border border-input bg-input-bg text-xs font-semibold text-foreground"
              >
                <option value="all">All statuses ({tabCounts.all})</option>
                <option value="confirmed">
                  Confirmed ({tabCounts.confirmed})
                </option>
                <option value="pending">Pending ({tabCounts.pending})</option>
                <option value="rejected">Rejected ({tabCounts.rejected})</option>
              </select>

              <select
                value={methodFilter}
                onChange={(e) => {
                  setMethodFilter(e.target.value as MethodFilterType);
                  setCurrentPage(1);
                }}
                aria-label="Payment method filter"
                className="min-h-[38px] px-2.5 rounded-lg border border-input bg-input-bg text-xs font-semibold text-foreground"
              >
                <option value="all">All methods</option>
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="cheque">Cheque</option>
              </select>
            </div>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted text-muted-foreground font-semibold border-b border-border text-[11px]">
              <tr>
                <th className="py-2.5 pl-4 pr-3">Member</th>
                <th className="py-2.5 px-3">Amount</th>
                <th className="py-2.5 px-3">Method</th>
                <th className="py-2.5 px-3">Payment date</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Recorded by</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-divider">
              {paginatedPayments.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 text-center text-muted-foreground"
                  >
                    No payments found for this period.
                  </td>
                </tr>
              ) : (
                paginatedPayments.map((p) => {
                  const isPending = p.paymentStatus === "pending";
                  const isRejected = p.paymentStatus === "rejected";
                  const cleanPhone = p.memberPhone.replace(/\D/g, "");
                  const waPhone =
                    cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
                  const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
                    `Payment Receipt — ₹${p.amount.toLocaleString(
                      "en-IN"
                    )} (${p.paymentStatus.toUpperCase()}) at ${gymName}.`
                  )}`;

                  return (
                    <tr key={p.id} className="hover:bg-hover transition-colors">
                      <td className="py-3 pl-4 pr-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {p.memberAvatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={p.memberAvatarUrl}
                              alt={p.memberName}
                              className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                            />
                          ) : (
                            <span className="w-8 h-8 rounded-full bg-accent text-accent-foreground border border-border flex items-center justify-center font-bold text-[11px] shrink-0">
                              {getInitials(p.memberName)}
                            </span>
                          )}
                          <div className="min-w-0">
                            <Link
                              href={`/app/${gymId}/members/${p.memberId}`}
                              className="font-semibold text-foreground hover:underline truncate block"
                            >
                              {p.memberName}
                            </Link>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {p.planName || "Membership fee"}
                              {isMultiBranch && p.branchName
                                ? ` · ${p.branchName}`
                                : ""}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-3 font-bold text-foreground tabular-nums">
                        ₹{p.amount.toLocaleString("en-IN")}
                      </td>

                      <td className="py-3 px-3">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          {renderMethodIcon(p.paymentMethod)}
                          <span>{formatMethodLabel(p.paymentMethod)}</span>
                        </span>
                        {p.utr && (
                          <div className="text-[10px] text-muted-foreground font-mono">
                            UTR {p.utr}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-muted-foreground whitespace-nowrap">
                        {formatDisplayDate(p.paymentDate)}
                      </td>

                      <td className="py-3 px-3">
                        {renderStatusBadge(p.paymentStatus)}
                      </td>

                      <td className="py-3 px-3">
                        {p.recordedByName ? (
                          <div>
                            <div className="font-medium text-foreground truncate max-w-[140px]">
                              {p.recordedByName}
                            </div>
                            {p.recordedByRole && (
                              <div className="text-[11px] text-muted-foreground capitalize">
                                {p.recordedByRole}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">
                            {isPending ? "Member submission" : "—"}
                          </span>
                        )}
                      </td>

                      <td className="py-3 pl-3 pr-4 text-right">
                        <div className="inline-flex items-center gap-1 relative">
                          <button
                            type="button"
                            onClick={() =>
                              isPending
                                ? setDrawerPayment(p)
                                : handleOpenReceipt(p)
                            }
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {isPending ? (
                              <>
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>Verify</span>
                              </>
                            ) : (
                              <>
                                <Receipt className="w-3.5 h-3.5" />
                                <span>View</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            aria-label="Payment row actions"
                            onClick={() =>
                              setOpenMenuId((prev) =>
                                prev === p.id ? null : p.id
                              )
                            }
                            className="h-8 w-8 inline-flex items-center justify-center rounded-lg hover:bg-hover text-muted-foreground cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {openMenuId === p.id && (
                            <>
                              <div
                                className="fixed inset-0 z-20"
                                onClick={() => setOpenMenuId(null)}
                              />
                              <div className="absolute right-0 top-9 w-44 bg-popover text-popover-foreground border border-border rounded-[var(--radius)] shadow-[var(--shadow-popover)] p-1.5 z-30 text-left text-xs font-semibold">
                                {!isPending && !isRejected && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      handleOpenReceipt(p);
                                    }}
                                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-hover cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5 text-primary" />
                                    View Receipt
                                  </button>
                                )}
                                {cleanPhone.length >= 7 && (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => setOpenMenuId(null)}
                                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-hover"
                                  >
                                    <WhatsAppIcon className="w-3.5 h-3.5 text-success-foreground shrink-0" />
                                    Share on WhatsApp
                                  </a>
                                )}
                                {p.utr && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      handleCopyUtr(p.utr!);
                                    }}
                                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-hover cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                                    Copy UTR
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Expandable Payment Cards */}
        <div className="md:hidden divide-y divide-divider">
          {paginatedPayments.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No payments found for this period.
            </div>
          ) : (
            paginatedPayments.map((p) => {
              const isPending = p.paymentStatus === "pending";
              return (
                <details key={p.id} className="group p-3">
                  <summary className="list-none cursor-pointer flex items-center gap-2.5 min-w-0 [&::-webkit-details-marker]:hidden">
                    {p.memberAvatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.memberAvatarUrl}
                        alt={p.memberName}
                        className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                      />
                    ) : (
                      <span className="w-8 h-8 rounded-full bg-accent text-accent-foreground border border-border flex items-center justify-center font-bold text-[11px] shrink-0">
                        {getInitials(p.memberName)}
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-foreground truncate">
                        {p.memberName}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {formatMethodLabel(p.paymentMethod)} ·{" "}
                        {formatDisplayDate(p.paymentDate)}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-sm font-bold text-foreground tabular-nums">
                        ₹{p.amount.toLocaleString("en-IN")}
                      </div>
                      <div className="mt-0.5">
                        {renderStatusBadge(p.paymentStatus)}
                      </div>
                    </div>

                    <ChevronDown className="w-4 h-4 text-muted-foreground group-open:rotate-180 transition-transform motion-reduce:transition-none shrink-0" />
                  </summary>

                  <div className="mt-2.5 pt-2.5 border-t border-divider space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2 text-muted-foreground">
                      <span className="truncate">
                        {p.planName || "Membership fee"}
                        {isMultiBranch && p.branchName
                          ? ` · ${p.branchName}`
                          : ""}
                      </span>
                      {p.recordedByName && (
                        <span className="shrink-0">
                          By {p.recordedByName}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <Link
                        href={`/app/${gymId}/members/${p.memberId}`}
                        className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <User className="w-3.5 h-3.5 shrink-0" />
                        <span>Member profile</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() =>
                          isPending ? setDrawerPayment(p) : handleOpenReceipt(p)
                        }
                        className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {isPending ? (
                          <>
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>Verify</span>
                          </>
                        ) : (
                          <>
                            <Receipt className="w-3.5 h-3.5 shrink-0" />
                            <span>Receipt</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </details>
              );
            })
          )}
        </div>

        {/* Pagination Footer */}
        {tabFilteredPayments.length > 0 && (
          <div className="px-3.5 sm:px-4 py-3 border-t border-divider flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-muted-foreground">
            <div>
              Showing{" "}
              <strong className="text-foreground">
                {startIndex}–{endIndex}
              </strong>{" "}
              of{" "}
              <strong className="text-foreground">
                {tabFilteredPayments.length}
              </strong>{" "}
              records
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-hover disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-1.5 font-semibold text-foreground tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() =>
                  setCurrentPage((p) => Math.min(totalPages, p + 1))
                }
                aria-label="Next page"
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-hover disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <select
                value={rowsPerPage}
                onChange={(e) => {
                  setRowsPerPage(Number(e.target.value));
                  setCurrentPage(1);
                }}
                aria-label="Rows per page"
                className="h-8 px-2 rounded-lg border border-border bg-input-bg text-foreground font-semibold"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </div>
          </div>
        )}
      </section>

      <VerifyPaymentDrawer
        key={drawerPayment?.id || "closed"}
        gymId={gymId}
        payment={drawerPayment}
        isDuplicateUtr={isDuplicateUtrInDrawer}
        isVerifying={isVerifying}
        onClose={() => setDrawerPayment(null)}
        onApprove={handleApproveFromDrawer}
        onReject={handleRejectFromDrawer}
      />

      {selectedReceipt && (
        <ReceiptModal
          receipt={selectedReceipt}
          isOpen={true}
          onClose={() => setSelectedReceipt(null)}
        />
      )}
      </>}
    </div>
  );
}
