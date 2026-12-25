import React, { useEffect, useId, useState } from 'react';
import type { FineTuneChart } from './chartsData';

export type ChartViewMode = 'both' | 'delta' | 'base' | 'tuned';

interface LandingChartSvgProps {
  chart: FineTuneChart;
  isMini?: boolean;
  className?: string;
  ariaLabel?: string;
}

function buildSmoothPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function polarPoint(
  cx: number,
  cy: number,
  r: number,
  angleRad: number,
): { x: number; y: number } {
  return {
    x: cx + Math.cos(angleRad) * r,
    y: cy + Math.sin(angleRad) * r,
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  const clampedSweep = Math.max(0.5, Math.min(359.5, endDeg - startDeg));
  const startRad = ((startDeg - 90) * Math.PI) / 180;
  const endRad = ((startDeg + clampedSweep - 90) * Math.PI) / 180;
  const start = polarPoint(cx, cy, r, startRad);
  const end = polarPoint(cx, cy, r, endRad);
  const largeArc = clampedSweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const LandingChartSvg: React.FC<LandingChartSvgProps> = ({
  chart,
  isMini = false,
  className,
  ariaLabel,
}) => {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');

  const defaultIdx = chart.type === 'epoch-ribbon' ? chart.labels.length - 1 : 0;
  const [selectedIdx, setSelectedIdx] = useState<number>(defaultIdx);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<ChartViewMode>('both');

  useEffect(() => {
    setSelectedIdx(chart.type === 'epoch-ribbon' ? chart.labels.length - 1 : 0);
    setHoveredIdx(null);
    setViewMode('both');
  }, [chart.id, chart.type, chart.labels.length]);

  const activeIdx = hoveredIdx !== null ? hoveredIdx : selectedIdx;
  const safeIdx = Math.max(0, Math.min(chart.labels.length - 1, activeIdx));
  const valA = chart.seriesA[safeIdx] ?? 0;
  const valB = chart.seriesB[safeIdx] ?? 0;
  const activeLabel = chart.labels[safeIdx] ?? '';
  const activeInsight = chart.insights[safeIdx] ?? '';
  const deltaVal =
    chart.type === 'epoch-ribbon' ? valA - valB : valB - valA;

  const isEpoch = chart.type === 'epoch-ribbon';

  const handleInteractiveKey = (
    e: React.KeyboardEvent<SVGElement>,
    idx: number,
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedIdx(idx);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((idx + 1) % chart.labels.length);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((idx - 1 + chart.labels.length) % chart.labels.length);
    }
  };

  if (!chart.measured || chart.labels.length === 0) {
    const W = isMini ? 320 : 860;
    const H = isMini ? 132 : 260;
    return (
      <div
        className={isMini ? 'mini-chart-interactive' : 'interactive-chart-shell'}
        role="status"
        aria-label={`${chart.title}: Not measured yet`}
      >
        <svg
          className={className}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={ariaLabel || `${chart.title} — Not measured yet`}
        >
          <rect
            x="1"
            y="1"
            width={W - 2}
            height={H - 2}
            rx="8"
            fill="rgba(12, 19, 23, 0.72)"
            stroke="rgba(242, 246, 247, 0.14)"
          />
          {[0.25, 0.5, 0.75].map((frac) => (
            <line
              key={frac}
              x1="20"
              y1={H * frac}
              x2={W - 20}
              y2={H * frac}
              stroke="rgba(242, 246, 247, 0.07)"
              strokeDasharray="3 5"
            />
          ))}
          <text
            x={W / 2}
            y={H / 2 - (isMini ? 4 : 8)}
            textAnchor="middle"
            fill="#F2F6F7"
            fontFamily="var(--landing-serif, Georgia, serif)"
            fontSize={isMini ? 16 : 24}
          >
            Not measured yet
          </text>
          <text
            x={W / 2}
            y={H / 2 + (isMini ? 16 : 20)}
            textAnchor="middle"
            fill="rgba(203, 214, 219, 0.78)"
            fontFamily="var(--landing-mono, monospace)"
            fontSize={isMini ? 9.5 : 12}
          >
            {isMini
              ? 'No rows in results.json'
              : 'Add real evaluation rows to results.json to display measured comparisons'}
          </text>
        </svg>
      </div>
    );
  }

  /* ────────────────────────────────────────────────────────────────────────
   * 1. DUMBBELL-LIFT CHART (Chart 01 — Model Accuracy Lift)
   * ──────────────────────────────────────────────────────────────────────── */
  const renderDumbbellLift = () => {
    const W = isMini ? 320 : 860;
    const H = isMini ? 124 : 300;
    const pad = isMini
      ? { t: 16, r: 24, b: 14, l: 56 }
      : { t: 28, r: 108, b: 36, l: 112 };
    const plotW = W - pad.l - pad.r;
    const plotH = H - pad.t - pad.b;
    const n = chart.labels.length;
    const rowH = plotH / n;
    const xOf = (v: number) =>
      pad.l + (Math.max(0, Math.min(100, v)) / 100) * plotW;

    const gridTicks = isMini ? [0, 50, 100] : [0, 20, 40, 60, 80, 100];
    const showDeltaOnly = viewMode === 'delta';
    const showBase = viewMode === 'both' || viewMode === 'base';
    const showTuned = viewMode === 'both' || viewMode === 'tuned';

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={className}
        role="img"
        aria-label={ariaLabel ?? `${chart.title} interactive chart`}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <defs>
          <linearGradient id={`liftBeam-${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#607C88" stopOpacity="0.9" />
            <stop offset="45%" stopColor="#8AA8B3" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#E6D8C2" stopOpacity="1" />
          </linearGradient>
          <linearGradient id={`deltaBar-${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#7C9DA9" stopOpacity="0.78" />
            <stop offset="100%" stopColor="#DECBB0" stopOpacity="0.98" />
          </linearGradient>
          <filter id={`glowNode-${uid}`} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="2.6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {gridTicks.map((t) => {
          const x = xOf(t);
          return (
            <g key={t}>
              <line
                x1={x}
                y1={pad.t - 4}
                x2={x}
                y2={H - pad.b}
                stroke={t === 0 ? 'rgba(242,246,247,0.22)' : 'rgba(242,246,247,0.08)'}
                strokeDasharray={t === 0 ? undefined : '2 4'}
                strokeWidth={1}
              />
              {!isMini && (
                <text
                  x={x}
                  y={H - pad.b + 20}
                  textAnchor="middle"
                  fill="rgba(216,226,230,0.62)"
                  fontFamily="'JetBrains Mono', monospace"
                  fontSize={10.5}
                >
                  {showDeltaOnly ? `+${t}%` : `${t}%`}
                </text>
              )}
            </g>
          );
        })}

        {chart.labels.map((label, i) => {
          const bVal = chart.seriesA[i];
          const fVal = chart.seriesB[i];
          const lift = fVal - bVal;
          const cy = pad.t + rowH * (i + 0.5);
          const isFocused = i === safeIdx;
          const xBase = xOf(bVal);
          const xTuned = xOf(fVal);
          const xDelta = xOf(lift * 1.9);

          return (
            <g
              key={label}
              className={`chart-interactive-node${isFocused ? ' is-focused' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={`${label}: Base ${bVal}%, Fine-Tuned ${fVal}%, Lift +${lift}%`}
              onMouseEnter={() => setHoveredIdx(i)}
              onFocus={() => setSelectedIdx(i)}
              onClick={() => setSelectedIdx(i)}
              onKeyDown={(e) => handleInteractiveKey(e, i)}
            >
              {/* Invisible generous hit zone */}
              <rect
                x={0}
                y={pad.t + rowH * i}
                width={W}
                height={rowH}
                fill={isFocused ? 'rgba(201,185,159,0.065)' : 'transparent'}
                rx={3}
              />

              {/* Subtle architectural rail */}
              <line
                x1={pad.l}
                y1={cy}
                x2={W - pad.r}
                y2={cy}
                stroke={isFocused ? 'rgba(242,246,247,0.18)' : 'rgba(242,246,247,0.07)'}
                strokeWidth={isMini ? 1 : 1.5}
              />

              {/* Row Label */}
              <text
                x={pad.l - (isMini ? 8 : 16)}
                y={cy + 4}
                textAnchor="end"
                fill={isFocused ? '#F2F6F7' : 'rgba(222,232,236,0.78)'}
                fontFamily="'JetBrains Mono', monospace"
                fontSize={isMini ? 9.5 : 12.5}
                fontWeight={isFocused ? 600 : 400}
              >
                {label}
              </text>

              {showDeltaOnly ? (
                <>
                  <rect
                    x={pad.l}
                    y={cy - (isMini ? 4 : 8)}
                    width={Math.max(4, xDelta - pad.l)}
                    height={isMini ? 8 : 16}
                    rx={2}
                    fill={`url(#deltaBar-${uid})`}
                    opacity={isFocused ? 1 : 0.72}
                  />
                  <text
                    x={xDelta + 8}
                    y={cy + 4}
                    fill="#E9DCC6"
                    fontFamily="'JetBrains Mono', monospace"
                    fontSize={isMini ? 9 : 12}
                    fontWeight={600}
                  >
                    +{lift}% lift
                  </text>
                </>
              ) : (
                <>
                  {/* Connecting lift ribbon */}
                  {viewMode === 'both' && (
                    <>
                      <rect
                        x={Math.min(xBase, xTuned)}
                        y={cy - (isMini ? 2.5 : isFocused ? 5.5 : 4)}
                        width={Math.max(2, Math.abs(xTuned - xBase))}
                        height={isMini ? 5 : isFocused ? 11 : 8}
                        rx={isMini ? 2.5 : 5}
                        fill={`url(#liftBeam-${uid})`}
                        opacity={isFocused ? 0.96 : 0.68}
                      />
                      {!isMini && (
                        <text
                          x={(xBase + xTuned) * 0.5}
                          y={cy - 12}
                          textAnchor="middle"
                          fill={isFocused ? '#EFE4D2' : 'rgba(201,185,159,0.78)'}
                          fontFamily="'JetBrains Mono', monospace"
                          fontSize={10.5}
                          fontWeight={500}
                        >
                          +{lift}%
                        </text>
                      )}
                    </>
                  )}

                  {/* Base Marker */}
                  {showBase && (
                    <g>
                      <circle
                        cx={xBase}
                        cy={cy}
                        r={isMini ? 3.8 : isFocused ? 7.5 : 6}
                        fill="#10181D"
                        stroke="#7B97A3"
                        strokeWidth={isMini ? 1.8 : 2.4}
                      />
                      {!isMini && (
                        <text
                          x={xBase}
                          y={cy + 21}
                          textAnchor="middle"
                          fill="rgba(165,187,196,0.88)"
                          fontFamily="'JetBrains Mono', monospace"
                          fontSize={10}
                        >
                          {bVal}%
                        </text>
                      )}
                    </g>
                  )}

                  {/* Fine-Tuned Sunlit Diamond/Node */}
                  {showTuned && (
                    <g
                      filter={isFocused && !isMini ? `url(#glowNode-${uid})` : undefined}
                    >
                      {isFocused && !isMini && (
                        <circle
                          cx={xTuned}
                          cy={cy}
                          r={13}
                          fill="none"
                          stroke="rgba(224,205,176,0.38)"
                          strokeWidth={1.2}
                        />
                      )}
                      <circle
                        cx={xTuned}
                        cy={cy}
                        r={isMini ? 4.4 : isFocused ? 8.5 : 7}
                        fill="#E8DAC4"
                        stroke="#1A262B"
                        strokeWidth={isMini ? 1.4 : 2}
                      />
                      {!isMini && (
                        <text
                          x={W - pad.r + 16}
                          y={cy + 4}
                          textAnchor="start"
                          fill={isFocused ? '#F2F6F7' : '#D9CBB4'}
                          fontFamily="'JetBrains Mono', monospace"
                          fontSize={12}
                          fontWeight={600}
                        >
                          {fVal}% <tspan fill="rgba(155,193,204,0.88)">(+{lift})</tspan>
                        </text>
                      )}
                    </g>
                  )}
                </>
              )}
            </g>
          );
        })}
      </svg>
    );
  };

  /* ────────────────────────────────────────────────────────────────────────
   * 2. EPOCH-RIBBON CHART (Chart 02 — Training Convergence Ribbon)
   * ──────────────────────────────────────────────────────────────────────── */
  const renderEpochRibbon = () => {
    const W = isMini ? 320 : 860;
    const H = isMini ? 124 : 300;
    const pad = isMini
      ? { t: 16, r: 16, b: 22, l: 26 }
      : { t: 28, r: 34, b: 42, l: 56 };
    const plotW = W - pad.l - pad.r;
    const plotH = H - pad.t - pad.b;
    const n = chart.labels.length;

    const ptsA = chart.seriesA.map((v, i) => ({
      x: pad.l + (plotW / (n - 1)) * i,
      y: pad.t + plotH - (v / 100) * plotH,
      v,
    }));
    const ptsB = chart.seriesB.map((v, i) => ({
      x: pad.l + (plotW / (n - 1)) * i,
      y: pad.t + plotH - (v / 100) * plotH,
      v,
    }));

    const pathA = buildSmoothPath(ptsA);
    const pathB = buildSmoothPath(ptsB);
    const ribbonPath =
      `${pathA} L ${ptsB[n - 1].x.toFixed(1)} ${ptsB[n - 1].y.toFixed(1)} ` +
      ptsB
        .slice(0, -1)
        .reverse()
        .map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ') +
      ' Z';

    const focusA = ptsA[safeIdx];
    const focusB = ptsB[safeIdx];
    const gridTicks = isMini ? [0, 50, 100] : [0, 25, 50, 75, 100];
    const showA = viewMode === 'both' || viewMode === 'tuned' || viewMode === 'delta';
    const showB = viewMode === 'both' || viewMode === 'base' || viewMode === 'delta';

    const handleScrubPointer = (e: React.MouseEvent<SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const relX = ((e.clientX - rect.left) / rect.width) * W;
      const clamped = Math.max(pad.l, Math.min(W - pad.r, relX));
      const idx = Math.round(((clamped - pad.l) / plotW) * (n - 1));
      setHoveredIdx(Math.max(0, Math.min(n - 1, idx)));
    };

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={className}
        role="img"
        aria-label={ariaLabel ?? `${chart.title} interactive chart`}
        onMouseMove={handleScrubPointer}
        onMouseLeave={() => setHoveredIdx(null)}
        onClick={() => {
          if (hoveredIdx !== null) setSelectedIdx(hoveredIdx);
        }}
      >
        <defs>
          <linearGradient id={`ribbonFill-${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#6D8C99" stopOpacity="0.10" />
            <stop offset="35%" stopColor="#9AB6C0" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#DFCEB4" stopOpacity="0.24" />
          </linearGradient>
          <linearGradient id={`curveGold-${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#B8A68B" />
            <stop offset="100%" stopColor="#F0E4CF" />
          </linearGradient>
          <filter id={`curveGlow-${uid}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.5" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {gridTicks.map((t) => {
          const y = pad.t + plotH - (t / 100) * plotH;
          return (
            <g key={t}>
              <line
                x1={pad.l}
                y1={y}
                x2={W - pad.r}
                y2={y}
                stroke={t === 0 ? 'rgba(242,246,247,0.22)' : 'rgba(242,246,247,0.08)'}
                strokeDasharray={t === 0 ? undefined : '2 4'}
                strokeWidth={1}
              />
              {!isMini && (
                <text
                  x={pad.l - 10}
                  y={y + 4}
                  textAnchor="end"
                  fill="rgba(216,226,230,0.62)"
                  fontFamily="'JetBrains Mono', monospace"
                  fontSize={10.5}
                >
                  {t}%
                </text>
              )}
            </g>
          );
        })}

        {/* Convergence Ribbon between curves */}
        {showA && showB && (
          <path d={ribbonPath} fill={`url(#ribbonFill-${uid})`} />
        )}

        {/* Active vertical magnetic crosshair */}
        <line
          x1={focusA.x}
          y1={pad.t - 4}
          x2={focusA.x}
          y2={H - pad.b}
          stroke="rgba(232,216,192,0.44)"
          strokeDasharray="3 3"
          strokeWidth={1.2}
        />

        {/* Active spread connector between the two curves */}
        {showA && showB && (
          <line
            x1={focusA.x}
            y1={focusA.y}
            x2={focusB.x}
            y2={focusB.y}
            stroke="#E5D5BC"
            strokeWidth={isMini ? 1.5 : 2.2}
            opacity={0.75}
          />
        )}

        {/* Error Curve (Series B) */}
        {showB && (
          <path
            d={pathB}
            fill="none"
            stroke="#7B9BA8"
            strokeWidth={isMini ? 1.8 : 2.4}
            strokeDasharray={isMini ? undefined : '5 4'}
            strokeLinecap="round"
          />
        )}

        {/* Understanding Curve (Series A) */}
        {showA && (
          <path
            d={pathA}
            fill="none"
            stroke={`url(#curveGold-${uid})`}
            strokeWidth={isMini ? 2.4 : 3.2}
            strokeLinecap="round"
            filter={isMini ? undefined : `url(#curveGlow-${uid})`}
          />
        )}

        {/* Interactive epoch nodes */}
        {chart.labels.map((lbl, i) => {
          const pA = ptsA[i];
          const pB = ptsB[i];
          const isFocused = i === safeIdx;
          return (
            <g
              key={lbl}
              className="chart-interactive-node"
              role="button"
              tabIndex={0}
              aria-label={`${lbl}: Understanding ${pA.v}%, Mistake Rate ${pB.v}%`}
              onFocus={() => setSelectedIdx(i)}
              onClick={() => setSelectedIdx(i)}
              onKeyDown={(e) => handleInteractiveKey(e, i)}
            >
              {showB && (
                <circle
                  cx={pB.x}
                  cy={pB.y}
                  r={isMini ? (isFocused ? 3.5 : 2.2) : isFocused ? 6.5 : 4.2}
                  fill="#0E171C"
                  stroke="#87A8B5"
                  strokeWidth={isFocused ? 2.4 : 1.6}
                />
              )}
              {showA && (
                <>
                  {isFocused && !isMini && (
                    <circle
                      cx={pA.x}
                      cy={pA.y}
                      r={12}
                      fill="rgba(229,213,188,0.14)"
                      stroke="rgba(229,213,188,0.52)"
                      strokeWidth={1}
                    />
                  )}
                  <circle
                    cx={pA.x}
                    cy={pA.y}
                    r={isMini ? (isFocused ? 4 : 2.6) : isFocused ? 7.2 : 4.8}
                    fill="#EFE4D2"
                    stroke="#111A1E"
                    strokeWidth={isFocused ? 2 : 1.5}
                  />
                </>
              )}

              {!isMini && isFocused && showA && (
                <text
                  x={pA.x}
                  y={Math.max(16, pA.y - 16)}
                  textAnchor="middle"
                  fill="#F2F6F7"
                  fontFamily="'JetBrains Mono', monospace"
                  fontSize={11.5}
                  fontWeight={600}
                >
                  {pA.v}%
                </text>
              )}

              {!isMini && isFocused && showB && (
                <text
                  x={pB.x}
                  y={Math.min(H - pad.b - 6, pB.y + 20)}
                  textAnchor="middle"
                  fill="#A3C2CE"
                  fontFamily="'JetBrains Mono', monospace"
                  fontSize={10.5}
                >
                  {pB.v}% err
                </text>
              )}

              <text
                x={pA.x}
                y={H - (isMini ? 5 : 14)}
                textAnchor="middle"
                fill={isFocused ? '#EFE4D2' : 'rgba(218,228,232,0.68)'}
                fontFamily="'JetBrains Mono', monospace"
                fontSize={isMini ? 8.5 : 11.5}
                fontWeight={isFocused ? 600 : 400}
              >
                {lbl}
              </text>
            </g>
          );
        })}
      </svg>
    );
  };

  /* ────────────────────────────────────────────────────────────────────────
   * 3. RADIAL-EASE DIALS (Chart 03 — Easier Student Learning)
   * ──────────────────────────────────────────────────────────────────────── */
  const renderRadialEase = () => {
    const W = isMini ? 320 : 860;
    const H = isMini ? 124 : 290;
    const n = chart.labels.length;
    const cellW = W / n;
    const cy = isMini ? 52 : 132;
    const outerR = isMini ? 29 : 74;
    const innerR = isMini ? 20 : 54;
    const showBase = viewMode === 'both' || viewMode === 'base';
    const showTuned = viewMode === 'both' || viewMode === 'tuned' || viewMode === 'delta';

    const startDeg = -135;
    const sweepTotal = 270;

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={className}
        role="img"
        aria-label={ariaLabel ?? `${chart.title} interactive dial gauges`}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <defs>
          <linearGradient id={`dialGold-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#B8A385" />
            <stop offset="100%" stopColor="#F3E8D6" />
          </linearGradient>
          <linearGradient id={`dialSlate-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4D6570" />
            <stop offset="100%" stopColor="#85A7B4" />
          </linearGradient>
        </defs>

        {chart.labels.map((label, i) => {
          const cx = cellW * (i + 0.5);
          const bVal = chart.seriesA[i];
          const fVal = chart.seriesB[i];
          const lift = fVal - bVal;
          const isFocused = i === safeIdx;

          const bgOuter = describeArc(cx, cy, outerR, startDeg, startDeg + sweepTotal);
          const bgInner = describeArc(cx, cy, innerR, startDeg, startDeg + sweepTotal);
          const fgOuter = describeArc(
            cx,
            cy,
            outerR,
            startDeg,
            startDeg + (fVal / 100) * sweepTotal,
          );
          const fgInner = describeArc(
            cx,
            cy,
            innerR,
            startDeg,
            startDeg + (bVal / 100) * sweepTotal,
          );

          return (
            <g
              key={label}
              className="chart-interactive-node"
              role="button"
              tabIndex={0}
              aria-label={`${label}: Base ${bVal}%, Fine-Tuned ${fVal}%, Gain +${lift}%`}
              onMouseEnter={() => setHoveredIdx(i)}
              onFocus={() => setSelectedIdx(i)}
              onClick={() => setSelectedIdx(i)}
              onKeyDown={(e) => handleInteractiveKey(e, i)}
            >
              {/* Soft spotlight backing for active dial */}
              <rect
                x={cellW * i + 4}
                y={isMini ? 4 : 12}
                width={cellW - 8}
                height={H - (isMini ? 8 : 20)}
                rx={6}
                fill={isFocused ? 'rgba(201,185,159,0.07)' : 'transparent'}
                stroke={isFocused ? 'rgba(201,185,159,0.28)' : 'transparent'}
                strokeWidth={1}
              />

              {/* Aperture scale ticks around outer dial (full mode) */}
              {!isMini &&
                [0, 25, 50, 75, 100].map((tick) => {
                  const deg = startDeg + (tick / 100) * sweepTotal;
                  const rad = ((deg - 90) * Math.PI) / 180;
                  const p1 = polarPoint(cx, cy, outerR + 8, rad);
                  const p2 = polarPoint(cx, cy, outerR + 13, rad);
                  return (
                    <line
                      key={tick}
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke="rgba(242,246,247,0.22)"
                      strokeWidth={1}
                    />
                  );
                })}

              {/* Track arcs */}
              <path
                d={bgOuter}
                fill="none"
                stroke="rgba(242,246,247,0.09)"
                strokeWidth={isMini ? 4.5 : 8.5}
                strokeLinecap="round"
              />
              <path
                d={bgInner}
                fill="none"
                stroke="rgba(242,246,247,0.07)"
                strokeWidth={isMini ? 3.5 : 6.5}
                strokeLinecap="round"
              />

              {/* Base inner arc */}
              {showBase && (
                <path
                  d={fgInner}
                  fill="none"
                  stroke={`url(#dialSlate-${uid})`}
                  strokeWidth={isMini ? 3.5 : 6.5}
                  strokeLinecap="round"
                  opacity={isFocused ? 1 : 0.78}
                />
              )}

              {/* Fine-Tuned outer arc */}
              {showTuned && (
                <path
                  d={fgOuter}
                  fill="none"
                  stroke={`url(#dialGold-${uid})`}
                  strokeWidth={isMini ? 4.5 : isFocused ? 9.5 : 8.5}
                  strokeLinecap="round"
                  opacity={isFocused ? 1 : 0.85}
                />
              )}

              {/* Central Value */}
              <text
                x={cx}
                y={cy + (isMini ? 3 : 2)}
                textAnchor="middle"
                fill={isFocused ? '#F2F6F7' : '#E2D6C2'}
                fontFamily="'Cormorant Garamond', Georgia, serif"
                fontSize={isMini ? 14 : 30}
                fontWeight={500}
              >
                {viewMode === 'delta'
                  ? `+${lift}%`
                  : viewMode === 'base'
                    ? `${bVal}%`
                    : `${fVal}%`}
              </text>

              {!isMini && (
                <text
                  x={cx}
                  y={cy + 22}
                  textAnchor="middle"
                  fill="#9DC0CC"
                  fontFamily="'JetBrains Mono', monospace"
                  fontSize={10.5}
                >
                  {viewMode === 'delta' ? `${bVal}→${fVal}%` : `+${lift} lift`}
                </text>
              )}

              {/* Label below dial */}
              <text
                x={cx}
                y={H - (isMini ? 10 : 28)}
                textAnchor="middle"
                fill={isFocused ? '#F2F6F7' : 'rgba(220,230,234,0.78)'}
                fontFamily="'JetBrains Mono', monospace"
                fontSize={isMini ? 8.2 : 11.5}
                letterSpacing="0.08em"
              >
                {label.toUpperCase()}
              </text>
            </g>
          );
        })}
      </svg>
    );
  };

  /* ────────────────────────────────────────────────────────────────────────
   * 4. RADAR-MASTERY POLAR WEB (Chart 04 — Subject Mastery)
   * ──────────────────────────────────────────────────────────────────────── */
  const renderRadarMastery = () => {
    const W = isMini ? 320 : 860;
    const H = isMini ? 124 : 300;
    const cx = isMini ? 160 : 300;
    const cy = isMini ? 65 : 154;
    const maxR = isMini ? 44 : 114;
    const n = chart.labels.length;

    const angleOf = (i: number) => -Math.PI / 2 + (i * Math.PI * 2) / n;
    const rings = isMini ? [50, 100] : [25, 50, 75, 100];

    const polyPoints = (vals: number[]) =>
      vals
        .map((v, i) => {
          const p = polarPoint(cx, cy, (v / 100) * maxR, angleOf(i));
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ');

    const showBase = viewMode === 'both' || viewMode === 'base';
    const showTuned = viewMode === 'both' || viewMode === 'tuned' || viewMode === 'delta';

    const activeAngle = angleOf(safeIdx);
    const activeBasePt = polarPoint(cx, cy, (valA / 100) * maxR, activeAngle);
    const activeTunedPt = polarPoint(cx, cy, (valB / 100) * maxR, activeAngle);

    return (
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={className}
        role="img"
        aria-label={ariaLabel ?? `${chart.title} interactive polar radar`}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <defs>
          <radialGradient id={`radarGold-${uid}`} cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#E6D6BC" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#C9B99F" stopOpacity="0.34" />
          </radialGradient>
        </defs>

        {/* Concentric pentagonal elevation contours */}
        {rings.map((ring) => {
          const pts = chart.labels
            .map((_, i) => {
              const p = polarPoint(cx, cy, (ring / 100) * maxR, angleOf(i));
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polygon
              key={ring}
              points={pts}
              fill="none"
              stroke={ring === 100 ? 'rgba(242,246,247,0.20)' : 'rgba(242,246,247,0.09)'}
              strokeDasharray={ring === 100 ? undefined : '2 3'}
              strokeWidth={1}
            />
          );
        })}

        {/* Radial spokes */}
        {chart.labels.map((lbl, i) => {
          const outer = polarPoint(cx, cy, maxR, angleOf(i));
          const isFocused = i === safeIdx;
          return (
            <line
              key={lbl}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke={isFocused ? 'rgba(232,216,192,0.52)' : 'rgba(242,246,247,0.12)'}
              strokeWidth={isFocused ? 1.5 : 1}
            />
          );
        })}

        {/* Base Polygon */}
        {showBase && (
          <polygon
            points={polyPoints(chart.seriesA)}
            fill="rgba(105,137,150,0.24)"
            stroke="#7B9BA8"
            strokeWidth={isMini ? 1.5 : 2}
          />
        )}

        {/* Fine-Tuned Polygon */}
        {showTuned && (
          <polygon
            points={polyPoints(chart.seriesB)}
            fill={`url(#radarGold-${uid})`}
            stroke="#E7D8C0"
            strokeWidth={isMini ? 1.8 : 2.4}
          />
        )}

        {/* Highlighted gain vector on focused spoke */}
        {showBase && showTuned && (
          <line
            x1={activeBasePt.x}
            y1={activeBasePt.y}
            x2={activeTunedPt.x}
            y2={activeTunedPt.y}
            stroke="#F4EBDD"
            strokeWidth={isMini ? 2 : 3.2}
            strokeLinecap="round"
          />
        )}

        {/* Interactive vertices & axis labels */}
        {chart.labels.map((lbl, i) => {
          const a = angleOf(i);
          const pBase = polarPoint(cx, cy, (chart.seriesA[i] / 100) * maxR, a);
          const pTuned = polarPoint(cx, cy, (chart.seriesB[i] / 100) * maxR, a);
          const pLabel = polarPoint(cx, cy, maxR + (isMini ? 13 : 24), a);
          const isFocused = i === safeIdx;
          const anchor =
            Math.abs(Math.cos(a)) < 0.25
              ? 'middle'
              : Math.cos(a) > 0
                ? 'start'
                : 'end';

          return (
            <g
              key={lbl}
              className="chart-interactive-node"
              role="button"
              tabIndex={0}
              aria-label={`${lbl}: Base ${chart.seriesA[i]}%, Fine-Tuned ${chart.seriesB[i]}%`}
              onMouseEnter={() => setHoveredIdx(i)}
              onFocus={() => setSelectedIdx(i)}
              onClick={() => setSelectedIdx(i)}
              onKeyDown={(e) => handleInteractiveKey(e, i)}
            >
              {showBase && (
                <circle
                  cx={pBase.x}
                  cy={pBase.y}
                  r={isMini ? 2.6 : isFocused ? 5.5 : 3.8}
                  fill="#101A1F"
                  stroke="#87A8B5"
                  strokeWidth={1.8}
                />
              )}
              {showTuned && (
                <circle
                  cx={pTuned.x}
                  cy={pTuned.y}
                  r={isMini ? 3.2 : isFocused ? 6.8 : 4.5}
                  fill="#F0E4CF"
                  stroke="#162126"
                  strokeWidth={1.6}
                />
              )}
              <text
                x={pLabel.x}
                y={pLabel.y + 4}
                textAnchor={anchor}
                fill={isFocused ? '#F2F6F7' : 'rgba(218,228,232,0.74)'}
                fontFamily="'JetBrains Mono', monospace"
                fontSize={isMini ? 8.2 : 11.5}
                fontWeight={isFocused ? 600 : 400}
              >
                {lbl}
              </text>
            </g>
          );
        })}

        {/* Right-hand interactive domain index table in Full mode */}
        {!isMini && (
          <g transform="translate(510, 34)">
            <text
              x={0}
              y={10}
              fill="rgba(201,185,159,0.85)"
              fontFamily="'JetBrains Mono', monospace"
              fontSize={10}
              letterSpacing="0.14em"
            >
              SELECT DOMAIN TO INSPECT
            </text>
            {chart.labels.map((lbl, i) => {
              const y = 34 + i * 44;
              const b = chart.seriesA[i];
              const f = chart.seriesB[i];
              const isFocused = i === safeIdx;
              return (
                <g
                  key={lbl}
                  className="chart-interactive-node"
                  role="button"
                  tabIndex={0}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onFocus={() => setSelectedIdx(i)}
                  onClick={() => setSelectedIdx(i)}
                  onKeyDown={(e) => handleInteractiveKey(e, i)}
                >
                  <rect
                    x={-8}
                    y={y - 16}
                    width={334}
                    height={36}
                    rx={4}
                    fill={isFocused ? 'rgba(201,185,159,0.11)' : 'rgba(255,255,255,0.02)'}
                    stroke={isFocused ? 'rgba(201,185,159,0.42)' : 'rgba(255,255,255,0.06)'}
                    strokeWidth={1}
                  />
                  <text
                    x={6}
                    y={y + 6}
                    fill={isFocused ? '#F2F6F7' : 'rgba(220,230,234,0.82)'}
                    fontFamily="'JetBrains Mono', monospace"
                    fontSize={11.5}
                    fontWeight={isFocused ? 600 : 400}
                  >
                    {lbl}
                  </text>
                  {/* Mini comparison track */}
                  <rect x={96} y={y - 2} width={140} height={6} rx={3} fill="rgba(242,246,247,0.08)" />
                  <rect x={96} y={y - 2} width={(f / 100) * 140} height={6} rx={3} fill="#D8C6AA" opacity={0.9} />
                  <rect x={96} y={y - 2} width={(b / 100) * 140} height={6} rx={3} fill="#6F8F9C" />
                  <text
                    x={318}
                    y={y + 6}
                    textAnchor="end"
                    fill="#EFE4D2"
                    fontFamily="'JetBrains Mono', monospace"
                    fontSize={11}
                  >
                    {f}% <tspan fill="#98BBC7">(+{f - b})</tspan>
                  </text>
                </g>
              );
            })}
          </g>
        )}
      </svg>
    );
  };

  // Not a hook: the "no data" early return above would change the hook order once results load.
  const renderedSvg =
    chart.type === 'dumbbell-lift'
      ? renderDumbbellLift()
      : chart.type === 'epoch-ribbon'
        ? renderEpochRibbon()
        : chart.type === 'radial-ease'
          ? renderRadialEase()
          : renderRadarMastery();

  if (isMini) {
    return (
      <div className="mini-chart-interactive">
        {renderedSvg}
        <div className="mini-chart-readout" aria-live="polite">
          <span className="mini-readout-key">{activeLabel}</span>
          <span className="mini-readout-vals">
            {isEpoch
              ? `${valA}% score · ${valB}% err`
              : `${valA}% → ${valB}% (+${valB - valA}%)`}
          </span>
        </div>
      </div>
    );
  }

  const modeOptions: Array<{ id: ChartViewMode; label: string }> = isEpoch
    ? [
        { id: 'both', label: 'Convergence' },
        { id: 'tuned', label: 'Understanding' },
        { id: 'base', label: 'Mistakes' },
      ]
    : [
        { id: 'both', label: 'Compare Both' },
        { id: 'delta', label: 'Lift Δ' },
        { id: 'base', label: 'Base Only' },
        { id: 'tuned', label: 'Fine-Tuned' },
      ];

  return (
    <div className="interactive-chart-shell">
      <div className="chart-controls-bar">
        <div className="chart-mode-group" role="group" aria-label="Chart view filter">
          {modeOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`chart-mode-btn${viewMode === opt.id ? ' active' : ''}`}
              aria-pressed={viewMode === opt.id}
              onClick={() => setViewMode(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="chart-point-chips" role="group" aria-label="Inspect data point">
          {chart.labels.map((lbl, idx) => (
            <button
              key={lbl}
              type="button"
              className={`chart-point-chip${idx === safeIdx ? ' active' : ''}`}
              aria-pressed={idx === safeIdx}
              onClick={() => setSelectedIdx(idx)}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div className="chart-svg-stage">{renderedSvg}</div>

      <div className="chart-live-readout" aria-live="polite">
        <div className="chart-readout-head">
          <span className="chart-readout-focus">{activeLabel}</span>
          <div className="chart-readout-metrics">
            <span className="readout-metric base">
              {chart.legendA}: <strong>{valA}{chart.unit}</strong>
            </span>
            <span className="readout-metric tuned">
              {chart.legendB}: <strong>{valB}{chart.unit}</strong>
            </span>
            <span className="readout-metric delta">
              {isEpoch ? 'Spread' : 'Lift'}:{' '}
              <strong>
                {deltaVal >= 0 ? `+${deltaVal}` : deltaVal}
                {isEpoch ? ' pts' : chart.unit}
              </strong>
            </span>
          </div>
        </div>
        <p className="chart-readout-insight">{activeInsight}</p>
      </div>
    </div>
  );
};