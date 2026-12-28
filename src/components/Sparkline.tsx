import { useId, useState } from "react";
import type { ChartPoint, TimeRange } from "../types";

interface SparklineProps {
  points: ChartPoint[];
  positive: boolean;
  currency: string;
  timeRange: TimeRange;
}

function formatAxisPrice(value: number): string {
  if (Math.abs(value) >= 10000) return value.toFixed(0);
  if (Math.abs(value) >= 100) return value.toFixed(1);
  return value.toFixed(2);
}

function formatTooltipPrice(value: number): string {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(value) >= 100 ? 2 : 4,
  });
}

function formatPointTime(timestampMs: number, range: TimeRange): string {
  const date = new Date(timestampMs);
  if (range === "1D") {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  if (range === "5D" || range === "1M") {
    return date.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "2-digit",
  });
}

export function Sparkline({
  points,
  positive,
  currency,
  timeRange,
}: SparklineProps) {
  const gradientId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length < 2) return null;

  const min = Math.min(...points.map((p) => p.price));
  const max = Math.max(...points.map((p) => p.price));
  const mid = (min + max) / 2;
  const range = max - min || 1;

  const width = 200;
  const height = 64;
  const padX = 2;
  const padY = 4;

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((p.price - min) / range) * (height - padY * 2);
    return { x, y, point: p };
  });

  const linePoints = coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const firstX = coords[0].x.toFixed(1);
  const lastX = coords[coords.length - 1].x.toFixed(1);
  const areaPath = `M ${firstX},${height} L ${coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" L ")} L ${lastX},${height} Z`;

  const color = positive ? "#34d399" : "#f87171";

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (points.length - 1));
    setHoverIdx(idx);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Allow hovering/interacting with chart without starting a widget drag
    e.stopPropagation();
  };

  const active = hoverIdx !== null ? coords[hoverIdx] : null;
  const activePctX =
    hoverIdx !== null ? (hoverIdx / (points.length - 1)) * 100 : 0;
  const alignRight = activePctX > 55;

  return (
    <div
      className="chart-container"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => setHoverIdx(null)}
    >
      <div className="chart-plot">
        <svg
          className="sparkline"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={color} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          <line
            x1="0"
            y1={padY}
            x2={width}
            y2={padY}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="0.8"
          />
          <line
            x1="0"
            y1={height / 2}
            x2={width}
            y2={height / 2}
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="0.8"
            strokeDasharray="3 3"
          />
          <line
            x1="0"
            y1={height - padY}
            x2={width}
            y2={height - padY}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="0.8"
          />

          <path d={areaPath} fill={`url(#${gradientId})`} />

          <polyline
            fill="none"
            stroke={color}
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={linePoints}
          />

          {active && (
            <line
              x1={active.x}
              y1="0"
              x2={active.x}
              y2={height}
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
          )}
        </svg>

        {active && (
          <>
            <span
              className="chart-hover-dot"
              style={{
                left: `${(active.x / width) * 100}%`,
                top: `${(active.y / height) * 100}%`,
                backgroundColor: color,
              }}
            />
            <div
              className={`chart-tooltip${alignRight ? " align-right" : ""}`}
              style={{
                left: alignRight ? undefined : `${Math.min(activePctX, 75)}%`,
                right: alignRight
                  ? `${Math.min(100 - activePctX, 75)}%`
                  : undefined,
              }}
            >
              <div className="chart-tooltip-price">
                {formatTooltipPrice(active.point.price)} {currency}
              </div>
              <div className="chart-tooltip-time">
                {formatPointTime(active.point.time, timeRange)}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="chart-yaxis" aria-hidden="true">
        <span>{formatAxisPrice(max)}</span>
        <span>{formatAxisPrice(mid)}</span>
        <span>{formatAxisPrice(min)}</span>
      </div>
    </div>
  );
}
