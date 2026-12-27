"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn, getTodayIST } from "@/lib/utils";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

/**
 * Pure IST calendar parser (never calls new Date("YYYY-MM-DD") to prevent UTC off-by-one shifts).
 */
export function parseISODate(
  iso?: string | null
): { year: number; month: number; day: number } | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const year = Number.parseInt(iso.slice(0, 4), 10);
  const month = Number.parseInt(iso.slice(5, 7), 10);
  const day = Number.parseInt(iso.slice(8, 10), 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function formatISODate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatDisplayDDMMYYYY(iso?: string | null): string {
  const parsed = parseISODate(iso);
  if (!parsed) return "";
  return `${String(parsed.day).padStart(2, "0")}-${String(parsed.month).padStart(2, "0")}-${parsed.year}`;
}

export function isDateDisabled(
  iso: string,
  min?: string,
  max?: string
): boolean {
  if (min && /^\d{4}-\d{2}-\d{2}$/.test(min) && iso < min) return true;
  if (max && /^\d{4}-\d{2}-\d{2}$/.test(max) && iso > max) return true;
  return false;
}

export interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

export function getCalendarGrid(year: number, month: number): CalendarCell[] {
  const firstDayOfWeek = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const daysInPrevMonth = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();

  const cells: CalendarCell[] = [];
  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const d = daysInPrevMonth - i;
    cells.push({
      iso: formatISODate(prevYear, prevMonth, d),
      day: d,
      inCurrentMonth: false,
    });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      iso: formatISODate(year, month, d),
      day: d,
      inCurrentMonth: true,
    });
  }
  const trailing = cells.length % 7 === 0 ? 0 : 7 - (cells.length % 7);
  for (let d = 1; d <= trailing; d++) {
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    cells.push({
      iso: formatISODate(nextYear, nextMonth, d),
      day: d,
      inCurrentMonth: false,
    });
  }
  return cells;
}

export interface DatePickerProps {
  id?: string;
  value: string;
  onChange: (isoDate: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  clearable?: boolean;
  disabled?: boolean;
  required?: boolean;
  hasError?: boolean;
  ariaLabel?: string;
  className?: string;
}

interface PopoverCoords {
  left: number;
  top?: number;
  bottom?: number;
}

export function DatePicker({
  id,
  value,
  onChange,
  min,
  max,
  placeholder = "DD-MM-YYYY",
  clearable = false,
  disabled = false,
  required = false,
  hasError = false,
  ariaLabel,
  className,
}: DatePickerProps) {
  const todayIso = useMemo(() => getTodayIST(), []);
  const initialParsed = parseISODate(value) || parseISODate(todayIso)!;

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initialParsed.year);
  const [viewMonth, setViewMonth] = useState(initialParsed.month);
  const [isMobile, setIsMobile] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords>({ left: 8, top: 8 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const displayValue = formatDisplayDDMMYYYY(value);
  const cells = useMemo(
    () => getCalendarGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const yearOptions = useMemo(() => {
    const center = initialParsed.year;
    const years: number[] = [];
    for (let y = center - 10; y <= center + 10; y++) years.push(y);
    if (!years.includes(viewYear)) years.push(viewYear);
    return years.sort((a, b) => a - b);
  }, [initialParsed.year, viewYear]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile) return;

    const rect = el.getBoundingClientRect();
    const popW = 296;
    const popH = 340;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openUp = spaceBelow < popH && rect.top > spaceBelow;
    setCoords({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - popW - 8)),
      top: openUp ? undefined : rect.bottom + 6,
      bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
    });
  };

