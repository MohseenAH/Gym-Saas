"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface RadioChipOption<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface RadioChipGroupProps<T extends string = string> {
  name: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly RadioChipOption<T>[];
  ariaLabel?: string;
  columnsClass?: string;
  className?: string;
}

/**
 * Lightweight accessible radio-backed chip group using native `<input type="radio">`.
 * Uses subtle `bg-primary/10` + `border-primary/45` selected tints (no heavy solid slabs).
 */
export function RadioChipGroup<T extends string = string>({
  name,
  value,
  onChange,
  options,
  ariaLabel,
  columnsClass = "grid-cols-2 sm:grid-cols-3",
  className,
}: RadioChipGroupProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("grid gap-2", columnsClass, className)}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <label
            key={opt.value}
            className={cn(
              "min-h-[44px] md:min-h-[38px] px-3 py-1.5 rounded-[10px] border text-xs sm:text-[13px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer select-none focus-within:ring-2 focus-within:ring-ring/25 focus-within:border-ring",
              selected
                ? "bg-primary/10 border-primary text-foreground font-semibold"
                : "bg-card border-input text-muted-foreground hover:bg-hover hover:border-border-strong hover:text-foreground font-medium",
              opt.disabled && "opacity-50 cursor-not-allowed pointer-events-none"
            )}
          >
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={selected}
              disabled={opt.disabled}
              onChange={() => {
                if (!opt.disabled) onChange(opt.value);
              }}
              className="sr-only"
            />
            {opt.icon && (
              <span
                className={cn(
                  "shrink-0 flex items-center",
                  selected ? "text-primary" : "text-muted-foreground"
                )}
                aria-hidden="true"
              >
                {opt.icon}
              </span>
            )}
            <span className="leading-tight text-center">{opt.label}</span>
          </label>
        );
      })}
    </div>
  );
}

export interface RadioTileOption<T extends string = string> {
  value: T;
  label: string;
  hint?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface RadioTileGroupProps<T extends string = string> {
  name: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly RadioTileOption<T>[];
  ariaLabel?: string;
  columnsClass?: string;
  className?: string;
}

/**
 * Single-row vertical icon + label tile radio group (for Payment Status & Payment Method).
 * Compact height, hairline border, subtle active tint and top-right indicator dot.
 */
export function RadioTileGroup<T extends string = string>({
  name,
  value,
  onChange,
  options,
  ariaLabel,
  columnsClass = "grid-cols-3",
  className,
}: RadioTileGroupProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("grid gap-1.5 sm:gap-2", columnsClass, className)}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <label
            key={opt.value}
            className={cn(
              "relative px-2 py-1.5 rounded-[10px] border flex flex-col items-center justify-center text-center gap-0.5 transition-all cursor-pointer select-none focus-within:ring-2 focus-within:ring-ring/25 focus-within:border-ring",
              opt.hint ? "min-h-[54px]" : "min-h-[44px] sm:min-h-[46px]",
              selected
                ? "bg-primary/10 border-primary text-foreground shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--primary)_22%,transparent)]"
                : "bg-card-elevated/70 border-input text-muted-foreground hover:bg-hover hover:border-border-strong hover:text-foreground",
              opt.disabled && "opacity-50 cursor-not-allowed pointer-events-none"
            )}
          >
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={selected}
              disabled={opt.disabled}
              onChange={() => {
                if (!opt.disabled) onChange(opt.value);
              }}
              className="sr-only"
            />
            {selected && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-primary"
              />
            )}
            {opt.icon && (
              <span
                aria-hidden="true"
                className={cn(
                  "flex items-center justify-center transition-colors",
                  selected ? "text-primary" : "text-muted-foreground"
                )}
              >
                {opt.icon}
              </span>
            )}
            <span
              className={cn(
                "text-[11.5px] sm:text-xs leading-tight break-words",
                selected ? "font-semibold text-foreground" : "font-medium"
              )}
            >
              {opt.label}
            </span>
            {opt.hint && (
              <span
                className={cn(
                  "text-[10px] leading-tight break-words",
                  selected ? "text-foreground/75" : "text-muted-foreground"
                )}
              >
                {opt.hint}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}

export interface SegmentedToggleOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SegmentedToggleProps<T extends string = string> {
  value: T | null;
  onChange: (value: T | null) => void;
  options: readonly SegmentedToggleOption<T>[];
  allowClear?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Recessed pill segmented selector. Supports `allowClear` for nullable fields like Gender
 * (clicking the active pill clears the selection back to `null`).
 */
export function SegmentedToggle<T extends string = string>({
  value,
  onChange,
  options,
  allowClear = true,
  ariaLabel,
  className,
}: SegmentedToggleProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "grid p-1 rounded-[10px] border border-input bg-input-bg gap-1",
        options.length === 2
          ? "grid-cols-2"
          : options.length === 4
          ? "grid-cols-4"
          : "grid-cols-3",
        className
      )}
    >
      {options.map((opt) => {
        const selected = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            disabled={opt.disabled}
            aria-pressed={selected}
            onClick={() => {
              if (opt.disabled) return;
              if (selected && allowClear) {
                onChange(null);
              } else {
                onChange(opt.value);
              }
            }}
            className={cn(
              "min-h-[36px] md:min-h-0 md:h-8 px-2.5 rounded-[7px] text-xs leading-tight text-center transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25",
              selected
                ? "bg-primary/12 text-foreground font-semibold border border-primary/60 shadow-2xs"
                : "border border-transparent text-muted-foreground font-medium hover:text-foreground hover:bg-hover/60",
              opt.disabled && "opacity-50 cursor-not-allowed"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: ReactNode;
  icon?: ReactNode;
  id?: string;
  className?: string;
}

/**
 * Clean accessible toggle switch backed by `<input type="checkbox" role="switch">`.
 */
export function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  label,
  icon,
  id,
  className,
}: ToggleSwitchProps) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "inline-flex items-center gap-2.5 select-none",
        disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
        className
      )}
    >
      <span className="relative inline-flex items-center shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(e) => {
            if (!disabled) onChange(e.target.checked);
          }}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className={cn(
            "w-9 h-5 rounded-full border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring/30",
            checked
              ? "bg-primary border-primary"
              : "bg-input-bg border-input"
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            "absolute left-0.5 top-0.5 w-4 h-4 rounded-full shadow-xs transition-transform",
            checked ? "translate-x-4 bg-primary-foreground" : "bg-muted-foreground/80"
          )}
        />
      </span>
      {icon && (
        <span className="shrink-0 flex items-center" aria-hidden="true">
          {icon}
        </span>
      )}
      {label && (
        <span className="text-xs sm:text-[13px] font-medium text-foreground">
          {label}
        </span>
      )}
    </label>
  );
}
