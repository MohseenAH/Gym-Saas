"use client";

import type {
  InputHTMLAttributes,
  KeyboardEvent,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  WheelEvent,
} from "react";
import { forwardRef } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn, getTodayIST } from "@/lib/utils";

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  helperText?: ReactNode;
  error?: string | null;
  rightMeta?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function FormField({
  label,
  htmlFor,
  required = false,
  optional = false,
  hint,
  helperText,
  error,
  rightMeta,
  className,
  children,
}: FormFieldProps) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label
          htmlFor={htmlFor}
          className="block text-sm font-medium text-foreground leading-tight"
        >
          {label}
          {required && (
            <span className="ml-0.5 text-destructive-foreground" aria-hidden="true">
              *
            </span>
          )}
          {optional && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              (Optional)
            </span>
          )}
        </label>
        {hint && (
          <span className="text-xs font-normal text-muted-foreground shrink-0">
            {hint}
          </span>
        )}
      </div>

      {children}

      {(error || helperText || rightMeta) && (
        <div className="mt-1 flex items-start justify-between gap-2 text-xs">
          <div className="min-w-0">
            {error ? (
              <p role="alert" className="font-medium text-destructive-foreground">
                {error}
              </p>
            ) : helperText ? (
              <p className="text-muted-foreground">{helperText}</p>
            ) : null}
          </div>
          {rightMeta && (
            <span className="text-muted-foreground tabular-nums shrink-0">
              {rightMeta}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  leftIcon?: ReactNode;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  ({ className, hasError = false, leftIcon, ...props }, ref) => {
    if (leftIcon) {
      return (
        <div className="relative flex items-center">
          <span className="absolute left-3 text-muted-foreground pointer-events-none shrink-0 flex items-center">
            {leftIcon}
          </span>
          <input
            ref={ref}
            aria-invalid={hasError || props["aria-invalid"] || undefined}
            className={cn(
              "w-full h-11 md:h-10 pl-9 pr-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:border-ring transition-colors disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed",
              hasError && "border-destructive",
              className
            )}
            {...props}
          />
        </div>
      );
    }

    return (
      <input
        ref={ref}
        aria-invalid={hasError || props["aria-invalid"] || undefined}
        className={cn(
          "w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:border-ring transition-colors disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed",
          hasError && "border-destructive",
          className
        )}
        {...props}
      />
    );
  }
);
TextInput.displayName = "TextInput";

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(
  ({ className, hasError = false, rows = 2, ...props }, ref) => (
    <textarea
      ref={ref}
      rows={rows}
      aria-invalid={hasError || props["aria-invalid"] || undefined}
      className={cn(
        "w-full min-h-[72px] px-3 py-2.5 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:border-ring transition-colors resize-none disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed",
        hasError && "border-destructive",
        className
      )}
      {...props}
    />
  )
);
TextArea.displayName = "TextArea";

export interface NativeSelectProps
  extends SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

/**
 * Theme-styled native `<select>` with custom chevron icon and crisp dark/light option contrast.
 */
export const NativeSelect = forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, hasError = false, children, ...props }, ref) => (
    <div className="relative flex items-center">
      <select
        ref={ref}
        aria-invalid={hasError || props["aria-invalid"] || undefined}
        className={cn(
          "w-full h-11 md:h-10 appearance-none pl-3 pr-9 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:border-ring transition-colors cursor-pointer disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed [&_option]:bg-popover [&_option]:text-popover-foreground",
          hasError && "border-destructive",
          className
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="w-4 h-4 text-muted-foreground pointer-events-none absolute right-3 shrink-0"
        aria-hidden="true"
      />
    </div>
  )
);
NativeSelect.displayName = "NativeSelect";

export function parseFiniteNumber(
  value: number | string | null | undefined
): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function formatPaiseValue(paise: number, preserveTwoDecimals: boolean): string {
  const isNegative = paise < 0;
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const prefix = isNegative ? "-" : "";
  if (frac === 0) {
    return `${prefix}${whole}`;
  }
  const fracStr = String(frac).padStart(2, "0");
  if (preserveTwoDecimals) {
    return `${prefix}${whole}.${fracStr}`;
  }
  return `${prefix}${whole}.${fracStr.replace(/0+$/, "")}`;
}

export interface StepCurrencyOptions {
  currentValue: string;
  direction: 1 | -1;
  stepAmount?: number;
  minAmount?: number;
  maxAmount?: number;
}

/**
 * Pure integer-paise currency stepper helper.
 * - Empty or blank input starts from 0 (first increment => +stepAmount, clamped to bounds).
 * - Preserves exact decimals (e.g. 1250.50 + 100 => "1350.50").
 * - Guards against non-positive step amounts, NaN bounds, and inverted min > max.
 */
export function stepCurrencyValue({
  currentValue,
  direction,
  stepAmount = 100,
  minAmount = 0,
  maxAmount,
}: StepCurrencyOptions): string {
  const safeStep = parseFiniteNumber(stepAmount);
  if (safeStep === undefined || safeStep <= 0) return currentValue;

  const safeMin = parseFiniteNumber(minAmount);
  const safeMax = parseFiniteNumber(maxAmount);
  if (safeMin !== undefined && safeMax !== undefined && safeMin > safeMax) {
    return currentValue;
  }

  const trimmed = currentValue.trim();
  const hasTwoDecimals = /\.\d{2}$/.test(trimmed);
  const stepPaise = Math.round(safeStep * 100);
  if (stepPaise <= 0) return currentValue;

  const minPaise = safeMin !== undefined ? Math.round(safeMin * 100) : undefined;
  const maxPaise = safeMax !== undefined ? Math.round(safeMax * 100) : undefined;

  let nextPaise: number;
  if (trimmed === "") {
    if (direction === 1) {
      if (minPaise !== undefined && minPaise > 0) {
        nextPaise = minPaise;
      } else {
        nextPaise = stepPaise;
      }
    } else {
      nextPaise = minPaise !== undefined ? minPaise : 0;
    }
  } else {
    const currentNum = Number(trimmed);
    if (!Number.isFinite(currentNum)) return currentValue;
    const currentPaise = Math.round(currentNum * 100);
    nextPaise = currentPaise + direction * stepPaise;
  }

  if (minPaise !== undefined && nextPaise < minPaise) nextPaise = minPaise;
  if (maxPaise !== undefined && nextPaise > maxPaise) nextPaise = maxPaise;

  return formatPaiseValue(nextPaise, hasTwoDecimals);
}

export const OPERATIONAL_MIN_DATE = "2025-01-01";

export type DateConstraint =
  | "any"
  | "operational"
  | "past_or_today"
  | "today_or_future"
  | "dob";

export type DateConstraintPreset = DateConstraint;

export interface ResolvedDateBounds {
  min?: string;
  max?: string;
}

function isISODateString(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * Resolves native date input min/max bounds using IST YYYY-MM-DD dates.
 * - Defaults to `"any"` (zero global 2025 floor).
 * - Explicit `min` / `max` props always take precedence over preset defaults.
 * - If a loaded valid ISO `currentValue` falls outside a preset bound (historical edit),
 *   the effective preset bound relaxes to `currentValue` so native HTML5 validation
 *   does not block saving an unchanged historical record.
 */
export function resolveDateConstraintBounds(
  constraint: DateConstraint = "any",
  explicitMin?: string | number,
  explicitMax?: string | number,
  todayIST: string = getTodayIST(),
  currentValue?: string | number | readonly string[]
): ResolvedDateBounds {
  const minProp =
    explicitMin !== undefined && explicitMin !== ""
      ? String(explicitMin)
      : undefined;
  const maxProp =
    explicitMax !== undefined && explicitMax !== ""
      ? String(explicitMax)
      : undefined;

  let presetMin: string | undefined;
  let presetMax: string | undefined;

  if (constraint === "operational") {
    presetMin = OPERATIONAL_MIN_DATE;
  } else if (constraint === "past_or_today") {
    presetMin = OPERATIONAL_MIN_DATE;
    presetMax = todayIST;
  } else if (constraint === "dob") {
    presetMax = todayIST;
  } else if (constraint === "today_or_future") {
    presetMin = todayIST;
  }

  const loadedIso = isISODateString(currentValue) ? currentValue : undefined;

  if (minProp === undefined && presetMin && loadedIso && loadedIso < presetMin) {
    presetMin = loadedIso;
  }
  if (maxProp === undefined && presetMax && loadedIso && loadedIso > presetMax) {
    presetMax = loadedIso;
  }

  return {
    min: minProp ?? presetMin,
    max: maxProp ?? presetMax,
  };
}

export interface CurrencyInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  hasError?: boolean;
  prefixSymbol?: string;
  onValueChange?: (value: string) => void;
  showStepper?: boolean;
  stepAmount?: number;
  minAmount?: number;
  maxAmount?: number;
}

/**
 * Native `<input type="number" step="any" inputMode="decimal">` inside a unified bordered shell:
 * - Quiet `₹` prefix
 * - Optional integrated vertical ChevronUp/ChevronDown stepper (only when controlled with `onValueChange`)
 * - Hidden native spinners (`.no-spinners`)
 * - `tabular-nums` alignment
 * - Blurs on wheel events (no `preventDefault`) so modal scrolling never alters entered amount
 */
export const CurrencyInput = forwardRef<HTMLInputElement, CurrencyInputProps>(
  (
    {
      className,
      hasError = false,
      prefixSymbol = "₹",
      disabled,
      readOnly,
      onWheel,
      onKeyDown,
      onChange,
      onValueChange,
      showStepper,
      stepAmount = 100,
      minAmount,
      maxAmount,
      step = "any",
      inputMode = "decimal",
      value,
      min,
      max,
      ...props
    },
    ref
  ) => {
    const isControlled = value !== undefined;
    const rawStringValue = isControlled ? String(value ?? "") : "";
    const effectiveMin =
      parseFiniteNumber(minAmount) ?? parseFiniteNumber(min) ?? 0;
    const effectiveMax =
      parseFiniteNumber(maxAmount) ?? parseFiniteNumber(max);
    const safeStep = parseFiniteNumber(stepAmount);
    const boundsValid =
      effectiveMax === undefined || effectiveMin <= effectiveMax;

    const shouldShowStepper = showStepper ?? Boolean(onValueChange);
    const stepperEnabled = Boolean(
      shouldShowStepper &&
        typeof onValueChange === "function" &&
        isControlled &&
        safeStep !== undefined &&
        safeStep > 0 &&
        boundsValid
    );

    const parsedCurrent =
      rawStringValue.trim() === "" ? 0 : Number(rawStringValue);
    const currentIsFinite = Number.isFinite(parsedCurrent);
    const currentPaise = currentIsFinite ? Math.round(parsedCurrent * 100) : 0;

    const isLocked = Boolean(disabled || readOnly);
    const disableIncrement =
      isLocked ||
      !currentIsFinite ||
      (effectiveMax !== undefined &&
        currentPaise >= Math.round(effectiveMax * 100));
    const disableDecrement =
      isLocked ||
      !currentIsFinite ||
      (effectiveMin !== undefined &&
        currentPaise <= Math.round(effectiveMin * 100));

    const applyStep = (direction: 1 | -1) => {
      if (!stepperEnabled || isLocked || !onValueChange) return;
      const next = stepCurrencyValue({
        currentValue: rawStringValue,
        direction,
        stepAmount: safeStep,
        minAmount: effectiveMin,
        maxAmount: effectiveMax,
      });
      if (next !== rawStringValue) {
        onValueChange(next);
      }
    };

    const handleWheel = (e: WheelEvent<HTMLInputElement>) => {
      onWheel?.(e);
      e.currentTarget.blur();
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(e);
      if (e.defaultPrevented || !stepperEnabled || isLocked) return;
      if (e.key === "ArrowUp") {
        e.preventDefault();
        applyStep(1);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        applyStep(-1);
      }
    };

    return (
      <div
        className={cn(
          "w-full h-11 md:h-10 rounded-[10px] border border-input bg-input-bg flex items-stretch overflow-hidden hover:border-border-strong focus-within:ring-2 focus-within:ring-ring/25 focus-within:border-ring transition-colors",
          hasError && "border-destructive",
          disabled && "opacity-60 bg-disabled-bg text-disabled-text cursor-not-allowed"
        )}
      >
        <span
          aria-hidden="true"
          className="pl-3 pr-1.5 flex items-center text-sm font-semibold text-muted-foreground select-none shrink-0"
        >
          {prefixSymbol}
        </span>
        <input
          ref={ref}
          type="number"
          step={step}
          inputMode={inputMode}
          disabled={disabled}
          readOnly={readOnly}
          value={value}
          min={min}
          max={max}
          onChange={(e) => {
            onChange?.(e);
            onValueChange?.(e.target.value);
          }}
          data-compound-input="true"
          aria-invalid={hasError || props["aria-invalid"] || undefined}
          onWheel={handleWheel}
          onKeyDown={handleKeyDown}
          className={cn(
            "no-spinners w-full min-w-0 h-full bg-transparent text-base md:text-sm font-medium text-foreground tabular-nums placeholder:font-normal placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed",
            stepperEnabled ? "pr-2" : "pr-3",
            className
          )}
          {...props}
        />
        {stepperEnabled && (
          <div className="flex flex-col w-8 shrink-0 border-l border-border/80 divide-y divide-border/80">
            <button
              type="button"
              aria-label={`Increase amount by ₹${safeStep}`}
              disabled={disableIncrement}
              onClick={() => applyStep(1)}
              className="flex-1 min-h-0 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover active:bg-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              <ChevronUp className="w-3.5 h-3.5" strokeWidth={2.25} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Decrease amount by ₹${safeStep}`}
              disabled={disableDecrement}
              onClick={() => applyStep(-1)}
              className="flex-1 min-h-0 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover active:bg-active focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              <ChevronDown className="w-3.5 h-3.5" strokeWidth={2.25} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    );
  }
);
CurrencyInput.displayName = "CurrencyInput";

export interface DateInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  hasError?: boolean;
  dateConstraint?: DateConstraint;
}

/**
 * Native `<input type="date">` inheriting `[data-theme]` `color-scheme` cleanly
 * with IST YYYY-MM-DD preset constraints and explicit min/max precedence.
 */
export const DateInput = forwardRef<HTMLInputElement, DateInputProps>(
  (
    { className, hasError = false, dateConstraint = "any", min, max, value, ...props },
    ref
  ) => {
    const resolved = resolveDateConstraintBounds(
      dateConstraint,
      min,
      max,
      undefined,
      value
    );

    return (
      <input
        ref={ref}
        type="date"
        min={resolved.min}
        max={resolved.max}
        value={value}
        aria-invalid={hasError || props["aria-invalid"] || undefined}
        className={cn(
          "w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-base md:text-sm font-normal text-foreground tabular-nums hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:border-ring transition-colors disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed",
          hasError && "border-destructive",
          className
        )}
        {...props}
      />
    );
  }
);
DateInput.displayName = "DateInput";
