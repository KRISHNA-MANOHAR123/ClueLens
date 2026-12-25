import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Eye,
  GraduationCap,
  RotateCcw,
} from 'lucide-react';
import { parseReasoningOutput } from '../../shared/reasoning.ts';
import {
  answersRoughlyMatch,
  loadPracticeSrs,
  nextSrsEntry,
  savePracticeSrs,
} from '../lib/storage.ts';
import type { FlaggedItem, PracticeSrsEntry, SolveRecord } from '../types.ts';

interface PracticeViewProps {
  history: SolveRecord[];
  flagged: FlaggedItem[];
}

interface PracticeCard {
  key: string;
  puzzle: string;
  source: 'flagged' | 'fixed';
  expectedAnswer: string;
  fineTunedSteps: string;
  note?: string;
}

export function PracticeView({ history, flagged }: PracticeViewProps) {
  const [srsMap, setSrsMap] = useState<Record<string, PracticeSrsEntry>>(() =>
    loadPracticeSrs(),
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [attempt, setAttempt] = useState('');
  const [revealed, setRevealed] = useState(false);

  // Build deduplicated quiz deck from flagged items and user-fixed (incorrect) items
  const { cards, dueCount } = useMemo(() => {
    const byKey = new Map<string, PracticeCard>();

    for (const rec of history) {
      if (rec.feedback === 'fixed') {
        const key = rec.puzzle.trim();
        const answer =
          rec.correctedAnswer ||
          parseReasoningOutput(rec.fineTuned).extractedAnswer;
        byKey.set(key, {
          key,
          puzzle: rec.puzzle,
          source: 'fixed',
          expectedAnswer: answer,
          fineTunedSteps: rec.correctedFineTuned || rec.fineTuned,
        });
      }
    }

    for (const item of flagged) {
      const key = item.puzzle.trim();
      if (!byKey.has(key)) {
        const parsed = parseReasoningOutput(item.fineTuned);
        byKey.set(key, {
          key,
          puzzle: item.puzzle,
          source: 'flagged',
          expectedAnswer: parsed.extractedAnswer,
          fineTunedSteps: item.fineTuned,
          note: item.note || undefined,
        });
      }
    }

    const nowMs = Date.now();
    const sorted = Array.from(byKey.values()).sort((a, b) => {
      const aDue = srsMap[a.key]
        ? new Date(srsMap[a.key].nextReviewAt).getTime()
        : 0;
      const bDue = srsMap[b.key]
        ? new Date(srsMap[b.key].nextReviewAt).getTime()
        : 0;
      const aIsDue = aDue <= nowMs;
      const bIsDue = bDue <= nowMs;
      if (aIsDue !== bIsDue) return aIsDue ? -1 : 1;
      return aDue - bDue;
    });

    const due = sorted.filter((card) => {
      const entry = srsMap[card.key];
      if (!entry) return true;
      return new Date(entry.nextReviewAt).getTime() <= nowMs;
    }).length;

    return { cards: sorted, dueCount: due };
  }, [flagged, history, srsMap]);

  const safeIndex =
    cards.length > 0 ? Math.min(activeIndex, cards.length - 1) : 0;
  const activeCard = cards[safeIndex] ?? null;
  const activeSrs = activeCard ? srsMap[activeCard.key] : undefined;

  const handleGrade = (gotIt: boolean) => {
    if (!activeCard) return;
    const wasDue =
      !activeSrs || new Date(activeSrs.nextReviewAt).getTime() <= Date.now();
    const updatedEntry = nextSrsEntry(activeCard.key, activeSrs, gotIt);
    const nextMap = savePracticeSrs({
      ...srsMap,
      [activeCard.key]: updatedEntry,
    });
    setSrsMap(nextMap);
    setAttempt('');
    setRevealed(false);
    // When a due card is graded, sorting moves it after remaining due cards so
    // staying at the current index naturally advances to the next due card.
    if (wasDue && dueCount > 1) {
      setActiveIndex(0);
    } else {
      setActiveIndex((idx) => (cards.length > 1 ? (idx + 1) % cards.length : 0));
    }
  };

  const attemptMatches =
    activeCard && attempt.trim()
      ? answersRoughlyMatch(attempt, activeCard.expectedAnswer)
      : false;

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1.5">
          <p className="text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Spaced Repetition · 1 / 3 / 7 Days
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Practice Mode
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl">
            Solve your flagged and fixed puzzles again before revealing. Review
            intervals expand locally from 1 day to 3 days to 7 days.
          </p>
        </div>

        <Link
          to="/progress"
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <span>View study stats</span>
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>

      {cards.length === 0 ? (
        <section
          aria-label="Empty practice queue"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-12 text-center space-y-4"
        >
          <GraduationCap
            className="w-8 h-8 text-slate-400 mx-auto"
            aria-hidden="true"
          />
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              No practice cards yet
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Click <strong>Looks wrong</strong> or{' '}
              <strong>Fix the answer</strong> on any solved puzzle in Chat to
              add it to your local spaced-repetition deck.
            </p>
          </div>
          <Link
            to="/chat"
            className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-brand rounded-lg transition-colors"
          >
            <span>Go to Chat</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </section>
      ) : activeCard ? (
        <div className="space-y-6">
          {/* Deck summary bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs sm:text-sm">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <CalendarClock
                className="w-4 h-4 text-brand shrink-0"
                aria-hidden="true"
              />
              <span>
                Card <strong className="font-mono">{safeIndex + 1}</strong> of{' '}
                <strong className="font-mono">{cards.length}</strong> ·{' '}
                <strong className="font-mono">{dueCount}</strong> due now
              </span>
            </div>

            {activeSrs ? (
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                Interval: {activeSrs.intervalDays}d · Next:{' '}
                {new Date(activeSrs.nextReviewAt).toLocaleDateString()}
              </span>
            ) : (
              <span className="font-mono text-xs text-brand">New card</span>
            )}
          </div>

          {/* Active Quiz Card */}
          <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-mono uppercase tracking-wider px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                {activeCard.source === 'fixed'
                  ? 'Fixed answer'
                  : 'Flagged puzzle'}
              </span>
              {activeCard.note ? (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Your note: {activeCard.note}
                </span>
              ) : null}
            </div>

            <div className="bg-slate-900 text-white rounded-xl p-4 sm:p-5 text-sm sm:text-base leading-relaxed whitespace-pre-wrap break-words">
              {activeCard.puzzle}
            </div>

            {!revealed ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setRevealed(true);
                }}
                className="space-y-3"
              >
                <label
                  htmlFor="practice-attempt-input"
                  className="block text-sm font-medium text-slate-800 dark:text-slate-200"
                >
                  Solve it again before revealing
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="practice-attempt-input"
                    type="text"
                    value={attempt}
                    maxLength={200}
                    onChange={(e) => setAttempt(e.target.value)}
                    placeholder="Type your answer from memory…"
                    className="flex-1 min-h-[44px] px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-brand rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Eye className="w-4 h-4" aria-hidden="true" />
                    <span>Check &amp; reveal</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="text-slate-600 dark:text-slate-400">
                      Your attempt:{' '}
                      <strong className="font-mono text-slate-900 dark:text-slate-100">
                        {attempt.trim() || 'Skipped'}
                      </strong>
                    </span>
                    {attempt.trim() ? (
                      <span
                        className={`text-xs font-mono font-semibold px-2 py-0.5 rounded ${
                          attemptMatches
                            ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                            : 'bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200'
                        }`}
                      >
                        {attemptMatches ? 'Matches reference' : 'Differs from reference'}
                      </span>
                    ) : null}
                  </div>

                  <p className="text-sm text-slate-800 dark:text-slate-200">
                    Reference answer:{' '}
                    <strong className="font-mono">
                      {activeCard.expectedAnswer}
                    </strong>
                  </p>

                  <details className="text-xs text-slate-600 dark:text-slate-400">
                    <summary className="cursor-pointer font-medium text-slate-800 dark:text-slate-200 py-1">
                      View full structured steps
                    </summary>
                    <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-slate-800 dark:text-slate-200">
                      {activeCard.fineTunedSteps}
                    </pre>
                  </details>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleGrade(true)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>
                      Got it (schedule{' '}
                      {!activeSrs || activeSrs.repetitions === 0
                        ? '1 day'
                        : activeSrs.intervalDays === 1
                          ? '3 days'
                          : '7 days'}
                      )
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleGrade(false)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    <span>Review again (1 day)</span>
                  </button>
                </div>
              </div>
            )}
          </article>
        </div>
      ) : null}
    </main>
  );
}
