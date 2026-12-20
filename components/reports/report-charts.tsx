"use client";

import { useState, useMemo, type ReactNode } from "react";
import Link from "next/link";
import { Info } from "lucide-react";

export const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
] as const;

export interface ReportChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface ReportChartPoint {
  key: string;
  label: string;
  rangeDetail: string;
  values: Record<string, number>;
}

function formatShortAxisValue(value: number, isCurrency: boolean): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  const prefix = isCurrency ? "₹" : "";
  if (abs >= 100000) {
    return `${sign}${prefix}${(abs / 100000).toFixed(abs % 100000 ? 1 : 0)}L`;
  }
  if (abs >= 1000) {
    return `${sign}${prefix}${(abs / 1000).toFixed(abs % 1000 ? 1 : 0)}k`;
  }
  return `${sign}${prefix}${Math.round(abs)}`;
}

export function ReportEmptyState({ message }: { message: string }) {
  return (
    <div className="min-h-[140px] rounded-lg border border-dashed border-border bg-card-elevated px-4 py-6 flex flex-col items-center justify-center text-center gap-1.5 text-muted-foreground">
      <Info className="w-5 h-5 opacity-70" aria-hidden="true" />
      <p className="text-xs sm:text-sm font-medium">{message}</p>
    </div>
  );
}

/**
 * Multi-series SVG bar or line chart using GymApra CSS chart tokens.
 * Supports keyboard focus, hover, and touch selection with live tooltip bar.
 */
