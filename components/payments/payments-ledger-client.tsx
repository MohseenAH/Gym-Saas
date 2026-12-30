"use client";

import { useState, useMemo, startTransition, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Banknote,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  MoreVertical,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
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
import {
  computeOpeningBalancesRecoveryMetrics,
  summarizeMigratedBalances,
  type MigratedBalanceRow,
  type OpeningBalancesLifecycleState,
} from "@/lib/payments/migrated-balances";
import { buildPaymentsReturnTo } from "@/lib/navigation/payments-return-to";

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
  migratedBalances?: MigratedBalanceRow[];
  initialView?: "live" | "migrated";
  members: RecordPaymentMemberOption[];
  branches: { id: string; name: string }[];
  canManageMembers?: boolean;
  contractsReadState?: "ready" | "loading" | "error" | "restricted";
  openingBalancesLifecycle?: OpeningBalancesLifecycleState;
  isBranchScoped?: boolean;
}

export type TabType = "history" | "dues" | "verification";
export type HistoryStatusFilter = "all" | "confirmed" | "rejected";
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

type SemanticTone = "green" | "amber" | "blue";

const TONE_VARS: Record<SemanticTone, CSSProperties> = {
  green: {
    "--tone": "var(--success-foreground)",
    "--tone-solid": "var(--success)",
    "--tone-bg": "var(--success-bg)",
    "--tone-edge": "var(--success-border)",
    "--tone-soft": "color-mix(in srgb, var(--success) 13%, var(--card))",
  } as CSSProperties,
  amber: {
    "--tone": "var(--warning-foreground)",
    "--tone-solid": "var(--warning)",
    "--tone-bg": "var(--warning-bg)",
    "--tone-edge": "var(--warning-border)",
    "--tone-soft": "color-mix(in srgb, var(--warning) 14%, var(--card))",
  } as CSSProperties,
  blue: {
    "--tone": "var(--info-foreground)",
    "--tone-solid": "var(--info)",
    "--tone-bg": "var(--info-bg)",
    "--tone-edge": "var(--info-border)",
    "--tone-soft": "color-mix(in srgb, var(--info) 13%, var(--card))",
  } as CSSProperties,
};

