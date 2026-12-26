"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X, AlertTriangle } from "lucide-react";
import { COUNTRY_CODE_OPTIONS } from "@/lib/member-form-utils";

interface ResponsiveMemberDialogProps {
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
 * - Tablet & Desktop (>= md): centered blurred-backdrop dialog (420px–600px compact/medium, md:max-w-[92vw] safety with lg:max-w-[680px..860px] wide tiers, rounded-[14px], bg-card, tinted footer)
 */
export function ResponsiveMemberDialog({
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
  footer,
  children,
}: ResponsiveMemberDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onRequestCloseRef = useRef(onRequestClose);
  const preventCloseRef = useRef(preventClose);
  const resolvedWidthClass = resolveDialogWidthClass(maxWidthClass);
  const isWide = isWideDialogWidth(maxWidthClass);

  useEffect(() => {
    onRequestCloseRef.current = onRequestClose;
    preventCloseRef.current = preventClose;
  });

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
        if (!preventCloseRef.current) {
          onRequestCloseRef.current();
        }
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
  }, [isOpen]);

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end md:items-center justify-center p-0 md:p-5 bg-black/60 backdrop-blur-[2px] animate-in fade-in duration-150 motion-reduce:animate-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="responsive-member-dialog-title"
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
                id="responsive-member-dialog-title"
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
                className="min-h-[44px] md:min-h-[34px] px-3 py-1 rounded-lg bg-destructive text-destructive-foreground border border-destructive-border font-semibold hover:opacity-90 transition-opacity duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Scrollable content body with Master V2 form polish (16px mobile inputs, subtle focus rings, thin scrollbar) */}
        <div
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 md:px-5 md:py-4 ${
            isWide ? "lg:px-6 lg:py-5" : ""
          } space-y-3.5 [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border-strong/80 hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/50 [&_label]:leading-tight [&_input:not([type=checkbox]):not([type=radio]):not([data-compound-input]):focus-visible]:outline-none [&_input:not([type=checkbox]):not([type=radio]):not([data-compound-input]):focus-visible]:ring-2 [&_input:not([type=checkbox]):not([type=radio]):not([data-compound-input]):focus-visible]:ring-ring/20 [&_input:not([type=checkbox]):not([type=radio]):not([data-compound-input]):focus-visible]:border-ring [&_select:not([data-compound-input]):focus-visible]:outline-none [&_select:not([data-compound-input]):focus-visible]:ring-2 [&_select:not([data-compound-input]):focus-visible]:ring-ring/20 [&_select:not([data-compound-input]):focus-visible]:border-ring [&_textarea:not([data-compound-input]):focus-visible]:outline-none [&_textarea:not([data-compound-input]):focus-visible]:ring-2 [&_textarea:not([data-compound-input]):focus-visible]:ring-ring/20 [&_textarea:not([data-compound-input]):focus-visible]:border-ring [&_input[aria-invalid=true]]:border-destructive [&_select[aria-invalid=true]]:border-destructive [&_textarea[aria-invalid=true]]:border-destructive max-md:[&_input:not([type=checkbox]):not([type=radio])]:text-base max-md:[&_select]:text-base max-md:[&_textarea]:text-base`}
        >
          {children}
        </div>

        {/* Fixed/sticky action footer */}
        {footer && (
          <div
            className={`shrink-0 border-t border-border/80 bg-muted/35 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5 md:py-3 ${
              isWide ? "lg:px-6 lg:py-4" : ""
            } flex flex-wrap items-center sm:justify-end gap-2.5 [&>*]:w-full max-md:[&_button]:min-h-[44px] max-md:[&_a]:min-h-[44px]`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

interface CountryPhoneInputProps {
  id: string;
  countryCode: string;
  onCountryCodeChange: (code: string) => void;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  prefixIcon?: React.ReactNode;
}

/**
 * Dual-segment country dialing code + subscriber number input matching Master V2 form styling.
 * Uses 16px (text-base) on mobile viewports (< md) to avoid iOS zoom while staying compact on tablet/desktop.
 */
export function CountryPhoneInput({
  id,
  countryCode,
  onCountryCodeChange,
  value,
  onChange,
  placeholder = "Enter mobile number",
  required = false,
  disabled = false,
  readOnly = false,
  prefixIcon,
}: CountryPhoneInputProps) {
  const isLocked = disabled || readOnly;

  return (
    <div
      className={`flex items-stretch min-h-[44px] md:min-h-[40px] rounded-[10px] border border-input bg-input-bg focus-within:ring-2 focus-within:ring-ring/20 focus-within:border-ring transition-colors duration-150 motion-reduce:transition-none overflow-hidden ${
        isLocked ? "opacity-70 bg-disabled-bg border-border cursor-not-allowed" : "hover:border-border-strong"
      }`}
    >
      <div className="flex items-center pl-2.5 pr-1 border-r border-input bg-muted/60 shrink-0">
        {prefixIcon && <span className="mr-1.5 shrink-0">{prefixIcon}</span>}
        <select
          data-compound-input="true"
          aria-label={`${id} country code`}
          value={countryCode}
          onChange={(e) => onCountryCodeChange(e.target.value)}
          disabled={isLocked}
          className="bg-transparent text-base md:text-sm font-medium text-foreground focus:outline-none py-2 pr-1 cursor-pointer disabled:cursor-not-allowed"
        >
          {COUNTRY_CODE_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code} className="bg-card text-foreground">
              {opt.code}
            </option>
          ))}
        </select>
      </div>
      <input
        data-compound-input="true"
        id={id}
        type="tel"
        inputMode="tel"
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-w-0 px-3 py-2 bg-transparent text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 focus:outline-none disabled:cursor-not-allowed"
      />
    </div>
  );
}
