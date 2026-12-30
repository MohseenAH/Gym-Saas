"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { CreditCard, X, Info } from "lucide-react";
import { useBodyScrollLock } from "@/components/ui/scroll-lock";

interface PayDuesModalProps {
  gymId: string;
  branchId: string;
  memberId: string;
  membershipId?: string | null;
  gymName: string;
  planName?: string;
  amount: number | null;
  isBalanceKnown?: boolean;
}

export function PayDuesModal({
  gymName,
  planName,
  amount,
  isBalanceKnown = true,
}: PayDuesModalProps) {
  const [isOpen, setIsOpen] = useState(false);
  useBodyScrollLock(isOpen);

  const hasConfirmedDue = isBalanceKnown && typeof amount === "number" && amount > 0;
  const safeAmount = hasConfirmedDue ? amount : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="h-10 sm:h-11 inline-flex items-center justify-center gap-2 px-5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-all active:scale-[0.98] w-full sm:w-auto"
      >
        <CreditCard className="w-4 h-4" />
        Pay / Clear Dues
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-card text-card-foreground rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-border animate-in fade-in zoom-in-95 duration-150 text-center">
            <div className="flex items-center justify-between pb-3 border-b border-border text-left">
              <div>
                <h3 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">Pay Membership Dues</h3>
                <p className="text-sm font-normal text-muted-foreground">{gymName}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-6 space-y-4">
              {hasConfirmedDue && (
                <div>
                  <div className="text-sm font-medium text-muted-foreground">
                    Balance due
                  </div>
                  <div className="text-3xl font-bold text-foreground tabular-nums mt-1">
                    ₹{safeAmount.toFixed(2)}
                  </div>
                  {planName && (
                    <div className="mt-2 inline-block px-3 py-1 bg-muted rounded-full text-xs font-semibold text-foreground">
                      {planName}
                    </div>
                  )}
                </div>
              )}

              <div className="p-4 rounded-2xl bg-muted/40 border border-border space-y-2">
                <div className="w-9 h-9 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl flex items-center justify-center mx-auto">
                  <Info className="w-4 h-4" />
                </div>
                <p className="text-sm font-semibold text-foreground">
                  Online UPI Claims Temporarily Unavailable
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {hasConfirmedDue
                    ? "Please pay your dues directly at the gym front desk. Staff will verify and update your receipt immediately."
                    : !isBalanceKnown
                    ? "Your opening balance was not recorded at migration. Please contact front-desk staff to confirm any dues."
                    : "Your current membership balance is settled with no dues pending."}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="w-full h-11 bg-muted hover:bg-hover text-foreground rounded-xl text-xs font-bold transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}
    </>
  );
}