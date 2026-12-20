import React from "react";

export function LandingChart({ id = "main" }: { id?: string }) {
  const gradId = `ga-area-${id}`;
  const gridTicks = [
    { y: 24, label: "60k" },
    { y: 58, label: "40k" },
    { y: 92, label: "20k" },
    { y: 126, label: "0" },
  ];
  const months = ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  return (
    <svg
      className="ga-chart"
      viewBox="0 0 440 160"
      role="img"
      aria-label="Illustrative monthly collections trend"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#FF6500" stopOpacity="0.24" />
          <stop offset="1" stopColor="#FF6500" stopOpacity="0" />
        </linearGradient>
      </defs>
      {gridTicks.map((tick) => (
        <g key={tick.y}>
          <path
            d={`M37 ${tick.y}H435`}
            stroke="var(--ga-border)"
            strokeDasharray="4 5"
          />
          <text x="0" y={tick.y + 4} fill="var(--ga-muted)" fontSize="10">
            {tick.label}
          </text>
        </g>
      ))}
      <path
        d="M37 115 C65 115 70 92 100 97 S151 73 170 80 S220 57 240 67 S281 44 305 53 S355 35 375 40 S411 16 435 19 V126 H37Z"
        fill={`url(#${gradId})`}
      />
      <path
        className="ga-chart-line"
        d="M37 115 C65 115 70 92 100 97 S151 73 170 80 S220 57 240 67 S281 44 305 53 S355 35 375 40 S411 16 435 19"
        fill="none"
        stroke="var(--ga-brand)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {months.map((month, idx) => (
        <text
          key={month}
          x={40 + idx * 77}
          y="148"
          fontSize="10"
          fill="var(--ga-muted)"
        >
          {month}
        </text>
      ))}
    </svg>
  );
}

const MINI_BAR_DATA = [
  { label: "Mon", pct: 46 },
  { label: "Tue", pct: 64 },
  { label: "Wed", pct: 58 },
  { label: "Thu", pct: 78 },
  { label: "Fri", pct: 72 },
  { label: "Sat", pct: 94 },
  { label: "Sun", pct: 62 },
] as const;

export function LandingMiniBars() {
  return (
    <div
      className="ga-mini-bars"
      role="img"
      aria-label="Illustrative 7-day collection and check-in activity bars"
    >
      {MINI_BAR_DATA.map((bar, idx) => (
        <div key={bar.label} className="ga-mini-bar-col">
          <div className="ga-mini-bar-track">
            <span
              className="ga-mini-bar-fill"
              style={
                {
                  "--bar-scale": (bar.pct / 100).toFixed(2),
                  "--bar-delay": `${idx * 55}ms`,
                } as React.CSSProperties
              }
            />
          </div>
          <small>{bar.label}</small>
        </div>
      ))}
    </div>
  );
}

export function DemoStatusPill({ status }: { status: string }) {
  const toneClass =
    status === "Active" || status === "Paid" || status === "Present"
      ? "good"
      : status === "Expired"
      ? "bad"
      : "warn";
  return <span className={`ga-status ${toneClass}`}>{status}</span>;
}
