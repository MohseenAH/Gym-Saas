"use client";

import { useState, useRef, useEffect } from "react";
import { useGymTheme } from "@/lib/theme";
import { THEME_LIST } from "@/lib/themes/theme-config";
import { Palette, Check, ChevronDown } from "lucide-react";

function ThemeSwatchTriple({
  colors,
  size = "sm",
}: {
  colors: [string, string, string];
  size?: "sm" | "md";
}) {
  const dim = size === "md" ? "w-9 h-5 rounded-[6px]" : "w-6 h-4 rounded-[5px]";
  return (
    <span
      aria-hidden="true"
      className={`${dim} border border-border-strong/60 overflow-hidden grid grid-cols-3 shrink-0 shadow-2xs`}
    >
      <span style={{ backgroundColor: colors[0] }} title="Sidebar" />
      <span style={{ backgroundColor: colors[1] }} title="Canvas" />
      <span style={{ backgroundColor: colors[2] }} title="Accent" />
    </span>
  );
}

export function ThemeSwitcher() {
  const { theme, changeTheme, currentThemeMetadata } = useGymTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const switchTimerRef = useRef<number | null>(null);

  // Close on outside click and Escape; clean up switch-transition timer
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
      if (switchTimerRef.current !== null) {
        window.clearTimeout(switchTimerRef.current);
        switchTimerRef.current = null;
        document.documentElement.classList.remove("theme-switching");
      }
    };
  }, []);

  function handleSelectTheme(nextThemeId: string) {
    if (typeof window !== "undefined" && typeof document !== "undefined") {
      const reducedMotion = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)"
      ).matches;
      if (!reducedMotion) {
        if (switchTimerRef.current !== null) {
          window.clearTimeout(switchTimerRef.current);
        }
        document.documentElement.classList.add("theme-switching");
        switchTimerRef.current = window.setTimeout(() => {
          document.documentElement.classList.remove("theme-switching");
          switchTimerRef.current = null;
        }, 200);
      }
    }
    changeTheme(nextThemeId);
    setOpen(false);
  }

  return (
    <div className="relative" ref={containerRef}>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 rounded-xl border border-input bg-card hover:bg-hover text-foreground text-xs sm:text-sm font-medium transition-colors shadow-2xs focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/25 cursor-pointer"
        aria-label="Change theme"
        aria-expanded={open}
        aria-haspopup="true"
        title={`Current Theme: ${currentThemeMetadata.name}`}
      >
        <Palette className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />

        {/* 3-Swatch Preview (Sidebar / Canvas / Accent) */}
        <ThemeSwatchTriple colors={currentThemeMetadata.swatchTriple} size="sm" />

        <span className="hidden lg:inline font-semibold text-xs text-foreground truncate max-w-[132px]">
          {currentThemeMetadata.name}
        </span>

        <ChevronDown
          className={`w-3 h-3 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none shrink-0 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {/* Dropdown Menu */}
      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 rounded-2xl border border-border bg-popover shadow-[var(--shadow-popover)] p-1.5 z-50 text-popover-foreground animate-in fade-in-50 zoom-in-95 duration-150 motion-reduce:animate-none"
        >
          <div className="px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground border-b border-border mb-1 flex items-center justify-between">
            <span>Workspace theme</span>
            <span className="text-[11px] font-medium text-primary capitalize">
              {currentThemeMetadata.mode}
            </span>
          </div>

          <div className="space-y-1">
            {THEME_LIST.map((t) => {
              const isSelected = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectTheme(t.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/25 ${
                    isSelected
                      ? "bg-accent border border-primary/40 text-accent-foreground font-semibold"
                      : "hover:bg-hover text-foreground border border-transparent"
                  }`}
                  role="menuitemradio"
                  aria-checked={isSelected}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* 3-Swatch Preview (Sidebar / Canvas / Accent) */}
                    <ThemeSwatchTriple colors={t.swatchTriple} size="md" />

                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-foreground leading-tight truncate">
                        {t.name}
                      </div>
                      <div className="text-[11px] text-muted-foreground leading-tight mt-0.5 truncate">
                        {t.subtitle}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 ml-2">
                    <span className="text-[10px] font-medium capitalize px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                      {t.mode}
                    </span>
                    {isSelected && (
                      <Check
                        className="w-3.5 h-3.5 text-primary stroke-[2.5] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
