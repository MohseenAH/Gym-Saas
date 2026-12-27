"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SelectFieldProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  required?: boolean;
  hasError?: boolean;
  leftIcon?: React.ReactNode;
  ariaLabel?: string;
  className?: string;
}

interface MenuCoords {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export function SelectField({
  id,
  value,
  onChange,
  options,
  placeholder = "Select an option",
  searchable = false,
  searchPlaceholder = "Search options...",
  disabled = false,
  required = false,
  hasError = false,
  leftIcon,
  ariaLabel,
  className,
}: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [isMobile, setIsMobile] = useState(false);
  const [coords, setCoords] = useState<MenuCoords>({
    left: 0,
    width: 240,
    top: 0,
    maxHeight: 280,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.description || "").toLowerCase().includes(q)
    );
  }, [options, search]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile) return;

    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, Math.min(300, openUp ? spaceAbove : spaceBelow));

    setCoords({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
      width: Math.max(rect.width, 180),
      top: openUp ? undefined : rect.bottom + 6,
      bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
      maxHeight,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const initialIdx = filteredOptions.findIndex(
      (o) => o.value === value && !o.disabled
    );
    setActiveIndex(initialIdx >= 0 ? initialIdx : filteredOptions.findIndex((o) => !o.disabled));

    if (searchable) {
      requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
    }

    const handleScrollOrResize = () => updatePosition();
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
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
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => {
          for (let i = prev + 1; i < filteredOptions.length; i++) {
            if (!filteredOptions[i].disabled) return i;
          }
          return prev;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) => {
          for (let i = prev - 1; i >= 0; i--) {
            if (!filteredOptions[i].disabled) return i;
          }
          return prev;
        });
      } else if (e.key === "Enter" && activeIndex >= 0) {
        const opt = filteredOptions[activeIndex];
        if (opt && !opt.disabled) {
          e.preventDefault();
          onChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus({ preventScroll: true });
        }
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
  }, [open, searchable, activeIndex, filteredOptions.length]);

  const handleToggle = () => {
    if (disabled) return;
    setSearch("");
    setOpen((prev) => !prev);
  };

  const handleSelect = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    setSearch("");
    triggerRef.current?.focus({ preventScroll: true });
  };

  const menuBody = (
    <>
      {isMobile && (
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-border shrink-0">
          <div className="min-w-0">
            <div
              aria-hidden="true"
              className="w-9 h-1 rounded-full bg-border-strong/70 mx-auto mb-2 sm:hidden"
            />
            <span className="text-sm font-semibold text-foreground">
              {ariaLabel || placeholder}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close options"
            className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-hover cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {searchable && (
        <div className="p-2 border-b border-border shrink-0">
          <div className="relative flex items-center">
            <Search className="w-4 h-4 text-muted-foreground absolute left-2.5 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setActiveIndex(0);
              }}
              placeholder={searchPlaceholder}
              className="w-full h-10 md:h-9 pl-8 pr-3 rounded-lg border border-input bg-input-bg text-[16px] md:text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
            />
          </div>
        </div>
      )}

      <div
        role="listbox"
        aria-label={ariaLabel || placeholder}
        className="overflow-y-auto overscroll-contain p-1.5 space-y-0.5 flex-1 min-h-0"
        style={isMobile ? { maxHeight: "55dvh" } : { maxHeight: `${coords.maxHeight - (searchable ? 52 : 0)}px` }}
      >
        {filteredOptions.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-muted-foreground">
            No matching options
          </div>
        ) : (
          filteredOptions.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isActive = idx === activeIndex;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => handleSelect(opt)}
                className={cn(
                  "w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
                  isSelected
                    ? "bg-selected text-foreground"
                    : isActive
                      ? "bg-hover text-foreground"
                      : "text-foreground hover:bg-hover"
                )}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {opt.icon && (
                    <span className="shrink-0 flex items-center">{opt.icon}</span>
                  )}
                  <span className="min-w-0">
                    <span className={cn("block text-sm truncate", isSelected ? "font-semibold" : "font-medium")}>
                      {opt.label}
                    </span>
                    {opt.description && (
                      <span className="block text-xs text-muted-foreground truncate mt-0.5">
                        {opt.description}
                      </span>
                    )}
                  </span>
                </span>
                {isSelected && (
                  <Check className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })
        )}
      </div>
    </>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required || undefined}
        aria-invalid={hasError || undefined}
        aria-label={ariaLabel}
        onClick={handleToggle}
        className={cn(
          "w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-left flex items-center justify-between gap-2 text-[16px] md:text-sm font-normal text-foreground hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:border-ring transition-colors cursor-pointer disabled:opacity-60 disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed",
          hasError && "border-destructive",
          open && "border-ring ring-2 ring-ring/20",
          className
        )}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {selectedOption?.icon ? (
            <span className="shrink-0 flex items-center">{selectedOption.icon}</span>
          ) : leftIcon ? (
            <span className="shrink-0 text-muted-foreground flex items-center">
              {leftIcon}
            </span>
          ) : null}
          <span
            className={cn(
              "truncate",
              !selectedOption && "text-muted-foreground/75"
            )}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-150",
            open && "rotate-180"
          )}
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
                ref={menuRef}
                className="w-full max-h-[75dvh] rounded-t-[20px] bg-popover text-popover-foreground border-t border-border shadow-[var(--shadow-popover)] flex flex-col overflow-hidden pb-[max(0.5rem,env(safe-area-inset-bottom))]"
              >
                {menuBody}
              </div>
            </div>
          ) : (
            <div
              ref={menuRef}
              style={{
                position: "fixed",
                left: coords.left,
                width: coords.width,
                top: coords.top,
                bottom: coords.bottom,
                zIndex: 95,
              }}
              className="rounded-[12px] bg-popover text-popover-foreground border border-border shadow-[var(--shadow-popover)] flex flex-col overflow-hidden animate-in fade-in zoom-in-[0.98] duration-100"
            >
              {menuBody}
            </div>
          ),
          document.body
        )}
    </>
  );
}
