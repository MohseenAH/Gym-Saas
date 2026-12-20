import React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AuthBrandMark } from "@/components/auth/auth-primitives";
import { AuthThemeToggle } from "@/components/auth/auth-theme-toggle";

export interface AuthSplitLayoutProps {
  imageSrc: string;
  imageAlt?: string;
  anchorText?: string;
  anchorSubtext?: string;
  backLink?: {
    href: string;
    label: string;
  };
  title?: string;
  subtitle?: string;
  cardWidth?: "default" | "wide";
  compact?: boolean;
  /** Optional compatibility props for upcoming or migrating screens */
  leftHeadline?: string;
  leftSubheadline?: string;
  desktopTitle?: string;
  desktopSubtitle?: string;
  mobileHeadline?: string;
  mobileSubheadline?: string;
  children: React.ReactNode;
}

const TRANSPARENT_PIXEL_DATA_URI =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export function AuthSplitLayout({
  imageSrc,
  imageAlt = "",
  anchorText,
  anchorSubtext,
  backLink,
  title,
  subtitle,
  cardWidth = "default",
  compact = false,
  leftHeadline,
  leftSubheadline,
  desktopTitle,
  desktopSubtitle,
  children,
}: AuthSplitLayoutProps) {
  const resolvedAnchor =
    anchorText || leftHeadline || "Run every branch. Zero friction.";
  const resolvedSubtext = anchorSubtext || leftSubheadline;
  const resolvedTitle = title || desktopTitle;
  const resolvedSubtitle = subtitle || desktopSubtitle;
  const cardMaxWidthClass =
    cardWidth === "wide" ? "max-w-[480px]" : "max-w-[460px]";

  return (
    <div
      data-auth-surface="true"
      className="min-h-dvh w-full bg-background text-foreground grid grid-cols-1 lg:grid-cols-[48%_52%] lg:h-dvh lg:overflow-hidden overflow-x-clip"
    >
      {/* Full-height left gym photography panel on desktop (>= 1024px) */}
      <aside
        aria-hidden="true"
        className="hidden lg:block relative lg:h-full overflow-hidden bg-[#0E0E10] select-none"
      >
        {/* Background photography layer kept out of flex flow so mobile never fetches it */}
        <div className="absolute inset-0 z-0">
          <picture className="block h-full w-full">
            <source media="(min-width: 1024px)" srcSet={imageSrc} />
            <img
              src={TRANSPARENT_PIXEL_DATA_URI}
              alt={imageAlt}
              decoding="async"
              className="h-full w-full object-cover object-center"
            />
          </picture>
        </div>

        {/* Medium dark overlay (~45%) preserving equipment clarity */}
        <div className="absolute inset-0 z-[1] bg-black/45" />

        {/* Subtle bottom gradient behind marketing copy */}
        <div
          className="absolute inset-x-0 bottom-0 h-[48%] z-[1]"
          style={{
            background:
              "linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.80) 100%)",
          }}
        />

        {/* Foreground layout: pinned top-left logo + bottom-left marketing copy */}
        <div className="relative z-[2] flex h-full flex-col justify-between p-8 xl:p-11">
          <div>
            <Link
              href="/"
              tabIndex={-1}
              className="inline-flex focus:outline-none"
            >
              <AuthBrandMark onPhoto size="default" />
            </Link>
          </div>

          <div className="max-w-md space-y-2">
            <p className="text-[26px] xl:text-[30px] font-bold tracking-[-0.025em] leading-[1.2] text-white whitespace-pre-line">
              {resolvedAnchor}
            </p>
            {resolvedSubtext && (
              <p className="text-sm leading-relaxed text-white/80 whitespace-pre-line max-w-sm">
                {resolvedSubtext}
              </p>
            )}
          </div>
        </div>
      </aside>

      {/* Right authentication panel (~52% desktop / single-column mobile & tablet) */}
      <AuthThemeToggle />
      <main
        className={`flex min-h-dvh lg:min-h-0 lg:h-full flex-col bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 ${
          compact ? "sm:py-4 lg:px-8 lg:py-4" : "sm:py-6 lg:px-10 lg:py-8"
        } lg:overflow-y-auto overflow-x-clip`}
      >
        {/* Compact mobile/tablet brand header (< 1024px) kept clear of fixed corner toggle */}
        <div
          className={`mx-auto flex w-full ${cardMaxWidthClass} lg:hidden items-center min-h-[38px] pr-12 pb-3 sm:pb-4 shrink-0`}
        >
          <Link
            href="/"
            aria-label="GymApra home"
            className="inline-flex rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <AuthBrandMark onPhoto={false} size="compact" />
          </Link>
        </div>

        {/* Independent centered authentication card */}
        <div
          className={`my-auto mx-auto w-full ${cardMaxWidthClass} rounded-2xl border border-border bg-card text-card-foreground shadow-[var(--shadow-card)] ${
            compact ? "p-5 sm:p-6" : "p-5 sm:p-7"
          }`}
        >
          {backLink && (
            <Link
              href={backLink.href}
              className={`inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted-foreground hover:text-foreground transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded ${
                compact ? "mb-2.5" : "mb-4"
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {backLink.label}
            </Link>
          )}

          {(resolvedTitle || resolvedSubtitle) && (
            <div className={compact ? "mb-3" : "mb-4 sm:mb-5"}>
              {resolvedTitle && (
                <h1 className="text-2xl font-bold tracking-[-0.025em] text-foreground leading-tight">
                  {resolvedTitle}
                </h1>
              )}
              {resolvedSubtitle && (
                <p className="text-xs sm:text-[13px] text-muted-foreground mt-1 leading-snug">
                  {resolvedSubtitle}
                </p>
              )}
            </div>
          )}

          {children}
        </div>
      </main>
    </div>
  );
}
