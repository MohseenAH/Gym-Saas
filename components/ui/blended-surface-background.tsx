import type { CSSProperties } from "react";

export type BlendedSurfaceToken = "background" | "card" | "sidebar";
export type BlendedGradientDirection =
  | "to-right"
  | "to-left"
  | "to-bottom"
  | "radial-edge";
export type BlendedOverlayIntensity = "subtle" | "medium" | "strong";
export type BlendedImagePosition =
  | "center"
  | "right"
  | "left"
  | "top"
  | "bottom"
  | "responsive"
  | "viewport";

export interface BlendedSurfaceBackgroundProps {
  /** Optimized local image asset path (defaults to /images/gym-background.webp). */
  imageSrc?: string;
  /** Responsive or fixed background focal point. */
  imagePosition?: BlendedImagePosition;
  /** Controls gradient coverage and contrast weight. */
  overlayIntensity?: BlendedOverlayIntensity;
  /** Direction of the main directional blend gradient. */
  gradientDirection?: BlendedGradientDirection;
  /** CSS theme surface token to blend into (no hardcoded theme hex colors). */
  surfaceToken?: BlendedSurfaceToken;
  /** Additional className for the background photo layer. */
  imageClassName?: string;
  /** Additional className for the outer fixed/absolute backdrop container. */
  className?: string;
  /** Optional subtle theme radial glow overlay variable (e.g. var(--bg-radial-glow)). */
  ambientGlowCss?: string;
}

const POSITION_CLASSES: Record<BlendedImagePosition, string> = {
  center: "bg-center",
  right: "bg-[center_right]",
  left: "bg-[center_left]",
  top: "bg-top",
  bottom: "bg-bottom",
  responsive: "bg-[72%_center] md:bg-[center_right]",
  viewport: "bg-[62%_center] md:bg-center",
};

const GRADIENT_DIRECTIONS: Record<BlendedGradientDirection, string> = {
  "to-right": "bg-gradient-to-r",
  "to-left": "bg-gradient-to-l",
  "to-bottom": "bg-gradient-to-b",
  "radial-edge": "bg-[radial-gradient(ellipse_at_right,var(--tw-gradient-stops))]",
};

const PRIMARY_GRADIENT_STOPS: Record<
  BlendedSurfaceToken,
  Record<BlendedOverlayIntensity, string>
> = {
  background: {
    subtle: "from-background/88 via-background/72 to-background/48 dark:from-background/84 dark:via-background/68 dark:to-background/42",
    medium: "from-background/94 via-background/82 to-background/58 dark:from-background/90 dark:via-background/76 dark:to-background/50",
    strong: "from-background/97 via-background/88 to-background/68 dark:from-background/94 dark:via-background/84 dark:to-background/60",
  },
  card: {
    subtle: "from-card via-card/74 to-card/25 dark:from-card dark:via-card/74 dark:to-card/30",
    medium: "from-card/95 via-card/84 to-card/55 dark:from-card/94 dark:via-card/82 dark:to-card/50",
    strong: "from-card/97 via-card/90 to-card/68 dark:from-card/96 dark:via-card/88 dark:to-card/62",
  },
  sidebar: {
    subtle: "from-sidebar/92 via-sidebar/76 to-sidebar/32",
    medium: "from-sidebar/96 via-sidebar/84 to-sidebar/44",
    strong: "from-sidebar/98 via-sidebar/90 to-sidebar/56",
  },
};

const SECONDARY_VIGNETTE_STOPS: Record<BlendedSurfaceToken, string> = {
  background: "bg-gradient-to-b from-background/70 via-transparent to-background/88",
  card: "bg-gradient-to-t from-card/92 via-transparent to-card/35",
  sidebar: "bg-gradient-to-t from-sidebar/94 via-transparent to-sidebar/25",
};

const SURFACE_FALLBACK_STYLE: Record<BlendedSurfaceToken, CSSProperties> = {
  background: {
    backgroundColor: "var(--background)",
    backgroundImage: "var(--bg-overlay)",
  },
  card: {
    backgroundColor: "var(--card)",
  },
  sidebar: {
    backgroundColor: "var(--sidebar)",
  },
};

/**
 * Reusable Three-Layer Theme-Adaptive Background Surface (Layers 1 & 2).
 * Render inside a `relative overflow-hidden` parent with `z-10` content above (Layer 3).
 * Uses zero client JS or state — dynamically adapts via CSS theme tokens on theme switch.
 */
export function BlendedSurfaceBackground({
  imageSrc = "/images/gym-background.webp",
  imagePosition = "center",
  overlayIntensity = "medium",
  gradientDirection = "to-right",
  surfaceToken = "card",
  imageClassName = "",
  className = "absolute inset-0",
  ambientGlowCss,
}: BlendedSurfaceBackgroundProps) {
  const dirClass = GRADIENT_DIRECTIONS[gradientDirection];
  const primaryStops = PRIMARY_GRADIENT_STOPS[surfaceToken][overlayIntensity];
  const secondaryStops = SECONDARY_VIGNETTE_STOPS[surfaceToken];
  const posClass = POSITION_CLASSES[imagePosition];

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-hidden z-0 ${className}`}
      style={SURFACE_FALLBACK_STYLE[surfaceToken]}
    >
      {/* Layer 1: Static Proportional Local Image */}
      <div
        className={`absolute inset-0 bg-cover bg-no-repeat transition-opacity duration-300 ${posClass} ${imageClassName}`}
        style={{ backgroundImage: `url('${imageSrc}')` }}
      />

      {/* Layer 2a: Primary Theme-Adaptive Directional Gradient (strong left -> lighter/softer right) */}
      {surfaceToken === "background" && overlayIntensity === "strong" ? (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(90deg, color-mix(in srgb, var(--background) 98%, transparent) 0%, color-mix(in srgb, var(--background) 78%, transparent) 50%, color-mix(in srgb, var(--background) 55%, transparent) 100%)",
          }}
        />
      ) : (
        <div className={`absolute inset-0 ${dirClass} ${primaryStops}`} />
      )}

      {/* Layer 2b: Gentle Vertical Edge Softening (keeps photograph recognizable) */}
      {surfaceToken === "background" ? (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(180deg, color-mix(in srgb, var(--background) 35%, transparent) 0%, transparent 24%, transparent 76%, color-mix(in srgb, var(--background) 48%, transparent) 100%)",
          }}
        />
      ) : (
        <div className={`absolute inset-0 ${secondaryStops}`} />
      )}

      {/* Optional Ambient Theme Glow */}
      {ambientGlowCss && (
        <div
          className="absolute inset-0"
          style={{ backgroundImage: ambientGlowCss }}
        />
      )}
    </div>
  );
}
