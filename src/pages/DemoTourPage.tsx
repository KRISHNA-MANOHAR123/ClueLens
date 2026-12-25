import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  rebuildPuzzleFromClues,
  splitPuzzleIntoClues,
  type ClueSentence,
} from '../../shared/clues.ts';
import { EXAMPLE_PUZZLES } from '../../shared/examples.ts';
import { HEADINGS } from '../../shared/reasoning.ts';
import { ClueTester } from '../components/ClueTester.tsx';
import { ReasoningStage } from '../components/ReasoningStage.tsx';
import { solveSamplePuzzle } from '../lib/api.ts';
import type { ClueTestComparison, SolveRecord } from '../types.ts';

interface TourStep {
  id: 'guess' | 'reveal' | 'clue-test' | 'done';
  badge: string;
  title: string;
  body: string;
  hint: string;
  durationSec: number;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'guess',
    badge: 'Step 1 of 4 · ~15s',
    title: 'Commit to your own guess first',
    body: 'Before revealing either model, lock in your own answer (try "36 years"). Committing first prevents hindsight bias when you inspect the reasoning steps.',
    hint: 'Type a guess below and click "Lock guess & reveal FACTS", or press Next to advance.',
    durationSec: 15,
  },
  {
    id: 'reveal',
    badge: 'Step 2 of 4 · ~15s',
    title: 'Reveal FACTS through ANSWER side by side',
    body: 'Compare Base Qwen3-1.7B against Fine-tuned Qwen3-1.7B one section at a time. Notice how the base model mis-sets the 12-year equation while the fine-tuned model checks both ages.',
    hint: 'Click "Reveal next section" or "Reveal all" to inspect the full comparison.',
    durationSec: 15,
  },
  {
    id: 'clue-test',
    badge: 'Step 3 of 4 · ~20s',
    title: 'Switch off a clue and test causal sensitivity',
    body: 'We turned off the first clue ("Alice is 3 times as old as Ben.") and re-ran both models. Watch whether each model invents a guess or recognises that the puzzle is now under-determined.',
    hint: 'Toggle any unlocked clue or inspect the Old vs New answer comparison below.',
    durationSec: 20,
  },
  {
    id: 'done',
    badge: 'Step 4 of 4 · ~10s',
    title: 'Ready to test your own exam puzzles',
    body: 'You just ran the full ClueLens loop: Guess, Reveal, and Clue Test. Open the live chat to paste your own problems, track local study progress, or export corrections for LoRA fine-tuning.',
    hint: 'Click "Try your own puzzle" to open /chat.',
    durationSec: 10,
  },
];

