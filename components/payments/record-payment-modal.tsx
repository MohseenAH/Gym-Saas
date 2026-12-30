"use client";

import { useState, useEffect, useMemo, useRef, startTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Wallet,
  Search,
  ChevronDown,
  Check,
  Loader2,
  CheckCircle2,
  Banknote,
  QrCode,
  CreditCard,
  Landmark,
  FileSpreadsheet,
  MoreHorizontal,
  ArrowRight,
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import {
  CurrencyInput,
  DateInput,
  FormField,
  NativeSelect,
  TextArea,
} from "@/components/ui/form-field";
import { RadioChipGroup } from "@/components/ui/choice-group";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { recordPaymentAction } from "@/lib/actions/payments";
import { validatePaymentsReturnTo } from "@/lib/navigation/payments-return-to";
import { classifyMembershipLifecycle } from "@/lib/utils/membership-dues";
import { getTodayIST } from "@/lib/utils";

export interface RecordPaymentContractOption {
  id: string;
  planName: string;
  startDate?: string | null;
  endDate?: string | null;
  status?: string | null;
  isImported?: boolean;
  /** Current confirmed due in INR, or null when opening balance is unknown. */
  currentDue: number | null;
  isBalanceKnown: boolean;
}

export interface RecordPaymentMemberOption {
  id: string;
  fullName: string;
  phone: string;
  branchId: string;
  avatarUrl?: string | null;
  contracts?: RecordPaymentContractOption[];
}

export type RecordPaymentWorkflowKind =
  | "unavailable"
  | "unassigned"
  | "expired_paid"
  | "expiring_paid"
  | "active_paid"
  | "unknown_balance_only"
  | "outstanding_dues";

export interface ResolvedContractSelectionState {
  kind:
    | "unavailable"
    | "no_contracts"
    | "all_paid"
    | "unknown_only"
    | "has_payable";
  workflowKind: RecordPaymentWorkflowKind;
  unpaidKnownContracts: RecordPaymentContractOption[];
  unknownBalanceContracts: RecordPaymentContractOption[];
  paidContracts: RecordPaymentContractOption[];
  suggestedRenewalContract: RecordPaymentContractOption | null;
  confirmedTotalBalance: number | null;
  autoSelectedId: string;
  requiresExplicitChoice: boolean;
  hasPayableContract: boolean;
}

function hasValidDateRange(c: RecordPaymentContractOption): c is RecordPaymentContractOption & {
  startDate: string;
  endDate: string;
} {
  return Boolean(
    c.startDate &&
      /^\d{4}-\d{2}-\d{2}/.test(c.startDate) &&
      c.endDate &&
      /^\d{4}-\d{2}-\d{2}/.test(c.endDate)
  );
}

function pickLatestByEndDate(
  items: RecordPaymentContractOption[]
): RecordPaymentContractOption | null {
  if (items.length === 0) return null;
  return [...items].sort((a, b) =>
    (b.endDate || "").localeCompare(a.endDate || "")
  )[0];
}

export function resolveContractSelectionState(
  contracts?: RecordPaymentContractOption[],
  todayIST?: string
): ResolvedContractSelectionState {
  if (contracts === undefined) {
    return {
      kind: "unavailable",
      workflowKind: "unavailable",
      unpaidKnownContracts: [],
      unknownBalanceContracts: [],
      paidContracts: [],
      suggestedRenewalContract: null,
      confirmedTotalBalance: null,
      autoSelectedId: "",
      requiresExplicitChoice: false,
      hasPayableContract: false,
    };
  }

  const unpaidKnownContracts: RecordPaymentContractOption[] = [];
  const unknownBalanceContracts: RecordPaymentContractOption[] = [];
  const paidContracts: RecordPaymentContractOption[] = [];

  for (const c of contracts) {
    if (!c.isBalanceKnown || c.currentDue === null || !Number.isFinite(c.currentDue)) {
      unknownBalanceContracts.push(c);
    } else if (c.currentDue > 0) {
      unpaidKnownContracts.push(c);
    } else {
      paidContracts.push(c);
    }
  }

  const kind: ResolvedContractSelectionState["kind"] =
    contracts.length === 0
      ? "no_contracts"
      : unpaidKnownContracts.length > 0
      ? "has_payable"
      : unknownBalanceContracts.length > 0
      ? "unknown_only"
      : "all_paid";

  let workflowKind: RecordPaymentWorkflowKind = "outstanding_dues";
  let suggestedRenewalContract: RecordPaymentContractOption | null = null;
  let confirmedTotalBalance: number | null = null;

  if (unpaidKnownContracts.length > 0) {
    workflowKind = "outstanding_dues";
    if (unknownBalanceContracts.length === 0) {
      confirmedTotalBalance =
        Math.round(
          unpaidKnownContracts.reduce((sum, c) => sum + (c.currentDue ?? 0), 0) * 100
        ) / 100;
    }
  } else if (unknownBalanceContracts.length > 0) {
    workflowKind = "unknown_balance_only";
    confirmedTotalBalance = null;
  } else if (contracts.length === 0) {
    workflowKind = "unassigned";
    confirmedTotalBalance = 0;
  } else {
    confirmedTotalBalance = 0;
    const referenceToday = todayIST || getTodayIST();
    let hasActiveOrUpcoming = false;
    const expiringPaid: RecordPaymentContractOption[] = [];
    const expiredPaid: RecordPaymentContractOption[] = [];

    for (const c of paidContracts) {
      if (!hasValidDateRange(c)) {
        hasActiveOrUpcoming = true;
        continue;
      }
      const lifecycle = classifyMembershipLifecycle({
        status: c.status,
        startDate: c.startDate.slice(0, 10),
        endDate: c.endDate.slice(0, 10),
        todayIST: referenceToday,
      });

      if (lifecycle.status === "active" || lifecycle.status === "upcoming") {
        hasActiveOrUpcoming = true;
      } else if (lifecycle.status === "expiring") {
        expiringPaid.push(c);
      } else if (lifecycle.status === "expired") {
        expiredPaid.push(c);
      } else if (lifecycle.status === "frozen") {
        hasActiveOrUpcoming = true;
      }
    }

    if (hasActiveOrUpcoming) {
      workflowKind = "active_paid";
    } else if (expiringPaid.length > 0) {
      workflowKind = "expiring_paid";
      suggestedRenewalContract = pickLatestByEndDate(expiringPaid);
    } else if (expiredPaid.length > 0) {
      workflowKind = "expired_paid";
      suggestedRenewalContract = pickLatestByEndDate(expiredPaid);
    } else {
      workflowKind = "active_paid";
    }
  }

  return {
    kind,
    workflowKind,
    unpaidKnownContracts,
    unknownBalanceContracts,
    paidContracts,
    suggestedRenewalContract,
    confirmedTotalBalance,
    autoSelectedId: unpaidKnownContracts.length === 1 ? unpaidKnownContracts[0].id : "",
    requiresExplicitChoice: unpaidKnownContracts.length > 1,
    hasPayableContract: unpaidKnownContracts.length > 0,
  };
}

function formatContractRange(startDate?: string | null, endDate?: string | null): string {
  const fmt = (raw?: string | null) => {
    if (!raw || !/^\d{4}-\d{2}-\d{2}/.test(raw)) return null;
    const [y, m, d] = raw.slice(0, 10).split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  };
  const s = fmt(startDate);
  const e = fmt(endDate);
  if (s && e) return `${s} – ${e}`;
  return s || e || "";
}

function formatCleanAmount(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace(/\.?0+$/, "");
}

interface RecordPaymentModalProps {
  gymId: string;
  branches: { id: string; name: string }[];
  members: RecordPaymentMemberOption[];
  renderTrigger?: (open: () => void) => React.ReactNode;
  controlledOpen?: boolean;
  onControlledClose?: () => void;
  hideTrigger?: boolean;
  initialMemberId?: string;
  initialMembershipId?: string | null;
  initialAmount?: string;
  canAssignMembership?: boolean;
  canRenewMembership?: boolean;
  assignReturnTo?: string;
  contractsReadState?: "ready" | "loading" | "error" | "restricted";
  todayIST?: string;
  onSuccess?: (result: { memberId: string; amount: number }) => void;
}

type PaymentMethodValue =
  | "cash"
  | "upi"
  | "card"
  | "bank_transfer"
  | "cheque"
  | "other";

const PAYMENT_METHODS: readonly {
  value: PaymentMethodValue;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { value: "cash", label: "Cash", icon: Banknote },
  { value: "upi", label: "UPI", icon: QrCode },
  { value: "card", label: "Card", icon: CreditCard },
  { value: "bank_transfer", label: "Bank Transfer", icon: Landmark },
  { value: "cheque", label: "Cheque", icon: FileSpreadsheet },
  { value: "other", label: "Other", icon: MoreHorizontal },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function RecordPaymentModal(props: RecordPaymentModalProps) {
  const instanceKey =
    props.controlledOpen !== undefined
      ? `${props.initialMemberId || "none"}-${props.initialMembershipId || "none"}-${props.initialAmount || ""}-${props.controlledOpen}`
      : "uncontrolled";
  return <RecordPaymentModalInner key={instanceKey} {...props} />;
}

function RecordPaymentModalInner({
  gymId,
  branches,
  members,
  renderTrigger,
  controlledOpen,
  onControlledClose,
  hideTrigger = false,
  initialMemberId,
  initialMembershipId = null,
  initialAmount = "",
  canAssignMembership = false,
  canRenewMembership = false,
  assignReturnTo,
  contractsReadState = "ready",
  todayIST,
  onSuccess,
}: RecordPaymentModalProps) {
  const router = useRouter();
  const effectiveTodayIST = todayIST || getTodayIST();
  const isControlled = controlledOpen !== undefined;
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = isControlled ? controlledOpen : internalOpen;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waReceiptUrl, setWaReceiptUrl] = useState<string | null>(null);

  const [memberId, setMemberId] = useState(
    initialMemberId || members[0]?.id || ""
  );
  const [memberQuery, setMemberQuery] = useState("");
  const [memberDropdownOpen, setMemberDropdownOpen] = useState(false);
  const memberPickerRef = useRef<HTMLDivElement>(null);
  const memberDropdownOpenRef = useRef(false);
  const paymentIdemKeyRef = useRef<string | null>(null);
  const paymentIdemDraftRef = useRef<string | null>(null);

  const [amount, setAmount] = useState<string>(initialAmount);
  const [selectedMembershipId, setSelectedMembershipId] = useState<string>(() => {
    const startMemberId = initialMemberId || members[0]?.id || "";
    if (initialMembershipId && startMemberId === initialMemberId) {
      return initialMembershipId;
    }
    const startMember = members.find((m) => m.id === startMemberId);
    return resolveContractSelectionState(startMember?.contracts, effectiveTodayIST).autoSelectedId;
  });
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodValue>("cash");
  const [paymentDate, setPaymentDate] = useState<string>(getTodayIST());
  const [notes, setNotes] = useState<string>("");
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);
  const [pendingAssignHref, setPendingAssignHref] = useState<string | null>(null);

  const selectedMember = useMemo(
    () => members.find((m) => m.id === memberId) || null,
    [members, memberId]
  );
  const branchId = selectedMember?.branchId || branches[0]?.id || "";

  const memberContracts = selectedMember?.contracts;
  const hasContractMetadata = memberContracts !== undefined;
  const contractState = useMemo(
    () => resolveContractSelectionState(memberContracts, effectiveTodayIST),
    [memberContracts, effectiveTodayIST]
  );

  const isMembershipLockedByCaller = Boolean(
    initialMembershipId && memberId === initialMemberId
  );

  const effectiveMembershipId = useMemo(() => {
    if (isMembershipLockedByCaller) {
      return initialMembershipId || "";
    }
    if (!hasContractMetadata) {
      return "";
    }
    if (
      selectedMembershipId &&
      contractState.unpaidKnownContracts.some((c) => c.id === selectedMembershipId)
    ) {
      return selectedMembershipId;
    }
    return contractState.autoSelectedId;
  }, [
    isMembershipLockedByCaller,
    initialMembershipId,
    hasContractMetadata,
    selectedMembershipId,
    contractState,
  ]);

  const selectedContract = useMemo(() => {
    if (!hasContractMetadata || !effectiveMembershipId) return null;
    return (memberContracts || []).find((c) => c.id === effectiveMembershipId) || null;
  }, [hasContractMetadata, memberContracts, effectiveMembershipId]);

  const isContractReadBlocked =
    contractsReadState === "error" ||
    contractsReadState === "loading" ||
    (!isMembershipLockedByCaller &&
      (contractsReadState === "restricted" || !hasContractMetadata));

  const isPaymentBlockedByContracts =
    isContractReadBlocked ||
    (hasContractMetadata &&
      !isMembershipLockedByCaller &&
      !contractState.hasPayableContract);

  const hasUnsavedChanges = Boolean(amount.trim() || notes.trim());

  function buildMembershipsHandoffHref(params: {
    action: "assign" | "renew";
    targetMemberId: string;
    targetMembershipId?: string;
  }): string {
    const query = new URLSearchParams({
      action: params.action,
      memberId: params.targetMemberId,
    });
    if (params.action === "renew" && params.targetMembershipId) {
      query.set("membershipId", params.targetMembershipId);
    }
    const safeReturnTo = assignReturnTo
      ? validatePaymentsReturnTo(assignReturnTo, gymId)
      : null;
    if (safeReturnTo) {
      query.set("returnTo", safeReturnTo);
    }
    return `/app/${gymId}/memberships?${query.toString()}`;
  }

  function handleNavigateToHandoff(href: string) {
    if (hasUnsavedChanges && !showUnsavedConfirm) {
      setPendingAssignHref(href);
      setShowUnsavedConfirm(true);
      return;
    }
    setShowUnsavedConfirm(false);
    setPendingAssignHref(null);
    if (isControlled) {
      onControlledClose?.();
    } else {
      setInternalOpen(false);
    }
    router.push(href);
  }

  const blockedFooterAction = useMemo(() => {
    if (!isPaymentBlockedByContracts || !selectedMember) return null;
    if (contractState.workflowKind === "unassigned" && canAssignMembership) {
      return {
        label: `Assign membership to ${selectedMember.fullName}`,
        href: buildMembershipsHandoffHref({
          action: "assign",
          targetMemberId: selectedMember.id,
        }),
      };
    }
    if (
      (contractState.workflowKind === "expired_paid" ||
        contractState.workflowKind === "expiring_paid") &&
      canRenewMembership &&
      contractState.suggestedRenewalContract
    ) {
      return {
        label: `Renew membership for ${selectedMember.fullName}`,
        href: buildMembershipsHandoffHref({
          action: "renew",
          targetMemberId: selectedMember.id,
          targetMembershipId: contractState.suggestedRenewalContract.id,
        }),
      };
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isPaymentBlockedByContracts,
    selectedMember,
    contractState.workflowKind,
    contractState.suggestedRenewalContract,
    canAssignMembership,
    canRenewMembership,
    assignReturnTo,
    gymId,
  ]);

  const filteredMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return members;
    const digitsQuery = q.replace(/\D/g, "");
    return members.filter((m) => {
      const nameMatch = m.fullName.toLowerCase().includes(q);
      const phoneMatch =
        m.phone.toLowerCase().includes(q) ||
        (digitsQuery.length > 0 &&
          m.phone.replace(/\D/g, "").includes(digitsQuery));
      return nameMatch || phoneMatch;
    });
  }, [members, memberQuery]);

  const paymentMethodOptions = useMemo(
    () =>
      PAYMENT_METHODS.map((m) => {
        const Icon = m.icon;
        return {
          value: m.value,
          label: m.label,
          icon: <Icon className="w-3.5 h-3.5" aria-hidden="true" />,
        };
      }),
    []
  );

  useEffect(() => {
    memberDropdownOpenRef.current = memberDropdownOpen;
  });

  // Close member dropdown on outside click
  useEffect(() => {
    if (!memberDropdownOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (
        memberPickerRef.current &&
        !memberPickerRef.current.contains(e.target as Node)
      ) {
        setMemberDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [memberDropdownOpen]);

  function handleOpen() {
    paymentIdemKeyRef.current = null;
    paymentIdemDraftRef.current = null;
    setError(null);
    setWaReceiptUrl(null);
    setMemberQuery("");
    setMemberDropdownOpen(false);
    if (!memberId && members[0]?.id) {
      setMemberId(members[0].id);
      const nextState = resolveContractSelectionState(members[0]?.contracts, effectiveTodayIST);
      setSelectedMembershipId(nextState.autoSelectedId);
    }
    if (!isControlled) {
      setInternalOpen(true);
    }
  }

  function handleClose() {
    if (loading) return;
    if (hasUnsavedChanges && !showUnsavedConfirm) {
      setPendingAssignHref(null);
      setShowUnsavedConfirm(true);
      return;
    }
    paymentIdemKeyRef.current = null;
    paymentIdemDraftRef.current = null;
    setShowUnsavedConfirm(false);
    setPendingAssignHref(null);
    if (isControlled) {
      onControlledClose?.();
    } else {
      setInternalOpen(false);
    }
    setWaReceiptUrl(null);
    setMemberDropdownOpen(false);
    setMemberQuery("");
    setAmount("");
    setNotes("");
    setError(null);
    setTimeout(() => {
      startTransition(() => {
        router.refresh();
      });
    }, 200);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setWaReceiptUrl(null);

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setError("Please enter a valid payment amount");
      return;
    }

    if (!memberId) {
      setError("Please select a gym member");
      return;
    }

    const scopedMembershipId = isMembershipLockedByCaller
      ? initialMembershipId || null
      : effectiveMembershipId || null;

    if (contractsReadState === "loading") {
      setError("Membership contract balances are still loading. Please wait a moment.");
      return;
    }
    if (contractsReadState === "error") {
      setError(
        "Unable to load membership contract balances. Retry before recording a payment."
      );
      return;
    }
    if (!isMembershipLockedByCaller && (contractsReadState === "restricted" || !hasContractMetadata)) {
      setError(
        "Contract balance verification is required before recording a membership payment."
      );
      return;
    }

    if (hasContractMetadata && !isMembershipLockedByCaller) {
      if (!contractState.hasPayableContract) {
        setError(
          contractState.unknownBalanceContracts.length > 0
            ? "No contract with a confirmed balance due. Unknown-balance imported contracts cannot accept direct payments."
            : "All recorded contracts for this member are fully paid."
        );
        return;
      }
      if (!scopedMembershipId) {
        setError("Please select the membership contract to apply this payment to.");
        return;
      }
      if (
        !selectedContract ||
        !selectedContract.isBalanceKnown ||
        selectedContract.currentDue === null
      ) {
        setError("Cannot record payment against a contract with an unknown opening balance.");
        return;
      }
      if (selectedContract.currentDue <= 0) {
        setError("Selected contract has no remaining balance due.");
        return;
      }
      if (numAmount > selectedContract.currentDue + 0.001) {
        setError(
          `Payment amount exceeds outstanding dues (₹${selectedContract.currentDue.toLocaleString("en-IN")} remaining).`
        );
        return;
      }
    }

    if (!scopedMembershipId) {
      setError("Please select the membership contract to apply this payment to.");
      return;
    }

    const draftSignature = `${memberId}|${scopedMembershipId}|${numAmount}|${paymentMethod}|${paymentDate}|${notes.trim()}`;
    if (!paymentIdemKeyRef.current || paymentIdemDraftRef.current !== draftSignature) {
      paymentIdemKeyRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      paymentIdemDraftRef.current = draftSignature;
    }

    setLoading(true);

    let res;
    try {
      res = await recordPaymentAction({
        gymId,
        branchId,
        memberId,
        membershipId: scopedMembershipId,
        amount: numAmount,
        paymentMethod,
        paymentDate,
        notes: notes || null,
        paymentStatus: "paid",
        idempotencyKey: paymentIdemKeyRef.current,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record payment");
      setLoading(false);
      return;
    }

    if (!res || !res.success) {
      setError(res?.error || "Failed to record payment");
      setLoading(false);
      return;
    }

    paymentIdemKeyRef.current = null;
    paymentIdemDraftRef.current = null;
    setLoading(false);
    onSuccess?.({ memberId, amount: numAmount });

    if (res.receiptUrl) {
      setWaReceiptUrl(res.receiptUrl);
    } else {
      if (isControlled) {
        onControlledClose?.();
      } else {
        setInternalOpen(false);
      }
      setAmount("");
      setNotes("");
      setTimeout(() => {
        startTransition(() => {
          router.refresh();
        });
      }, 200);
    }
  }

  const confirmedDue =
    selectedContract &&
    selectedContract.isBalanceKnown &&
    selectedContract.currentDue !== null &&
    selectedContract.currentDue > 0
      ? selectedContract.currentDue
      : null;

  return (
    <>
      {!hideTrigger &&
        (renderTrigger ? (
          renderTrigger(handleOpen)
        ) : (
          <button
            type="button"
            onClick={handleOpen}
            className="h-11 md:h-10 flex items-center justify-center gap-2 px-4 bg-primary hover:bg-primary-hover text-primary-foreground rounded-[10px] text-sm font-semibold shadow-[var(--shadow-card)] transition-colors active:scale-[0.98] w-full sm:w-auto cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="w-4 h-4" />
            Record Payment
          </button>
        ))}

      <ResponsiveDialog
        isOpen={isOpen}
        onRequestClose={handleClose}
        preventClose={loading}
        title="Record Payment"
        subtitle="Record a payment received from a gym member."
        icon={<Wallet className="w-4 h-4 md:w-[18px] md:h-[18px]" aria-hidden="true" />}
        maxWidthClass="md:max-w-[520px]"
        showUnsavedConfirm={showUnsavedConfirm}
        onConfirmDiscard={() => {
          const href = pendingAssignHref;
          setShowUnsavedConfirm(false);
          setPendingAssignHref(null);
          paymentIdemKeyRef.current = null;
          paymentIdemDraftRef.current = null;
          setAmount("");
          setNotes("");
          setError(null);
          if (isControlled) {
            onControlledClose?.();
          } else {
            setInternalOpen(false);
          }
          if (href) {
            router.push(href);
          }
        }}
        onCancelDiscard={() => {
          setShowUnsavedConfirm(false);
          setPendingAssignHref(null);
        }}
        onEscapeKeyDown={(e) => {
          if (memberDropdownOpenRef.current) {
            e.preventDefault();
            setMemberDropdownOpen(false);
          }
        }}
        footer={
          waReceiptUrl ? (
            <button
              type="button"
              onClick={handleClose}
              className="w-full sm:w-auto min-h-[44px] md:min-h-0 md:h-10 px-5 rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Done &amp; Close
            </button>
          ) : isPaymentBlockedByContracts ? (
            <div className="flex flex-wrap items-center justify-end gap-2.5 w-full">
              <button
                type="button"
                onClick={handleClose}
                disabled={loading}
                className="shrink-0 min-h-[44px] md:min-h-0 md:h-10 px-4 py-2 text-sm font-semibold text-foreground bg-card hover:bg-hover border border-border-strong rounded-[10px] transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Close
              </button>
              {contractsReadState === "error" && (
                <button
                  type="button"
                  onClick={() => startTransition(() => router.refresh())}
                  disabled={loading}
                  className="shrink-0 min-h-[44px] md:min-h-[40px] px-4 py-2 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-[var(--shadow-card)] transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
                >
                  Retry
                </button>
              )}
              {contractsReadState !== "error" && blockedFooterAction && (
                <button
                  type="button"
                  onClick={() => handleNavigateToHandoff(blockedFooterAction.href)}
                  disabled={loading}
                  className="min-w-0 max-w-full min-h-[44px] md:min-h-[40px] px-4 py-2 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-[var(--shadow-card)] transition-colors cursor-pointer disabled:opacity-50 text-left break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
                >
                  <span className="min-w-0 break-words">{blockedFooterAction.label}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2.5 w-full">
              <button
                type="button"
                onClick={handleClose}
                disabled={loading}
                className="flex-1 sm:flex-initial sm:min-w-[100px] min-h-[44px] md:min-h-0 md:h-10 px-4 py-2 text-sm font-semibold text-foreground bg-card hover:bg-hover border border-border-strong rounded-[10px] transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="record-payment-form"
                disabled={loading || members.length === 0 || isPaymentBlockedByContracts}
                className="flex-[1.5] sm:flex-1 min-h-[44px] md:min-h-0 md:h-10 flex items-center justify-center gap-2 px-5 py-2 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold rounded-[10px] shadow-[var(--shadow-card)] transition-colors disabled:opacity-50 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="w-4 h-4" aria-hidden="true" />
                )}
                <span>Record Payment</span>
              </button>
            </div>
          )
        }
      >
        {waReceiptUrl ? (
          <div className="py-5 text-center space-y-5">
            <div className="mx-auto w-14 h-14 bg-success-bg text-success-foreground border border-success-border rounded-full flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base md:text-lg font-bold text-foreground">
                Payment Recorded Successfully!
              </h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                Send the official digital receipt directly to{" "}
                <span className="font-semibold text-foreground">
                  {selectedMember?.fullName}
                </span>
                &apos;s WhatsApp
              </p>
            </div>
            <div className="pt-1 max-w-sm w-full mx-auto">
              <a
                href={waReceiptUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] md:min-h-0 md:h-10 py-2 flex items-center justify-center gap-2 w-full px-4 bg-[#15803D] hover:bg-[#166534] text-white rounded-[10px] text-sm font-semibold transition-colors shadow-[var(--shadow-card)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>Send Receipt via WhatsApp</span>
              </a>
            </div>
          </div>
        ) : (
          <form id="record-payment-form" onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="p-3 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[10px] text-xs md:text-sm font-medium"
              >
                {error}
              </div>
            )}

            {/* 1. Member (Inline Search + In-Flow Listbox) */}
            <div ref={memberPickerRef} className="relative">
              <label
                htmlFor="record-payment-member-search"
                className="block text-sm font-medium text-foreground mb-1.5"
              >
                Member
                <span className="ml-0.5 text-destructive-foreground" aria-hidden="true">
                  *
                </span>
              </label>

              {members.length === 0 ? (
                <div className="text-xs md:text-sm text-warning-foreground bg-warning-bg p-3 rounded-[10px] border border-warning-border font-medium">
                  No active members enrolled yet. Please add a member first.
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search
                      className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="record-payment-member-search"
                      type="text"
                      value={
                        memberDropdownOpen
                          ? memberQuery
                          : selectedMember
                            ? `${selectedMember.fullName} (${selectedMember.phone})`
                            : ""
                      }
                      onFocus={() => {
                        setMemberDropdownOpen(true);
                        setMemberQuery("");
                      }}
                      onKeyDown={(e) => {
                        // Prevent Enter from prematurely submitting #record-payment-form while searching
                        if (e.key === "Enter") {
                          e.preventDefault();
                        }
                      }}
                      onChange={(e) => {
                        setMemberQuery(e.target.value);
                        if (!memberDropdownOpen) {
                          setMemberDropdownOpen(true);
                        }
                      }}
                      placeholder="Search by member name or phone"
                      role="combobox"
                      aria-expanded={memberDropdownOpen}
                      aria-controls="record-payment-member-listbox"
                      aria-haspopup="listbox"
                      autoComplete="off"
                      className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-10 pr-11 md:pr-10 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                    />
                    <button
                      type="button"
                      aria-label="Toggle member list"
                      onClick={() => setMemberDropdownOpen((prev) => !prev)}
                      className="absolute right-0.5 md:right-1 top-1/2 -translate-y-1/2 w-10 h-10 md:w-8 md:h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors cursor-pointer"
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform motion-reduce:transition-none ${
                          memberDropdownOpen ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  {/* Selected Member Summary Row */}
                  {selectedMember && !memberDropdownOpen && (
                    <div className="mt-2 flex items-center gap-2.5 px-3 py-2 rounded-[10px] bg-card-elevated border border-border/80">
                      {selectedMember.avatarUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={selectedMember.avatarUrl}
                          alt={selectedMember.fullName}
                          className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-primary/10 text-primary border border-primary/25 flex items-center justify-center text-xs font-semibold shrink-0">
                          {getInitials(selectedMember.fullName)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-foreground truncate">
                          {selectedMember.fullName}
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums truncate">
                          {selectedMember.phone}
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-primary bg-primary/10 border border-primary/25 px-2 py-0.5 rounded-full shrink-0">
                        Selected
                      </span>
                    </div>
                  )}

                  {/* In-Flow Results Listbox */}
                  {memberDropdownOpen && (
                    <div
                      id="record-payment-member-listbox"
                      role="listbox"
                      aria-label="Members"
                      className="mt-1.5 max-h-56 overflow-y-auto overscroll-contain bg-popover text-popover-foreground border border-border rounded-[12px] shadow-[var(--shadow-card)] p-1.5 space-y-0.5"
                    >
                      {filteredMembers.length === 0 ? (
                        <div className="px-3 py-5 text-center text-xs text-muted-foreground">
                          No members match &ldquo;{memberQuery}&rdquo;
                        </div>
                      ) : (
                        filteredMembers.map((m) => {
                          const isSelected = m.id === memberId;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                setMemberId(m.id);
                                const nextState = resolveContractSelectionState(
                                  m.contracts,
                                  effectiveTodayIST
                                );
                                setSelectedMembershipId(nextState.autoSelectedId);
                                setError(null);
                                setMemberDropdownOpen(false);
                                setMemberQuery("");
                              }}
                              className={`w-full min-h-[44px] md:min-h-0 flex items-center gap-2.5 px-2.5 py-2 rounded-[9px] text-left transition-colors cursor-pointer ${
                                isSelected
                                  ? "bg-primary/10 text-foreground"
                                  : "hover:bg-hover text-foreground"
                              }`}
                            >
                              {m.avatarUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={m.avatarUrl}
                                  alt={m.fullName}
                                  className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-full bg-accent text-accent-foreground border border-border/80 flex items-center justify-center text-xs font-bold shrink-0">
                                  {getInitials(m.fullName)}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold truncate">
                                  {m.fullName}
                                </div>
                                <div className="text-xs text-muted-foreground tabular-nums truncate">
                                  {m.phone}
                                </div>
                              </div>
                              {isSelected && (
                                <Check className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Read State Guards (loading / error / restricted / unavailable) */}
            {contractsReadState === "loading" && (
              <div
                role="status"
                className="rounded-[10px] border border-border bg-card-elevated px-3.5 py-3 text-xs sm:text-sm font-medium text-muted-foreground flex items-center gap-2"
              >
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                <span>Loading membership contract balances…</span>
              </div>
            )}

            {contractsReadState === "error" && (
              <div
                role="alert"
                className="rounded-[10px] border border-destructive-border bg-destructive-bg px-3.5 py-3 text-xs sm:text-sm font-medium text-destructive-foreground space-y-1.5"
              >
                <p>
                  Unable to load membership contract balances. Retry before recording a payment.
                </p>
              </div>
            )}

            {contractsReadState === "ready" &&
              !isMembershipLockedByCaller &&
              !hasContractMetadata && (
                <div
                  role="alert"
                  className="rounded-[10px] border border-warning-border bg-warning-bg px-3.5 py-3 text-xs sm:text-sm font-medium text-warning-foreground"
                >
                  Contract balance data is unavailable for this member. Reload before recording a payment.
                </div>
              )}

            {contractsReadState === "restricted" && !isMembershipLockedByCaller && (
              <div
                role="status"
                className="rounded-[10px] border border-warning-border bg-warning-bg px-3.5 py-3 text-xs sm:text-sm font-medium text-warning-foreground"
              >
                Contract balance verification requires Manager, Partner, or Owner access. Confirm the member&apos;s contract before recording a payment.
              </div>
            )}

            {/* 2. Membership Contract Selector (State 5: Outstanding dues) */}
            {contractsReadState === "ready" &&
              hasContractMetadata &&
              !isMembershipLockedByCaller &&
              contractState.hasPayableContract &&
              (memberContracts?.length || 0) > 0 && (
                <FormField
                  label="Membership contract"
                  htmlFor="record-payment-membership"
                  required
                >
                  <NativeSelect
                    id="record-payment-membership"
                    aria-label="Membership contract"
                    value={effectiveMembershipId}
                    onChange={(e) => {
                      setSelectedMembershipId(e.target.value);
                      setError(null);
                    }}
                  >
                    <option value="" disabled>
                      {contractState.requiresExplicitChoice
                        ? "Select unpaid contract…"
                        : "Select contract"}
                    </option>
                    {(memberContracts || []).map((c) => {
                      const isUnknown = !c.isBalanceKnown || c.currentDue === null;
                      const isPaid = !isUnknown && (c.currentDue ?? 0) <= 0;
                      const range = formatContractRange(c.startDate, c.endDate);
                      const statusText = isUnknown
                        ? "Unknown balance (cannot collect)"
                        : isPaid
                          ? "Paid (₹0 due)"
                          : `₹${(c.currentDue ?? 0).toLocaleString("en-IN")} due`;
                      return (
                        <option key={c.id} value={c.id} disabled={isUnknown || isPaid}>
                          {c.planName}
                          {c.isImported ? " · Imported" : ""} — {range ? `${range} · ` : ""}
                          {statusText}
                        </option>
                      );
                    })}
                  </NativeSelect>

                  {/* Calm Contract Balance Strip */}
                  {confirmedDue !== null && (
                    <div className="mt-2 rounded-[10px] border border-border/80 bg-card-elevated px-3 py-2 flex items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="text-muted-foreground">
                        {contractState.unpaidKnownContracts.length === 1
                          ? "Auto-selected unpaid contract"
                          : "Selected contract"}
                      </span>
                      <span className="font-semibold text-foreground">
                        ₹{confirmedDue.toLocaleString("en-IN")} remaining
                      </span>
                    </div>
                  )}

                  {contractState.unknownBalanceContracts.length > 0 && (
                    <p className="mt-1.5 text-xs font-medium text-warning-foreground bg-warning-bg border border-warning-border rounded-[10px] px-3 py-2">
                      {contractState.unknownBalanceContracts.length === 1
                        ? "1 imported contract has an unknown opening balance and cannot accept direct payments."
                        : `${contractState.unknownBalanceContracts.length} imported contracts have unknown opening balances and cannot accept direct payments.`}
                    </p>
                  )}
                </FormField>
              )}

            {/* Exceptional State: Unknown Opening Balance Only */}
            {contractsReadState === "ready" &&
              hasContractMetadata &&
              !isMembershipLockedByCaller &&
              contractState.workflowKind === "unknown_balance_only" && (
                <div
                  role="status"
                  className="rounded-[10px] border border-warning-border bg-warning-bg px-3.5 py-3 text-xs sm:text-sm font-medium text-warning-foreground break-words leading-snug"
                >
                  {contractState.unknownBalanceContracts.length === 1
                    ? "1 imported contract has an unknown opening balance and cannot accept direct payments."
                    : `${contractState.unknownBalanceContracts.length} imported contracts have unknown opening balances and cannot accept direct payments.`}
                </div>
              )}

            {/* State 1: Expired and fully paid */}
            {contractsReadState === "ready" &&
              hasContractMetadata &&
              !isMembershipLockedByCaller &&
              selectedMember &&
              contractState.workflowKind === "expired_paid" && (
                <div
                  role="status"
                  className="rounded-[10px] border border-border bg-card-elevated px-3.5 py-3 space-y-1.5"
                >
                  <p className="text-xs sm:text-sm font-medium text-foreground break-words leading-snug">
                    {selectedMember.fullName}&apos;s previous membership has expired and is fully paid.
                  </p>
                  {contractState.suggestedRenewalContract && (
                    <p className="text-xs text-muted-foreground tabular-nums break-words">
                      {contractState.suggestedRenewalContract.planName}
                      {formatContractRange(
                        contractState.suggestedRenewalContract.startDate,
                        contractState.suggestedRenewalContract.endDate
                      )
                        ? ` · ${formatContractRange(
                            contractState.suggestedRenewalContract.startDate,
                            contractState.suggestedRenewalContract.endDate
                          )}`
                        : ""}
                    </p>
                  )}
                </div>
              )}

            {/* State 2: Expiring soon and fully paid */}
            {contractsReadState === "ready" &&
              hasContractMetadata &&
              !isMembershipLockedByCaller &&
              selectedMember &&
              contractState.workflowKind === "expiring_paid" && (
                <div
                  role="status"
                  className="rounded-[10px] border border-border bg-card-elevated px-3.5 py-3 space-y-1.5"
                >
                  <p className="text-xs sm:text-sm font-medium text-foreground break-words leading-snug">
                    {selectedMember.fullName}&apos;s current membership is fully paid and is expiring soon.
                  </p>
                  {contractState.suggestedRenewalContract && (
                    <p className="text-xs text-muted-foreground tabular-nums break-words">
                      {contractState.suggestedRenewalContract.planName}
                      {formatContractRange(
                        contractState.suggestedRenewalContract.startDate,
                        contractState.suggestedRenewalContract.endDate
                      )
                        ? ` · ${formatContractRange(
                            contractState.suggestedRenewalContract.startDate,
                            contractState.suggestedRenewalContract.endDate
                          )}`
                        : ""}
                    </p>
                  )}
                </div>
              )}

            {/* State 3: Unassigned */}
            {contractsReadState === "ready" &&
              hasContractMetadata &&
              !isMembershipLockedByCaller &&
              selectedMember &&
              contractState.workflowKind === "unassigned" && (
                <div
                  role="status"
                  className="rounded-[10px] border border-border bg-card-elevated px-3.5 py-3"
                >
                  <p className="text-xs sm:text-sm font-medium text-foreground break-words leading-snug">
                    {selectedMember.fullName} doesn&apos;t have a membership plan yet.
                  </p>
                </div>
              )}

            {/* State 4: Active and fully paid */}
            {contractsReadState === "ready" &&
              hasContractMetadata &&
              !isMembershipLockedByCaller &&
              contractState.workflowKind === "active_paid" && (
                <div
                  role="status"
                  className="rounded-[10px] border border-info-border bg-info-bg px-3.5 py-3 space-y-2"
                >
                  <p className="text-xs sm:text-sm font-medium text-info-foreground break-words leading-snug">
                    All recorded contracts for this member are fully paid.
                  </p>
                  <div className="flex items-center justify-between gap-2 text-xs tabular-nums border-t border-info-border/60 pt-2">
                    <span className="text-info-foreground/90">Outstanding balance</span>
                    <span className="font-semibold text-info-foreground">₹0</span>
                  </div>
                </div>
              )}

            {/* 3–5. Payment fields (hidden when confirmed non-payable contract state prevents payment) */}
            {!isPaymentBlockedByContracts && (
              <>
            {/* 3. Amount Collected + Payment Date */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <FormField
                label="Amount collected"
                htmlFor="record-payment-amount"
                required
                hint={
                  confirmedDue !== null ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAmount(formatCleanAmount(confirmedDue));
                        setError(null);
                      }}
                      className="text-[11px] font-semibold text-primary bg-primary/10 hover:bg-primary/15 border border-primary/25 px-2 py-0.5 rounded-full tabular-nums transition-colors cursor-pointer"
                    >
                      Full due (₹{confirmedDue.toLocaleString("en-IN")})
                    </button>
                  ) : undefined
                }
              >
                <CurrencyInput
                  id="record-payment-amount"
                  min={0}
                  placeholder="0"
                  required
                  value={amount}
                  showStepper
                  stepAmount={100}
                  minAmount={0}
                  maxAmount={
                    confirmedDue !== null &&
                    hasContractMetadata &&
                    !isMembershipLockedByCaller
                      ? confirmedDue
                      : undefined
                  }
                  onValueChange={(nextValue) => {
                    setAmount(nextValue);
                    if (error) {
                      setError(null);
                    }
                  }}
                />
              </FormField>

              <FormField label="Payment date" htmlFor="record-payment-date" required>
                <DateInput
                  id="record-payment-date"
                  dateConstraint="operational"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  aria-label="Payment date"
                />
              </FormField>
            </div>

            {/* 4. Payment Method (Accessible Radio Chip Group) */}
            <FormField label="Payment method" required>
              <RadioChipGroup
                name="record-payment-method"
                value={paymentMethod}
                onChange={setPaymentMethod}
                options={paymentMethodOptions}
                ariaLabel="Payment method"
                columnsClass="grid-cols-2 sm:grid-cols-3"
              />
            </FormField>

            {/* 5. Notes */}
            <FormField
              label="Notes"
              htmlFor="record-payment-notes"
              optional
              rightMeta={`${notes.length} / 500`}
            >
              <TextArea
                id="record-payment-notes"
                rows={2}
                maxLength={500}
                placeholder="Add a note"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </FormField>
              </>
            )}
          </form>
        )}
      </ResponsiveDialog>
    </>
  );
}
