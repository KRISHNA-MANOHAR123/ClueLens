import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Flag,
  Lock,
  Play,
  RotateCcw,
  Square,
} from 'lucide-react';
import {
  rebuildPuzzleFromClues,
  type ClueSentence,
} from '../../shared/clues.ts';
import { parseReasoningOutput } from '../../shared/reasoning.ts';
import type { ClueTestComparison, RunMode } from '../types.ts';

interface ClueTesterProps {
  turnId?: string;
  clues: ClueSentence[];
  mode: RunMode;
  isRunning: boolean;
  error: string | null;
  comparison: ClueTestComparison | null;
  onToggleClue: (id: string) => void;
  onEditClue: (id: string, nextText: string) => void;
  onResetClues: () => void;
  onRerunClues: (modifiedPuzzle: string) => void;
  onStopRerun?: () => void;
  onFlagComparison: (comparison: ClueTestComparison, note: string) => void;
}

function normalizeAnswerCompare(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function ClueTester({
  turnId = 'default',
  clues,
  mode,
  isRunning,
  error,
  comparison,
  onToggleClue,
  onEditClue,
  onResetClues,
  onRerunClues,
  onStopRerun,
  onFlagComparison,
}: ClueTesterProps) {
  const [showFullDiff, setShowFullDiff] = useState(false);
  const [flagging, setFlagging] = useState(false);
  const [flagNote, setFlagNote] = useState('');
  const headingId = `clue-tester-heading-${turnId}`;
  const flagNoteId = `flag-clue-note-${turnId}`;

  const rebuiltPuzzle = rebuildPuzzleFromClues(clues);
  const disabledCount = clues.filter((c) => !c.locked && !c.enabled).length;
  const editedCount = clues.filter(
    (c) => !c.locked && c.text.trim() !== c.originalText.trim(),
  ).length;
  const hasChanges = disabledCount > 0 || editedCount > 0;
  const toggleableClues = clues.filter((c) => !c.locked);

  const oldBaseParsed = comparison
    ? parseReasoningOutput(comparison.oldBase)
    : null;
  const newBaseParsed = comparison
    ? parseReasoningOutput(comparison.newBase)
    : null;
  const oldTunedParsed = comparison
    ? parseReasoningOutput(comparison.oldFineTuned)
    : null;
  const newTunedParsed = comparison
    ? parseReasoningOutput(comparison.newFineTuned)
    : null;

  const baseChanged =
    oldBaseParsed && newBaseParsed
      ? normalizeAnswerCompare(oldBaseParsed.extractedAnswer) !==
        normalizeAnswerCompare(newBaseParsed.extractedAnswer)
      : false;
  const tunedChanged =
    oldTunedParsed && newTunedParsed
      ? normalizeAnswerCompare(oldTunedParsed.extractedAnswer) !==
        normalizeAnswerCompare(newTunedParsed.extractedAnswer)
      : false;

  return (
    <section
      aria-labelledby={headingId}
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 space-y-5"
    >
      <div className="space-y-1.5 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Clue sensitivity lab</span>
          <span aria-hidden="true">·</span>
          <span>
            {toggleableClues.length} editable{' '}
            {toggleableClues.length === 1 ? 'clue' : 'clues'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Question &amp; answer format locked</span>
        </div>
        <h2
          id={headingId}
          className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight"
        >
          Test the clues
        </h2>
        <p className="text-sm font-medium text-amber-950 dark:text-amber-100 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-lg px-3.5 py-2">
          Shows model behaviour, not proof that a clue is logically needed.
        </p>
      </div>

      {/* Editable sentence list */}
      <div className="space-y-2.5" role="list" aria-label="Puzzle sentences">
        {clues.map((clue, index) => {
          const isSwitchedOff = !clue.locked && !clue.enabled;
          return (
            <div
              key={clue.id}
              role="listitem"
              className={`flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-lg border transition-colors ${
                clue.locked
                  ? 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                  : isSwitchedOff
                    ? 'bg-slate-50/70 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 opacity-75'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums w-5">
                  {index + 1}.
                </span>

                {clue.locked ? (
                  <div
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                    title="Locked so the target question and answer format stay fixed"
                  >
                    <Lock
                      className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400"
                      aria-hidden="true"
                    />
                    <span>
                      Locked ·{' '}
                      {clue.lockReason === 'answer-format'
                        ? 'Answer format'
                        : 'Question'}
                    </span>
                  </div>
                ) : (
                  <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={clue.enabled}
                      onChange={() => onToggleClue(clue.id)}
                      className="w-4 h-4 accent-brand rounded cursor-pointer"
                      aria-label={`Include clue ${index + 1}`}
                    />
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300 w-14">
                      {clue.enabled ? 'Active' : 'Off'}
                    </span>
                  </label>
                )}
              </div>

              <div className="flex-1 min-w-0">
                {clue.locked ? (
                  <p className="text-sm text-slate-700 dark:text-slate-300 px-2 py-1.5 break-words">
                    {clue.text}
                  </p>
                ) : (
                  <>
                    <label
                      htmlFor={`clue-edit-${turnId}-${clue.id}`}
                      className="sr-only"
                    >
                      Edit clue sentence {index + 1}
                    </label>
                    <input
                      id={`clue-edit-${turnId}-${clue.id}`}
                      type="text"
                      value={clue.text}
                      disabled={isSwitchedOff}
                      maxLength={500}
                      onChange={(e) => onEditClue(clue.id, e.target.value)}
                      className={`w-full min-h-[44px] px-3 py-1.5 text-sm rounded-md border transition-colors ${
                        isSwitchedOff
                          ? 'bg-slate-100 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400 line-through'
                          : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                      }`}
                    />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Preview of rebuilt puzzle & actions */}
      <div className="space-y-3 pt-1">
        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 space-y-1">
          <div
            className={`text-xs font-medium ${
              rebuiltPuzzle.length > 2000
                ? 'text-red-700 dark:text-red-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Modified puzzle to rerun ({rebuiltPuzzle.length} / 2000 chars)
          </div>
          <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
            {rebuiltPuzzle || 'Keep at least one sentence active.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={
                isRunning ||
                !rebuiltPuzzle ||
                !hasChanges ||
                rebuiltPuzzle.length > 2000
              }
              onClick={() => onRerunClues(rebuiltPuzzle)}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-brand disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 dark:disabled:text-slate-400 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>
                {isRunning
                  ? 'Rerunning models…'
                  : mode === 'sample'
                    ? 'Rerun sample clue test'
                    : 'Rerun with edited clues'}
              </span>
            </button>

            {isRunning && onStopRerun ? (
              <button
                type="button"
                onClick={onStopRerun}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Stop</span>
              </button>
            ) : null}

            <button
              type="button"
              disabled={isRunning || !hasChanges}
              onClick={onResetClues}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Reset sentences</span>
            </button>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            {mode === 'live'
              ? 'Each live rerun counts toward the 10 calls/min rate limit.'
              : 'Switch off a single clue on an example to preview sample behaviour.'}
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-900 dark:text-red-200 rounded-lg px-4 py-3 text-sm"
          >
            <AlertCircle
              className="w-4 h-4 text-red-700 dark:text-red-400 mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <p className="break-words">{error}</p>
          </div>
        ) : null}
      </div>

      {/* Old vs New Answer Comparison */}
      {comparison &&
      oldBaseParsed &&
      newBaseParsed &&
      oldTunedParsed &&
      newTunedParsed ? (
        <div
          aria-live="polite"
          className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Old vs new answer comparison
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {comparison.removedClues.length > 0
                  ? `Switched off: ${comparison.removedClues.join(' · ')}`
                  : 'Edited clue wording'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowFullDiff((prev) => !prev)}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {showFullDiff ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Hide full new outputs</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Inspect full new outputs</span>
                  </>
                )}
              </button>

              {!flagging ? (
                <button
                  type="button"
                  onClick={() => setFlagging(true)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Flag
                    className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400"
                    aria-hidden="true"
                  />
                  <span>Looks wrong</span>
                </button>
              ) : null}
            </div>
          </div>

          {flagging ? (
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5">
              <label
                htmlFor={flagNoteId}
                className="block text-xs font-medium text-slate-800 dark:text-slate-200"
              >
                Flag this clue-test result locally (optional note)
              </label>
              <input
                id={flagNoteId}
                type="text"
                maxLength={300}
                value={flagNote}
                onChange={(e) => setFlagNote(e.target.value)}
                placeholder="e.g., Model still guessed the original answer without the clue"
                className="w-full min-h-[44px] px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onFlagComparison(comparison, flagNote.trim());
                    setFlagNote('');
                    setFlagging(false);
                  }}
                  className="min-h-[44px] px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-950 rounded-lg hover:bg-slate-800 dark:hover:bg-white whitespace-nowrap"
                >
                  Save to flagged list
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFlagging(false);
                    setFlagNote('');
                  }}
                  className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Base old -> new */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/60">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Base model (Qwen3-1.7B)
                </span>
                <span
                  className={`text-xs font-medium ${
                    baseChanged
                      ? 'text-brand'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {baseChanged ? 'Answer changed' : 'Answer unchanged'}
                </span>
              </div>

              <div className="space-y-2 text-sm">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Original answer
                  </div>
                  <p className="font-mono text-slate-700 dark:text-slate-300 break-words whitespace-pre-wrap">
                    {oldBaseParsed.extractedAnswer}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>After clue change</span>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    New answer
                  </div>
                  <p className="font-mono font-medium text-slate-900 dark:text-slate-100 break-words whitespace-pre-wrap">
                    {newBaseParsed.extractedAnswer}
                  </p>
                </div>
              </div>
            </div>

            {/* Fine-tuned old -> new */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/60">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Fine-tuned model
                </span>
                <span
                  className={`text-xs font-medium ${
                    tunedChanged
                      ? 'text-brand'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tunedChanged ? 'Answer changed' : 'Answer unchanged'}
                </span>
              </div>

              <div className="space-y-2 text-sm">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Original answer
                  </div>
                  <p className="font-mono text-slate-700 dark:text-slate-300 break-words whitespace-pre-wrap">
                    {oldTunedParsed.extractedAnswer}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>After clue change</span>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    New answer
                  </div>
                  <p className="font-mono font-medium text-slate-900 dark:text-slate-100 break-words whitespace-pre-wrap">
                    {newTunedParsed.extractedAnswer}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {showFullDiff ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-1.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  New Base full plain-text response
                </div>
                <pre className="text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words leading-relaxed">
                  {comparison.newBase}
                </pre>
              </div>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-1.5">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  New Fine-tuned full plain-text response
                </div>
                <pre className="text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words leading-relaxed">
                  {comparison.newFineTuned}
                </pre>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