export function DemoTourPage() {
  const navigate = useNavigate();
  const example = EXAMPLE_PUZZLES[0];

  const baseRecord = useMemo<SolveRecord>(() => {
    const sample = solveSamplePuzzle(example.puzzle);
    return {
      id: 'demo-example-1',
      puzzle: example.puzzle,
      base: sample.base,
      fineTuned: sample.fineTuned,
      mode: 'sample',
      createdAt: new Date().toISOString(),
    };
  }, [example.puzzle]);

  const [stepIndex, setStepIndex] = useState(0);
  const [userGuess, setUserGuess] = useState('36 years');
  const [guessLocked, setGuessLocked] = useState(false);
  const [revealedCount, setRevealedCount] = useState(0);
  const [clues, setClues] = useState<ClueSentence[]>(() =>
    splitPuzzleIntoClues(example.puzzle),
  );
  const [clueComparison, setClueComparison] =
    useState<ClueTestComparison | null>(null);
  const [clueError, setClueError] = useState<string | null>(null);
  const [flaggedDemo, setFlaggedDemo] = useState(false);

  const currentStep = TOUR_STEPS[stepIndex];

  const runSampleClueAblation = useCallback(
    (nextClues: ClueSentence[]) => {
      const modified = rebuildPuzzleFromClues(nextClues).trim();
      if (!modified) {
        setClueError('Keep at least one sentence active to rerun.');
        return;
      }
      let rerun: ReturnType<typeof solveSamplePuzzle>;
      try {
        rerun = solveSamplePuzzle(modified);
      } catch (err) {
        setClueError(
          err instanceof Error
            ? err.message
            : 'Sample Mode only supports single-clue removal previews on Example 1.',
        );
        return;
      }
      const removedClues = nextClues
        .filter((c) => !c.locked && !c.enabled)
        .map((c) => c.originalText);
      const editedClues = nextClues
        .filter(
          (c) =>
            !c.locked &&
            c.enabled &&
            c.text.trim() !== c.originalText.trim(),
        )
        .map((c) => ({ from: c.originalText, to: c.text.trim() }));

      setClueError(null);
      setClueComparison({
        id: `demo-clue-${Date.now()}`,
        originalPuzzle: baseRecord.puzzle,
        modifiedPuzzle: modified,
        removedClues,
        editedClues,
        oldBase: baseRecord.base,
        oldFineTuned: baseRecord.fineTuned,
        newBase: rerun.base,
        newFineTuned: rerun.fineTuned,
        mode: 'sample',
        createdAt: new Date().toISOString(),
      });
    },
    [baseRecord],
  );

  // Sync interactive state smoothly when advancing between guided steps
  const goToStep = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(TOUR_STEPS.length - 1, nextIndex));
      setStepIndex(clamped);

      if (clamped === 0) {
        setGuessLocked(false);
        setRevealedCount(0);
      } else if (clamped === 1) {
        setGuessLocked(true);
        setRevealedCount(HEADINGS.length);
      } else if (clamped >= 2) {
        setGuessLocked(true);
        setRevealedCount(HEADINGS.length);
        const hasDisabled = clues.some((c) => !c.locked && !c.enabled);
        const updated = hasDisabled
          ? clues
          : clues.map((c, idx) =>
              idx === 0 && !c.locked ? { ...c, enabled: false } : c,
            );
        if (!hasDisabled) {
          setClues(updated);
        }
        runSampleClueAblation(updated);
      }
    },
    [clues, runSampleClueAblation],
  );

  // Keyboard navigation for the guided tour (ArrowLeft, ArrowRight, Escape)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (event.key === 'Escape') {
        event.preventDefault();
        navigate('/chat');
        return;
      }

      if (isEditing) return;

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (stepIndex < TOUR_STEPS.length - 1) {
          goToStep(stepIndex + 1);
        }
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (stepIndex > 0) {
          goToStep(stepIndex - 1);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goToStep, navigate, stepIndex]);

  const progressPct = Math.round(((stepIndex + 1) / TOUR_STEPS.length) * 100);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 hover:opacity-80 min-h-[44px] inline-flex items-center"
            >
              ClueLens
            </Link>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
              <Compass className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
              <span>60-second guided tour</span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/chat"
              className="min-h-[44px] px-3.5 inline-flex items-center text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              Skip tour
            </Link>
          </div>
        </div>
      </header>

      {/* Prominent SAMPLE DATA banner */}
      <div
        role="status"
        className="bg-amber-100 border-b border-amber-300 text-amber-950"
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle
              className="w-4 h-4 text-amber-800 shrink-0"
              aria-hidden="true"
            />
            <span>
              SAMPLE DATA — This guided tour runs Example 1 using static
              illustrative outputs, not live model inference.
            </span>
          </div>
          <span className="font-mono text-xs text-amber-900">
            Keys: ← / → to step · Esc to skip
          </span>
        </div>
      </div>

      {/* Main Tour Container */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Highlighted Tooltip / Coach Card */}
        <section
          aria-live="polite"
          aria-label="Guided tour step"
          className="bg-white dark:bg-slate-900 border-2 border-brand rounded-2xl p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-brand shrink-0" aria-hidden="true" />
              <span className="text-xs font-mono uppercase tracking-wider font-semibold text-brand">
                {currentStep.badge}
              </span>
            </div>

            <div className="flex items-center gap-1.5" aria-label="Tour steps">
              {TOUR_STEPS.map((step, idx) => (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => goToStep(idx)}
                  aria-current={idx === stepIndex ? 'step' : undefined}
                  aria-label={`Jump to step ${idx + 1}: ${step.title}`}
                  className={`h-2.5 rounded-full transition-all ${
                    idx === stepIndex
                      ? 'w-7 bg-brand'
                      : idx < stepIndex
                        ? 'w-2.5 bg-slate-400 dark:bg-slate-500'
                        : 'w-2.5 bg-slate-200 dark:bg-slate-700'
                  }`}
                />
              ))}
            </div>
          </div>

          <div
            className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Tour progress"
          >
            <div
              className={`h-full bg-brand transition-all duration-300 ${
                stepIndex === 0
                  ? 'w-1/4'
                  : stepIndex === 1
                    ? 'w-1/2'
                    : stepIndex === 2
                      ? 'w-3/4'
                      : 'w-full'
              }`}
            />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {currentStep.title}
            </h1>
            <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
              {currentStep.body}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {currentStep.hint}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => goToStep(stepIndex - 1)}
              disabled={stepIndex === 0}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Previous</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {stepIndex < TOUR_STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => goToStep(stepIndex + 1)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-brand rounded-lg transition-colors"
                >
                  <span>Next step</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <Link
                  to="/chat"
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-brand rounded-lg transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Try your own puzzle</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* Example 1 Puzzle Bubble */}
        <section aria-label="Example puzzle" className="space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono uppercase tracking-wider">
              Example 1 · {example.topic}
            </span>
            <span>{example.title}</span>
          </div>
          <div className="bg-slate-900 text-white rounded-2xl px-5 py-4 text-sm sm:text-base leading-relaxed">
            {example.puzzle}
          </div>
        </section>

        {/* Step 1 & 2 Highlighted Stage */}
        <div
          className={`rounded-2xl transition-all ${
            stepIndex === 0 || stepIndex === 1
              ? 'ring-2 ring-brand ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-950'
              : ''
          }`}
        >
          <ReasoningStage
            record={baseRecord}
            revealedCount={revealedCount}
            guessLocked={guessLocked}
            userGuess={userGuess}
            onGuessChange={setUserGuess}
            onLockGuess={(skip) => {
              setUserGuess(skip ? '' : userGuess.trim());
              setGuessLocked(true);
              setRevealedCount((c) => Math.max(c, 1));
              if (stepIndex === 0) setStepIndex(1);
            }}
            onRevealNext={() =>
              setRevealedCount((c) => Math.min(HEADINGS.length, c + 1))
            }
            onRevealAll={() => setRevealedCount(HEADINGS.length)}
            onResetReveal={() => {
              setRevealedCount(0);
              setGuessLocked(false);
              setStepIndex(0);
            }}
            onJumpToStage={(stage) =>
              setRevealedCount(Math.max(0, Math.min(HEADINGS.length, stage)))
            }
            onFlagWrong={() => setFlaggedDemo(true)}
            alreadyFlagged={flaggedDemo}
          />
        </div>

        {/* Step 3 Highlighted Clue Tester */}
        <section
          aria-label="Interactive clue testing"
          className={`space-y-3 rounded-2xl transition-all ${
            stepIndex === 2
              ? 'ring-2 ring-brand ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-950 p-1'
              : ''
          }`}
        >
          {stepIndex < 2 ? (
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              <SlidersHorizontal
                className="w-4 h-4 text-brand"
                aria-hidden="true"
              />
              <span>Preview Step 3: Test the clues</span>
            </button>
          ) : (
            <ClueTester
              turnId="demo-turn"
              clues={clues}
              mode="sample"
              isRunning={false}
              error={clueError}
              comparison={clueComparison}
              onToggleClue={(clueId) =>
                setClues((prev) =>
                  prev.map((c) =>
                    c.id === clueId && !c.locked
                      ? { ...c, enabled: !c.enabled }
                      : c,
                  ),
                )
              }
              onEditClue={(clueId, nextText) =>
                setClues((prev) =>
                  prev.map((c) =>
                    c.id === clueId && !c.locked ? { ...c, text: nextText } : c,
                  ),
                )
              }
              onResetClues={() => {
                setClues(splitPuzzleIntoClues(example.puzzle));
                setClueComparison(null);
                setClueError(null);
              }}
              onRerunClues={() => runSampleClueAblation(clues)}
              onStopRerun={() => undefined}
              onFlagComparison={() => setFlaggedDemo(true)}
            />
          )}
        </section>

        {/* Bottom CTA when on final step */}
        {stepIndex === TOUR_STEPS.length - 1 ? (
          <div className="bg-slate-900 text-white rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">
                Want to test your own problem?
              </h2>
              <p className="text-sm text-slate-300">
                Open the chat composer to run live Qwen3-1.7B or try all 5
                example puzzles in Sample Mode.
              </p>
            </div>
            <Link
              to="/chat"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-brand rounded-lg whitespace-nowrap shrink-0"
            >
              <span>Try your own puzzle</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        ) : null}
      </main>
    </div>
  );
}
