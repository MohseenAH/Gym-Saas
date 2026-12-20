export function PublicBrandLoader() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="min-h-dvh w-full bg-white dark:bg-background text-foreground flex flex-col items-center justify-center p-6 overflow-x-clip"
    >
      <div className="flex flex-col items-center gap-5">
        <span className="inline-flex items-center gap-2.5 select-none">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/gymapra-symbol.svg"
            alt=""
            width={520}
            height={430}
            aria-hidden="true"
            className="h-8 w-auto object-contain shrink-0"
            decoding="async"
          />
          <span className="font-bold italic tracking-[-0.025em] leading-none inline-flex items-baseline text-[24px]">
            <span className="text-foreground">Gym</span>
            <span className="bg-gradient-to-br from-[#FF9100] to-[#FF5500] bg-clip-text text-transparent">
              Apra
            </span>
          </span>
        </span>

        <div
          aria-hidden="true"
          className="relative h-1 w-28 overflow-hidden rounded-full bg-border"
        >
          <div className="gymapra-loader-bar absolute inset-y-0 left-0 w-1/2 rounded-full bg-primary motion-reduce:w-full motion-reduce:opacity-60" />
        </div>
      </div>
      <span className="sr-only">Loading</span>
    </div>
  );
}
