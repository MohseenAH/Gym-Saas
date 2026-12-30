// ============================================================================
// GymApra V2 — 4-Theme Central Configuration Engine
// ============================================================================

export type ThemeId =
  | "titanium-chalk"
  | "ember-white"
  | "obsidian-champagne"
  | "obsidian-ember";

export const VALID_THEMES: readonly ThemeId[] = [
  "titanium-chalk",
  "ember-white",
  "obsidian-champagne",
  "obsidian-ember",
] as const;

export function isValidTheme(theme: string | null | undefined): theme is ThemeId {
  return typeof theme === "string" && (VALID_THEMES as readonly string[]).includes(theme);
}

export interface ThemeMetadata {
  id: ThemeId;
  name: string;
  subtitle: string; // 3-word operational subtitle
  mode: "light" | "dark";
  description: string;
  primaryColor: string;
  primaryHover: string;
  bgTone: string;
  swatchColors: [string, string]; // [surface, accent]
  swatchTriple: [string, string, string]; // [sidebar, canvas, accent]
  sidebarBg: string;
  sidebarAccent: string;
  sidebarForeground: string;
  sidebarMuted: string;
}

export const THEME_LIST: ThemeMetadata[] = [
  {
    id: "titanium-chalk",
    name: "Titanium Chalk",
    subtitle: "Crisp light rail",
    mode: "light",
    description: "Crisp architectural chalk-white with light rail and zinc contrast.",
    primaryColor: "#18181B",
    primaryHover: "#27272A",
    bgTone: "#F4F5F7",
    swatchColors: ["#FFFFFF", "#18181B"],
    swatchTriple: ["#FAFAFB", "#F4F5F7", "#18181B"],
    sidebarBg: "#FAFAFB",
    sidebarAccent: "#E8E8EC",
    sidebarForeground: "#09090B",
    sidebarMuted: "#52525B",
  },
  {
    id: "ember-white",
    name: "Ember White",
    subtitle: "Warm charcoal rail",
    mode: "light",
    description: "Warm-white canvas paired with a charcoal rail and ember orange accents.",
    primaryColor: "#C2410C",
    primaryHover: "#9A3412",
    bgTone: "#F6F5F2",
    swatchColors: ["#FFFFFF", "#C2410C"],
    swatchTriple: ["#1A1816", "#F6F5F2", "#C2410C"],
    sidebarBg: "#1A1816",
    sidebarAccent: "#2E251F",
    sidebarForeground: "#FAF7F2",
    sidebarMuted: "#C2B9AF",
  },
  {
    id: "obsidian-champagne",
    name: "Obsidian Champagne",
    subtitle: "Dark champagne gold",
    mode: "dark",
    description: "Premium, elegant dark luxury with warm champagne gold.",
    primaryColor: "#C9A66B",
    primaryHover: "#D6B77E",
    bgTone: "#111111",
    swatchColors: ["#1C1C1C", "#C9A66B"],
    swatchTriple: ["#0B0B0B", "#111111", "#C9A66B"],
    sidebarBg: "#0B0B0B",
    sidebarAccent: "#2E271C",
    sidebarForeground: "#F5F5F4",
    sidebarMuted: "#B5AFA9",
  },
  {
    id: "obsidian-ember",
    name: "Obsidian Ember",
    subtitle: "Dark ember orange",
    mode: "dark",
    description: "Deep obsidian charcoal with high-contrast ember orange accents.",
    primaryColor: "#FF6500",
    primaryHover: "#FF7A26",
    bgTone: "#0E0E10",
    swatchColors: ["#1A1A1D", "#FF6500"],
    swatchTriple: ["#09090A", "#0E0E10", "#FF6500"],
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
