import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Eye,
  Flag,
  HelpCircle,
  Pencil,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import {
  HEADINGS,
  parseReasoningOutput,
  type HeadingName,
} from '../../shared/reasoning.ts';
import {
  analyzeAndVerify,
  type BrokenStepInfo,
  type ModelVerificationResult,
} from '../../shared/verifier.ts';
import { routePuzzle } from '../../shared/router.ts';
import { answersRoughlyMatch } from '../lib/storage.ts';
import type { SolveRecord } from '../types.ts';
import { SeatingDiagram } from './SeatingDiagram.tsx';

interface ReasoningStageProps {
  record: SolveRecord;
  revealedCount: number;
  guessLocked: boolean;
  userGuess: string;
  onGuessChange: (value: string) => void;
  onLockGuess: (skip: boolean) => void;
  onRevealNext: () => void;
  onRevealAll: () => void;
  onResetReveal: () => void;
  onJumpToStage?: (count: number) => void;
  onFlagWrong: (note: string) => void;
  alreadyFlagged: boolean;
  onMarkCorrect?: () => void;
  onFixAnswer?: (correctedAnswer: string) => void;
}

const HEADING_DESCRIPTIONS: Record<HeadingName, string> = {
  FACTS: 'Extracted premises from the prompt',
  GOAL: 'What the question asks to find',
  MODEL: 'Mathematical or logical framework',
  STEPS: 'Worked derivation',
  CHECK: 'Verification against the clues',
  ANSWER: 'Final stated answer',
};

function renderStepsWithHighlight(
  text: string,
  brokenStep: BrokenStepInfo | undefined,
  revealHighlight: boolean,
) {
  if (!text) return '—';
  if (!revealHighlight || !brokenStep) return text;

  const idx = text.indexOf(brokenStep.stepText);
  if (idx === -1) return text;

  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + brokenStep.stepText.length);
  const after = text.slice(idx + brokenStep.stepText.length);

  return (
    <>
      {before}
      <mark className="bg-rose-100 dark:bg-rose-950/75 text-rose-950 dark:text-rose-100 rounded px-1 py-0.5 ring-1 ring-rose-300 dark:ring-rose-800">
        {match}
      </mark>
      {after}
    </>
  );
}

