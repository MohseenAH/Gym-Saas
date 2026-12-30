"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X, AlertTriangle } from "lucide-react";
import { useBodyScrollLock } from "@/components/ui/scroll-lock";

export interface ResponsiveDialogProps {
  isOpen: boolean;
  onRequestClose: () => void;
  preventClose?: boolean;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  maxWidthClass?: string;
  showUnsavedConfirm?: boolean;
  onConfirmDiscard?: () => void;
  onCancelDiscard?: () => void;
  onEscapeKeyDown?: (e: KeyboardEvent) => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

function resolveDialogWidthClass(maxWidthClass?: string): string {
  if (!maxWidthClass) return "md:max-w-[460px]";
  const pxMatch = maxWidthClass.match(/max-w-\[(\d+)px\]/);
  if (!pxMatch) return maxWidthClass;
  const px = Number(pxMatch[1]);
  if (px <= 420) return "md:max-w-[420px]";
  if (px <= 440) return "md:max-w-[440px]";
  if (px <= 480) return "md:max-w-[460px]";
  if (px <= 540) return "md:max-w-[520px]";
  if (px <= 620) return "md:max-w-[600px]";
  if (px <= 700) return "md:max-w-[92vw] lg:max-w-[680px]";
  if (px <= 780) return "md:max-w-[92vw] lg:max-w-[760px]";
  if (px <= 840) return "md:max-w-[92vw] lg:max-w-[820px]";
  return "md:max-w-[92vw] lg:max-w-[860px]";
}

function isWideDialogWidth(maxWidthClass?: string): boolean {
  if (!maxWidthClass) return false;
  const pxMatch = maxWidthClass.match(/max-w-\[(\d+)px\]/);
  return Boolean(pxMatch && Number(pxMatch[1]) > 620);
}

/**
 * Shared adaptive modal/sheet shell for all GymApra forms & dialogs:
 * - Mobile (< md): bottom-sheet presentation (max-h-[90dvh], rounded-t-[20px], 44px touch targets, 16px inputs)
 * - Tablet & Desktop (>= md): centered blurred-backdrop dialog (rounded-[14px], bg-card, tinted footer)
 */
export function ResponsiveDialog({
  isOpen,
  onRequestClose,
  preventClose = false,
  title,
  subtitle,
  icon,
  maxWidthClass = "md:max-w-[460px]",
  showUnsavedConfirm = false,
  onConfirmDiscard,
  onCancelDiscard,
  onEscapeKeyDown,
  footer,
  children,
}: ResponsiveDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onRequestCloseRef = useRef(onRequestClose);
  const preventCloseRef = useRef(preventClose);
  const onEscapeKeyDownRef = useRef(onEscapeKeyDown);
  const resolvedWidthClass = resolveDialogWidthClass(maxWidthClass);
  const isWide = isWideDialogWidth(maxWidthClass);

  useEffect(() => {
    onRequestCloseRef.current = onRequestClose;
    preventCloseRef.current = preventClose;
    onEscapeKeyDownRef.current = onEscapeKeyDown;
  });

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    if (dialogRef.current && !dialogRef.current.contains(document.activeElement)) {
      dialogRef.current.focus({ preventScroll: true });
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onEscapeKeyDownRef.current?.(e);
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (!preventCloseRef.current) {
          onRequestCloseRef.current();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end md:items-center justify-center p-0 md:p-5 bg-black/60 backdrop-blur-[2px] animate-in fade-in duration-150 motion-reduce:animate-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget && !preventClose) {
          onRequestClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`relative w-full max-h-[90dvh] md:max-h-[calc(100dvh-40px)] ${resolvedWidthClass} bg-card text-foreground border-t border-border md:border md:border-border/90 rounded-t-[20px] md:rounded-[14px] shadow-[var(--shadow-popover)] flex flex-col overflow-hidden focus:outline-none animate-in slide-in-from-bottom-4 md:slide-in-from-bottom-0 md:zoom-in-[0.98] duration-150 motion-reduce:animate-none`}
      >
        {/* Mobile bottom-sheet handle indicator */}
        <div
          aria-hidden="true"
          className="md:hidden w-9 h-1 rounded-full bg-border-strong/70 mx-auto mt-2 mb-0.5 shrink-0"
        />

        {/* Shared compact header (mobile + tablet/desktop) */}
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 md:px-5 md:py-3.5 ${
            isWide ? "lg:px-6 lg:py-4" : ""
          } border-b border-border/80 bg-card shrink-0`}
        >
          <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-[10px] bg-accent text-accent-foreground border border-border/80 flex items-center justify-center shrink-0">
              {icon}
            </div>
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-base sm:text-lg font-semibold leading-snug tracking-tight text-foreground truncate"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="text-sm font-normal leading-snug text-muted-foreground truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onRequestClose}
            disabled={preventClose}
            aria-label={`Close ${title}`}
            className="min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] md:h-[34px] md:w-[34px] -mr-1.5 md:-mr-1 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors duration-150 motion-reduce:transition-none cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Unsaved changes confirmation strip */}
        {showUnsavedConfirm && (
          <div className="shrink-0 mx-4 mt-2.5 md:mx-5 md:mt-3 rounded-[10px] border border-warning-border bg-warning-bg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-2 text-warning-foreground font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>You have unsaved changes. Discard them?</span>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onCancelDiscard}
                className="min-h-[44px] md:min-h-[34px] px-3 py-1 rounded-lg border border-border-strong bg-card text-foreground font-semibold hover:bg-hover transition-colors duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={onConfirmDiscard}
                className="min-h-[44px] md:min-h-[34px] px-3 py-1 rounded-lg bg-destructive text-destructive-solid-foreground border border-destructive font-semibold hover:opacity-90 transition-opacity duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Scrollable content body */}
        <div
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 md:px-5 md:py-4 ${
            isWide ? "lg:px-6 lg:py-5" : ""
          } space-y-3.5 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border-strong/80 hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/50 [&_label]:leading-tight [&_input:not([type=checkbox]):not([type=radio]):not([data-compound-input]):focus-visible]:outline-none [&_input:not([type=checkbox]):not([type=radio]):not([data-compound-input]):focus-visible]:ring-2 [&_input:not([type=checkbox]):not([type=radio]):not([data-compound-input]):focus-visible]:ring-ring/20 [&_input:not([type=checkbox]):not([type=radio]):not([data-compound-input]):focus-visible]:border-ring [&_select:not([data-compound-input]):focus-visible]:outline-none [&_select:not([type=checkbox]):not([data-compound-input]):focus-visible]:ring-2 [&_select:not([data-compound-input]):focus-visible]:ring-ring/20 [&_select:not([data-compound-input]):focus-visible]:border-ring [&_textarea:not([data-compound-input]):focus-visible]:outline-none [&_textarea:not([data-compound-input]):focus-visible]:ring-2 [&_textarea:not([data-compound-input]):focus-visible]:ring-ring/20 [&_textarea:not([data-compound-input]):focus-visible]:border-ring [&_input[aria-invalid=true]]:border-destructive [&_select[aria-invalid=true]]:border-destructive [&_textarea[aria-invalid=true]]:border-destructive max-md:[&_input:not([type=checkbox]):not([type=radio])]:text-base max-md:[&_select]:text-base max-md:[&_textarea]:text-base`}
        >
          {children}
        </div>

        {/* Fixed/sticky action footer */}
        {footer && (
          <div
            className={`shrink-0 border-t border-border/80 bg-muted/35 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5 md:py-3 ${
              isWide ? "lg:px-6 lg:py-4" : ""
            } flex flex-wrap items-center justify-end gap-2.5 [&>div]:w-full [&>button]:shrink-0 [&>a]:shrink-0 max-md:[&_button]:min-h-[44px] max-md:[&_a]:min-h-[44px]`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