function formatMethodLabel(method: string): string {
  switch (method) {
    case "upi":
      return "UPI";
    case "cash":
      return "Cash";
    case "bank_transfer":
      return "Bank";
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

function getShortReceiptRef(p: PaymentLedgerItem): string {
  if (p.utr) return `UTR ${p.utr}`;
  return `PAY-${p.id.slice(0, 8).toUpperCase()}`;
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

function isConfirmedStatus(status: string): boolean {
  return status === "paid" || status === "partial";
}

function PaymentKpiTile({
  tone,
  label,
  amount,
  count,
  icon: Icon,
  active,
  onClick,
}: {
  tone: SemanticTone;
  label: string;
  amount: number;
  count: number;
  icon: typeof Wallet;
  active: boolean;
  onClick: () => void;
}) {
  const badgeText = `${count} ${count === 1 ? "payment" : "payments"}`;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        ...TONE_VARS[tone],
        background: "linear-gradient(135deg, var(--tone-bg) 0%, var(--card) 86%)",
        borderColor: active ? "var(--tone-solid)" : "var(--tone-edge)",
      }}
      className={`group relative isolate overflow-hidden flex flex-col justify-between gap-1 sm:gap-1.5 min-w-0 w-full rounded-[12px] sm:rounded-[14px] border px-2 py-2 sm:px-3.5 sm:py-3 lg:px-4 lg:py-3.5 text-left shadow-[var(--shadow-card)] transition-all duration-150 ease-out motion-reduce:transition-none sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)] active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
        active ? "ring-1 ring-inset ring-[var(--tone-solid)]" : ""
      }`}
    >
      {/* Top accent line */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-2.5 sm:inset-x-3.5 h-[2px] opacity-85"
        style={{
          background:
            "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
        }}
      />
      {/* Subtle decorative corner ring */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-7 -bottom-10 w-24 h-24 rounded-full border opacity-[0.22] -z-10"
        style={{
          borderColor: "var(--tone-edge)",
          boxShadow:
            "0 0 0 12px color-mix(in srgb, var(--tone-edge) 18%, transparent)",
        }}
      />

      <div className="flex items-start justify-between gap-1 min-w-0">
        <span className="text-[11px] min-[390px]:text-[12px] sm:text-[13px] font-semibold text-text-secondary leading-tight truncate">
          {label}
        </span>
        <span
          className="hidden sm:inline-flex w-[30px] h-[30px] rounded-[8px] border items-center justify-center shrink-0"
          style={{
            backgroundColor: "var(--tone-soft)",
            borderColor: "var(--tone-edge)",
            color: "var(--tone)",
          }}
          aria-hidden="true"
        >
          <Icon className="w-4 h-4" />
        </span>
      </div>

      <div className="text-[clamp(13.5px,4.3vw,19px)] sm:text-[24px] lg:text-[26px] font-bold tracking-[-0.03em] text-foreground leading-[1.12] tabular-nums whitespace-nowrap overflow-hidden text-ellipsis">
        ₹{amount.toLocaleString("en-IN")}
      </div>

      <div className="flex items-center min-w-0">
        <span
          className="inline-flex items-center max-w-full rounded-full border px-1.5 sm:px-2 py-[2px] text-[10px] min-[390px]:text-[10.5px] sm:text-[11.5px] font-semibold leading-tight truncate tabular-nums -ml-[1px]"
          style={{
            backgroundColor: "var(--tone-soft)",
            borderColor: "var(--tone-edge)",
            color: "var(--tone)",
          }}
        >
          {badgeText}
        </span>
      </div>
    </button>
  );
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
  migratedBalances = [],
  initialView = "live",
  members,
  branches,
  canManageMembers = false,
  contractsReadState = "ready",
  openingBalancesLifecycle,
  isBranchScoped = false,
}: PaymentsLedgerClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isMultiBranch = branches.length > 1;
  const effectiveOpeningLifecycle: OpeningBalancesLifecycleState =
    openingBalancesLifecycle ??
    (initialPayments === null
      ? "hidden"
      : migratedBalances.length > 0
        ? "in_progress"
        : "hidden");
  const showOpeningTab =
    initialPayments !== null && effectiveOpeningLifecycle !== "hidden";
  const paymentsReturnTo = useMemo(
    () => buildPaymentsReturnTo({ gymId, searchParams }),
    [gymId, searchParams]
  );
  const [ledgerView, setLedgerView] = useState<"live" | "migrated">(
    initialView === "migrated" && showOpeningTab ? "migrated" : "live"
  );
  const [openingRowFilter, setOpeningRowFilter] = useState<
    "all" | "pending" | "settled" | "unconfirmed"
  >("all");
  const migratedSummary = useMemo(
    () => summarizeMigratedBalances(migratedBalances),
    [migratedBalances]
  );
  const openingMetrics = useMemo(
    () => computeOpeningBalancesRecoveryMetrics(migratedBalances),
    [migratedBalances]
  );
  const filteredMigratedBalances = useMemo(() => {
    if (openingRowFilter === "all") return migratedBalances;
    if (openingRowFilter === "unconfirmed") {
      return migratedBalances.filter((r) => !r.isBalanceKnown || r.currentDue === null);
    }
    if (openingRowFilter === "pending") {
      return migratedBalances.filter(
        (r) => r.isBalanceKnown && r.currentDue !== null && r.currentDue > 0
      );
    }
    return migratedBalances.filter(
      (r) => r.isBalanceKnown && r.currentDue !== null && r.currentDue <= 0
    );
  }, [migratedBalances, openingRowFilter]);
  const outstandingDuesItems = useMemo(() => {
    const items: Array<{
      memberId: string;
      memberName: string;
      memberPhone: string;
      membershipId: string;
      planName: string;
      currentDue: number;
      endDate?: string | null;
      isImported?: boolean;
    }> = [];
    for (const m of members) {
      for (const c of m.contracts || []) {
        if (c.isBalanceKnown && c.currentDue !== null && c.currentDue > 0) {
          items.push({
            memberId: m.id,
            memberName: m.fullName,
            memberPhone: m.phone,
            membershipId: c.id,
            planName: c.planName,
            currentDue: c.currentDue,
            endDate: c.endDate,
            isImported: c.isImported,
          });
        }
      }
    }
    return items;
  }, [members]);

  const [statusOverrides, setStatusOverrides] = useState<
    Record<string, { paymentStatus: string; notes?: string | null }>
  >({});

  const paymentsList = useMemo(() => {
    return (initialPayments ?? []).map((p) => {
      const ov = statusOverrides[p.id];
      return ov ? { ...p, ...ov } : p;
    });
  }, [initialPayments, statusOverrides]);

  const [activeTab, setActiveTab] = useState<TabType>("history");
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [methodFilter, setMethodFilter] = useState<MethodFilterType>("all");
  const [dateFilter, setDateFilter] = useState<DateFilterType>("this_month");
  const [customFrom, setCustomFrom] = useState(() => `${todayStr.slice(0, 8)}01`);
  const [customTo, setCustomTo] = useState(todayStr);
  const [appliedFrom, setAppliedFrom] = useState(() => `${todayStr.slice(0, 8)}01`);
  const [appliedTo, setAppliedTo] = useState(todayStr);
  const [rangeError, setRangeError] = useState<string | null>(null);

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
      if (isConfirmedStatus(p.paymentStatus) && p.utr) {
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

  // Confirmed payments only for KPI totals
  const confirmedInPeriod = useMemo(
    () => dateFilteredPayments.filter((p) => isConfirmedStatus(p.paymentStatus)),
    [dateFilteredPayments]
  );

  const pendingInPeriod = useMemo(
    () => dateFilteredPayments.filter((p) => p.paymentStatus === "pending"),
    [dateFilteredPayments]
  );

  const rejectedCount = useMemo(
    () =>
      dateFilteredPayments.filter((p) => p.paymentStatus === "rejected").length,
    [dateFilteredPayments]
  );

  const kpiData = useMemo(() => {
    let confirmedRevenue = 0;
    let cashTotal = 0;
    let cashCount = 0;
    let digitalTotal = 0;
    let digitalCount = 0;

    confirmedInPeriod.forEach((p) => {
      confirmedRevenue += p.amount;
      if (p.paymentMethod === "cash") {
        cashTotal += p.amount;
        cashCount += 1;
      } else {
        digitalTotal += p.amount;
        digitalCount += 1;
      }
    });

    return {
      confirmedRevenue: Math.round(confirmedRevenue * 100) / 100,
      confirmedCount: confirmedInPeriod.length,
      cashTotal: Math.round(cashTotal * 100) / 100,
      cashCount,
      digitalTotal: Math.round(digitalTotal * 100) / 100,
      digitalCount,
    };
  }, [confirmedInPeriod]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dateFilteredPayments.filter((p) => {
      if (statusFilter === "confirmed" && !isConfirmedStatus(p.paymentStatus)) {
        return false;
      }
      if (statusFilter === "rejected" && p.paymentStatus !== "rejected") {
        return false;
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
        p.id.toLowerCase().includes(q) ||
        (p.utr ? p.utr.toLowerCase().includes(q) : false) ||
        (p.notes ? p.notes.toLowerCase().includes(q) : false)
      );
    });
  }, [dateFilteredPayments, statusFilter, methodFilter, search]);

  const filteredConfirmedTotal = useMemo(() => {
    const total = filteredPayments
      .filter((p) => isConfirmedStatus(p.paymentStatus))
      .reduce((sum, p) => sum + p.amount, 0);
    return Math.round(total * 100) / 100;
  }, [filteredPayments]);

  const hasUnconfirmedInFiltered = useMemo(
    () => filteredPayments.some((p) => !isConfirmedStatus(p.paymentStatus)),
    [filteredPayments]
  );

  const hasActiveFilters =
    methodFilter !== "all" || statusFilter !== "all" || search.trim().length > 0;

  const totalPages = Math.max(
    1,
    Math.ceil(filteredPayments.length / rowsPerPage)
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedPayments = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return filteredPayments.slice(start, start + rowsPerPage);
  }, [filteredPayments, safePage, rowsPerPage]);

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
    setCurrentPage(1);
  }

  function handleKpiClick(target: "all" | "cash" | "digital") {
    setActiveTab("history");
    setCurrentPage(1);
    if (target === "all") {
      if (statusFilter === "confirmed" && methodFilter === "all") {
        setStatusFilter("all");
      } else {
        setStatusFilter("confirmed");
        setMethodFilter("all");
      }
      return;
    }
    if (methodFilter === target && statusFilter === "confirmed") {
      setMethodFilter("all");
      setStatusFilter("all");
    } else {
      setStatusFilter("confirmed");
      setMethodFilter(target);
    }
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
    filteredPayments.length === 0 ? 0 : (safePage - 1) * rowsPerPage + 1;
  const endIndex = Math.min(safePage * rowsPerPage, filteredPayments.length);

  function renderMethodPill(method: string) {
    const isCash = method === "cash";
    return (
      <span
        className={`inline-flex items-center px-2 py-[3px] rounded-full text-[11px] font-semibold border whitespace-nowrap ${
          isCash
            ? "bg-warning-bg text-warning-foreground border-warning-border"
            : "bg-info-bg text-info-foreground border-info-border"
        }`}
      >
        {formatMethodLabel(method)}
      </span>
    );
  }

  function renderNonConfirmedStatus(status: string) {
    if (status === "pending") {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-[5px] text-[10.5px] font-semibold bg-warning-bg text-warning-foreground border border-warning-border whitespace-nowrap">
          <Clock className="w-2.5 h-2.5 shrink-0" />
          Pending
        </span>
      );
    }
    if (status === "rejected") {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-[5px] text-[10.5px] font-semibold bg-destructive-bg text-destructive-foreground border border-destructive-border whitespace-nowrap">
          <XCircle className="w-2.5 h-2.5 shrink-0" />
          Rejected
        </span>
      );
    }
    if (status === "refunded") {
      return (
        <span className="inline-flex items-center px-1.5 py-[2px] rounded-[5px] text-[10.5px] font-semibold bg-muted text-muted-foreground border border-border whitespace-nowrap">
          Refunded
        </span>
      );
    }
    if (status === "partial") {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-[5px] text-[10.5px] font-semibold bg-success-bg text-success-foreground border border-success-border whitespace-nowrap">
          <Check className="w-2.5 h-2.5 shrink-0" />
          Partial
        </span>
      );
    }
    return null;
  }

  function renderAvatar(p: PaymentLedgerItem) {
    if (p.memberAvatarUrl) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={p.memberAvatarUrl}
          alt={p.memberName}
          className="w-8 h-8 rounded-[9px] object-cover border border-border shrink-0"
        />
      );
    }
    const isCash = p.paymentMethod === "cash";
    return (
      <span
        className={`w-8 h-8 rounded-[9px] border flex items-center justify-center font-bold text-[11px] shrink-0 ${
          p.paymentStatus === "rejected"
            ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
            : isCash
              ? "bg-warning-bg text-warning-foreground border-warning-border"
              : "bg-info-bg text-info-foreground border-info-border"
        }`}
        aria-hidden="true"
      >
        {getInitials(p.memberName)}
      </span>
    );
  }

  return (
    <div className="space-y-3.5 sm:space-y-4 text-foreground">
      {/* Unified Top Header: Payments left, period selector + Record payment right */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] min-[360px]:flex min-[360px]:items-center min-[360px]:justify-between gap-2 sm:gap-3">
        <h1 className="col-start-1 row-start-1 text-xl sm:text-2xl font-bold tracking-[-0.025em] text-foreground leading-tight truncate">
          Payments
        </h1>

        <div className="contents min-[360px]:flex min-[360px]:items-center gap-1.5 sm:gap-2 shrink-0">
          {initialPayments !== null && (
            <div className="col-span-2 row-start-2 w-full min-[360px]:w-[155px]">
              <select
                value={dateFilter}
                onChange={(e) => {
                  setDateFilter(e.target.value as DateFilterType);
                  setRangeError(null);
                  setCurrentPage(1);
                }}
                aria-label="Collection period"
                className="w-full h-[38px] sm:h-[39px] px-3 rounded-[10px] border border-input bg-input-bg text-[12.5px] sm:text-[13px] font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
              >
                <option value="today" className="bg-popover text-popover-foreground">Today</option>
                <option value="7d" className="bg-popover text-popover-foreground">Last 7 days</option>
                <option value="this_month" className="bg-popover text-popover-foreground">This month</option>
                <option value="last_month" className="bg-popover text-popover-foreground">Last month</option>
                <option value="this_year" className="bg-popover text-popover-foreground">This year</option>
                <option value="custom" className="bg-popover text-popover-foreground">Custom range</option>
                <option value="all" className="bg-popover text-popover-foreground">All time</option>
              </select>
            </div>
          )}

          <RecordPaymentModal
            gymId={gymId}
            branches={branches}
            members={members}
            canAssignMembership={canManageMembers}
            canRenewMembership={canManageMembers}
            assignReturnTo={paymentsReturnTo}
            contractsReadState={contractsReadState}
            todayIST={todayStr}
            renderTrigger={(openModal) => (
              <button
                type="button"
                onClick={openModal}
                className="col-start-2 row-start-1 justify-self-end h-[36px] sm:h-[39px] px-2.5 sm:px-3.5 rounded-[9px] bg-primary hover:bg-primary-hover text-primary-foreground text-[12px] sm:text-[13px] font-semibold inline-flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-[var(--shadow-card)]"
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="hidden sm:inline">Record payment</span>
                <span className="sm:hidden">Payment</span>
              </button>
            )}
          />
        </div>
      </div>

      {initialPayments !== null && (
        <>
          {showOpeningTab && (
            <div
              role="tablist"
              aria-label="Payments view"
              className="inline-flex items-center gap-1 p-1 rounded-[11px] bg-muted border border-border w-full sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={ledgerView === "live"}
                onClick={() => setLedgerView("live")}
                className={`flex-1 sm:flex-none min-h-[34px] px-3 rounded-[8px] text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  ledgerView === "live"
                    ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
                    : "text-muted-foreground hover:text-foreground border border-transparent"
                }`}
              >
                Current Payments ({paymentsList.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ledgerView === "migrated"}
                onClick={() => setLedgerView("migrated")}
                className={`flex-1 sm:flex-none min-h-[34px] px-3 rounded-[8px] text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  ledgerView === "migrated"
                    ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
                    : "text-muted-foreground hover:text-foreground border border-transparent"
                }`}
              >
                Opening Balances
                {effectiveOpeningLifecycle === "in_progress" &&
                  migratedSummary.unpaidCount > 0 && (
                    <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-warning-bg text-warning-foreground border border-warning-border tabular-nums">
                      {migratedSummary.unpaidCount}
                    </span>
                  )}
                {effectiveOpeningLifecycle === "completed" && (
                  <span className="ml-1.5 text-[10px] font-semibold text-success-foreground">
                    Done
                  </span>
                )}
              </button>
            </div>
          )}

          {ledgerView === "migrated" && showOpeningTab ? (
            <section className="space-y-3.5">
              {effectiveOpeningLifecycle === "unavailable" ? (
                <div
                  role="alert"
                  className="rounded-[14px] border border-destructive-border bg-destructive-bg p-4 text-xs font-semibold text-destructive-foreground"
                >
                  Opening balance records could not be verified. Retry before relying on recovery status.
                </div>
              ) : effectiveOpeningLifecycle === "empty_branch" ? (
                <div
                  role="status"
                  className="rounded-[14px] border border-border bg-card p-5 text-center space-y-1.5"
                >
                  <p className="text-sm font-semibold text-foreground">
                    No imported opening balances in this branch
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Switch to All Branches to view gym migration recovery.
                  </p>
                </div>
              ) : (
                <>
                  {/* Lifecycle Status Banner */}
                  <div
                    role="status"
                    className={`rounded-[14px] border px-4 py-3 flex flex-wrap items-center justify-between gap-2 ${
                      effectiveOpeningLifecycle === "completed"
                        ? "border-success-border bg-success-bg/60 text-success-foreground"
                        : "border-warning-border bg-warning-bg/60 text-warning-foreground"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold">
                        {effectiveOpeningLifecycle === "completed"
                          ? "Completed — Read-only historical archive"
                          : "Migration recovery in progress"}
                      </p>
                      <p className="text-[11px] opacity-90 mt-0.5">
                        {isBranchScoped ? "Scoped to selected branch" : "Across authorized branches"}
                        {openingMetrics.unconfirmedCount > 0
                          ? ` · ${openingMetrics.unconfirmedCount} unconfirmed balance${openingMetrics.unconfirmedCount === 1 ? "" : "s"} unresolved`
                          : ""}
                      </p>
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-current/25 bg-card/60 tabular-nums">
                      {openingMetrics.recoveryMode === "no_opening_dues"
                        ? "No opening dues"
                        : openingMetrics.recoveryMode === "unconfirmed_only"
                          ? "Unconfirmed"
                          : `${openingMetrics.recoveryPct ?? 0}% recovered`}
                    </span>
                  </div>

                  {/* 4 KPI Summary Tiles */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                    <div className="rounded-[14px] border border-border bg-card p-3.5 shadow-[var(--shadow-card)]">
                      <p className="text-[11px] font-medium text-muted-foreground">Previously paid</p>
                      <p className="text-xl font-bold tracking-tight text-foreground tabular-nums mt-1">
                        ₹{openingMetrics.confirmedPreviouslyPaidTotal.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div className="rounded-[14px] border border-border bg-card p-3.5 shadow-[var(--shadow-card)]">
                      <p className="text-[11px] font-medium text-muted-foreground">Opening dues</p>
                      <p className="text-xl font-bold tracking-tight text-foreground tabular-nums mt-1">
                        ₹{openingMetrics.originalOpeningDues.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div className="rounded-[14px] border border-success-border bg-success-bg/50 p-3.5 shadow-[var(--shadow-card)]">
                      <p className="text-[11px] font-medium text-success-foreground">Recovered</p>
                      <p className="text-xl font-bold tracking-tight text-success-foreground tabular-nums mt-1">
                        ₹{openingMetrics.recoveredAmount.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div className="rounded-[14px] border border-warning-border bg-warning-bg/50 p-3.5 shadow-[var(--shadow-card)]">
                      <p className="text-[11px] font-medium text-warning-foreground">Remaining</p>
                      <p className="text-xl font-bold tracking-tight text-warning-foreground tabular-nums mt-1">
                        ₹{openingMetrics.remainingDueTotal.toLocaleString("en-IN")}
                      </p>
                    </div>
                  </div>

                  {/* Two Lightweight CSS Token-Styled Visuals (320px-safe, zero chart libs) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-[14px] border border-border bg-card p-3.5 space-y-2 shadow-[var(--shadow-card)]">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-foreground">Opening dues recovery</span>
                        <span className="font-semibold text-muted-foreground tabular-nums">
                          {openingMetrics.recoveryMode === "no_opening_dues"
                            ? "No opening dues — All settled"
                            : openingMetrics.recoveryMode === "unconfirmed_only"
                              ? "Unconfirmed balances only"
                              : `${openingMetrics.recoveryPct ?? 0}%${openingMetrics.unconfirmedCount > 0 ? " of confirmed" : ""}`}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden border border-border/60">
                        <div
                          className="h-full rounded-full bg-success transition-all"
                          style={{
                            width: `${
                              openingMetrics.recoveryMode === "no_opening_dues"
                                ? 100
                                : openingMetrics.recoveryPct ?? 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="rounded-[14px] border border-border bg-card p-3.5 space-y-2 shadow-[var(--shadow-card)]">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-foreground">Imported balance distribution</span>
                        <span className="text-muted-foreground tabular-nums">
                          {openingMetrics.totalContracts} contracts
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden border border-border/60 flex">
                        {openingMetrics.totalContracts > 0 && (
                          <>
                            {openingMetrics.settledCount > 0 && (
                              <div
                                className="h-full bg-success"
                                style={{
                                  width: `${(openingMetrics.settledCount / openingMetrics.totalContracts) * 100}%`,
                                }}
                              />
                            )}
                            {openingMetrics.pendingCount > 0 && (
                              <div
                                className="h-full bg-warning"
                                style={{
                                  width: `${(openingMetrics.pendingCount / openingMetrics.totalContracts) * 100}%`,
                                }}
                              />
                            )}
                            {openingMetrics.unconfirmedCount > 0 && (
                              <div
                                className="h-full bg-muted-foreground/50"
                                style={{
                                  width: `${(openingMetrics.unconfirmedCount / openingMetrics.totalContracts) * 100}%`,
                                }}
                              />
                            )}
                          </>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-success shrink-0" />
                          Settled ({openingMetrics.settledCount})
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-warning shrink-0" />
                          Pending ({openingMetrics.pendingCount})
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-muted-foreground/50 shrink-0" />
                          Unconfirmed ({openingMetrics.unconfirmedCount})
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Row Filter Pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "all", label: `All (${openingMetrics.totalContracts})` },
                        { id: "pending", label: `Pending (${openingMetrics.pendingCount})` },
                        { id: "settled", label: `Settled (${openingMetrics.settledCount})` },
                        { id: "unconfirmed", label: `Unconfirmed (${openingMetrics.unconfirmedCount})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setOpeningRowFilter(f.id)}
                        className={`min-h-[34px] px-3 rounded-full text-xs font-semibold border transition-colors cursor-pointer tabular-nums ${
                          openingRowFilter === f.id
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card text-foreground border-border hover:bg-hover"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="rounded-[14px] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
                    <div className="hidden md:grid grid-cols-[1.4fr_1.3fr_0.8fr_0.8fr_0.8fr_auto] gap-3 px-4 py-2.5 bg-card-elevated border-b border-border text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <span>Member</span>
                      <span>Plan &amp; Dates</span>
                      <span className="text-right">Agreed Fee</span>
                      <span className="text-right">Previously Paid</span>
                      <span className="text-right">Pending Due</span>
                      <span className="text-right">Action</span>
                    </div>
                    <div className="divide-y divide-divider">
                      {filteredMigratedBalances.length === 0 ? (
                        <div className="p-6 text-center text-xs text-muted-foreground">
                          No imported contracts match this filter.
                        </div>
                      ) : (
                        filteredMigratedBalances.map((row) => {
                          const hasDue = row.isBalanceKnown && (row.currentDue ?? 0) > 0;
                          return (
                            <div
                              key={row.membershipId}
                              className="p-3.5 md:px-4 md:py-3 grid grid-cols-1 md:grid-cols-[1.4fr_1.3fr_0.8fr_0.8fr_0.8fr_auto] gap-2 md:gap-3 md:items-center hover:bg-hover/40 transition-colors"
                            >
                              <div className="min-w-0">
                                <Link
                                  href={`/app/${gymId}/members/${row.memberId}`}
                                  className="text-sm font-semibold text-foreground hover:text-primary truncate block"
                                >
                                  {row.memberName}
                                </Link>
                                <p className="text-xs text-muted-foreground font-mono truncate">
                                  {row.memberPhone}
                                  {isMultiBranch && row.branchName ? ` · ${row.branchName}` : ""}
                                </p>
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-foreground truncate">
                                  {row.planName}
                                </p>
                                <p className="text-[11px] text-muted-foreground tabular-nums">
                                  {formatDisplayDate(row.startDate)} → {formatDisplayDate(row.endDate)}
                                </p>
                              </div>
                              <div className="flex items-center justify-between md:block md:text-right text-xs tabular-nums">
                                <span className="md:hidden text-muted-foreground">Agreed Fee</span>
                                <span className="font-medium text-foreground">
                                  {row.agreedFee !== null
                                    ? `₹${row.agreedFee.toLocaleString("en-IN")}`
                                    : "—"}
                                </span>
                              </div>
                              <div className="flex items-center justify-between md:block md:text-right text-xs tabular-nums">
                                <span className="md:hidden text-muted-foreground">Previously Paid</span>
                                <span className="font-semibold text-success-foreground">
                                  {row.openingPaidAmount !== null
                                    ? `₹${row.openingPaidAmount.toLocaleString("en-IN")}`
                                    : "—"}
                                </span>
                              </div>
                              <div className="flex items-center justify-between md:block md:text-right text-xs tabular-nums">
                                <span className="md:hidden text-muted-foreground">Pending Due</span>
                                <span
                                  className={
                                    hasDue
                                      ? "font-bold text-warning-foreground"
                                      : "font-medium text-muted-foreground"
                                  }
                                >
                                  {row.isBalanceKnown && row.currentDue !== null
                                    ? `₹${row.currentDue.toLocaleString("en-IN")}`
                                    : "Unknown"}
                                </span>
                              </div>
                              <div className="flex justify-end pt-1 md:pt-0">
                                {hasDue ? (
                                  <RecordPaymentModal
                                    gymId={gymId}
                                    branches={branches}
                                    members={members}
                                    contractsReadState={contractsReadState}
                                    initialMemberId={row.memberId}
                                    initialMembershipId={row.membershipId}
                                    initialAmount={
                                      row.currentDue !== null ? String(row.currentDue) : undefined
                                    }
                                    renderTrigger={(openModal) => (
                                      <button
                                        type="button"
                                        onClick={openModal}
                                        className="min-h-[34px] px-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold cursor-pointer whitespace-nowrap"
                                      >
                                        Collect Due
                                      </button>
                                    )}
                                  />
                                ) : !row.isBalanceKnown ? (
                                  <span className="text-[11px] font-semibold text-warning-foreground px-2 py-1 rounded-md bg-warning-bg border border-warning-border">
                                    Unconfirmed
                                  </span>
                                ) : (
                                  <span className="text-[11px] font-semibold text-success-foreground px-2 py-1 rounded-md bg-success-bg border border-success-border">
                                    Settled
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              )}
            </section>
          ) : (
          <>
          {/* Custom Date Range Panel */}
          {dateFilter === "custom" && (
            <section className="rounded-[14px] border border-border bg-card p-3.5 shadow-[var(--shadow-card)] space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5 items-end">
                <div className="text-xs font-semibold text-foreground grid gap-1">
                  <span>From</span>
                  <input
                    type="date"
                    value={customFrom}
                    max={todayStr}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    aria-label="From date"
                    className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
                  />
                </div>
                <div className="text-xs font-semibold text-foreground grid gap-1">
                  <span>To</span>
                  <input
                    type="date"
                    value={customTo}
                    max={todayStr}
                    onChange={(e) => setCustomTo(e.target.value)}
                    aria-label="To date"
                    className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyCustomRange}
                  className="h-[38px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
                >
                  Apply
                </button>
              </div>
              {rangeError && (
                <p
                  role="alert"
                  className="text-xs text-destructive-foreground font-semibold"
                >
                  {rangeError}
                </p>
              )}
            </section>
          )}

          {/* Action Banner */}
          {actionMessage && (
            <div
              role="status"
              className={`px-3.5 py-2.5 text-xs font-semibold rounded-[12px] flex items-center justify-between gap-2 border ${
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

          {/* 3-Column Tinted KPI Cards (always 3-up, compact on 320px/390px) */}
          <section
            aria-label="Payments summary metrics"
            className="grid grid-cols-3 gap-1.5 sm:gap-3"
          >
            <PaymentKpiTile
              tone="green"
              label="Total collected"
              amount={kpiData.confirmedRevenue}
              count={kpiData.confirmedCount}
              icon={Wallet}
              active={
                activeTab === "history" &&
                statusFilter === "confirmed" &&
                methodFilter === "all"
              }
              onClick={() => handleKpiClick("all")}
            />
            <PaymentKpiTile
              tone="amber"
              label="Cash"
              amount={kpiData.cashTotal}
              count={kpiData.cashCount}
              icon={Banknote}
              active={activeTab === "history" && methodFilter === "cash"}
              onClick={() => handleKpiClick("cash")}
            />
            <PaymentKpiTile
              tone="blue"
              label="Digital"
              amount={kpiData.digitalTotal}
              count={kpiData.digitalCount}
              icon={Smartphone}
              active={activeTab === "history" && methodFilter === "digital"}
              onClick={() => handleKpiClick("digital")}
            />
          </section>

          {/* Segmented Tabs: Payment history | Verification */}
          <nav
            role="tablist"
            aria-label="Payment sections"
            className="flex sm:inline-flex w-full sm:w-auto p-1 rounded-[var(--radius)] border border-border bg-muted gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "history"}
              onClick={() => setActiveTab("history")}
              className={`flex-1 sm:flex-none min-h-[38px] px-3 sm:px-4 py-1.5 rounded-[7px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === "history"
                  ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
                  : "text-muted-foreground border border-transparent hover:text-foreground"
              }`}
            >
              <Receipt
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "history" ? "text-primary" : ""
                }`}
                aria-hidden="true"
              />
              <span>Payment history</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "dues"}
              onClick={() => setActiveTab("dues")}
              className={`flex-1 sm:flex-none min-h-[38px] px-3 sm:px-4 py-1.5 rounded-[7px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === "dues"
                  ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
                  : "text-muted-foreground border border-transparent hover:text-foreground"
              }`}
            >
              <Wallet
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "dues" ? "text-primary" : ""
                }`}
                aria-hidden="true"
              />
              <span>Outstanding dues ({outstandingDuesItems.length})</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "verification"}
              onClick={() => setActiveTab("verification")}
              className={`flex-1 sm:flex-none min-h-[38px] px-3 sm:px-4 py-1.5 rounded-[7px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === "verification"
                  ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
                  : "text-muted-foreground border border-transparent hover:text-foreground"
              }`}
            >
              <ShieldCheck
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "verification" ? "text-primary" : ""
                }`}
                aria-hidden="true"
              />
              <span>Verification</span>
              {pendingInPeriod.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-warning-bg text-warning-foreground border border-warning-border text-[10px] font-bold tabular-nums">
                  {pendingInPeriod.length}
                </span>
              )}
            </button>
          </nav>

          {/* TAB: VERIFICATION */}
          {activeTab === "dues" ? (
            <section className="rounded-[14px] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
              <div className="p-3.5 sm:p-4 border-b border-border flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-foreground">Outstanding dues</h2>
                  <p className="text-xs text-muted-foreground">
                    {outstandingDuesItems.length} confirmed unpaid contract{outstandingDuesItems.length === 1 ? "" : "s"}
                  </p>
                </div>
              </div>
              {outstandingDuesItems.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  No confirmed outstanding dues right now.
                </div>
              ) : (
                <div className="divide-y divide-divider">
                  {outstandingDuesItems.map((item) => (
                    <div
                      key={item.membershipId}
                      className="p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-2.5 hover:bg-hover/40 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/app/${gymId}/members/${item.memberId}`}
                          className="text-sm font-semibold text-foreground hover:text-primary truncate block"
                        >
                          {item.memberName}
                        </Link>
                        <p className="text-xs text-muted-foreground truncate">
                          {item.planName}
                          {item.isImported ? " · Imported" : ""}
                          {item.endDate ? ` · Ends ${formatDisplayDate(item.endDate)}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-sm font-bold text-warning-foreground tabular-nums">
                          ₹{item.currentDue.toLocaleString("en-IN")}
                        </span>
                        <RecordPaymentModal
                          gymId={gymId}
                          branches={branches}
                          members={members}
                          contractsReadState={contractsReadState}
                          initialMemberId={item.memberId}
                          initialMembershipId={item.membershipId}
                          initialAmount={String(item.currentDue)}
                          renderTrigger={(openModal) => (
                            <button
                              type="button"
                              onClick={openModal}
                              className="min-h-[36px] px-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Collect
                            </button>
                          )}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : activeTab === "verification" ? (
            <section className="rounded-[14px] border border-border bg-card p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-4">
              {pendingInPeriod.length > 0 ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                        Pending verification · {pendingInPeriod.length}
                      </h2>
                      <p className="text-[12.5px] text-muted-foreground">
                        Review submitted payment references before confirming receipt of funds.
                      </p>
                    </div>
                    <span className="text-[13px] font-bold text-warning-foreground tabular-nums">
                      ₹
                      {pendingInPeriod
                        .reduce((sum, p) => sum + p.amount, 0)
                        .toLocaleString("en-IN")}
                    </span>
                  </div>

                  <div className="divide-y divide-divider rounded-xl border border-border overflow-hidden">
                    {pendingInPeriod.map((p) => (
                      <div
                        key={p.id}
                        className="p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-card hover:bg-hover/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {renderAvatar(p)}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Link
                                href={`/app/${gymId}/members/${p.memberId}`}
                                className="text-[13.5px] font-semibold text-foreground hover:underline truncate"
                              >
                                {p.memberName}
                              </Link>
                              {renderMethodPill(p.paymentMethod)}
                            </div>
                            <p className="text-[12px] text-muted-foreground truncate tabular-nums">
                              {getShortReceiptRef(p)}
                              {isMultiBranch && p.branchName ? ` · ${p.branchName}` : ""} ·{" "}
                              {formatDisplayDate(p.paymentDate)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <span className="text-[14.5px] font-bold text-foreground tabular-nums">
                            ₹{p.amount.toLocaleString("en-IN")}
                          </span>
                          <button
                            type="button"
                            onClick={() => setDrawerPayment(p)}
                            className="min-h-[34px] px-3 rounded-lg border border-warning-border bg-warning-bg text-warning-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>Review</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="space-y-3.5">
                  <div className="flex items-start gap-3">
                    <span
                      className="w-10 h-10 rounded-[10px] border border-info-border bg-info-bg text-info-foreground inline-flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      <ShieldCheck className="w-5 h-5" />
                    </span>
                    <div className="space-y-1 min-w-0">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border border-success-border bg-success-bg text-success-foreground">
                        All caught up
                      </span>
                      <h2 className="text-[15.5px] font-bold tracking-[-0.015em] text-foreground">
                        Payment verification queue
                      </h2>
                      <p className="text-[12.5px] text-muted-foreground">
                        No pending member-submitted payments found for {dateBounds.label.toLowerCase()}.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-3 text-[12.5px] text-muted-foreground">
                    When members submit UPI references for review, they appear here so your team can verify receipt of funds before adding them to confirmed collections.
                  </div>
                </div>
              )}
            </section>
          ) : (
            /* TAB: PAYMENT HISTORY */
            <div className="space-y-3">
              {/* Search + Payment Method Dropdown on ONE Horizontal Row */}
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
                <label className="relative min-w-0 block">
                  <Search
                    className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Member or reference"
                    aria-label="Search by member or reference"
                    className="w-full h-[42px] pl-9 pr-8 rounded-[10px] bg-card border border-border-strong text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                </label>

                <div className="w-[140px] sm:w-[155px] shrink-0">
                  <select
                    value={methodFilter}
                    onChange={(e) => {
                      setMethodFilter(e.target.value as MethodFilterType);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter payment method"
                    className="w-full h-[42px] px-3 rounded-[10px] border border-input bg-input-bg text-[12.5px] sm:text-[13px] font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                  >
                    <option value="all" className="bg-popover text-popover-foreground">All methods</option>
                    <option value="digital" className="bg-popover text-popover-foreground">Digital</option>
                    <option value="upi" className="bg-popover text-popover-foreground">UPI</option>
                    <option value="cash" className="bg-popover text-popover-foreground">Cash</option>
                    <option value="card" className="bg-popover text-popover-foreground">Card</option>
                    <option value="bank_transfer" className="bg-popover text-popover-foreground">Bank</option>
                    <option value="cheque" className="bg-popover text-popover-foreground">Cheque</option>
                  </select>
                </div>
              </div>

              {/* Optional compact status strip only when rejected records exist or status filter is active */}
              {(rejectedCount > 0 || statusFilter !== "all") && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: "all", label: "All records" },
                      { id: "confirmed", label: "Confirmed" },
                      ...(rejectedCount > 0 || statusFilter === "rejected"
                        ? [{ id: "rejected", label: `Rejected (${rejectedCount})` }]
                        : []),
                    ] as Array<{ id: HistoryStatusFilter; label: string }>
                  ).map((chip) => {
                    const active = statusFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => {
                          setStatusFilter(chip.id);
                          setCurrentPage(1);
                        }}
                        className={`min-h-[28px] px-2.5 rounded-full text-[11.5px] font-semibold border transition-colors cursor-pointer ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card text-muted-foreground border-border hover:text-foreground"
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Payment Ledger Card */}
              <section className="rounded-[14px] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
                {/* Summary Bar (count + total) */}
                <div className="px-3.5 sm:px-4 py-2.5 border-b border-border flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[13.5px] font-bold text-foreground tabular-nums truncate">
                      {filteredPayments.length}{" "}
                      {filteredPayments.length === 1 ? "payment" : "payments"}
                    </span>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setMethodFilter("all");
                          setStatusFilter("all");
                          setSearch("");
                          setCurrentPage(1);
                        }}
                        className="text-[12px] font-semibold text-primary hover:underline cursor-pointer shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <span className="text-[13px] font-semibold text-muted-foreground tabular-nums shrink-0">
                    <strong className="text-foreground font-bold">
                      ₹{filteredConfirmedTotal.toLocaleString("en-IN")}
                    </strong>
                    {hasUnconfirmedInFiltered ? " confirmed" : ""}
                  </span>
                </div>

                {/* Desktop Table Columns: Member | (Branch) | Date | Method | Amount | Receipt */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/70 text-muted-foreground font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="py-2.5 pl-4 pr-3">Member</th>
                        {isMultiBranch && <th className="py-2.5 px-3">Branch</th>}
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Method</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 pl-3 pr-4 text-right">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-divider">
                      {paginatedPayments.length === 0 ? (
                        <tr>
                          <td colSpan={isMultiBranch ? 6 : 5} className="p-4">
                            <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-7 text-center space-y-1">
                              <p className="text-[13.5px] font-semibold text-foreground">
                                {hasActiveFilters
                                  ? "No matching payments"
                                  : `No payments in ${dateBounds.label.toLowerCase()}`}
                              </p>
                              <p className="text-[12.5px] text-muted-foreground">
                                {hasActiveFilters
                                  ? "Try clearing your search or payment method filter."
                                  : "Recorded member collections will appear here."}
                              </p>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        paginatedPayments.map((p) => {
                          const isPending = p.paymentStatus === "pending";
                          const isRejected = p.paymentStatus === "rejected";
                          const cleanPhone = p.memberPhone.replace(/\D/g, "");
                          const waPhone =
                            cleanPhone.length === 10
                              ? `91${cleanPhone}`
                              : cleanPhone;
                          const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
                            `Payment Receipt — ₹${p.amount.toLocaleString(
                              "en-IN"
                            )} (${p.paymentStatus.toUpperCase()}) at ${gymName}.`
                          )}`;

                          return (
                            <tr
                              key={p.id}
                              className="hover:bg-hover/60 transition-colors"
                            >
                              <td className="py-3 pl-4 pr-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {renderAvatar(p)}
                                  <div className="min-w-0">
                                    <Link
                                      href={`/app/${gymId}/members/${p.memberId}`}
                                      className="text-[13px] font-semibold text-foreground hover:underline truncate block"
                                    >
                                      {p.memberName}
                                    </Link>
                                    <div className="text-[11px] text-muted-foreground truncate tabular-nums">
                                      {getShortReceiptRef(p)}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              {isMultiBranch && (
                                <td className="py-3 px-3 text-muted-foreground truncate max-w-[160px]">
                                  {p.branchName}
                                </td>
                              )}

                              <td className="py-3 px-3 text-muted-foreground whitespace-nowrap tabular-nums">
                                {formatDisplayDate(p.paymentDate)}
                              </td>

                              <td className="py-3 px-3">
                                <div className="inline-flex items-center gap-1.5 flex-wrap">
                                  {renderMethodPill(p.paymentMethod)}
                                  {renderNonConfirmedStatus(p.paymentStatus)}
                                </div>
                              </td>

                              <td className="py-3 px-3 text-right font-bold text-[13.5px] text-foreground tabular-nums whitespace-nowrap">
                                ₹{p.amount.toLocaleString("en-IN")}
                              </td>

                              <td className="py-3 pl-3 pr-4 text-right">
                                <div className="inline-flex items-center justify-end gap-1 relative">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      isPending
                                        ? setDrawerPayment(p)
                                        : handleOpenReceipt(p)
                                    }
                                    aria-label={
                                      isPending
                                        ? `Verify payment for ${p.memberName}`
                                        : `Receipt for ${p.memberName}`
                                    }
                                    className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                                      isPending
                                        ? "border-warning-border bg-warning-bg text-warning-foreground hover:opacity-90"
                                        : "border-border-strong bg-card hover:bg-hover text-foreground"
                                    }`}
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

                                  <button
                                    type="button"
                                    aria-label="More payment actions"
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

                {/* Mobile Compact 2-Row Card Layout */}
                <div className="md:hidden divide-y divide-divider">
                  {paginatedPayments.length === 0 ? (
                    <div className="p-3.5">
                      <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-6 text-center space-y-1">
                        <p className="text-[13px] font-semibold text-foreground">
                          {hasActiveFilters
                            ? "No matching payments"
                            : `No payments in ${dateBounds.label.toLowerCase()}`}
                        </p>
                        <p className="text-[12px] text-muted-foreground">
                          {hasActiveFilters
                            ? "Try clearing your search or method filter."
                            : "Recorded collections will appear here."}
                        </p>
                      </div>
                    </div>
                  ) : (
                    paginatedPayments.map((p) => {
                      const isPending = p.paymentStatus === "pending";
                      return (
                        <div key={p.id} className="px-3 py-2.5 space-y-1.5">
                          {/* Row 1: Avatar + Member + Amount + Icon-only Receipt button */}
                          <div className="flex items-center gap-2.5 min-w-0">
                            {renderAvatar(p)}
                            <div className="min-w-0 flex-1">
                              <Link
                                href={`/app/${gymId}/members/${p.memberId}`}
                                className="text-[13.5px] font-semibold text-foreground hover:underline block truncate leading-tight"
                              >
                                {p.memberName}
                              </Link>
                              <div className="text-[11.5px] text-muted-foreground truncate mt-0.5 tabular-nums">
                                {formatDisplayDate(p.paymentDate)}
                                {isMultiBranch && p.branchName
                                  ? ` · ${p.branchName}`
                                  : ""}
                              </div>
                            </div>

                            <span className="text-[14px] font-bold text-foreground tabular-nums shrink-0 whitespace-nowrap">
                              ₹{p.amount.toLocaleString("en-IN")}
                            </span>

                            <button
                              type="button"
                              onClick={() =>
                                isPending
                                  ? setDrawerPayment(p)
                                  : handleOpenReceipt(p)
                              }
                              aria-label={
                                isPending
                                  ? `Verify payment for ${p.memberName}`
                                  : `Receipt for ${p.memberName}`
                              }
                              title={isPending ? "Verify" : "Receipt"}
                              className={`h-[34px] w-[34px] rounded-[9px] border inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                                isPending
                                  ? "border-warning-border bg-warning-bg text-warning-foreground"
                                  : "border-border-strong bg-card hover:bg-hover text-foreground"
                              }`}
                            >
                              {isPending ? (
                                <ShieldCheck className="w-4 h-4" />
                              ) : (
                                <Receipt className="w-4 h-4" />
                              )}
                            </button>
                          </div>

                          {/* Row 2: Method pill (+ non-confirmed status) + reference */}
                          <div className="flex items-center justify-between gap-2 pl-[42px] min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              {renderMethodPill(p.paymentMethod)}
                              {renderNonConfirmedStatus(p.paymentStatus)}
                            </div>
                            <span className="text-[11px] text-muted-foreground truncate tabular-nums">
                              {getShortReceiptRef(p)}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Pagination Footer */}
                {filteredPayments.length > 0 && (
                  <div className="px-3.5 sm:px-4 py-2.5 border-t border-divider flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      <strong className="text-foreground">
                        {startIndex}–{endIndex}
                      </strong>{" "}
                      of{" "}
                      <strong className="text-foreground">
                        {filteredPayments.length}
                      </strong>
                    </span>
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() =>
                          setCurrentPage((p) => Math.max(1, p - 1))
                        }
                        aria-label="Previous payments"
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-hover disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="px-1 font-semibold text-foreground tabular-nums">
                        {safePage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() =>
                          setCurrentPage((p) => Math.min(totalPages, p + 1))
                        }
                        aria-label="Next payments"
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-hover disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      <div className="w-[74px] shrink-0">
                        <select
                          value={String(rowsPerPage)}
                          onChange={(e) => {
                            setRowsPerPage(Number(e.target.value));
                            setCurrentPage(1);
                          }}
                          aria-label="Rows per page"
                          className="w-full h-8 px-2 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                        >
                          <option value="10" className="bg-popover text-popover-foreground">10</option>
                          <option value="25" className="bg-popover text-popover-foreground">25</option>
                          <option value="50" className="bg-popover text-popover-foreground">50</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
          </>
          )}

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
              showBranch={isMultiBranch}
            />
          )}
        </>
      )}
    </div>
  );
}
