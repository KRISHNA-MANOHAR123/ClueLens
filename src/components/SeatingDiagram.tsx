import { useState } from 'react';
import type { SeatingDiagramData } from '../../shared/verifier.ts';

interface SeatingDiagramProps {
  diagram: SeatingDiagramData;
  highlightPerson?: string;
}

export function SeatingDiagram({
  diagram,
  highlightPerson,
}: SeatingDiagramProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const { layout, facing, arrangement, solutionCount, parsedClues } = diagram;
  const n = arrangement.length;

  const activeIdx =
    selectedIdx !== null
      ? selectedIdx
      : highlightPerson
        ? arrangement.indexOf(highlightPerson)
        : -1;

  const facingLabel =
    layout === 'circle'
      ? 'Facing center'
      : facing === 'south'
        ? 'Facing south'
        : facing === 'north'
          ? 'Facing north'
          : 'Left to right';

  const parsedCount = parsedClues.filter((c) => c.parsed).length;

  const describeSeat = (idx: number): string => {
    const person = arrangement[idx];
    if (layout === 'row') {
      const leftNeighbor = idx > 0 ? arrangement[idx - 1] : 'none (left end)';
      const rightNeighbor =
        idx < n - 1 ? arrangement[idx + 1] : 'none (right end)';
      return `Seat ${idx + 1}: ${person} · Left: ${leftNeighbor} · Right: ${rightNeighbor}`;
    }
    const leftIdx = (idx + 1) % n;
    const rightIdx = (idx - 1 + n) % n;
    const opp = n % 2 === 0 ? ` · Opposite: ${arrangement[(idx + n / 2) % n]}` : '';
    return `Seat ${idx + 1}: ${person} · Immediate left: ${arrangement[leftIdx]} · Immediate right: ${arrangement[rightIdx]}${opp}`;
  };

  return (
    <div
      className="rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50/70 dark:bg-white/[0.03] p-4 space-y-3"
      aria-label="Seating diagram built from puzzle clues"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Seating diagram from puzzle facts
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            <span>{layout === 'circle' ? 'Circular table' : 'Linear row'}</span>
            <span aria-hidden="true"> · </span>
            <span>{facingLabel}</span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums">
              {parsedCount} clue{parsedCount === 1 ? '' : 's'} solved
            </span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums">
              {solutionCount === 1
                ? 'Unique arrangement'
                : `${solutionCount} valid arrangements (showing 1st)`}
            </span>
          </p>
        </div>
      </div>

      {layout === 'row' ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 px-1">
            <span>Left end</span>
            <span>Right end</span>
          </div>
          <div className="overflow-x-auto pb-1">
            <div className="inline-flex min-w-full items-stretch gap-2">
              {arrangement.map((person, idx) => {
                const isHighlighted = idx === activeIdx;
                return (
                  <button
                    key={`${person}-${idx}`}
                    type="button"
                    onClick={() =>
                      setSelectedIdx((prev) => (prev === idx ? null : idx))
                    }
                    aria-pressed={selectedIdx === idx}
                    className={`flex-1 min-w-[74px] flex flex-col items-center justify-center gap-1 rounded-lg border px-2.5 py-3 text-center transition-colors cursor-pointer ${
                      isHighlighted
                        ? 'bg-brand-soft border-brand text-brand'
                        : 'bg-white dark:bg-[#081322] border-slate-200 dark:border-white/[0.12] text-slate-900 dark:text-slate-100 hover:border-slate-400 dark:hover:border-white/30'
                    }`}
                  >
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Seat {idx + 1}
                    </span>
                    <span className="text-sm font-semibold tracking-tight">
                      {person}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex justify-center">
          <svg
            viewBox="0 0 320 240"
            className="w-full max-w-[320px] h-auto"
            role="img"
            aria-label={`Circular seating table with ${arrangement.join(', ')}`}
          >
            <circle
              cx="160"
              cy="120"
              r="58"
              className="fill-slate-100 dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700"
              strokeWidth="1.5"
            />
            <text
              x="160"
              y="117"
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
            >
              Table
            </text>
            <text
              x="160"
              y="131"
              textAnchor="middle"
              className="fill-slate-400 dark:fill-slate-500 text-[9px] font-mono"
            >
              (facing center)
            </text>

            {arrangement.map((person, idx) => {
              const angle = (idx / n) * Math.PI * 2 - Math.PI / 2;
              const cx = 160 + Math.cos(angle) * 92;
              const cy = 120 + Math.sin(angle) * 86;
              const isHighlighted = idx === activeIdx;
              return (
                <g
                  key={`${person}-${idx}`}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setSelectedIdx((prev) => (prev === idx ? null : idx))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedIdx((prev) => (prev === idx ? null : idx));
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                  aria-label={`Seat ${idx + 1}: ${person}`}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r="22"
                    className={
                      isHighlighted
                        ? 'fill-sky-100 dark:fill-sky-950 stroke-sky-600 dark:stroke-sky-400'
                        : 'fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-600'
                    }
                    strokeWidth={isHighlighted ? '2' : '1.25'}
                  />
                  <text
                    x={cx}
                    y={cy + 4}
                    textAnchor="middle"
                    className="fill-slate-900 dark:fill-slate-100 text-[11px] font-semibold"
                  >
                    {person.length > 7 ? `${person.slice(0, 6)}…` : person}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {activeIdx >= 0 && activeIdx < n ? (
        <p className="text-xs font-mono text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200/80 dark:border-white/[0.08]">
          {describeSeat(activeIdx)}
        </p>
      ) : (
        <p className="text-xs text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/80 dark:border-white/[0.08]">
          Select any seat to inspect its neighbors.
        </p>
      )}
    </div>
  );
}
