"use client";

import React, { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { usePublicTheme } from "@/lib/themes/auth-themes";

const noopSubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

interface PublicThemeToggleProps {
  placement?: "viewport" | "inline";
  className?: string;
}

export function PublicThemeToggle({
  placement = "viewport",
  className = "",
}: PublicThemeToggleProps) {
  const { isDark, togglePublicTheme } = usePublicTheme();
  const mounted = useSyncExternalStore(
    noopSubscribe,
    getClientSnapshot,
    getServerSnapshot
  );

  const placementClasses =
    placement === "viewport"
      ? "fixed top-3.5 right-3.5 sm:top-5 sm:right-5 z-40"
      : "relative";

  const label = mounted
    ? isDark
      ? "Switch to light theme"
      : "Switch to dark theme"
    : "Toggle color theme";

  return (
    <button
      type="button"
      onClick={togglePublicTheme}
      aria-label={label}
      aria-pressed={mounted ? isDark : undefined}
      title={label}
      className={`inline-flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-border bg-card text-foreground shadow-2xs transition-colors duration-150 motion-reduce:transition-none hover:border-primary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background cursor-pointer select-none shrink-0 ${placementClasses} ${className}`}
    >
      {/* Smooth Sun/Moon rotation & scale transition driven via .dark CSS class (zero SSR flash) */}
      <Sun
        className="h-[18px] w-[18px] text-primary transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none rotate-90 scale-0 opacity-0 dark:rotate-0 dark:scale-100 dark:opacity-100"
        aria-hidden="true"
      />
      <Moon
        className="absolute h-[18px] w-[18px] text-foreground transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none rotate-0 scale-100 opacity-100 dark:-rotate-90 dark:scale-0 dark:opacity-0"
        aria-hidden="true"
      />
    </button>
  );
}

export function AuthThemeToggle({
  className = "",
}: {
  className?: string;
}) {
  return <PublicThemeToggle placement="viewport" className={className} />;
}
