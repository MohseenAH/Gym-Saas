interface AuthRouteSkeletonProps {
  fields?: number;
  cardWidth?: "default" | "wide";
}

export function AuthRouteSkeleton({
  fields = 2,
  cardWidth = "default",
}: AuthRouteSkeletonProps) {
  const cardMaxWidthClass =
    cardWidth === "wide" ? "max-w-[480px]" : "max-w-[460px]";

  return (
    <div
      role="status"
      aria-label="Loading"
      data-auth-surface="true"
      className="min-h-dvh w-full bg-background text-foreground grid grid-cols-1 lg:grid-cols-[48%_52%] overflow-x-clip"
    >
      {/* Left split panel placeholder on desktop */}
      <aside
        aria-hidden="true"
        className="hidden lg:block relative bg-[#0E0E10]"
      >
        <div className="flex h-full flex-col justify-between p-8 xl:p-11">
          <div className="inline-flex items-center gap-2.5 select-none">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/gymapra-symbol.svg"
              alt=""
              width={520}
              height={430}
              aria-hidden="true"
              className="h-[30px] w-auto object-contain shrink-0"
              decoding="async"
            />
            <span className="font-bold italic tracking-[-0.025em] leading-none inline-flex items-baseline text-[22px]">
              <span className="text-white">Gym</span>
              <span className="bg-gradient-to-br from-[#FF9100] to-[#FF5500] bg-clip-text text-transparent">
                Apra
              </span>
            </span>
          </div>
          <div className="max-w-sm space-y-2.5 animate-pulse motion-reduce:animate-none">
            <div className="h-7 w-4/5 rounded-lg bg-white/15" />
            <div className="h-4 w-3/5 rounded-md bg-white/10" />
          </div>
        </div>
      </aside>

      {/* Right auth card placeholder */}
      <main className="flex min-h-dvh flex-col bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-10 lg:py-8">
        <div className="mx-auto flex w-full max-w-[460px] lg:hidden items-center min-h-[38px] pr-12 pb-3 sm:pb-4 shrink-0">
          <span className="inline-flex items-center gap-2.5 select-none">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/gymapra-symbol.svg"
              alt=""
              width={520}
              height={430}
              aria-hidden="true"
              className="h-6 w-auto object-contain shrink-0"
              decoding="async"
            />
            <span className="font-bold italic tracking-[-0.025em] leading-none inline-flex items-baseline text-[19px]">
              <span className="text-foreground">Gym</span>
              <span className="bg-gradient-to-br from-[#FF9100] to-[#FF5500] bg-clip-text text-transparent">
                Apra
              </span>
            </span>
          </span>
        </div>

        <div
          className={`my-auto mx-auto w-full ${cardMaxWidthClass} rounded-2xl border border-border bg-card shadow-[var(--shadow-card)] p-5 sm:p-7 space-y-4 animate-pulse motion-reduce:animate-none`}
        >
          <div className="h-3.5 w-20 rounded-md bg-muted" />
          <div className="space-y-2">
            <div className="h-7 w-44 rounded-lg bg-muted" />
            <div className="h-3.5 w-60 max-w-full rounded-md bg-muted/70" />
          </div>
          <div className="space-y-3 pt-1">
            {Array.from({ length: fields }).map((_, idx) => (
              <div key={idx} className="space-y-1.5">
                <div className="h-3 w-24 rounded bg-muted/70" />
                <div className="h-11 w-full rounded-[10px] bg-muted/50 border border-border/60" />
              </div>
            ))}
          </div>
          <div className="h-11 w-full rounded-[10px] bg-muted pt-1" />
        </div>
      </main>
      <span className="sr-only">Loading</span>
    </div>
  );
}
