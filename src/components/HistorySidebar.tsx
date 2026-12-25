import { useState } from 'react';
import { Clock, Trash2 } from 'lucide-react';
import { parseReasoningOutput } from '../../shared/reasoning.ts';
import type { SolveRecord } from '../types.ts';

interface HistorySidebarProps {
  history: SolveRecord[];
  activeId: string | null;
  onSelect: (record: SolveRecord) => void;
  onClear: () => void;
}

function formatShortTime(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function HistorySidebar({
  history,
  activeId,
  onSelect,
  onClear,
}: HistorySidebarProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <aside
      aria-labelledby="history-heading"
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h2
            id="history-heading"
            className="text-base font-semibold text-slate-900"
          >
            Recent puzzles
          </h2>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {history.length} / 20 saved locally
          </p>
        </div>

        {history.length > 0 ? (
          confirmClear ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onClear();
                  setConfirmClear(false);
                }}
                className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[34px] px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )
        ) : null}
      </div>

      {history.length === 0 ? (
        <div className="py-6 text-center space-y-1.5">
          <Clock className="w-5 h-5 text-slate-400 mx-auto" aria-hidden="true" />
          <p className="text-sm text-slate-600">No puzzles saved yet.</p>
          <p className="text-xs text-slate-500">
            Your last 20 solved puzzles stay in this browser only.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-200 max-h-[540px] overflow-y-auto -mx-2 px-2">
          {history.map((item) => {
            const isActive = item.id === activeId;
            const tunedAnswer = parseReasoningOutput(
              item.fineTuned,
            ).extractedAnswer;

            return (
              <li key={item.id} className="py-2 first:pt-0 last:pb-0">
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  className={`w-full text-left p-2.5 rounded-lg transition-colors space-y-1 ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <p className="text-xs leading-snug line-clamp-2 break-words">
                    {item.puzzle}
                  </p>
                  <div
                    className={`flex items-center justify-between gap-2 text-[11px] font-mono ${
                      isActive ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    <span className="truncate">
                      {item.mode === 'sample' ? 'Sample' : 'Live'} ·{' '}
                      {tunedAnswer}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {formatShortTime(item.createdAt)}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
