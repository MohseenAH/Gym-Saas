"use client";

import { useState, useMemo } from "react";
import {
  TrendingUp,
  BarChart3,
  Home,
  Zap,
  Users,
  Dumbbell,
  Wrench,
  Megaphone,
  Receipt,
} from "lucide-react";
import {
  type ExpenseTrendBucket,
  type ExpenseCategoryBreakdownItem,
  formatINR,
  formatCompactINR,
} from "@/lib/expenses/expense-analytics";

interface ExpenseTrendChartProps {
  buckets: ExpenseTrendBucket[];
  periodLabel: string;
  groupingLabel: string;
  loading?: boolean;
  error?: string | null;
}

export function ExpenseTrendChart({
  buckets,
  periodLabel,
  groupingLabel,
  loading = false,
  error = null,
}: ExpenseTrendChartProps) {
  const [chartType, setChartType] = useState<"line" | "bar">("line");
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const safeActiveIdx =
    activeIdx !== null && activeIdx < buckets.length ? activeIdx : null;

  const { maxVal, yTicks, points, linePath, areaPath, tickIndices } = useMemo(() => {
    const width = 560;
    const height = 210;
    const padLeft = 52;
    const padRight = 18;
    const padTop = 20;
    const padBottom = 32;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const rawMax = Math.max(0, ...buckets.map((b) => b.amount));
    const ceilMax = rawMax > 0 ? rawMax * 1.15 : 1000;
    // Clean rounded ceiling
    const magnitude = Math.pow(10, Math.max(0, Math.floor(Math.log10(ceilMax)) - 1));
    const niceMax = Math.max(100, Math.ceil(ceilMax / magnitude) * magnitude);

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      value: Math.round(niceMax * ratio),
      y: padTop + plotH * (1 - ratio),
    }));

    const pts = buckets.map((b, idx) => {
      const x =
        buckets.length === 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (buckets.length - 1)) * plotW;
      const y = padTop + plotH - (b.amount / niceMax) * plotH;
      return { ...b, idx, x, y, plotBottom: padTop + plotH, plotTop: padTop, plotW, plotH };
    });

    let lPath = "";
    let aPath = "";
    if (pts.length === 1) {
      lPath = `M ${pts[0].x} ${pts[0].y}`;
    } else if (pts.length > 1) {
      lPath = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
      aPath = `${lPath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;
    }

    // Choose <= 6 X-axis labels cleanly
    const maxLabels = 6;
    const step = Math.max(1, Math.ceil(pts.length / maxLabels));
    const indices = new Set<number>();
    for (let i = 0; i < pts.length; i += step) indices.add(i);
    if (pts.length > 0) indices.add(pts.length - 1);

    return {
      maxVal: niceMax,
      yTicks: ticks,
      points: pts,
      linePath: lPath,
      areaPath: aPath,
      tickIndices: indices,
    };
  }, [buckets]);

  const activePoint = safeActiveIdx !== null ? points[safeActiveIdx] : null;

  return (
    <div className="bg-card rounded-2xl sm:rounded-3xl border border-border shadow-2xs p-4 sm:p-5 flex flex-col">
      {/* Header + Line/Bar Toggle */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-foreground truncate">
              Expense Trend
            </h2>
            <p className="text-xs text-muted-foreground truncate">
              {periodLabel} · {groupingLabel}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Chart display mode"
          className="inline-flex items-center p-0.5 rounded-xl bg-muted/60 border border-border shrink-0"
        >
          <button
            type="button"
            aria-pressed={chartType === "line"}
            onClick={() => setChartType("line")}
            className={`h-7 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors motion-reduce:transition-none cursor-pointer ${
              chartType === "line"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Line</span>
          </button>
          <button
            type="button"
            aria-pressed={chartType === "bar"}
            onClick={() => setChartType("bar")}
            className={`h-7 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors motion-reduce:transition-none cursor-pointer ${
              chartType === "bar"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Bar</span>
          </button>
        </div>
      </div>

      {/* States */}
      {error ? (
        <div className="flex-1 min-h-[200px] flex items-center justify-center text-center text-xs text-destructive bg-destructive/5 rounded-2xl border border-destructive/20 p-4">
          {error}
        </div>
      ) : loading ? (
        <div className="flex-1 min-h-[200px] rounded-2xl bg-muted/30 animate-pulse motion-reduce:animate-none" />
      ) : buckets.length === 0 ? (
        <div className="flex-1 min-h-[200px] flex flex-col items-center justify-center text-center text-xs text-muted-foreground rounded-2xl bg-muted/20 border border-dashed border-border p-6">
          <p className="font-semibold text-foreground">No expense trend for this period</p>
          <p className="mt-1">Recorded expenses in {periodLabel.toLowerCase()} will appear here.</p>
        </div>
      ) : (
        <div className="relative w-full">
          {/* Interactive Tooltip Pill */}
          <div className="h-7 mb-1 flex items-center justify-between text-xs">
            {activePoint ? (
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-chart-tooltip-bg border border-chart-tooltip-border shadow-xs text-chart-tooltip-text">
                <span className="font-semibold">{activePoint.fullLabel}:</span>
                <span className="font-bold text-primary tabular-nums">
                  {formatINR(activePoint.amount, activePoint.amount % 1 !== 0)}
                </span>
                <span className="text-muted-foreground">
                  ({activePoint.count} {activePoint.count === 1 ? "entry" : "entries"})
                </span>
              </div>
            ) : (
              <span className="text-muted-foreground">
                Tap or hover any point to inspect spend
              </span>
            )}
          </div>

          <svg
            viewBox="0 0 560 210"
            className="w-full h-auto overflow-visible select-none"
            role="img"
            aria-label={`Expense trend ${chartType} chart for ${periodLabel}`}
          >
            <defs>
              <linearGradient id="expenseTrendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.24" />
                <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid Lines & Y-Axis Ticks */}
            {yTicks.map((t, i) => (
              <g key={i}>
                <line
                  x1={52}
                  x2={542}
                  y1={t.y}
                  y2={t.y}
                  stroke="currentColor"
                  className="text-border/70"
                  strokeDasharray={i === 0 ? undefined : "3 3"}
                  strokeWidth={1}
                />
                <text
                  x={46}
                  y={t.y + 4}
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px] font-medium tabular-nums"
                >
                  {formatCompactINR(t.value)}
                </text>
              </g>
            ))}

            {/* Chart Geometry */}
            {chartType === "line" ? (
              <>
                {areaPath && <path d={areaPath} fill="url(#expenseTrendAreaGrad)" />}
                {linePath && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="transition-all duration-200 motion-reduce:transition-none"
                  />
                )}
              </>
            ) : (
              points.map((p) => {
                const barSlot = points.length === 1 ? 44 : Math.max(8, Math.min(34, (p.plotW / points.length) * 0.62));
                const barH = Math.max(p.amount > 0 ? 4 : 0, (p.amount / maxVal) * p.plotH);
                const barX =
                  points.length === 1
                    ? p.x - barSlot / 2
                    : 52 + (p.idx / points.length) * p.plotW + ((p.plotW / points.length) - barSlot) / 2;
                const barY = p.plotBottom - barH;
                const isSelected = safeActiveIdx === p.idx;

                return (
                  <rect
                    key={p.key}
                    x={barX}
                    y={barY}
                    width={barSlot}
                    height={barH}
                    rx={4}
                    fill="var(--primary)"
                    opacity={safeActiveIdx === null || isSelected ? 0.92 : 0.45}
                    className="transition-all duration-200 motion-reduce:transition-none cursor-pointer"
                    onMouseEnter={() => setActiveIdx(p.idx)}
                    onMouseLeave={() => setActiveIdx(null)}
                    onClick={() => setActiveIdx(isSelected ? null : p.idx)}
                  />
                );
              })
            )}

            {/* Interactive Points & Hit Targets (both modes) */}
            {points.map((p) => {
              const isSelected = safeActiveIdx === p.idx;
              const showDot = chartType === "line" && (p.amount > 0 || points.length <= 15 || isSelected);
              return (
                <g key={`pt-${p.key}`}>
                  {showDot && (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isSelected ? 5.5 : 3.5}
                      fill="var(--card)"
                      stroke="var(--primary)"
                      strokeWidth={isSelected ? 2.5 : 2}
                      className="transition-all duration-150 motion-reduce:transition-none pointer-events-none"
                    />
                  )}
                  <rect
                    x={Math.max(40, p.x - 14)}
                    y={10}
                    width={28}
                    height={176}
                    fill="transparent"
                    className="cursor-pointer"
                    tabIndex={0}
                    role="button"
                    aria-label={`${p.fullLabel}: ${formatINR(p.amount)}`}
                    onMouseEnter={() => setActiveIdx(p.idx)}
                    onMouseLeave={() => setActiveIdx(null)}
                    onFocus={() => setActiveIdx(p.idx)}
                    onBlur={() => setActiveIdx(null)}
                    onClick={() => setActiveIdx(isSelected ? null : p.idx)}
                  />
                </g>
              );
            })}

            {/* X-Axis Labels */}
            {points.map((p) => {
              if (!tickIndices.has(p.idx)) return null;
              return (
                <text
                  key={`xl-${p.key}`}
                  x={p.x}
                  y={198}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[10px] font-medium"
                >
                  {p.label}
                </text>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

const CATEGORY_CHART_COLORS: Record<string, string> = {
  rent: "var(--chart-1)",
  salaries: "var(--chart-2)",
  electricity: "var(--chart-3)",
  equipment: "var(--chart-4)",
  maintenance: "var(--chart-5)",
  marketing: "var(--chart-6)",
  miscellaneous: "var(--muted-foreground)",
  other: "var(--info)",
};

function getDonutCategoryIcon(category: string) {
  switch (category) {
    case "rent":
      return Home;
    case "electricity":
      return Zap;
    case "salaries":
      return Users;
    case "equipment":
      return Dumbbell;
    case "maintenance":
      return Wrench;
    case "marketing":
      return Megaphone;
    default:
      return Receipt;
  }
}

interface ExpenseCategoryDonutChartProps {
  total: number;
  items: ExpenseCategoryBreakdownItem[];
  periodLabel: string;
  loading?: boolean;
  error?: string | null;
  selectedCategory?: string | null;
  onSelectCategory?: (category: string | null) => void;
}

export function ExpenseCategoryDonutChart({
  total,
  items,
  periodLabel,
  loading = false,
  error = null,
  selectedCategory = null,
  onSelectCategory,
}: ExpenseCategoryDonutChartProps) {
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);

  const effectiveActive = hoveredCategory ?? selectedCategory;

  const radius = 72;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    const gap = items.length > 1 ? 3.2 : 0;
    const minArc = items.length > 1 ? 6 : 0;
    const rawArcs = items.map((it) =>
      Math.max(minArc, total > 0 ? (it.amount / total) * circumference : 0)
    );
    const rawSum = rawArcs.reduce((a, b) => a + b, 0) || 1;
    const scale = circumference / rawSum;

    const result: Array<
      ExpenseCategoryBreakdownItem & {
        colorVar: string;
        dasharray: string;
        dashoffset: number;
      }
    > = [];
    let runningOffset = 0;

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const fullLen = rawArcs[idx] * scale;
      const dashLen = Math.max(2, fullLen - gap);
      const startOff = runningOffset + gap / 2;
      runningOffset += fullLen;
      result.push({
        ...item,
        colorVar: CATEGORY_CHART_COLORS[item.category] || "var(--chart-1)",
        dasharray: `${dashLen.toFixed(2)} ${(circumference - dashLen).toFixed(2)}`,
        dashoffset: -startOff,
      });
    }
    return result;
  }, [items, total, circumference]);

  const activeItem =
    effectiveActive ? items.find((i) => i.category === effectiveActive) || null : null;

  function handleToggle(category: string) {
    if (!onSelectCategory) {
      setHoveredCategory((prev) => (prev === category ? null : category));
      return;
    }
    onSelectCategory(selectedCategory === category ? null : category);
  }

  return (
    <section
      aria-label="Expense breakdown"
      className="rounded-[14px] border border-border bg-card p-3.5 sm:p-4 lg:p-5 shadow-[var(--shadow-card)] flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
            Expense breakdown
          </h2>
          <p className="text-[12px] text-muted-foreground truncate">
            {periodLabel}
          </p>
        </div>

        {selectedCategory && onSelectCategory && (
          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            className="text-[12.5px] font-semibold text-primary hover:underline cursor-pointer shrink-0 whitespace-nowrap"
          >
            Show all
          </button>
        )}
      </div>

      {error ? (
        <div className="min-h-[160px] flex items-center justify-center text-center text-xs text-destructive-foreground bg-destructive-bg rounded-xl border border-destructive-border p-4">
          {error}
        </div>
      ) : loading ? (
        <div className="min-h-[160px] rounded-xl bg-muted/40 animate-pulse motion-reduce:animate-none" />
      ) : items.length === 0 || total <= 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-6 text-center space-y-1">
          <p className="text-[13.5px] font-semibold text-foreground">
            No expenses recorded for this period
          </p>
          <p className="text-[12.5px] text-muted-foreground">
            Category shares will appear once expenses are added in{" "}
            {periodLabel.toLowerCase()}.
          </p>
        </div>
      ) : (
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-4 md:gap-7 max-w-[780px]">
          {/* Interactive SVG Doughnut (centered on mobile above legend rows) */}
          <div className="relative w-[154px] h-[154px] sm:w-[172px] sm:h-[172px] mx-auto md:mx-0 shrink-0">
            <svg
              viewBox="0 0 180 180"
              className="w-full h-full -rotate-90 overflow-visible"
              role="img"
              aria-label={`Expense breakdown totaling ${formatINR(total)}`}
            >
              <circle
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke="var(--muted)"
                strokeWidth="20"
              />
              {segments.map((seg) => {
                const isActive = effectiveActive === seg.category;
                const isDimmed = effectiveActive !== null && !isActive;
                return (
                  <circle
                    key={seg.category}
                    cx="90"
                    cy="90"
                    r={radius}
                    fill="none"
                    stroke={seg.colorVar}
                    strokeWidth={isActive ? "22" : "20"}
                    strokeLinecap={items.length > 1 ? "round" : "butt"}
                    strokeDasharray={seg.dasharray}
                    strokeDashoffset={seg.dashoffset}
                    opacity={isDimmed ? 0.28 : 1}
                    className="transition-all duration-150 motion-reduce:transition-none cursor-pointer"
                    onMouseEnter={() => setHoveredCategory(seg.category)}
                    onMouseLeave={() => setHoveredCategory(null)}
                    onClick={() => handleToggle(seg.category)}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-6 flex flex-col items-center justify-center text-center pointer-events-none gap-0.5 px-1">
              <span className="text-[11.5px] font-semibold text-muted-foreground leading-tight max-w-full truncate">
                {activeItem ? activeItem.label : "Total"}
              </span>
              <span className="text-[16px] sm:text-[18px] font-bold tracking-[-0.025em] text-foreground tabular-nums leading-tight">
                {activeItem ? formatINR(activeItem.amount) : formatINR(total)}
              </span>
              <span className="text-[11.5px] font-semibold text-muted-foreground tabular-nums min-h-[15px]">
                {activeItem
                  ? `${activeItem.pct.toFixed(activeItem.pct % 1 === 0 ? 0 : 1)}%`
                  : ""}
              </span>
            </div>
          </div>

          {/* Full-width Untruncated Legend Rows */}
          <div className="flex-1 w-full min-w-0 space-y-1" role="list">
            {items.map((item) => {
              const Icon = getDonutCategoryIcon(item.category);
              const colorVar =
                CATEGORY_CHART_COLORS[item.category] || "var(--chart-1)";
              const isSelected = selectedCategory === item.category;
              const isActive = effectiveActive === item.category;
              const isDimmed = effectiveActive !== null && !isActive;

              return (
                <div key={item.category} role="listitem">
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onMouseEnter={() => setHoveredCategory(item.category)}
                    onMouseLeave={() => setHoveredCategory(null)}
                    onFocus={() => setHoveredCategory(item.category)}
                    onBlur={() => setHoveredCategory(null)}
                    onClick={() => handleToggle(item.category)}
                    style={{
                      opacity: isDimmed ? 0.65 : 1,
                    }}
                    className={`w-full min-h-[42px] grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 px-2 py-1.5 rounded-[9px] border text-left transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isSelected
                        ? "bg-accent border-primary/40"
                        : isActive
                          ? "bg-hover border-border"
                          : "bg-transparent border-transparent hover:bg-hover hover:border-border/70"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-[32px] h-[32px] rounded-[9px] border inline-flex items-center justify-center shrink-0"
                      style={{
                        color: colorVar,
                        backgroundColor: `color-mix(in srgb, ${colorVar} 12%, var(--card))`,
                        borderColor: `color-mix(in srgb, ${colorVar} 28%, var(--border))`,
                      }}
                    >
                      <Icon className="w-[15px] h-[15px]" />
                    </span>

                    <span className="text-[13px] font-semibold text-foreground leading-snug break-words">
                      {item.label}
                    </span>

                    <span className="text-[13px] font-bold text-foreground tabular-nums whitespace-nowrap text-right">
                      {formatINR(item.amount)}
                    </span>

                    <span className="text-[11.5px] font-semibold text-muted-foreground tabular-nums whitespace-nowrap text-right min-w-[40px]">
                      {item.pct.toFixed(item.pct % 1 === 0 ? 0 : 1)}%
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