function VerificationStatusLine({
  modelLabel,
  result,
}: {
  modelLabel: string;
  result: ModelVerificationResult;
}) {
  const toneClass =
    result.status === 'correct'
      ? 'text-emerald-800 dark:text-emerald-300'
      : result.status === 'wrong'
        ? 'text-rose-800 dark:text-rose-300'
        : 'text-slate-700 dark:text-slate-300';

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#081322] px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          {modelLabel}
        </span>
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${toneClass}`}
        >
          {result.status === 'correct' ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : result.status === 'wrong' ? (
            <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{result.label}</span>
        </span>
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
        {result.reason}
      </p>
      {result.brokenStep ? (
        <p className="text-xs text-rose-800 dark:text-rose-200 bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-md px-2.5 py-1.5 mt-1">
          <span className="font-semibold">First step breaking a clue:</span>{' '}
          {result.brokenStep.reason}
        </p>
      ) : null}
    </div>
  );
}

export function ReasoningStage({
  record,
  revealedCount,
  guessLocked,
  userGuess,
  onGuessChange,
  onLockGuess,
  onRevealNext,
  onRevealAll,
  onResetReveal,
  onJumpToStage,
  onFlagWrong,
  alreadyFlagged,
  onMarkCorrect,
  onFixAnswer,
}: ReasoningStageProps) {
  const [showFlagInput, setShowFlagInput] = useState(false);
  const [flagNote, setFlagNote] = useState('');
  const [showFixInput, setShowFixInput] = useState(false);
  const [fixValue, setFixValue] = useState(record.correctedAnswer ?? '');
  const [copiedTarget, setCopiedTarget] = useState<'base' | 'tuned' | null>(
    null,
  );

  const parsedBase = useMemo(
    () => parseReasoningOutput(record.base),
    [record.base],
  );
  const parsedFineTuned = useMemo(
    () => parseReasoningOutput(record.fineTuned),
    [record.fineTuned],
  );
  const verification = useMemo(
    () => analyzeAndVerify(record.puzzle, record.base, record.fineTuned),
    [record.puzzle, record.base, record.fineTuned],
  );
  const route = useMemo(() => routePuzzle(record.puzzle), [record.puzzle]);

  const nextHeading =
    revealedCount < HEADINGS.length ? HEADINGS[revealedCount] : null;
  const answerRevealed = revealedCount >= HEADINGS.length;
  const modelsAgree = useMemo(() => {
    const baseAns = parsedBase.extractedAnswer.trim();
    const tunedAns = parsedFineTuned.extractedAnswer.trim();
    if (!baseAns || !tunedAns) return false;
    return answersRoughlyMatch(baseAns, tunedAns);
  }, [parsedBase.extractedAnswer, parsedFineTuned.extractedAnswer]);

  const handleConfirmFlag = () => {
    onFlagWrong(flagNote.trim());
    setFlagNote('');
    setShowFlagInput(false);
  };

  const handleCopyAnswer = (target: 'base' | 'tuned', text: string) => {
    const clean = text.trim();
    if (!clean) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(clean)
        .then(() => {
          setCopiedTarget(target);
          window.setTimeout(() => {
            setCopiedTarget((prev) => (prev === target ? null : prev));
          }, 1800);
        })
        .catch(() => {
          // Clipboard write may be blocked in restricted iframe contexts
        });
    }
  };

  const handleSaveFix = () => {
    const cleaned = fixValue.trim();
    if (!cleaned || !onFixAnswer) return;
    onFixAnswer(cleaned);
    setShowFixInput(false);
  };

  const stageHeadingId = `reasoning-stage-${record.id}`;
  const flagNoteId = `flag-solve-note-${record.id}`;
  const guessInputId = `learner-guess-${record.id}`;
  const fixInputId = `fix-answer-${record.id}`;

  return (
    <section
      aria-labelledby={stageHeadingId}
      className="bg-white dark:bg-[#091728]/80 dark:backdrop-blur-md border border-slate-200 dark:border-white/[0.09] rounded-2xl p-4 sm:p-6 space-y-5 shadow-[0_12px_36px_-18px_rgba(0,0,0,0.45)]"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-slate-200 dark:border-white/[0.08] pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Step-by-step comparison</span>
            <span aria-hidden="true">·</span>
            <span>{record.mode === 'sample' ? 'Sample data' : 'Live model'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {revealedCount} / {HEADINGS.length} revealed
            </span>
            <span aria-hidden="true">·</span>
            <span
              title={route.reason}
              className={
                route.selectedModel === 'v3'
                  ? 'inline-flex items-center rounded-full px-2 py-0.5 font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
                  : 'inline-flex items-center rounded-full px-2 py-0.5 font-medium bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800/70 dark:text-slate-300 dark:border-slate-700'
              }
            >
              {route.label}
            </span>
          </div>
          <h2
            id={stageHeadingId}
            className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-100 tracking-tight"
          >
            Guess first, then compare Base and Fine-tuned
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!showFlagInput ? (
            <button
              type="button"
              onClick={() => setShowFlagInput(true)}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Flag className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span>{alreadyFlagged ? 'Flagged (add note)' : 'Looks wrong'}</span>
            </button>
          ) : null}
        </div>
      </div>

      {showFlagInput ? (
        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
          <label
            htmlFor={flagNoteId}
            className="block text-sm font-medium text-slate-800 dark:text-slate-200"
          >
            Save this output locally for export (optional note)
          </label>
          <input
            id={flagNoteId}
            type="text"
            value={flagNote}
            maxLength={300}
            onChange={(e) => setFlagNote(e.target.value)}
            placeholder="e.g., Arithmetic slip in STEPS or missed train length"
            className="w-full min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleConfirmFlag}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-950 rounded-lg hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              Save to flagged list
            </button>
            <button
              type="button"
              onClick={() => {
                setShowFlagInput(false);
                setFlagNote('');
              }}
              className="min-h-[44px] px-3.5 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {/* Phase 1: Guess first before revealing */}
      {!guessLocked ? (
        <div className="bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              1. Enter your own guess before revealing the model steps
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Writing down an estimate first makes it easier to spot where a small model takes a shortcut or makes a slip.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onLockGuess(false);
            }}
            className="flex flex-col sm:flex-row gap-3"
          >
            <label htmlFor={guessInputId} className="sr-only">
              Your answer guess
            </label>
            <input
              id={guessInputId}
              type="text"
              value={userGuess}
              maxLength={200}
              onChange={(e) => onGuessChange(e.target.value)}
              placeholder="Type your guess (e.g., 36 years or 30 seconds)"
              className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-white dark:bg-[#050d18]/90 border border-slate-300 dark:border-white/[0.12] rounded-xl text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="submit"
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-brand rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                Lock guess &amp; reveal FACTS
              </button>
              <button
                type="button"
                onClick={() => onLockGuess(true)}
                className="min-h-[44px] px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-white/[0.04] border border-slate-300 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.08] rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                Skip guess
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Reveal toolbar */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] rounded-xl px-4 py-3">
            <div className="text-sm text-slate-700 dark:text-slate-300 min-w-0">
              <span className="font-medium text-slate-900 dark:text-slate-100">Your guess: </span>
              <span className="font-mono break-words">
                {userGuess.trim() ? userGuess.trim() : 'Skipped'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {nextHeading ? (
                <button
                  type="button"
                  onClick={onRevealNext}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-brand rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Reveal {nextHeading}</span>
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : null}

              {!answerRevealed ? (
                <button
                  type="button"
                  onClick={onRevealAll}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Eye className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  <span>Reveal all</span>
                </button>
              ) : null}

              {revealedCount > 0 ? (
                <button
                  type="button"
                  onClick={onResetReveal}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>Hide steps</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Interactive step progress rail */}
          <ol
            aria-label="Reasoning stages"
            className="grid grid-cols-3 sm:grid-cols-6 gap-2"
          >
            {HEADINGS.map((heading, idx) => {
              const stageNum = idx + 1;
              const isCurrent = stageNum === revealedCount;
              const isRevealed = idx < revealedCount;
              const isNext = idx === revealedCount;
              return (
                <li key={heading}>
                  <button
                    type="button"
                    onClick={() => onJumpToStage?.(stageNum)}
                    aria-current={isCurrent ? 'step' : undefined}
                    title={`Jump to stage ${stageNum}: ${heading}`}
                    className={`w-full text-left px-3 py-2 rounded-xl border text-xs font-mono cursor-pointer ${
                      isCurrent
                        ? 'bg-brand text-white border-brand shadow-xs'
                        : isRevealed
                          ? 'bg-slate-900 dark:bg-white/[0.11] text-white dark:text-slate-100 border-slate-900 dark:border-white/[0.16] hover:bg-slate-800 dark:hover:bg-white/[0.16]'
                          : isNext
                            ? 'bg-brand-soft text-brand border-brand-soft hover:border-brand'
                            : 'bg-white dark:bg-white/[0.03] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.16] hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <span className="tabular-nums mr-1">{stageNum}.</span>
                    <span>{heading}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          {/* Seating diagram built strictly from the puzzle's facts (revealed once MODEL/ANSWER is reached) */}
          {verification.analysis.seatingDiagram && revealedCount >= 3 ? (
            <SeatingDiagram
              diagram={verification.analysis.seatingDiagram}
              highlightPerson={
                answerRevealed
                  ? verification.analysis.expectedAnswer
                  : undefined
              }
            />
          ) : null}

          {/* Side-by-side column headers */}
          <div className="hidden md:grid md:grid-cols-2 gap-4 pt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08]">
              <span>Base model</span>
              <span className="text-xs font-normal font-mono text-slate-500 dark:text-slate-400">
                Qwen3-1.7B
              </span>
            </div>
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-brand-soft border border-brand-soft">
              <span className="text-brand">Fine-tuned model</span>
              <span className="text-xs font-normal font-mono text-brand">
                Qwen3-1.7B fine-tuned
              </span>
            </div>
          </div>

          {/* Structured or unstructured notice */}
          {(!parsedBase.structured || !parsedFineTuned.structured) &&
          revealedCount > 0 ? (
            <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
              Note: One or both models returned free-form text without all six exact headings. Full plain-text output is shown at the ANSWER step so nothing is lost.
            </p>
          ) : null}

          {/* Revealed rows aligned side-by-side */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800" aria-live="polite">
            {HEADINGS.slice(0, revealedCount).map((heading, idx) => {
              const baseText = parsedBase.structured
                ? parsedBase.sections[heading]
                : heading === 'ANSWER'
                  ? parsedBase.rawText
                  : 'Free-form base output (full text shown at ANSWER).';
              const fineTunedText = parsedFineTuned.structured
                ? parsedFineTuned.sections[heading]
                : heading === 'ANSWER'
                  ? parsedFineTuned.rawText
                  : 'Free-form fine-tuned output (full text shown at ANSWER).';

              const isFinalAnswer = heading === 'ANSWER';
              const isStepsRow = heading === 'STEPS';
              const showBaseBroken =
                answerRevealed &&
                (isStepsRow || (!parsedBase.structured && isFinalAnswer)) &&
                Boolean(verification.base.brokenStep);
              const showTunedBroken =
                answerRevealed &&
                (isStepsRow || (!parsedFineTuned.structured && isFinalAnswer)) &&
                Boolean(verification.fineTuned.brokenStep);

              return (
                <div
                  key={heading}
                  className={`py-4 space-y-3 ${isFinalAnswer ? 'bg-slate-50/70 dark:bg-slate-950/70 -mx-2 px-2 rounded-lg' : ''}`}
                >
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      0{idx + 1}. {heading}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {HEADING_DESCRIPTIONS[heading]}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-4">
                    <div
                      className={`space-y-2 rounded-xl p-3.5 ${
                        isFinalAnswer
                          ? 'bg-slate-50 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.1]'
                          : 'bg-slate-50/60 dark:bg-white/[0.025]'
                      }`}
                    >
                      <div className="md:hidden text-xs font-medium text-slate-500 dark:text-slate-400">
                        Base model (Qwen3-1.7B)
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`max-h-48 min-w-0 overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap break-words ${
                            isFinalAnswer
                              ? 'font-mono font-medium text-slate-900 dark:text-slate-100'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {showBaseBroken
                            ? renderStepsWithHighlight(
                                baseText,
                                verification.base.brokenStep,
                                true,
                              )
                            : baseText || '—'}
                        </p>
                        {isFinalAnswer && baseText ? (
                          <button
                            type="button"
                            onClick={() => handleCopyAnswer('base', baseText)}
                            aria-label="Copy Base model answer"
                            className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
                          >
                            {copiedTarget === 'base' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Copy answer</span>
                              </>
                            )}
                          </button>
                        ) : null}
                      </div>
                      {showBaseBroken && verification.base.brokenStep ? (
                        <p className="text-xs text-rose-800 dark:text-rose-200">
                          First step breaking a clue: {verification.base.brokenStep.reason}
                        </p>
                      ) : null}
                    </div>

                    <div
                      className={`space-y-2 rounded-lg p-3 ${
                        isFinalAnswer
                          ? 'bg-brand-soft border border-brand-soft'
                          : 'bg-brand-soft/45 dark:bg-brand-soft/35'
                      }`}
                    >
                      <div className="md:hidden text-xs font-medium text-brand">
                        Fine-tuned model (Qwen3-1.7B)
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`max-h-48 min-w-0 overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap break-words ${
                            isFinalAnswer
                              ? 'font-mono font-medium text-slate-900 dark:text-slate-100'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {showTunedBroken
                            ? renderStepsWithHighlight(
                                fineTunedText,
                                verification.fineTuned.brokenStep,
                                true,
                              )
                            : fineTunedText || '—'}
                        </p>
                        {isFinalAnswer && fineTunedText ? (
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyAnswer(
                                'tuned',
                                record.correctedAnswer || fineTunedText,
                              )
                            }
                            aria-label="Copy Fine-tuned model answer"
                            className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
                          >
                            {copiedTarget === 'tuned' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Copy answer</span>
                              </>
                            )}
                          </button>
                        ) : null}
                      </div>
                      {showTunedBroken && verification.fineTuned.brokenStep ? (
                        <p className="text-xs text-rose-800 dark:text-rose-200">
                          First step breaking a clue: {verification.fineTuned.brokenStep.reason}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Deterministic Answer Verifier (ordinary code — never asks a model to grade itself) */}
          {answerRevealed ? (
            <div
              className="rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50/75 dark:bg-white/[0.03] p-4 space-y-3"
              aria-label="Deterministic answer verifier"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Code-based answer verifier
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {verification.analysis.category === 'series'
                      ? `Series puzzle · ${verification.analysis.patternSummary || 'Deterministic rule check'}`
                      : verification.analysis.category === 'seating'
                        ? `Seating puzzle · ${verification.analysis.patternSummary || 'Constraint solver check'}`
                        : 'Checks Series and Seating puzzles directly against their clues (no AI self-grading).'}
                  </p>
                </div>
                {verification.analysis.checkable &&
                verification.analysis.expectedAnswer ? (
                  <span className="text-xs font-mono text-slate-700 dark:text-slate-200">
                    Verified answer:{' '}
                    <strong>{verification.analysis.expectedAnswer}</strong>
                  </span>
                ) : null}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <VerificationStatusLine
                  modelLabel="Base model (Qwen3-1.7B)"
                  result={verification.base}
                />
                <VerificationStatusLine
                  modelLabel="Fine-tuned model"
                  result={verification.fineTuned}
                />
              </div>
            </div>
          ) : null}

          {answerRevealed ? (
            <div
              className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-lg border px-4 py-3 text-sm ${
                modelsAgree
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-950 dark:text-emerald-100'
                  : 'bg-amber-50/80 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-950 dark:text-amber-100'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {modelsAgree ? (
                  <CheckCircle2
                    className="w-4 h-4 text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className="w-4 h-4 text-amber-700 dark:text-amber-400 mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <p>
                  <span className="font-semibold">
                    {modelsAgree
                      ? 'Models agree on the final answer.'
                      : 'Models diverge on the final answer — inspect STEPS and CHECK.'}
                  </span>{' '}
                  {userGuess.trim() ? (
                    <span>
                      Your guess was{' '}
                      <span className="font-mono font-medium">
                        {userGuess.trim()}
                      </span>
                      ; Base gave{' '}
                      <span className="font-mono font-medium">
                        {parsedBase.extractedAnswer}
                      </span>{' '}
                      and Fine-tuned gave{' '}
                      <span className="font-mono font-medium">
                        {parsedFineTuned.extractedAnswer}
                      </span>
                      .
                    </span>
                  ) : (
                    <span>
                      Base gave{' '}
                      <span className="font-mono font-medium">
                        {parsedBase.extractedAnswer}
                      </span>{' '}
                      and Fine-tuned gave{' '}
                      <span className="font-mono font-medium">
                        {parsedFineTuned.extractedAnswer}
                      </span>
                      . Always verify the arithmetic yourself.
                    </span>
                  )}
                </p>
              </div>
            </div>
          ) : null}

          {/* Teach-the-model feedback loop once ANSWER is revealed */}
          {answerRevealed && (onMarkCorrect || onFixAnswer) ? (
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    Teach the model (local LoRA training data)
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Saved corrections export to chat-format JSONL for training a small LoRA adapter — this does not grow the model&apos;s parameter count.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onMarkCorrect ? (
                    <button
                      type="button"
                      onClick={() => {
                        onMarkCorrect();
                        setShowFixInput(false);
                      }}
                      className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        record.feedback === 'correct'
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {record.feedback === 'correct'
                          ? 'Marked correct'
                          : 'Mark correct'}
                      </span>
                    </button>
                  ) : null}

                  {onFixAnswer ? (
                    <button
                      type="button"
                      onClick={() => {
                        setFixValue(
                          record.correctedAnswer ??
                            parsedFineTuned.extractedAnswer,
                        );
                        setShowFixInput((v) => !v);
                      }}
                      className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        record.feedback === 'fixed'
                          ? 'bg-brand text-white border-brand'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {record.feedback === 'fixed'
                          ? `Fixed: ${record.correctedAnswer}`
                          : 'Fix the answer'}
                      </span>
                    </button>
                  ) : null}
                </div>
              </div>

              {showFixInput && onFixAnswer ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSaveFix();
                  }}
                  className="flex flex-col sm:flex-row gap-2 pt-1"
                >
                  <label htmlFor={fixInputId} className="sr-only">
                    Type the right final answer
                  </label>
                  <input
                    id={fixInputId}
                    type="text"
                    value={fixValue}
                    maxLength={300}
                    onChange={(e) => setFixValue(e.target.value)}
                    placeholder="Type the right final answer (e.g., 36 years)"
                    className="flex-1 min-h-[44px] px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="submit"
                      disabled={!fixValue.trim()}
                      className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-brand disabled:opacity-40 rounded-lg whitespace-nowrap"
                    >
                      Save correction
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowFixInput(false)}
                      className="min-h-[44px] px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
