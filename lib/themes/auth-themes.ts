"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { isDarkTheme, type ThemeId } from "@/lib/theme";

export const PUBLIC_THEME_STORAGE_KEY = "gymapra_public_theme";
export const LEGACY_PUBLIC_THEME_STORAGE_KEY = "gymapra-public-theme";

export const PUBLIC_DARK_THEME_ID = "obsidian-ember" as const;
export const PUBLIC_LIGHT_THEME_ID = "titanium-chalk" as const;
export const DEFAULT_PUBLIC_THEME_ID = PUBLIC_LIGHT_THEME_ID;

export const AUTH_LIGHT_THEME_ID = PUBLIC_LIGHT_THEME_ID;
export const AUTH_DARK_THEME_ID = PUBLIC_DARK_THEME_ID;

export type PublicThemeId =
  | typeof PUBLIC_DARK_THEME_ID
  | typeof PUBLIC_LIGHT_THEME_ID;
export type AuthThemeId = PublicThemeId;

export interface PublicThemeOption {
  id: PublicThemeId;
  name: string;
  mode: "light" | "dark";
}

export const PUBLIC_THEME_OPTIONS: Record<PublicThemeId, PublicThemeOption> = {
  "obsidian-ember": {
    id: "obsidian-ember",
    name: "Black and Orange",
    mode: "dark",
  },
  "titanium-chalk": {
    id: "titanium-chalk",
    name: "White and Black",
    mode: "light",
  },
};

export const AUTH_THEME_OPTIONS = PUBLIC_THEME_OPTIONS;

export function resolvePublicTheme(
  rawTheme: ThemeId | string | null | undefined
): PublicThemeId {
  if (!rawTheme) return DEFAULT_PUBLIC_THEME_ID;
  if (rawTheme === PUBLIC_LIGHT_THEME_ID) return PUBLIC_LIGHT_THEME_ID;
  if (rawTheme === PUBLIC_DARK_THEME_ID) return PUBLIC_DARK_THEME_ID;
  return isDarkTheme(rawTheme) ? PUBLIC_DARK_THEME_ID : PUBLIC_LIGHT_THEME_ID;
}

export const resolveAuthTheme = resolvePublicTheme;

let switchRafOuter = 0;
let switchRafInner = 0;

function disableTransitionsForPaint(fn: () => void) {
  if (typeof document === "undefined" || typeof window === "undefined") {
    fn();
    return;
  }
  const root = document.documentElement;
  if (switchRafOuter) {
    cancelAnimationFrame(switchRafOuter);
    switchRafOuter = 0;
  }
  if (switchRafInner) {
    cancelAnimationFrame(switchRafInner);
    switchRafInner = 0;
  }
  root.classList.add("ga-theme-switching");
  fn();
  switchRafOuter = requestAnimationFrame(() => {
    switchRafOuter = 0;
    switchRafInner = requestAnimationFrame(() => {
      switchRafInner = 0;
      root.classList.remove("ga-theme-switching");
    });
  });
}

export function applyPublicThemeToDocument(themeId: PublicThemeId) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const dark = themeId === PUBLIC_DARK_THEME_ID;
  const nextScheme = dark ? "dark" : "light";
  if (root.getAttribute("data-theme") !== themeId) {
    root.setAttribute("data-theme", themeId);
  }
  if (root.dataset.theme !== themeId) {
    root.dataset.theme = themeId;
  }
  if (root.classList.contains("dark") !== dark) {
    root.classList.toggle("dark", dark);
  }
  if (root.style.colorScheme !== nextScheme) {
    root.style.colorScheme = nextScheme;
  }
}

export function getStoredPublicTheme(): PublicThemeId {
  if (typeof window === "undefined") return DEFAULT_PUBLIC_THEME_ID;
  try {
    const primary = localStorage.getItem(PUBLIC_THEME_STORAGE_KEY);
    if (primary) {
      return resolvePublicTheme(primary);
    }
    const legacy = localStorage.getItem(LEGACY_PUBLIC_THEME_STORAGE_KEY);
    if (legacy) {
      const normalized = resolvePublicTheme(legacy);
      localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, normalized);
      return normalized;
    }
    return DEFAULT_PUBLIC_THEME_ID;
  } catch {
    return DEFAULT_PUBLIC_THEME_ID;
  }
}

export function setPublicTheme(theme: PublicThemeId | string) {
  if (typeof window === "undefined") return;
  try {
    const valid = resolvePublicTheme(theme);
    localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, valid);
    disableTransitionsForPaint(() => {
      applyPublicThemeToDocument(valid);
    });
    window.dispatchEvent(
      new CustomEvent("gymapra-public-theme-change", { detail: valid })
    );
  } catch {
    // Ignore storage errors in private contexts
  }
}

function subscribePublicTheme(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const handleChange = (e: Event) => {
    if (e instanceof StorageEvent) {
      if (e.key !== null && e.key !== PUBLIC_THEME_STORAGE_KEY) {
        return;
      }
      // Only sync DOM here for cross-tab storage events; same-tab toggles already applied it once
      const next = getStoredPublicTheme();
      disableTransitionsForPaint(() => {
        applyPublicThemeToDocument(next);
      });
    }
    onStoreChange();
  };
  window.addEventListener("gymapra-public-theme-change", handleChange);
  window.addEventListener("storage", handleChange);
  return () => {
    window.removeEventListener("gymapra-public-theme-change", handleChange);
    window.removeEventListener("storage", handleChange);
  };
}

export function usePublicTheme() {
  const theme = useSyncExternalStore<PublicThemeId>(
    subscribePublicTheme,
    getStoredPublicTheme,
    () => DEFAULT_PUBLIC_THEME_ID
  );

  useEffect(() => {
    applyPublicThemeToDocument(theme);
  }, [theme]);

  const changePublicTheme = useCallback((next: PublicThemeId | string) => {
    setPublicTheme(next);
  }, []);

  const togglePublicTheme = useCallback(() => {
    const current = getStoredPublicTheme();
    const next =
      current === PUBLIC_DARK_THEME_ID
        ? PUBLIC_LIGHT_THEME_ID
        : PUBLIC_DARK_THEME_ID;
    setPublicTheme(next);
  }, []);

  return {
    theme,
    isDark: theme === PUBLIC_DARK_THEME_ID,
    changePublicTheme,
    togglePublicTheme,
    metadata: PUBLIC_THEME_OPTIONS[theme],
  };
}
