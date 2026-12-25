"use client";

import { useState, useEffect, useMemo, useRef, startTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Plus,
  X,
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
} from "lucide-react";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { recordPaymentAction } from "@/lib/actions/payments";
import { formatDate, getTodayIST } from "@/lib/utils";

export interface RecordPaymentMemberOption {
  id: string;
  fullName: string;
  phone: string;
  branchId: string;
  avatarUrl?: string | null;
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
  onSuccess,
}: RecordPaymentModalProps) {
  const router = useRouter();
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
  const paymentIdemKeyRef = useRef<string | null>(null);
  const paymentIdemDraftRef = useRef<string | null>(null);

  const [amount, setAmount] = useState<string>(initialAmount);
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodValue>("cash");
  const [paymentDate, setPaymentDate] = useState<string>(getTodayIST());
  const [notes, setNotes] = useState<string>("");

  const selectedMember = useMemo(
    () => members.find((m) => m.id === memberId) || null,
    [members, memberId]
  );
  const branchId = selectedMember?.branchId || branches[0]?.id || "";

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

  // Body scroll lock & Escape key handling
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (memberDropdownOpen) {
          setMemberDropdownOpen(false);
          return;
        }
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, memberDropdownOpen]);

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
    }
    if (!isControlled) {
      setInternalOpen(true);
    }
  }

  function handleClose() {
    if (loading) return;
    paymentIdemKeyRef.current = null;
    paymentIdemDraftRef.current = null;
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

    const scopedMembershipId =
      initialMembershipId && memberId === initialMemberId
        ? initialMembershipId
        : null;

    const draftSignature = `${memberId}|${scopedMembershipId || ""}|${numAmount}|${paymentMethod}|${paymentDate}|${notes.trim()}`;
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

  const modalContent = (() => {
    if (!isOpen || typeof document === "undefined") return null;
    const parsedPreviewAmount = parseFloat(amount);
    const hasValidPreviewAmount =
      Number.isFinite(parsedPreviewAmount) && parsedPreviewAmount > 0;
    const selectedMethodLabel =
      PAYMENT_METHODS.find((m) => m.value === paymentMethod)?.label ||
      paymentMethod;
    const formattedPreviewDate =
      paymentDate && !Number.isNaN(new Date(paymentDate).getTime())
        ? formatDate(paymentDate)
        : "Not set";
    const isReadyToRecord =
      Boolean(selectedMember) && hasValidPreviewAmount && Boolean(paymentDate);
    const readinessHint = !selectedMember
      ? "Select a gym member to continue."
      : !hasValidPreviewAmount
      ? "Enter an amount greater than ₹0 to record."
      : !paymentDate
      ? "Select a valid payment date."
      : "Ready to record payment and generate receipt.";

    return createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-[2px] flex items-end md:items-center justify-center p-0 md:p-5 animate-in fade-in duration-150 motion-reduce:animate-none"
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-payment-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                handleClose();
              }
            }}
          >
            <div className="relative w-full max-h-[90dvh] md:max-h-[calc(100dvh-40px)] md:max-w-[92vw] lg:max-w-[740px] bg-card text-foreground border-t border-border md:border md:border-border/90 rounded-t-[20px] md:rounded-[14px] shadow-[var(--shadow-popover)] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 md:slide-in-from-bottom-0 md:zoom-in-[0.98] duration-150 motion-reduce:animate-none">
              {/* Mobile bottom-sheet handle indicator */}
              <div
                aria-hidden="true"
                className="md:hidden w-9 h-1 rounded-full bg-border-strong/70 mx-auto mt-2 mb-0.5 shrink-0"
              />

              {/* Shared Compact Header (mobile + tablet/desktop) */}
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 md:px-5 md:py-3.5 lg:px-6 lg:py-4 border-b border-border/80 bg-card shrink-0">
                <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
                  <div className="w-8 h-8 md:w-9 md:h-9 rounded-[10px] bg-accent text-accent-foreground border border-border/80 flex items-center justify-center shrink-0">
                    <Wallet className="w-4 h-4 md:w-[18px] md:h-[18px]" />
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="record-payment-title"
                      className="text-base sm:text-lg font-semibold leading-snug tracking-tight text-foreground truncate"
                    >
                      Record Payment
                    </h2>
                    <p className="text-sm font-normal leading-snug text-muted-foreground truncate mt-0.5">
                      Record a payment received from a gym member.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close Record Payment"
                  className="min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] md:h-[34px] md:w-[34px] -mr-1.5 md:-mr-1 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {waReceiptUrl ? (
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-7 lg:px-6 lg:py-8 text-center space-y-5 flex flex-col justify-center">
                  <div className="mx-auto w-14 h-14 bg-success-bg text-success-foreground border border-success-border rounded-full flex items-center justify-center">
                    <CheckCircle2 className="w-7 h-7" />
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
                  <div className="pt-1 flex flex-col gap-2.5 max-w-sm w-full mx-auto">
                    <a
                      href={waReceiptUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] md:min-h-0 md:h-10 py-2 flex items-center justify-center gap-2 w-full px-4 bg-[#15803D] hover:bg-[#166534] text-white rounded-[10px] text-sm font-semibold transition-colors shadow-[var(--shadow-card)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <WhatsAppIcon className="w-4 h-4 shrink-0" />
                      Send Receipt via WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={handleClose}
                      className="min-h-[44px] md:min-h-0 md:h-10 px-4 py-2 w-full rounded-[10px] border border-border-strong bg-card hover:bg-hover text-sm font-semibold text-foreground transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Done &amp; Close
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmit}
                  className="flex-1 flex flex-col min-h-0"
                >
                  {/* Scrollable Form Body */}
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 md:px-5 md:py-4 lg:px-6 lg:py-5 space-y-3.5 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border-strong/80 hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/50">
                    {error && (
                      <div
                        role="alert"
                        className="p-3 bg-destructive-bg border border-destructive-border text-destructive-foreground rounded-[10px] text-xs md:text-sm font-medium"
                      >
                        {error}
                      </div>
                    )}

                    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(240px,0.85fr)] gap-5 items-start">
                      {/* Left Column: Core Payment Fields */}
                      <div className="min-w-0 space-y-3.5">
                        {/* Searchable Member Selection */}
                        <div ref={memberPickerRef} className="relative">
                          <label
                            htmlFor="record-payment-member-search"
                            className="block text-sm font-medium text-foreground mb-1.5"
                          >
                            Member
                            <span className="ml-0.5 text-destructive-foreground">*</span>
                          </label>

                          {members.length === 0 ? (
                            <div className="text-xs md:text-sm text-warning-foreground bg-warning-bg p-3 rounded-[10px] border border-warning-border font-medium">
                              No active members enrolled yet. Please add a member
                              first.
                            </div>
                          ) : (
                            <>
                              <div className="relative">
                                <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                                  onClick={() =>
                                    setMemberDropdownOpen((prev) => !prev)
                                  }
                                  className="absolute right-0.5 md:right-1 top-1/2 -translate-y-1/2 w-10 h-10 md:w-8 md:h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors cursor-pointer"
                                >
                                  <ChevronDown
                                    className={`w-4 h-4 transition-transform motion-reduce:transition-none ${
                                      memberDropdownOpen ? "rotate-180" : ""
                                    }`}
                                  />
                                </button>
                              </div>

                              {/* Selected Member Summary Card (mobile/tablet only; desktop shows in right sticky summary card) */}
                              {selectedMember && !memberDropdownOpen && (
                                <div className="mt-2 lg:hidden flex items-center gap-2.5 px-3 py-2.5 rounded-[11px] bg-card-elevated border border-border">
                                  {selectedMember.avatarUrl ? (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img
                                      src={selectedMember.avatarUrl}
                                      alt={selectedMember.fullName}
                                      className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                                    />
                                  ) : (
                                    <div className="w-8 h-8 rounded-full bg-accent text-accent-foreground border border-border/80 flex items-center justify-center text-xs font-semibold shrink-0">
                                      {getInitials(selectedMember.fullName)}
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold text-foreground truncate">
                                      {selectedMember.fullName}
                                    </div>
                                    <div className="text-xs text-muted-foreground truncate">
                                      {selectedMember.phone}
                                    </div>
                                  </div>
                                  <span className="text-[11px] font-semibold text-accent-foreground bg-accent border border-border/80 px-2 py-0.5 rounded-full shrink-0">
                                    Selected
                                  </span>
                                </div>
                              )}

                              {/* Searchable Dropdown Listbox */}
                              {memberDropdownOpen && (
                                <div
                                  id="record-payment-member-listbox"
                                  role="listbox"
                                  aria-label="Members"
                                  className="absolute left-0 right-0 mt-1.5 max-h-56 overflow-y-auto overscroll-contain bg-popover text-popover-foreground border border-border rounded-[12px] shadow-[var(--shadow-popover)] z-30 p-1.5 space-y-0.5"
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
                                            setMemberDropdownOpen(false);
                                            setMemberQuery("");
                                          }}
                                          className={`w-full min-h-[44px] md:min-h-0 flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] text-left transition-colors cursor-pointer ${
                                            isSelected
                                              ? "bg-selected text-foreground"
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
                                            <div className="text-xs text-muted-foreground truncate">
                                              {m.phone}
                                            </div>
                                          </div>
                                          {isSelected && (
                                            <Check className="w-4 h-4 text-primary shrink-0" />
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

                        {/* Amount Collected & Payment Date */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          <div className="min-w-0">
                            <label
                              htmlFor="record-payment-amount"
                              className="block text-sm font-medium text-foreground mb-1.5"
                            >
                              Amount collected
                              <span className="ml-0.5 text-destructive-foreground">*</span>
                            </label>
                            <div className="relative flex items-center">
                              <span className="absolute left-3.5 text-sm font-semibold text-muted-foreground pointer-events-none">
                                ₹
                              </span>
                              <input
                                id="record-payment-amount"
                                type="number"
                                step="0.01"
                                min="0"
                                inputMode="decimal"
                                placeholder="0.00"
                                required
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                className="w-full min-h-[44px] md:min-h-0 md:h-10 pl-8 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-semibold text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors tabular-nums"
                              />
                            </div>
                          </div>

                          <div className="min-w-0">
                            <label
                              htmlFor="record-payment-date"
                              className="block text-sm font-medium text-foreground mb-1.5"
                            >
                              Payment date
                              <span className="ml-0.5 text-destructive-foreground">*</span>
                            </label>
                            <input
                              id="record-payment-date"
                              type="date"
                              required
                              value={paymentDate}
                              onChange={(e) => setPaymentDate(e.target.value)}
                              className="w-full min-h-[44px] md:min-h-0 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors"
                            />
                          </div>
                        </div>

                        {/* Payment Method Tactile Icon + Label Tiles */}
                        <div>
                          <span
                            id="record-payment-method-label"
                            className="block text-sm font-medium text-foreground mb-1.5"
                          >
                            Payment method
                            <span className="ml-0.5 text-destructive-foreground">*</span>
                          </span>
                          <div
                            role="radiogroup"
                            aria-labelledby="record-payment-method-label"
                            className="grid grid-cols-2 sm:grid-cols-3 gap-1.5"
                          >
                            {PAYMENT_METHODS.map((method) => {
                              const Icon = method.icon;
                              const isSelected = paymentMethod === method.value;
                              return (
                                <button
                                  key={method.value}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  onClick={() => setPaymentMethod(method.value)}
                                  className={`min-h-[48px] flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-[10px] border text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 ${
                                    isSelected
                                      ? "border-primary bg-accent text-accent-foreground"
                                      : "border-border bg-card-elevated text-muted-foreground hover:text-foreground hover:bg-hover"
                                  }`}
                                >
                                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                                  <span className="truncate max-w-full">{method.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Notes / Remarks */}
                        <div>
                          <label
                            htmlFor="record-payment-notes"
                            className="block text-sm font-medium text-foreground mb-1.5"
                          >
                            Notes{" "}
                            <span className="text-xs font-normal text-muted-foreground">
                              (Optional)
                            </span>
                          </label>
                          <textarea
                            id="record-payment-notes"
                            rows={2}
                            maxLength={500}
                            placeholder="Add a note"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            className="w-full min-h-[44px] px-3 py-2.5 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors resize-none"
                          />
                          <div className="mt-1 text-right text-xs text-muted-foreground tabular-nums">
                            {notes.length} / 500
                          </div>
                        </div>
                      </div>

                      {/* Right Column: Elevated Sticky Payment Summary Card */}
                      <aside
                        aria-label="Payment summary"
                        className="rounded-[11px] border border-border bg-card-elevated p-3.5 space-y-2.5 lg:sticky lg:top-0"
                      >
                        <div className="text-sm font-semibold text-foreground">
                          Payment summary
                        </div>

                        {selectedMember ? (
                          <div className="flex items-center gap-2.5 pb-2.5 border-b border-divider">
                            {selectedMember.avatarUrl ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={selectedMember.avatarUrl}
                                alt={selectedMember.fullName}
                                className="w-9 h-9 rounded-full object-cover border border-border shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-accent text-accent-foreground border border-border/80 flex items-center justify-center text-xs font-bold shrink-0">
                                {getInitials(selectedMember.fullName)}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-xs sm:text-sm font-semibold text-foreground truncate">
                                {selectedMember.fullName}
                              </div>
                              <div className="text-xs text-muted-foreground truncate">
                                {selectedMember.phone}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="pb-2.5 border-b border-divider text-xs text-muted-foreground">
                            No member selected yet.
                          </div>
                        )}

                        <div className="space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Date</span>
                            <span className="font-semibold text-foreground text-right tabular-nums">
                              {formattedPreviewDate}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Method</span>
                            <span className="font-semibold text-foreground text-right truncate">
                              {selectedMethodLabel}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-divider">
                            <span className="font-semibold text-foreground">
                              Amount
                            </span>
                            <span className="text-base font-bold text-foreground tabular-nums">
                              ₹
                              {(hasValidPreviewAmount ? parsedPreviewAmount : 0).toLocaleString(
                                "en-IN",
                                {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                }
                              )}
                            </span>
                          </div>
                        </div>

                        <div
                          className={`pt-2 border-t border-divider flex items-start gap-2 text-xs leading-snug ${
                            isReadyToRecord
                              ? "text-success-foreground"
                              : "text-muted-foreground"
                          }`}
                        >
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              isReadyToRecord
                                ? "text-success-foreground"
                                : "text-muted-foreground/70"
                            }`}
                            aria-hidden="true"
                          />
                          <span>{readinessHint}</span>
                        </div>
                      </aside>
                    </div>
                  </div>

                  {/* Sticky Tinted Safe-Area Action Footer */}
                  <div className="shrink-0 border-t border-border/80 bg-muted/35 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5 md:py-3 lg:px-6 lg:py-4 flex items-center gap-2.5">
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
                      disabled={loading || members.length === 0}
                      className="flex-[1.5] sm:flex-1 min-h-[44px] md:min-h-0 md:h-10 flex items-center justify-center gap-2 px-5 py-2 bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold rounded-[10px] shadow-[var(--shadow-card)] transition-all disabled:opacity-50 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {loading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      Record Payment
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>,
          document.body
        );
  })();

  return (
    <>
      {!hideTrigger &&
        (renderTrigger ? (
          renderTrigger(handleOpen)
        ) : (
          <button
            type="button"
            onClick={handleOpen}
            className="h-11 md:h-10 flex items-center justify-center gap-2 px-4 bg-primary hover:bg-primary-hover text-primary-foreground rounded-[10px] text-sm font-semibold shadow-[var(--shadow-card)] transition-all active:scale-[0.98] w-full sm:w-auto cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="w-4 h-4" />
            Record Payment
          </button>
        ))}
      {modalContent}
    </>
  );
}