  useEffect(() => {
    if (!open) return;
    const anchor = parseISODate(value) || parseISODate(todayIso)!;
    setViewYear(anchor.year);
    setViewMonth(anchor.month);
    updatePosition();

    const handleScrollOrResize = () => updatePosition();
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };

    window.addEventListener("resize", handleScrollOrResize);
    window.addEventListener("scroll", handleScrollOrResize, true);
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    window.addEventListener("keydown", handleKey, true);
    return () => {
      window.removeEventListener("resize", handleScrollOrResize);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      window.removeEventListener("keydown", handleKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const shiftMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  };

  const handlePick = (iso: string) => {
    if (isDateDisabled(iso, min, max)) return;
    onChange(iso);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const calendarContent = (
    <div className="p-3.5 space-y-3">
      {/* Header row with quick Month/Year switch */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          aria-label="Previous month"
          className="h-9 w-9 sm:h-8 sm:w-8 rounded-lg border border-border bg-card hover:bg-hover text-foreground flex items-center justify-center cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-1.5 min-w-0">
          <select
            aria-label="Select month"
            value={viewMonth}
            onChange={(e) => setViewMonth(Number(e.target.value))}
            className="h-9 sm:h-8 px-2 rounded-lg border border-input bg-input-bg text-xs sm:text-[13px] font-semibold text-foreground cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring/20"
          >
            {MONTH_NAMES.map((mName, idx) => (
              <option key={mName} value={idx + 1} className="bg-popover text-popover-foreground">
                {mName.slice(0, 3)}
              </option>
            ))}
          </select>
          <select
            aria-label="Select year"
            value={viewYear}
            onChange={(e) => setViewYear(Number(e.target.value))}
            className="h-9 sm:h-8 px-2 rounded-lg border border-input bg-input-bg text-xs sm:text-[13px] font-semibold text-foreground tabular-nums cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring/20"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y} className="bg-popover text-popover-foreground">
                {y}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => shiftMonth(1)}
          aria-label="Next month"
          className="h-9 w-9 sm:h-8 sm:w-8 rounded-lg border border-border bg-card hover:bg-hover text-foreground flex items-center justify-center cursor-pointer shrink-0"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Weekday headers */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((wd) => (
          <span
            key={wd}
            className="text-[11px] font-semibold text-muted-foreground py-1"
          >
            {wd}
          </span>
        ))}
      </div>

      {/* Day grid */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell) => {
          const isSelected = cell.iso === value;
          const isToday = cell.iso === todayIso;
          const cellDisabled = isDateDisabled(cell.iso, min, max);
          return (
            <button
              key={cell.iso}
              type="button"
              disabled={cellDisabled}
              onClick={() => handlePick(cell.iso)}
              aria-label={formatDisplayDDMMYYYY(cell.iso)}
              aria-pressed={isSelected}
              className={cn(
                "h-9 w-full rounded-lg text-xs font-medium tabular-nums flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed",
                isSelected
                  ? "bg-primary text-primary-foreground font-bold shadow-xs"
                  : isToday
                    ? "bg-accent text-accent-foreground border border-primary/40 font-semibold"
                    : cell.inCurrentMonth
                      ? "text-foreground hover:bg-hover"
                      : "text-muted-foreground/55 hover:bg-hover/60"
              )}
            >
              {cell.day}
            </button>
          );
        })}
      </div>

      {/* Footer actions */}
      <div className="pt-2 border-t border-border flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={isDateDisabled(todayIso, min, max)}
          onClick={() => handlePick(todayIso)}
          className="h-9 sm:h-8 px-3 rounded-lg bg-accent hover:bg-hover text-accent-foreground text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Today
        </button>

        <div className="flex items-center gap-2">
          {clearable && value && (
            <button
              type="button"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className="h-9 sm:h-8 px-2.5 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-hover text-xs font-semibold cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="h-9 sm:h-8 px-2.5 rounded-lg border border-border text-foreground hover:bg-hover text-xs font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-required={required || undefined}
        aria-invalid={hasError || undefined}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={cn(
          "w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-left flex items-center justify-between gap-2 text-[16px] md:text-sm font-normal text-foreground hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors cursor-pointer disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed",
          hasError && "border-destructive",
          open && "border-ring ring-2 ring-ring/20",
          className
        )}
      >
        <span
          className={cn(
            "tabular-nums truncate",
            !displayValue && "text-muted-foreground/75"
          )}
        >
          {displayValue || placeholder}
        </span>
        {/* Exactly ONE calendar icon */}
        <Calendar
          className="w-4 h-4 text-muted-foreground shrink-0"
          aria-hidden="true"
        />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          isMobile ? (
            <div
              className="fixed inset-0 z-[95] bg-black/55 backdrop-blur-[1px] flex items-end justify-center animate-in fade-in duration-150"
              onClick={(e) => {
                if (e.target === e.currentTarget) setOpen(false);
              }}
            >
              <div
                ref={popoverRef}
                role="dialog"
                aria-modal="true"
                aria-label={ariaLabel || "Select date"}
                className="w-full rounded-t-[20px] bg-popover text-popover-foreground border-t border-border shadow-[var(--shadow-popover)] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
              >
                <div className="flex items-center justify-between px-4 pt-3 pb-1">
                  <span className="text-sm font-semibold text-foreground">
                    {ariaLabel || "Select date"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close calendar"
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-hover cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {calendarContent}
              </div>
            </div>
          ) : (
            <div
              ref={popoverRef}
              role="dialog"
              aria-label={ariaLabel || "Select date"}
              style={{
                position: "fixed",
                left: coords.left,
                top: coords.top,
                bottom: coords.bottom,
                width: 296,
                zIndex: 95,
              }}
              className="rounded-[12px] bg-popover text-popover-foreground border border-border shadow-[var(--shadow-popover)] animate-in fade-in zoom-in-[0.98] duration-100"
            >
              {calendarContent}
            </div>
          ),
          document.body
        )}
    </>
  );
}
