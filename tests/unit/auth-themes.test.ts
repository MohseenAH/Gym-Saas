import { setPreferenceCookie } from "@/lib/preference-cookie";
import { describe, it, expect, vi, afterEach } from "vitest";
import { VALID_THEMES } from "@/lib/themes/theme-config";
import {
  AUTH_DARK_THEME_ID,
  AUTH_LIGHT_THEME_ID,
  AUTH_THEME_OPTIONS,
  DEFAULT_PUBLIC_THEME_ID,
  LEGACY_PUBLIC_THEME_STORAGE_KEY,
  PUBLIC_DARK_THEME_ID,
  PUBLIC_LIGHT_THEME_ID,
  PUBLIC_THEME_OPTIONS,
  PUBLIC_THEME_STORAGE_KEY,
  getStoredPublicTheme,
  resolveAuthTheme,
  resolvePublicTheme,
  setPublicTheme,
} from "@/lib/themes/auth-themes";

describe("Shared Public Dual-Theme Architecture", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exposes exactly obsidian-ember (Black and Orange) and titanium-chalk (White and Black) on public surfaces", () => {
    expect(Object.keys(PUBLIC_THEME_OPTIONS)).toEqual([
      PUBLIC_DARK_THEME_ID,
      PUBLIC_LIGHT_THEME_ID,
    ]);
    expect(PUBLIC_DARK_THEME_ID).toBe("obsidian-ember");
    expect(PUBLIC_LIGHT_THEME_ID).toBe("titanium-chalk");
    expect(DEFAULT_PUBLIC_THEME_ID).toBe("obsidian-ember");
    expect(PUBLIC_THEME_OPTIONS[PUBLIC_DARK_THEME_ID].name).toBe(
      "Black and Orange"
    );
    expect(PUBLIC_THEME_OPTIONS[PUBLIC_LIGHT_THEME_ID].name).toBe(
      "White and Black"
    );

    expect(AUTH_DARK_THEME_ID).toBe("obsidian-ember");
    expect(AUTH_LIGHT_THEME_ID).toBe("titanium-chalk");
    expect(AUTH_THEME_OPTIONS).toBe(PUBLIC_THEME_OPTIONS);
  });

  it("isolates gymapra_public_theme from the authenticated gymapra_theme storage key", () => {
    const appThemeKey = "gymapra_theme";
    expect(PUBLIC_THEME_STORAGE_KEY).toBe("gymapra_public_theme");
    expect(PUBLIC_THEME_STORAGE_KEY).not.toBe(appThemeKey);
  });

  it("preserves all four global main-application themes without removing glacier-frost or obsidian-champagne", () => {
    expect(VALID_THEMES).toContain("titanium-chalk");
    expect(VALID_THEMES).toContain("glacier-frost");
    expect(VALID_THEMES).toContain("obsidian-champagne");
    expect(VALID_THEMES).toContain("obsidian-ember");
    expect(VALID_THEMES).toHaveLength(4);
  });

  it("maps light, dark, and null preferences deterministically onto the 2 public themes", () => {
    expect(resolvePublicTheme("obsidian-ember")).toBe("obsidian-ember");
    expect(resolvePublicTheme("obsidian-champagne")).toBe("obsidian-ember");
    expect(resolvePublicTheme("titanium-chalk")).toBe("titanium-chalk");
    expect(resolvePublicTheme("glacier-frost")).toBe("titanium-chalk");
    expect(resolvePublicTheme(null)).toBe("obsidian-ember");
    expect(resolveAuthTheme("glacier-frost")).toBe("titanium-chalk");
  });

  it("migrates legacy public theme key and switches public theme without altering gymapra_theme", () => {
    const appThemeKey = "gymapra_theme";
    const store: Record<string, string> = {
      [appThemeKey]: "glacier-frost",
      [LEGACY_PUBLIC_THEME_STORAGE_KEY]: "titanium-chalk",
    };

    const classList = { toggle: vi.fn() };
    const documentElement = {
      setAttribute: vi.fn(),
      dataset: {} as Record<string, string>,
      classList,
      style: {} as Record<string, string>,
    };

    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
    });
    vi.stubGlobal("document", { documentElement });
    vi.stubGlobal("window", {
      dispatchEvent: vi.fn(),
    });
    vi.stubGlobal(
      "CustomEvent",
      class MockCustomEvent {
        type: string;
        detail: unknown;
        constructor(type: string, init?: { detail?: unknown }) {
          this.type = type;
          this.detail = init?.detail;
        }
      }
    );

    expect(getStoredPublicTheme()).toBe("titanium-chalk");
    expect(store[PUBLIC_THEME_STORAGE_KEY]).toBe("titanium-chalk");
    expect(store[appThemeKey]).toBe("glacier-frost");

    setPublicTheme("obsidian-ember");
    expect(store[PUBLIC_THEME_STORAGE_KEY]).toBe("obsidian-ember");
    expect(store[appThemeKey]).toBe("glacier-frost");
  });
});

it("secures workspace preferences and deletions on HTTPS and preserves local HTTP", () => {
  try {
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal("window", { location: { protocol: "https:" } });
    setPreferenceCookie("gymapra_branch_abc", "x;y", 30);
    expect(document.cookie).toBe("gymapra_branch_abc=x%3By; Path=/; Max-Age=30; SameSite=Lax; Secure");
    setPreferenceCookie("gymapra_branch_abc", "", 0);
    expect(document.cookie).toContain("Max-Age=0; SameSite=Lax; Secure");
    vi.stubGlobal("window", { location: { protocol: "http:" } });
    setPreferenceCookie("gymapra_last_gym_id", "abc", 30);
    expect(document.cookie).toMatch(/SameSite=Lax$/);
  } finally {
    vi.unstubAllGlobals();
  }
});
