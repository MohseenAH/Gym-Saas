"use client";

import { useState, useMemo } from "react";
import { TrendingUp, BarChart3, PieChart as PieChartIcon } from "lucide-react";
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

interface ExpenseCategoryDonutChartProps {
  total: number;
  items: ExpenseCategoryBreakdownItem[];
  periodLabel: string;
  loading?: boolean;
  error?: string | null;
}

export function ExpenseCategoryDonutChart({
  total,
  items,
  periodLabel,
  loading = false,
  error = null,
}: ExpenseCategoryDonutChartProps) {
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);

  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    const result: Array<
      ExpenseCategoryBreakdownItem & { dasharray: string; dashoffset: number }
    > = [];
    let runningOffset = 0;
    for (const item of items) {
      const fraction = total > 0 ? item.amount / total : 0;
      const length = fraction * circumference;
      result.push({
        ...item,
        dasharray: `${length} ${circumference}`,
        dashoffset: -runningOffset,
      });
      runningOffset += length;
    }
    return result;
  }, [items, total, circumference]);

  const activeItem = items.find((i) => i.category === hoveredCategory) || null;

  return (
    <div className="bg-card rounded-2xl sm:rounded-3xl border border-border shadow-2xs p-4 sm:p-5 flex flex-col">
      <div className="flex items-center gap-2.5 mb-3">
        <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
          <PieChartIcon className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-bold text-foreground truncate">
            Expenses by Category
          </h2>
          <p className="text-xs text-muted-foreground truncate">
            {periodLabel} breakdown
          </p>
        </div>
      </div>

      {error ? (
        <div className="flex-1 min-h-[200px] flex items-center justify-center text-center text-xs text-destructive bg-destructive/5 rounded-2xl border border-destructive/20 p-4">
          {error}
        </div>
      ) : loading ? (
        <div className="flex-1 min-h-[200px] rounded-2xl bg-muted/30 animate-pulse motion-reduce:animate-none" />
      ) : items.length === 0 ? (
        <div className="flex-1 min-h-[200px] flex flex-col items-center justify-center text-center text-xs text-muted-foreground rounded-2xl bg-muted/20 border border-dashed border-border p-6">
          <p className="font-semibold text-foreground">No category spend recorded</p>
          <p className="mt-1">No expenses found for {periodLabel.toLowerCase()}.</p>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-5 flex-1">
          {/* Donut SVG */}
          <div className="relative w-40 h-40 shrink-0">
            <svg
              viewBox="0 0 160 160"
              className="w-full h-full -rotate-90"
              role="img"
              aria-label={`Expenses by category donut chart totaling ${formatINR(total)}`}
            >
              <circle
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke="currentColor"
                className="text-muted/40"
                strokeWidth="22"
              />
              {segments.map((seg) => {
                const isDimmed = hoveredCategory !== null && hoveredCategory !== seg.category;
                return (
                  <circle
                    key={seg.category}
                    cx="80"
                    cy="80"
                    r={radius}
                    fill="none"
                    stroke={seg.stroke}
                    strokeWidth={hoveredCategory === seg.category ? "25" : "22"}
                    strokeDasharray={seg.dasharray}
                    strokeDashoffset={seg.dashoffset}
                    opacity={isDimmed ? 0.4 : 1}
                    className="transition-all duration-200 motion-reduce:transition-none cursor-pointer"
                    onMouseEnter={() => setHoveredCategory(seg.category)}
                    onMouseLeave={() => setHoveredCategory(null)}
                    onClick={() =>
                      setHoveredCategory((prev) =>
                        prev === seg.category ? null : seg.category
                      )
                    }
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
              <span className="text-sm sm:text-base font-extrabold text-foreground tabular-nums truncate max-w-[100px]">
                {activeItem
                  ? formatINR(activeItem.amount)
                  : formatINR(total)}
              </span>
              <span className="text-[11px] font-semibold text-muted-foreground leading-tight mt-0.5 truncate max-w-[100px]">
                {activeItem ? activeItem.label : "Total Expenses"}
              </span>
            </div>
          </div>

          {/* Legend */}
          <div className="flex-1 w-full space-y-1.5 min-w-0">
            {items.map((item) => {
              const isHighlighted = hoveredCategory === item.category;
              return (
                <button
                  key={item.category}
                  type="button"
                  onMouseEnter={() => setHoveredCategory(item.category)}
                  onMouseLeave={() => setHoveredCategory(null)}
                  onClick={() =>
                    setHoveredCategory((prev) =>
                      prev === item.category ? null : item.category
                    )
                  }
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border text-xs transition-colors motion-reduce:transition-none text-left cursor-pointer ${
                    isHighlighted
                      ? "bg-muted border-primary/40"
                      : "bg-muted/30 border-border/60 hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.dot}`} />
                    <span className="font-semibold text-foreground truncate">
                      {item.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                    <span className="font-bold text-foreground">
                      {formatINR(item.amount)}
                    </span>
                    <span className="w-11 text-right text-muted-foreground font-semibold">
                      {item.pct.toFixed(item.pct % 1 === 0 ? 0 : 1)}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
