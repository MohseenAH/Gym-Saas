"use client";

import { useState, useEffect, useMemo, useRef, startTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Plus,
  X,
  ArrowLeft,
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
import { getTodayIST } from "@/lib/utils";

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

  const modalContent =
    isOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-stretch sm:items-center justify-center sm:p-4 animate-in fade-in duration-150"
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-payment-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                handleClose();
              }
            }}
          >
            <div className="relative w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] sm:max-w-[540px] bg-background sm:bg-card text-foreground sm:border sm:border-border sm:rounded-3xl sm:shadow-2xl flex flex-col overflow-hidden">
              {/* Mobile Sticky Header */}
              <div className="flex sm:hidden items-center gap-3 px-4 py-3 border-b border-border bg-card shrink-0">
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Back to Payments"
                  className="w-10 h-10 -ml-1.5 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="w-9 h-9 rounded-xl bg-primary/12 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                  <Wallet className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-bold text-foreground truncate">
                    Record Payment
                  </h2>
                  <p className="text-xs text-muted-foreground truncate">
                    Record a payment received from a gym member.
                  </p>
                </div>
              </div>

              {/* Desktop Header */}
              <div className="hidden sm:flex items-center justify-between px-6 py-4 border-b border-border bg-card shrink-0">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-primary/12 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="record-payment-title"
                      className="text-lg font-bold text-foreground truncate"
                    >
                      Record Payment
                    </h2>
                    <p className="text-xs text-muted-foreground truncate">
                      Record a payment received from a gym member.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close Record Payment"
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {waReceiptUrl ? (
                <div className="flex-1 overflow-y-auto px-5 py-8 text-center space-y-5 flex flex-col justify-center">
                  <div className="mx-auto w-14 h-14 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 rounded-full flex items-center justify-center">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-foreground">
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
                  <div className="pt-2 flex flex-col gap-2.5 max-w-sm w-full mx-auto">
                    <a
                      href={waReceiptUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-11 flex items-center justify-center gap-2 w-full px-4 bg-[#15803D] hover:bg-[#166534] text-white rounded-xl text-sm font-bold transition-all shadow-xs cursor-pointer"
                    >
                      <WhatsAppIcon className="w-4 h-4 shrink-0" />
                      Send Receipt via WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={handleClose}
                      className="h-11 w-full rounded-xl border border-border bg-card hover:bg-muted text-sm font-semibold text-foreground transition-colors cursor-pointer"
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
                  <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5 space-y-4">
                    {error && (
                      <div
                        role="alert"
                        className="p-3 bg-destructive/10 border border-destructive/25 text-destructive rounded-xl text-xs sm:text-sm font-medium"
                      >
                        {error}
                      </div>
                    )}

                    {/* Searchable Member Selection */}
                    <div ref={memberPickerRef} className="relative">
                      <label
                        htmlFor="record-payment-member-search"
                        className="block text-xs sm:text-sm font-semibold text-foreground mb-1.5"
                      >
                        Member <span className="text-destructive">*</span>
                      </label>

                      {members.length === 0 ? (
                        <div className="text-xs sm:text-sm text-amber-600 dark:text-amber-400 bg-amber-500/10 p-3 rounded-xl border border-amber-500/20 font-medium">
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
                              placeholder="Search by member name or phone number..."
                              role="combobox"
                              aria-expanded={memberDropdownOpen}
                              aria-controls="record-payment-member-listbox"
                              aria-haspopup="listbox"
                              autoComplete="off"
                              className="w-full h-11 pl-10 pr-10 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all font-medium"
                            />
                            <button
                              type="button"
                              aria-label="Toggle member list"
                              onClick={() =>
                                setMemberDropdownOpen((prev) => !prev)
                              }
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              <ChevronDown
                                className={`w-4 h-4 transition-transform ${
                                  memberDropdownOpen ? "rotate-180" : ""
                                }`}
                              />
                            </button>
                          </div>

                          {/* Selected Member Preview Chip (when closed) */}
                          {selectedMember && !memberDropdownOpen && (
                            <div className="mt-2 flex items-center gap-2.5 px-3 py-2 rounded-xl bg-muted/40 border border-border/80">
                              {selectedMember.avatarUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={selectedMember.avatarUrl}
                                  alt={selectedMember.fullName}
                                  className="w-7 h-7 rounded-full object-cover border border-border shrink-0"
                                />
                              ) : (
                                <div className="w-7 h-7 rounded-full bg-primary/12 text-primary border border-primary/20 flex items-center justify-center text-[11px] font-bold shrink-0">
                                  {getInitials(selectedMember.fullName)}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-foreground truncate">
                                  {selectedMember.fullName}
                                </div>
                                <div className="text-[11px] text-muted-foreground truncate">
                                  {selectedMember.phone}
                                </div>
                              </div>
                              <span className="text-[10px] font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-full">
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
                              className="absolute left-0 right-0 mt-1.5 max-h-56 overflow-y-auto bg-popover text-popover-foreground border border-border rounded-2xl shadow-xl z-30 p-1.5 space-y-0.5"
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
                                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                                        isSelected
                                          ? "bg-primary/10 text-foreground"
                                          : "hover:bg-muted/70 text-foreground"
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
                                        <div className="w-8 h-8 rounded-full bg-primary/12 text-primary border border-primary/20 flex items-center justify-center text-xs font-bold shrink-0">
                                          {getInitials(m.fullName)}
                                        </div>
                                      )}
                                      <div className="min-w-0 flex-1">
                                        <div className="text-xs font-bold truncate">
                                          {m.fullName}
                                        </div>
                                        <div className="text-[11px] text-muted-foreground truncate">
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
                    <div className="grid grid-cols-2 gap-3">
                      <div className="min-w-0">
                        <label
                          htmlFor="record-payment-amount"
                          className="block text-xs sm:text-sm font-semibold text-foreground mb-1.5"
                        >
                          Amount Collected{" "}
                          <span className="text-destructive">*</span>
                        </label>
                        <div className="relative flex items-center">
                          <span className="absolute left-3 text-sm sm:text-base font-bold text-muted-foreground pointer-events-none">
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
                            className="w-full h-11 pl-7 pr-3 bg-background border border-border rounded-xl text-base font-bold text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="min-w-0">
                        <label
                          htmlFor="record-payment-date"
                          className="block text-xs sm:text-sm font-semibold text-foreground mb-1.5"
                        >
                          Payment Date{" "}
                          <span className="text-destructive">*</span>
                        </label>
                        <input
                          id="record-payment-date"
                          type="date"
                          required
                          value={paymentDate}
                          onChange={(e) => setPaymentDate(e.target.value)}
                          className="w-full h-11 px-2.5 sm:px-3 bg-background border border-border rounded-xl text-xs sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all font-medium"
                        />
                      </div>
                    </div>

                    {/* Payment Method Icon Cards */}
                    <div>
                      <span
                        id="record-payment-method-label"
                        className="block text-xs sm:text-sm font-semibold text-foreground mb-1.5"
                      >
                        Payment Method{" "}
                        <span className="text-destructive">*</span>
                      </span>
                      <div
                        role="radiogroup"
                        aria-labelledby="record-payment-method-label"
                        className="grid grid-cols-2 sm:grid-cols-3 gap-2.5"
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
                              className={`relative h-11 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                                isSelected
                                  ? "border-primary bg-primary/10 text-primary shadow-xs ring-1 ring-primary/30"
                                  : "border-border bg-background hover:bg-muted/60 text-foreground"
                              }`}
                            >
                              <Icon className="w-4 h-4 shrink-0" />
                              <span className="truncate">{method.label}</span>
                              {isSelected && (
                                <span className="w-4 h-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                                  <Check className="w-2.5 h-2.5" />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Notes / Remarks */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="record-payment-notes"
                          className="block text-xs sm:text-sm font-semibold text-foreground"
                        >
                          Notes / Remarks
                        </label>
                        <span className="text-[11px] font-medium text-muted-foreground px-2 py-0.5 rounded-md bg-muted border border-border">
                          Optional
                        </span>
                      </div>
                      <textarea
                        id="record-payment-notes"
                        rows={2}
                        maxLength={500}
                        placeholder="Add payment remarks..."
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-background border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary font-medium transition-all resize-none"
                      />
                      <div className="mt-1 text-right text-[11px] text-muted-foreground tabular-nums">
                        {notes.length} / 500
                      </div>
                    </div>
                  </div>

                  {/* Sticky Safe-Area Action Footer */}
                  <div className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleClose}
                      disabled={loading}
                      className="flex-1 sm:flex-initial sm:min-w-[110px] h-11 px-4 text-sm font-semibold text-foreground bg-background hover:bg-muted border border-border rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={loading || members.length === 0}
                      className="flex-[1.5] sm:flex-1 h-11 flex items-center justify-center gap-2 px-5 bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold rounded-xl shadow-xs transition-all disabled:opacity-50 active:scale-[0.98] cursor-pointer"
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
        )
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
            className="h-10 sm:h-11 flex items-center justify-center gap-2 px-4 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-sm font-bold shadow-xs transition-all active:scale-[0.98] w-full sm:w-auto cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Record Payment
          </button>
        ))}
      {modalContent}
    </>
  );
}
