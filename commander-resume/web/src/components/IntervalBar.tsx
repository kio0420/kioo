import React from "react";
import { formatBattleCount, formatSignedPct } from "../lib/model.js";

export interface IntervalRow {
  id: string;
  label: string;
  n: number;
  shrunk: number;
  ciLow: number;
  ciHigh: number;
  color?: string;
}

interface IntervalBarProps {
  rows: IntervalRow[];
  compact?: boolean;
  minBound?: number;
  maxBound?: number;
}

export const IntervalBar: React.FC<IntervalBarProps> = ({
  rows,
  compact = false,
  minBound = -0.7,
  maxBound = 0.7,
}) => {
  const width = 560;
  const padL = compact ? 10 : 120;
  const padR = compact ? 10 : 16;
  const plotW = width - padL - padR;
  const rowH = compact ? 30 : 44;
  const padT = compact ? 18 : 24;
  const padB = 22;
  const height = padT + rows.length * rowH + padB;

  const toX = (val: number) => {
    const clamped = Math.max(minBound, Math.min(maxBound, val));
    return padL + ((clamped - minBound) / (maxBound - minBound)) * plotW;
  };

  const ticks = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6];
  const zeroX = toX(0);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: "100%", height: "auto", display: "block" }}
      role="img"
      aria-label="修正後超出期望分數與 95% 不確定範圍"
    >
      {/* Subtle shading for negative / positive sides */}
      <rect x={padL} y={padT - 6} width={zeroX - padL} height={rows.length * rowH + 6} fill="#f7ede9" opacity={0.45} />
      <rect x={zeroX} y={padT - 6} width={padL + plotW - zeroX} height={rows.length * rowH + 6} fill="#e8f1eb" opacity={0.45} />

      {/* Grid & tick lines */}
      {ticks.map((t) => {
        const x = toX(t);
        const isZero = t === 0;
        return (
          <g key={t}>
            <line
              x1={x}
              x2={x}
              y1={padT - 6}
              y2={padT + rows.length * rowH}
              stroke={isZero ? "#1e241f" : "#c5baa4"}
              strokeWidth={isZero ? 1.8 : 1}
              strokeDasharray={isZero ? undefined : "3 3"}
            />
            <text
              x={x}
              y={height - 5}
              textAnchor="middle"
              fontSize={10.5}
              fontFamily="ui-monospace, Menlo, monospace"
              fill={isZero ? "#1e241f" : "#525951"}
              fontWeight={isZero ? 700 : 400}
            >
              {t === 0 ? "0% (基準)" : `${t > 0 ? "+" : ""}${Math.round(t * 100)}%`}
            </text>
          </g>
        );
      })}

      {/* Interval rows */}
      {rows.map((row, idx) => {
        const y = padT + idx * rowH + rowH / 2;
        const xLow = toX(row.ciLow);
        const xHigh = toX(row.ciHigh);
        const xPt = toX(row.shrunk);
        const strokeColor = row.color ?? (row.ciLow > 0 ? "#2a4738" : row.ciHigh < 0 ? "#8f251b" : "#525951");

        return (
          <g key={row.id}>
            {!compact && (
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fontSize={12}
                fontWeight={700}
                fill="#1e241f"
              >
                {row.label.length > 8 ? `${row.label.slice(0, 8)}…` : row.label}
              </text>
            )}
            {/* 95% CI horizontal bar */}
            <line x1={xLow} x2={xHigh} y1={y} y2={y} stroke={strokeColor} strokeWidth={4} strokeLinecap="round" />
            {/* Caps */}
            <line x1={xLow} x2={xLow} y1={y - 6} y2={y + 6} stroke={strokeColor} strokeWidth={2} />
            <line x1={xHigh} x2={xHigh} y1={y - 6} y2={y + 6} stroke={strokeColor} strokeWidth={2} />
            {/* Shrunk mean point */}
            <circle cx={xPt} cy={y} r={5.5} fill="#fbf8f1" stroke={strokeColor} strokeWidth={2.5} />
            {/* Value label */}
            <text
              x={xPt}
              y={y - 10}
              textAnchor="middle"
              fontSize={10}
              fontFamily="ui-monospace, Menlo, monospace"
              fill="#1e241f"
              fontWeight={700}
            >
              {formatSignedPct(row.shrunk)} [{formatSignedPct(row.ciLow, 0)}, {formatSignedPct(row.ciHigh, 0)}] (n={formatBattleCount(row.n)})
            </text>
          </g>
        );
      })}
    </svg>
  );
};
