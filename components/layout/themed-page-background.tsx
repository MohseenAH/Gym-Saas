import { BlendedSurfaceBackground } from "@/components/ui/blended-surface-background";

interface ThemedPageBackgroundProps {
  variant?: "default" | "app-viewport";
}

export function ThemedPageBackground({
  variant = "default",
}: ThemedPageBackgroundProps) {
  if (variant === "app-viewport") {
    return (
      <BlendedSurfaceBackground
        imageSrc="/images/gym-background.webp"
        imagePosition="viewport"
        overlayIntensity="strong"
        gradientDirection="to-right"
        surfaceToken="background"
        imageClassName="opacity-60 md:opacity-65 [.dark_&]:opacity-65 md:[.dark_&]:opacity-70"
        ambientGlowCss="var(--bg-radial-glow)"
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none select-none transition-colors duration-300"
      style={{ background: "var(--bg-overlay)" }}
    />
  );
}
