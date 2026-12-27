"use client";

import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Pure helper to step a rupee string value up/down while clamping to [min, max].
 * Preserves exact integer formatting when possible and allows free decimal values.
 */
export function stepMoneyValue(
  currentRaw: string,
  delta: number,
  options?: { min?: number; max?: number }
): string {
  const min = options?.min ?? 0;
  const max = options?.max;
  const trimmed = (currentRaw || "").trim();
  const parsed = trimmed === "" ? Number.NaN : Number(trimmed);

  let next: number;
  if (!Number.isFinite(parsed)) {
    next = delta >= 0 ? Math.max(min, delta) : min;
  } else {
    next = Math.round((parsed + delta) * 100) / 100;
  }

  if (next < min) next = min;
  if (max !== undefined && Number.isFinite(max) && next > max) {
    next = Math.max(min, Math.round(max * 100) / 100);
  }

  return Number.isInteger(next) ? String(next) : next.toFixed(2).replace(/0$/, "");
}

/**
 * Allows free typing of any positive decimal amount with up to 2 fractional digits.
 */
export function sanitizeMoneyInput(raw: string): string {
  const cleaned = raw.replace(/[^\d.]/g, "");
  const dotIdx = cleaned.indexOf(".");
  if (dotIdx === -1) return cleaned;
  const intPart = cleaned.slice(0, dotIdx);
  const decPart = cleaned.slice(dotIdx + 1).replace(/\./g, "").slice(0, 2);
  return `${intPart}.${decPart}`;
}

export interface MoneyInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  stepAmount?: number;
  min?: number;
  max?: number;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  hasError?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function MoneyInput({
  id,
  value,
  onChange,
  stepAmount = 100,
  min = 0,
  max,
  placeholder = "0",
  required = false,
  disabled = false,
  hasError = false,
  ariaLabel,
  className,
}: MoneyInputProps) {
  const parsed = value.trim() === "" ? Number.NaN : Number(value);
  const atMin = Number.isFinite(parsed) ? parsed <= min : false;
  const atMax =
    max !== undefined && Number.isFinite(max) && Number.isFinite(parsed)
      ? parsed >= max
      : false;

  const handleStep = (delta: number) => {
    if (disabled) return;
    onChange(stepMoneyValue(value, delta, { min, max }));
  };

  return (
    <div
      className={cn(
        "flex items-stretch h-11 md:h-10 rounded-[10px] border border-input bg-input-bg focus-within:ring-2 focus-within:ring-ring/20 focus-within:border-ring transition-colors overflow-hidden",
        disabled
          ? "opacity-60 bg-disabled-bg border-border cursor-not-allowed"
          : "hover:border-border-strong",
        hasError && "border-destructive",
        className
      )}
    >
      <span
        aria-hidden="true"
        className="flex items-center pl-3.5 pr-1.5 text-sm font-semibold text-muted-foreground select-none shrink-0"
      >
        ₹
      </span>

      <input
        id={id}
        data-compound-input="true"
        type="text"
        inputMode="decimal"
        required={required}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(sanitizeMoneyInput(e.target.value))}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={hasError || undefined}
        className="w-full min-w-0 pr-2 bg-transparent text-[16px] md:text-sm font-semibold text-foreground placeholder:font-normal placeholder:text-muted-foreground/70 tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none disabled:cursor-not-allowed"
      />

      <div className="flex items-stretch border-l border-input shrink-0">
        <button
          type="button"
          onClick={() => handleStep(-stepAmount)}
          disabled={disabled || atMin}
          aria-label={`Decrease amount by ${stepAmount} rupees`}
          className="w-9 md:w-8 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover active:bg-selected transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed border-r border-input/70"
        >
          <Minus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => handleStep(stepAmount)}
          disabled={disabled || atMax}
          aria-label={`Increase amount by ${stepAmount} rupees`}
          className="w-9 md:w-8 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover active:bg-selected transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
