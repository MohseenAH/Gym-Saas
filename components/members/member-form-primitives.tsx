"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, X, AlertTriangle, Dumbbell } from "lucide-react";
import { COUNTRY_CODE_OPTIONS } from "@/lib/member-form-utils";

interface ResponsiveMemberDialogProps {
  isOpen: boolean;
  onRequestClose: () => void;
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
        onRequestClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onRequestClose]);

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-stretch md:items-center justify-center md:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="responsive-member-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onRequestClose();
        }
      }}
    >
      <div
        className={`relative w-full h-[100dvh] md:h-auto md:max-h-[94vh] ${maxWidthClass} bg-background md:bg-card text-foreground md:border md:border-border/90 md:rounded-2xl md:shadow-2xl flex flex-col overflow-hidden`}
      >
        {/* Mobile sticky top app header bar */}
        <div className="flex md:hidden items-center justify-between px-3.5 py-2.5 border-b border-border/80 bg-card/95 backdrop-blur-sm shrink-0">
          <button
            type="button"
            onClick={onRequestClose}
            aria-label={`Close ${title}`}
            className="w-9 h-9 -ml-1 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="inline-flex items-center gap-1.5 text-sm font-bold tracking-tight text-foreground">
            <span className="w-6 h-6 rounded-lg bg-orange-500/15 text-orange-600 [.dark_&]:text-orange-400 flex items-center justify-center">
              <Dumbbell className="w-3.5 h-3.5" />
            </span>
            <span>GymApra</span>
          </div>
          <button
            type="button"
            onClick={onRequestClose}
            aria-label="Close modal"
            className="w-9 h-9 -mr-1 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Desktop header */}
        <div className="hidden md:flex items-center justify-between px-5 py-3.5 border-b border-border/70 bg-card/95 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-orange-500/12 text-orange-600 [.dark_&]:text-orange-400 border border-orange-500/20 flex items-center justify-center shrink-0">
              {icon}
            </div>
            <div className="min-w-0">
              <h2
                id="responsive-member-dialog-title"
                className="text-lg font-bold tracking-tight text-foreground truncate"
              >
                {title}
              </h2>
              <p className="text-xs text-muted-foreground truncate">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRequestClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Unsaved changes confirmation strip */}
        {showUnsavedConfirm && (
          <div className="shrink-0 mx-3.5 mt-3 md:mx-5 md:mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-2 text-amber-700 [.dark_&]:text-amber-300 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>You have unsaved changes. Discard them?</span>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onCancelDiscard}
                className="px-2.5 py-1 rounded-lg border border-border bg-card text-foreground font-semibold hover:bg-muted transition-colors cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={onConfirmDiscard}
                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 transition-colors cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {/* Scrollable content body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 md:px-5 md:py-3.5 space-y-3">
          {/* Mobile hero title */}
          <div className="flex md:hidden items-center gap-3 pb-0.5">
            <div className="w-10 h-10 rounded-xl bg-orange-500/12 text-orange-600 [.dark_&]:text-orange-400 border border-orange-500/20 flex items-center justify-center shrink-0">
              {icon}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight text-foreground truncate">
                {title}
              </h2>
              <p className="text-xs text-muted-foreground truncate">{subtitle}</p>
            </div>
          </div>

          {children}
        </div>

        {/* Fixed/sticky action footer */}
        {footer && (
          <div className="shrink-0 border-t border-border/80 bg-card/95 backdrop-blur-sm px-3.5 py-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] md:px-5 md:py-3">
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
      className={`flex items-stretch rounded-xl border border-input bg-background/90 focus-within:ring-2 focus-within:ring-ring focus-within:border-ring transition-all overflow-hidden ${
        disabled || readOnly ? "opacity-75 bg-muted/40" : ""
      }`}
    >
      <div className="flex items-center pl-2.5 pr-1 border-r border-input bg-muted/30 shrink-0">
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
