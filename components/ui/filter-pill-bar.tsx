import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface FilterPillItem<T extends string> {
  id: T;
  label: ReactNode;
}

interface FilterPillBarProps<T extends string> {
  items: readonly FilterPillItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * Shared mobile filter-pill bar with even proportional spacing across compact widths.
 */
export function FilterPillBar<T extends string>({
  items,
  value,
  onChange,
  ariaLabel = "Filter criteria",
  className = "",
}: FilterPillBarProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("flex items-center gap-1.5 w-full flex-wrap sm:flex-nowrap", className)}
    >
      {items.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(item.id)}
            className={cn(
              "flex-auto h-8 px-2.5 rounded-full text-[11px] font-bold border whitespace-nowrap inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
              active
                ? "bg-primary text-primary-foreground border-primary shadow-xs"
                : "bg-card text-muted-foreground border-border hover:text-foreground"
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export interface FilterBarLayoutProps {
  periodSlot?: ReactNode;
  statusSlot?: ReactNode;
  searchSlot?: ReactNode;
  dateSlot?: ReactNode;
  actionsSlot?: ReactNode;
  className?: string;
}

/**
 * Responsive page filter bar container that wraps cleanly down to 360px mobile viewports
 * without truncating titles or forcing overlapping controls.
 */
export function FilterBarLayout({
  periodSlot,
  statusSlot,
  searchSlot,
  dateSlot,
  actionsSlot,
  className,
}: FilterBarLayoutProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
        className
      )}
    >
      {(searchSlot || periodSlot || dateSlot) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center flex-1 min-w-0">
          {searchSlot && (
            <div className="w-full sm:flex-1 sm:min-w-[200px] sm:max-w-[320px]">
              {searchSlot}
            </div>
          )}
          {periodSlot && (
            <div className="w-full sm:w-auto sm:min-w-[160px] shrink-0">
              {periodSlot}
            </div>
          )}
          {dateSlot && (
            <div className="w-full sm:w-auto shrink-0 flex flex-wrap items-center gap-2">
              {dateSlot}
            </div>
          )}
        </div>
      )}

      {(statusSlot || actionsSlot) && (
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
          {statusSlot && <div className="min-w-0 flex-1 sm:flex-initial">{statusSlot}</div>}
          {actionsSlot && <div className="shrink-0 flex items-center gap-2">{actionsSlot}</div>}
        </div>
      )}
    </div>
  );
}
