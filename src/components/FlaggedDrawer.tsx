import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Flag, GraduationCap, Trash2, X } from 'lucide-react';
import {
  buildFlaggedCsv,
  buildFlaggedJson,
  buildTrainingJsonl,
  triggerFileDownload,
} from '../lib/storage.ts';
import type { FlaggedItem, SolveRecord } from '../types.ts';

interface FlaggedDrawerProps {
  open: boolean;
  items: FlaggedItem[];
  history: SolveRecord[];
  onClose: () => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

export function FlaggedDrawer({
  open,
  items,
  history,
  onClose,
  onRemoveItem,
  onClearAll,
}: FlaggedDrawerProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const trainingCount = history.filter(
    (r) => r.feedback === 'fixed' || r.feedback === 'correct',
  ).length;

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;

    const focusables = panel?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    focusables?.[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key === 'Tab' && panel) {
        const list = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (list.length === 0) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      prevFocused?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleExportCsv = () => {
    const csv = buildFlaggedCsv(items);
    triggerFileDownload(
      csv,
      `cluelens-flagged-${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8',
    );
  };

  const handleExportJson = () => {
    const json = buildFlaggedJson(items);
    triggerFileDownload(
      json,
      `cluelens-flagged-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json;charset=utf-8',
    );
  };

  const handleExportTrainingJsonl = () => {
    const jsonl = buildTrainingJsonl(history);
    if (!jsonl) return;
    triggerFileDownload(
      jsonl,
      `cluelens-training-${new Date().toISOString().slice(0, 10)}.jsonl`,
      'application/x-ndjson;charset=utf-8',
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="flagged-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="w-full max-w-lg bg-white dark:bg-slate-900 h-full border-l border-slate-200 dark:border-slate-800 flex flex-col"
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="flagged-drawer-title"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              Flagged &amp; Training Exports
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Saved locally in this browser. CSV and JSONL exports are sanitised
              against control chars and spreadsheet formulas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close flagged drawer"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={items.length === 0}
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-white disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                disabled={items.length === 0}
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                disabled={trainingCount === 0}
                onClick={handleExportTrainingJsonl}
                title="Exports verified and fixed answers as chat-format JSONL for LoRA fine-tuning (does not grow parameter count)"
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs font-medium text-white bg-brand disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export training data ({trainingCount})</span>
              </button>
            </div>

            {items.length > 0 ? (
              confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                    className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md"
                  >
                    Clear all
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-700"
                >
                  Clear all
                </button>
              )
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              Training JSONL trains a small LoRA adapter — it does not grow
              parameter count.
            </span>
            <Link
              to="/practice"
              onClick={onClose}
              className="inline-flex items-center gap-1 font-medium text-brand hover:underline whitespace-nowrap"
            >
              <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Practice flagged items →</span>
            </Link>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {items.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Flag
                className="w-6 h-6 text-slate-400 mx-auto"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No flagged items yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                Click &ldquo;Looks wrong&rdquo; on any solved puzzle or clue
                rerun to save it locally for review and export.
              </p>
            </div>
          ) : (
            items.map((item) => (
              <article
                key={item.id}
                className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {item.kind === 'clue-test' ? 'Clue test' : 'Solve'} ·{' '}
                    {item.mode === 'sample' ? 'Sample' : 'Live'} ·{' '}
                    {new Date(item.flaggedAt).toLocaleString()}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    aria-label="Remove flagged item"
                    className="p-1.5 text-slate-400 hover:text-red-700 rounded"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <p className="text-sm text-slate-900 dark:text-slate-100 break-words whitespace-pre-wrap">
                  {item.puzzle}
                </p>

                {item.modifiedPuzzle ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400 break-words whitespace-pre-wrap">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      Modified:{' '}
                    </span>
                    {item.modifiedPuzzle}
                  </p>
                ) : null}

                {item.note ? (
                  <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded px-2.5 py-1.5 break-words">
                    <span className="font-medium">Note: </span>
                    {item.note}
                  </p>
                ) : null}
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