export function ReportXyChart({
  data,
  series,
  kind = "bar",
  formatValue,
  isCurrency = false,
  ariaLabel,
  emptyMessage = "No activity in this selection.",
}: {
  data: ReportChartPoint[];
  series: ReportChartSeries[];
  kind?: "bar" | "line";
  formatValue: (val: number) => string;
  isCurrency?: boolean;
  ariaLabel: string;
  emptyMessage?: string;
}) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const hasAnyNonZero = useMemo(
    () =>
      data.some((row) =>
        series.some((s) => Number(row.values[s.key] ?? 0) !== 0)
      ),
    [data, series]
  );

  const scale = useMemo(() => {
    const allVals = data.flatMap((row) =>
      series.map((s) => Number(row.values[s.key] ?? 0))
    );
    const maxRaw = Math.max(0, ...allVals);
    const minRaw = Math.min(0, ...allVals);
    const span = Math.max(1, maxRaw - minRaw);
    const rough = span / 4;
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const niceSteps = [1, 2, 2.5, 5, 10];
    let step = (niceSteps.find((x) => x * pow >= rough) ?? 10) * pow;
    if (!isCurrency) {
      step = Math.max(1, Math.ceil(step));
    }
    const max = Math.max(step, Math.ceil(maxRaw / step) * step);
    const min = Math.floor(minRaw / step) * step;
    return { min, max };
  }, [data, series, isCurrency]);

  if (data.length === 0 || !hasAnyNonZero) {
    return <ReportEmptyState message={emptyMessage} />;
  }

  const safeIdx =
    selectedIdx !== null && selectedIdx >= 0 && selectedIdx < data.length
      ? selectedIdx
      : null;
  const activePoint = safeIdx !== null ? data[safeIdx] : null;

  const width = 560;
  const height = 200;
  const padLeft = isCurrency ? 50 : 38;
  const padRight = 12;
  const padTop = 14;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const toY = (v: number) =>
    padTop + ((scale.max - v) / (scale.max - scale.min)) * plotH;
  const toX = (i: number) =>
    padLeft + ((i + 0.5) * plotW) / Math.max(1, data.length);
  const zeroY = toY(0);
  const labelEvery = Math.max(1, Math.ceil(data.length / 8));

  return (
    <div className="space-y-2.5">
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={ariaLabel}
          className="w-full h-auto block overflow-visible"
        >
          {/* Y-axis gridlines */}
          {[0, 1, 2, 3, 4].map((tick) => {
            const val = scale.max - ((scale.max - scale.min) * tick) / 4;
            const y = toY(val);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--chart-grid)"
                  strokeDasharray="3 4"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 6}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--chart-axis)"
                  fontSize="11"
                  className="tabular-nums"
                >
                  {formatShortAxisValue(val, isCurrency)}
                </text>
              </g>
            );
          })}

          {scale.min < 0 && (
            <line
              x1={padLeft}
              y1={zeroY}
              x2={width - padRight}
              y2={zeroY}
              stroke="var(--chart-axis)"
              strokeOpacity={0.6}
              strokeWidth={1}
            />
          )}

          {/* Lines when kind === 'line' */}
          {kind === "line" &&
            series.map((s) => (
              <polyline
                key={s.key}
                fill="none"
                stroke={s.color}
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={data
                  .map((row, idx) => `${toX(idx)},${toY(row.values[s.key] ?? 0)}`)
                  .join(" ")}
              />
            ))}

          {/* Interactive slots */}
          {data.map((row, idx) => {
            const centerX = toX(idx);
            const slotW = plotW / Math.max(1, data.length);
            const isSelected = safeIdx === idx;
            const summaryText = `${row.rangeDetail} · ${series
              .map((s) => `${s.label}: ${formatValue(row.values[s.key] ?? 0)}`)
              .join(" · ")}`;
            const showXLabel =
              idx % labelEvery === 0 || idx === data.length - 1;

            return (
              <g
                key={row.key}
                tabIndex={0}
                role="button"
                aria-label={summaryText}
                aria-pressed={isSelected}
                onMouseEnter={() => setSelectedIdx(idx)}
                onFocus={() => setSelectedIdx(idx)}
                onClick={() =>
                  setSelectedIdx((prev) => (prev === idx ? null : idx))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedIdx((prev) => (prev === idx ? null : idx));
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <rect
                  x={centerX - slotW / 2 + 1}
                  y={padTop}
                  width={Math.max(2, slotW - 2)}
                  height={plotH}
                  fill="transparent"
                  stroke={isSelected ? "var(--ring)" : "none"}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />

                {series.map((s, sIdx) => {
                  const val = row.values[s.key] ?? 0;
                  const y = toY(val);
                  if (kind === "line") {
                    return (
                      <circle
                        key={s.key}
                        cx={centerX}
                        cy={y}
                        r={data.length > 14 ? 3 : 4}
                        fill={s.color}
                        stroke="var(--card)"
                        strokeWidth={1.5}
                      />
                    );
                  }

                  const barW = Math.min(24, (slotW * 0.68) / series.length);
                  const gap = Math.min(4, slotW * 0.08);
                  const groupW = series.length * (barW + gap) - gap;
                  const x = centerX - groupW / 2 + sIdx * (barW + gap);
                  return (
                    <rect
                      key={s.key}
                      x={x}
                      y={Math.min(zeroY, y)}
                      width={Math.max(2, barW)}
                      height={Math.max(1, Math.abs(zeroY - y))}
                      rx={2}
                      fill={s.color}
                      opacity={isSelected ? 1 : 0.88}
                      className="transition-opacity duration-150 motion-reduce:transition-none"
                    />
                  );
                })}

                {showXLabel && (
                  <text
                    x={centerX}
                    y={height - 6}
                    textAnchor="middle"
                    fill="var(--chart-axis)"
                    fontSize="10"
                  >
                    {row.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-[var(--chart-legend-text)]">
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-xs shrink-0"
              style={{ backgroundColor: s.color }}
              aria-hidden="true"
            />
            <span>{s.label}</span>
          </span>
        ))}
      </div>

      {/* Live Inspection Tooltip Banner */}
      <div
        aria-live="polite"
        className="min-h-[30px] rounded-md border px-2.5 py-1.5 text-xs leading-relaxed"
        style={{
          backgroundColor: "var(--chart-tooltip-bg)",
          borderColor: "var(--chart-tooltip-border)",
          color: "var(--chart-tooltip-text)",
        }}
      >
        {activePoint ? (
          <span>
            <strong className="font-semibold">{activePoint.rangeDetail}:</strong>{" "}
            {series
              .map(
                (s) =>
                  `${s.label} ${formatValue(activePoint.values[s.key] ?? 0)}`
              )
              .join(" · ")}
          </span>
        ) : (
          <span className="text-muted-foreground">
            Select or hover a data point to inspect exact values.
          </span>
        )}
      </div>
    </div>
  );
}

export interface DonutSliceItem {
  key: string;
  label: string;
  value: number;
  sublabel?: string;
  icon?: ReactNode;
}

export function ReportDonutChart({
  items,
  formatValue,
  centerValue,
  centerCaption,
  emptyMessage = "No data in this selection.",
}: {
  items: DonutSliceItem[];
  formatValue: (val: number) => string;
  centerValue: string;
  centerCaption: string;
  emptyMessage?: string;
}) {
  const total = useMemo(
    () => items.reduce((sum, item) => sum + item.value, 0),
    [items]
  );

  const slices = useMemo(() => {
    if (total <= 0) return [];
    let accOffset = 0;
    return items.map((item, idx) => {
      if (item.value <= 0) return null;
      const portion = (item.value / total) * 100;
      const offset = accOffset;
      accOffset += portion;
      const dash = Math.max(0, portion - 0.6);
      return {
        key: item.key,
        label: item.label,
        value: item.value,
        color: CHART_COLORS[idx % CHART_COLORS.length],
        dash,
        offset,
      };
    });
  }, [items, total]);

  if (total <= 0 || items.length === 0) {
    return <ReportEmptyState message={emptyMessage} />;
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
      <div className="w-36 h-36 mx-auto">
        <svg viewBox="0 0 160 160" className="w-full h-full block" role="img" aria-label={`${centerCaption}: ${centerValue}`}>
          <circle
            cx="80"
            cy="80"
            r="56"
            fill="none"
            stroke="var(--muted)"
            strokeWidth="18"
          />
          {slices.map((slice) => {
            if (!slice) return null;
            return (
              <circle
                key={slice.key}
                cx="80"
                cy="80"
                r="56"
                fill="none"
                stroke={slice.color}
                strokeWidth="18"
                pathLength={100}
                strokeDasharray={`${slice.dash} ${100 - slice.dash}`}
                strokeDashoffset={-slice.offset}
                transform="rotate(-90 80 80)"
                className="transition-opacity duration-150 motion-reduce:transition-none"
              >
                <title>{`${slice.label}: ${formatValue(slice.value)}`}</title>
              </circle>
            );
          })}

          <text
            x="80"
            y="78"
            textAnchor="middle"
            fill="var(--foreground)"
            fontSize={centerValue.length > 8 ? "14" : "18"}
            fontWeight="750"
            className="tabular-nums"
          >
            {centerValue}
          </text>
          <text
            x="80"
            y="94"
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize="10"
          >
            {centerCaption}
          </text>
        </svg>
      </div>

      <div className="space-y-2.5 min-w-0">
        {items.map((item, idx) => {
          const pct = Math.round((item.value / total) * 100);
          return (
            <div
              key={item.key}
              className="flex items-center justify-between gap-2 text-xs min-w-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{
                    backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                  }}
                  aria-hidden="true"
                />
                {item.icon && (
                  <span className="text-muted-foreground shrink-0" aria-hidden="true">
                    {item.icon}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-foreground truncate">
                    {item.label}
                  </p>
                  {item.sublabel && (
                    <p className="text-[11px] text-muted-foreground truncate">
                      {item.sublabel}
                    </p>
                  )}
                </div>
              </div>

              <div className="text-right shrink-0 tabular-nums">
                <span className="font-bold text-foreground">
                  {formatValue(item.value)}
                </span>
                <span className="text-muted-foreground ml-1.5">({pct}%)</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface HorizontalBarItem {
  key: string;
  label: string;
  value: number;
  formattedValue: string;
  sublabel?: string;
  href?: string;
  color?: string;
}

export function ReportHorizontalBars({
  items,
  emptyMessage = "No data in this selection.",
}: {
  items: HorizontalBarItem[];
  emptyMessage?: string;
}) {
  const maxVal = useMemo(
    () => Math.max(1, ...items.map((item) => item.value)),
    [items]
  );

  if (items.length === 0) {
    return <ReportEmptyState message={emptyMessage} />;
  }

  return (
    <div className="space-y-3">
      {items.map((item, idx) => {
        const pct = item.value > 0 ? Math.max(3, Math.round((item.value / maxVal) * 100)) : 0;
        const barColor = item.color || CHART_COLORS[idx % CHART_COLORS.length];

        const content = (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground truncate">
                {item.label}
                {item.sublabel && (
                  <span className="text-muted-foreground font-normal ml-1.5">
                    ({item.sublabel})
                  </span>
                )}
              </span>
              <span className="font-bold text-foreground tabular-nums shrink-0">
                {item.formattedValue}
              </span>
            </div>

            <div className="h-2.5 w-full rounded-full bg-surface-inset overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-200 motion-reduce:transition-none"
                style={{
                  width: `${pct}%`,
                  backgroundColor: barColor,
                }}
              />
            </div>
          </div>
        );

        if (item.href) {
          return (
            <Link
              key={item.key}
              href={item.href}
              className="block rounded-lg p-1.5 -mx-1.5 hover:bg-hover transition-colors"
            >
              {content}
            </Link>
          );
        }

        return <div key={item.key}>{content}</div>;
      })}
    </div>
  );
}
