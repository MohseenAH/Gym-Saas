"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface OptionTileItem<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  icon?: ReactNode;
  badgeClassName?: string;
  disabled?: boolean;
}

export interface OptionTileGroupProps<T extends string = string> {
  options: readonly OptionTileItem<T>[];
  value: T;
  onChange: (value: T) => void;
  columns?: 2 | 3 | 4;
  compact?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

const GRID_COLUMNS: Record<2 | 3 | 4, string> = {
  2: "grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
  4: "grid-cols-2 sm:grid-cols-4",
};

export function OptionTileGroup<T extends string = string>({
  options,
  value,
  onChange,
  columns = 3,
  compact = false,
  disabled = false,
  ariaLabel,
  className,
}: OptionTileGroupProps<T>) {
  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (disabled) return;
    const isNext = e.key === "ArrowRight" || e.key === "ArrowDown";
    const isPrev = e.key === "ArrowLeft" || e.key === "ArrowUp";
    if (!isNext && !isPrev) return;
    e.preventDefault();

    const step = isNext ? 1 : -1;
    let cursor = idx;
    for (let i = 0; i < options.length; i++) {
      cursor = (cursor + step + options.length) % options.length;
      if (!options[cursor].disabled) {
        onChange(options[cursor].value);
        break;
      }
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("grid gap-2", GRID_COLUMNS[columns], className)}
    >
      {options.map((opt, idx) => {
        const active = opt.value === value;
        const isDisabled = disabled || opt.disabled;

        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={isDisabled}
            onClick={() => {
              if (!isDisabled) onChange(opt.value);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "rounded-[10px] border text-left transition-all flex items-center gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-45 disabled:cursor-not-allowed",
              compact ? "min-h-[42px] px-2.5 py-2" : "min-h-[46px] px-3 py-2.5",
              active
                ? "border-primary bg-selected text-foreground shadow-xs ring-1 ring-primary/25"
                : "border-input bg-card text-muted-foreground hover:text-foreground hover:border-border-strong hover:bg-hover"
            )}
          >
            {opt.icon != null && (
              <span
                className={cn(
                  "w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border border-transparent transition-colors",
                  opt.badgeClassName ||
                    (active
                      ? "bg-primary/15 text-primary border-primary/25"
                      : "bg-muted text-muted-foreground")
                )}
              >
                {opt.icon}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span
                className={cn(
                  "block text-[12.5px] sm:text-[13px] leading-tight truncate",
                  active ? "font-semibold text-foreground" : "font-medium"
                )}
              >
                {opt.label}
              </span>
              {opt.description && (
                <span className="block text-[11px] text-muted-foreground truncate mt-0.5">
                  {opt.description}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
