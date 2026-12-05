// ============================================================================
// GymApra V2 — 4-Theme Central Configuration Engine
// ============================================================================

export type ThemeId =
  | "titanium-chalk"
  | "glacier-frost"
  | "obsidian-champagne"
  | "obsidian-ember";

export const VALID_THEMES: readonly ThemeId[] = [
  "titanium-chalk",
  "glacier-frost",
  "obsidian-champagne",
  "obsidian-ember",
] as const;

export function isValidTheme(theme: string | null | undefined): theme is ThemeId {
  return typeof theme === "string" && (VALID_THEMES as readonly string[]).includes(theme);
}

export interface ThemeMetadata {
  id: ThemeId;
  name: string;
  mode: "light" | "dark";
  description: string;
  primaryColor: string;
  primaryHover: string;
  bgTone: string;
  swatchColors: [string, string]; // [surface, accent]
  sidebarBg: string;
  sidebarAccent: string;
  sidebarForeground: string;
  sidebarMuted: string;
}

export const THEME_LIST: ThemeMetadata[] = [
  {
    id: "titanium-chalk",
    name: "Titanium Chalk",
    mode: "light",
    description: "Crisp architectural chalk-white with sharp zinc contrast (Default Light).",
    primaryColor: "#18181B",
    primaryHover: "#27272A",
    bgTone: "#F4F5F7",
    swatchColors: ["#FFFFFF", "#18181B"],
    sidebarBg: "#18181B",
    sidebarAccent: "#2E2E33",
    sidebarForeground: "#FFFFFF",
    sidebarMuted: "#D4D4D8",
  },
  {
    id: "glacier-frost",
    name: "Glacier Frost",
    mode: "light",
    description: "Clean, crisp sapphire & glacier-white SaaS.",
    primaryColor: "#2563EB",
    primaryHover: "#1D4ED8",
    bgTone: "#E6EFF8",
    swatchColors: ["#FFFFFF", "#2563EB"],
    sidebarBg: "#10243E",
    sidebarAccent: "#234C78",
    sidebarForeground: "#FFFFFF",
    sidebarMuted: "#BFDBFE",
  },
  {
    id: "obsidian-champagne",
    name: "Obsidian Champagne",
    mode: "dark",
    description: "Premium, elegant dark luxury with warm champagne gold.",
    primaryColor: "#C9A66B",
    primaryHover: "#D6B77E",
    bgTone: "#111111",
    swatchColors: ["#1C1C1C", "#C9A66B"],
    sidebarBg: "#0B0B0B",
    sidebarAccent: "#2E271C",
    sidebarForeground: "#F5F5F4",
    sidebarMuted: "#B5AFA9",
  },
  {
    id: "obsidian-ember",
    name: "Obsidian Ember",
    mode: "dark",
    description: "Deep obsidian charcoal with high-contrast ember orange accents.",
    primaryColor: "#FF6500",
    primaryHover: "#FF7A26",
    bgTone: "#0E0E10",
    swatchColors: ["#1A1A1D", "#FF6500"],
    sidebarBg: "#09090A",
    sidebarAccent: "#2D1B0F",
    sidebarForeground: "#FAFAFA",
    sidebarMuted: "#A1A1AA",
  },
];

export const THEMES_BY_ID: Record<ThemeId, ThemeMetadata> = THEME_LIST.reduce(
  (acc, theme) => {
    acc[theme.id] = theme;
    return acc;
  },
  {} as Record<ThemeId, ThemeMetadata>
);

export const DEFAULT_THEME_ID: ThemeId = "titanium-chalk";
