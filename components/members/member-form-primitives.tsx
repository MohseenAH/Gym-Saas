"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, X, AlertTriangle } from "lucide-react";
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

/**
 * Shared adaptive modal/sheet shell for Add Member and Edit Member:
 * - Mobile (< md): full-height sticky-header & sticky-footer single-column flow
 * - Desktop (>= md): centered blurred-backdrop multi-column dialog
 */
export function ResponsiveMemberDialog({
  isOpen,
  onRequestClose,
  preventClose = false,
  title,
  subtitle,
  icon,
  maxWidthClass = "md:max-w-[780px]",
  showUnsavedConfirm = false,
  onConfirmDiscard,
  onCancelDiscard,
  footer,
  children,
}: ResponsiveMemberDialogProps) {
  useEffect(() => {
    if (!isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!preventClose) {
          onRequestClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onRequestClose, preventClose]);

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-stretch md:items-center justify-center md:p-4 bg-black/55 animate-in fade-in duration-150"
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
        className={`relative w-full h-[100dvh] md:h-auto md:max-h-[92vh] ${maxWidthClass} bg-modal text-foreground md:border md:border-border-strong md:rounded-xl md:shadow-[var(--shadow-popover)] flex flex-col overflow-hidden`}
      >
        {/* Mobile sticky top header bar (single heading, no repeated hero inside scroll body) */}
        <div className="flex md:hidden items-center gap-2 px-3 py-2.5 border-b border-divider bg-modal shrink-0">
          <button
            type="button"
            onClick={onRequestClose}
            disabled={preventClose}
            aria-label={`Close ${title}`}
            className="min-h-[44px] min-w-[44px] -ml-1 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold tracking-tight text-foreground truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-muted-foreground truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onRequestClose}
            disabled={preventClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] -mr-1 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Desktop header */}
        <div className="hidden md:flex items-center justify-between px-5 py-3.5 border-b border-divider bg-modal shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
              {icon}
            </div>
            <div className="min-w-0">
              <h2
                id="responsive-member-dialog-title"
                className="text-lg font-bold tracking-tight text-foreground truncate"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs text-muted-foreground truncate">{subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onRequestClose}
            disabled={preventClose}
            aria-label="Close modal"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Unsaved changes confirmation strip */}
        {showUnsavedConfirm && (
          <div className="shrink-0 mx-3.5 mt-3 md:mx-5 md:mt-3 rounded-lg border border-warning-border bg-warning-bg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-2 text-warning-foreground font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>You have unsaved changes. Discard them?</span>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onCancelDiscard}
                className="min-h-[36px] px-2.5 py-1 rounded-md border border-border-strong bg-card text-foreground font-semibold hover:bg-hover transition-colors cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={onConfirmDiscard}
                className="min-h-[36px] px-2.5 py-1 rounded-md bg-destructive text-destructive-foreground border border-destructive-border font-semibold hover:opacity-90 transition-opacity cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Scrollable content body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 md:px-5 md:py-4 space-y-3.5">
          {children}
        </div>

        {/* Fixed/sticky action footer */}
        {footer && (
          <div className="shrink-0 border-t border-divider bg-modal px-3.5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5 md:py-3">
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
 * Dual-segment country dialing code + subscriber number input matching Add & Edit references.
 * Uses text-base on mobile viewports to avoid iOS input zoom while rendering compactly on desktop.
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
  return (
    <div
      className={`flex items-stretch rounded-xl border border-input bg-input-bg focus-within:ring-2 focus-within:ring-ring focus-within:border-ring transition-all overflow-hidden ${
        disabled || readOnly ? "opacity-75 bg-disabled-bg" : ""
      }`}
    >
      <div className="flex items-center pl-2.5 pr-1 border-r border-input bg-muted shrink-0">
        {prefixIcon && <span className="mr-1.5 shrink-0">{prefixIcon}</span>}
        <select
          aria-label={`${id} country code`}
          value={countryCode}
          onChange={(e) => onCountryCodeChange(e.target.value)}
          disabled={disabled || readOnly}
          className="bg-transparent text-base sm:text-sm font-medium text-foreground focus:outline-none py-2 pr-1 cursor-pointer disabled:cursor-not-allowed"
        >
          {COUNTRY_CODE_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code} className="bg-card text-foreground">
              {opt.code}
            </option>
          ))}
        </select>
      </div>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-w-0 px-3 py-2 bg-transparent text-base sm:text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none disabled:cursor-not-allowed"
      />
    </div>
  );
}
