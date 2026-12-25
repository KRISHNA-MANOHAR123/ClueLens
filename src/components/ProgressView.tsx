import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Download,
  Flame,
  GraduationCap,
} from 'lucide-react';
import {
  buildTrainingJsonl,
  computeStudyStats,
  triggerFileDownload,
} from '../lib/storage.ts';
import type { FlaggedItem, SolveRecord } from '../types.ts';

interface ProgressViewProps {
  history: SolveRecord[];
  flagged: FlaggedItem[];
}

export function ProgressView({ history, flagged }: ProgressViewProps) {
  const stats = useMemo(() => computeStudyStats(history), [history]);

  const handleExportTrainingData = () => {
    const jsonl = buildTrainingJsonl(history);
    if (!jsonl) return;
    triggerFileDownload(
      jsonl,
      `cluelens-training-${new Date().toISOString().slice(0, 10)}.jsonl`,
      'application/x-ndjson;charset=utf-8',
    );
  };

  const practicePoolCount = useMemo(() => {
    const keys = new Set<string>();
    for (const item of flagged) {
      keys.add(item.puzzle.trim());
    }
    for (const rec of history) {
      if (rec.feedback === 'fixed') {
        keys.add(rec.puzzle.trim());
      }
    }
    return keys.size;
  }, [flagged, history]);

  const maxTopicCount = Math.max(
    1,
    ...stats.topicBreakdown.map((item) => item.count),
  );

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1.5">
          <p className="text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Local Browser Study Log
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Your Study Progress
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Every metric below is computed strictly from your own local browser
            history. Nothing is sent to a server or fabricated.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/practice"
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <GraduationCap className="w-4 h-4 text-brand" aria-hidden="true" />
            <span>Practice quiz ({practicePoolCount})</span>
          </Link>

          <button
            type="button"
            disabled={stats.correctedCount === 0}
            onClick={handleExportTrainingData}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-brand disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 dark:disabled:text-slate-400 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Export training data ({stats.correctedCount})</span>
          </button>
        </div>
      </div>

      {stats.totalSolves === 0 ? (
        /* Honest empty state — zero fake numbers */
        <section
          aria-label="Empty progress state"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-12 text-center space-y-4"
        >
          <BarChart3
            className="w-8 h-8 text-slate-400 mx-auto"
            aria-hidden="true"
          />
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              No local study history yet
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Solve a puzzle in Chat and lock in your guess before revealing
              FACTS to ANSWER. Your guess-match rates, streak, and topic
              breakdown will appear here automatically.
            </p>
          </div>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <Link
              to="/chat"
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-brand rounded-lg transition-colors"
            >
              <span>Open Chat</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              to="/demo"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              <span>Take 60-second demo</span>
            </Link>
          </div>
        </section>
      ) : (
        <>
          {/* KPI Cards */}
          <section
            aria-label="Summary metrics"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Guesses made
              </p>
              <p className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {stats.guessesMade}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                across {stats.totalSolves} saved{' '}
                {stats.totalSolves === 1 ? 'puzzle' : 'puzzles'}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Base guess-match rate
              </p>
              <p className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {stats.baseMatchRate !== null ? `${stats.baseMatchRate}%` : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {stats.guessesMade > 0
                  ? `${stats.baseMatchCount} / ${stats.guessesMade} matched Base`
                  : 'Lock a guess to track'}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Fine-tuned match rate
              </p>
              <p className="text-3xl font-bold font-mono tabular-nums text-brand">
                {stats.fineTunedMatchRate !== null
                  ? `${stats.fineTunedMatchRate}%`
                  : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {stats.guessesMade > 0
                  ? `${stats.fineTunedMatchCount} / ${stats.guessesMade} matched Fine-tuned`
                  : 'Lock a guess to track'}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                <span>Study streak</span>
              </p>
              <p className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {stats.streakDays}{' '}
                <span className="text-base font-normal text-slate-500 dark:text-slate-400">
                  {stats.streakDays === 1 ? 'day' : 'days'}
                </span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                consecutive local study days
              </p>
            </div>
          </section>

          {/* Simple SVG Comparison Chart: Base vs Fine-tuned Guess-Match Rate */}
          <section
            aria-label="Guess agreement chart"
            className="grid grid-cols-1 lg:grid-cols-2 gap-6"
          >
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Guess-correct rate: Base vs Fine-tuned
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Share of your locked guesses that agreed with each model&apos;s
                  final ANSWER (or your fixed answer).
                </p>
              </div>

              {stats.guessesMade === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                  No guesses locked yet — submit a guess before revealing steps
                  to populate this chart.
                </p>
              ) : (
                <svg
                  viewBox="0 0 420 170"
                  role="img"
                  aria-label={`Bar chart comparing Base guess-match rate (${stats.baseMatchRate ?? 0}%) and Fine-tuned guess-match rate (${stats.fineTunedMatchRate ?? 0}%)`}
                  className="w-full h-auto"
                >
                  {/* Grid lines */}
                  {[0, 25, 50, 75, 100].map((pct) => {
                    const x = 110 + (pct / 100) * 260;
                    return (
                      <g key={pct}>
                        <line
                          x1={x}
                          y1={20}
                          x2={x}
                          y2={132}
                          stroke="currentColor"
                          strokeOpacity={0.12}
                          strokeDasharray="3 3"
                        />
                        <text
                          x={x}
                          y={150}
                          textAnchor="middle"
                          fontSize="11"
                          fill="currentColor"
                          opacity={0.65}
                        >
                          {pct}%
                        </text>
                      </g>
                    );
                  })}

                  {/* Base row */}
                  <text
                    x={10}
                    y={56}
                    fontSize="12"
                    fontWeight="600"
                    fill="currentColor"
                  >
                    Base model
                  </text>
                  <rect
                    x={110}
                    y={38}
                    width={260}
                    height={26}
                    rx={6}
                    fill="currentColor"
                    fillOpacity={0.08}
                  />
                  <rect
                    x={110}
                    y={38}
                    width={Math.max(
                      4,
                      ((stats.baseMatchRate ?? 0) / 100) * 260,
                    )}
                    height={26}
                    rx={6}
                    fill="#64748b"
                  />
                  <text
                    x={378}
                    y={56}
                    fontSize="12"
                    fontWeight="700"
                    fill="currentColor"
                  >
                    {stats.baseMatchRate ?? 0}%
                  </text>

                  {/* Fine-tuned row */}
                  <text
                    x={10}
                    y={108}
                    fontSize="12"
                    fontWeight="600"
                    fill="currentColor"
                  >
                    Fine-tuned
                  </text>
                  <rect
                    x={110}
                    y={90}
                    width={260}
                    height={26}
                    rx={6}
                    fill="currentColor"
                    fillOpacity={0.08}
                  />
                  <rect
                    x={110}
                    y={90}
                    width={Math.max(
                      4,
                      ((stats.fineTunedMatchRate ?? 0) / 100) * 260,
                    )}
                    height={26}
                    rx={6}
                    fill="var(--brand-accent, #1d4ed8)"
                  />
                  <text
                    x={378}
                    y={108}
                    fontSize="12"
                    fontWeight="700"
                    fill="currentColor"
                  >
                    {stats.fineTunedMatchRate ?? 0}%
                  </text>
                </svg>
              )}
            </div>

            {/* Topic Breakdown SVG Chart */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Topic breakdown
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Puzzles solved locally grouped by detected reasoning topic.
                </p>
              </div>

              <svg
                viewBox={`0 0 420 ${Math.max(120, stats.topicBreakdown.length * 36 + 24)}`}
                role="img"
                aria-label="Horizontal bar chart of locally solved puzzles by topic"
                className="w-full h-auto"
              >
                {stats.topicBreakdown.map((item, idx) => {
                  const y = 14 + idx * 36;
                  const barWidth = Math.max(
                    8,
                    (item.count / maxTopicCount) * 230,
                  );
                  return (
                    <g key={item.topic}>
                      <text
                        x={6}
                        y={y + 16}
                        fontSize="12"
                        fontWeight="500"
                        fill="currentColor"
                      >
                        {item.topic}
                      </text>
                      <rect
                        x={130}
                        y={y + 3}
                        width={230}
                        height={20}
                        rx={5}
                        fill="currentColor"
                        fillOpacity={0.08}
                      />
                      <rect
                        x={130}
                        y={y + 3}
                        width={barWidth}
                        height={20}
                        rx={5}
                        fill="var(--brand-accent, #1d4ed8)"
                        fillOpacity={0.85}
                      />
                      <text
                        x={370}
                        y={y + 17}
                        fontSize="12"
                        fontWeight="600"
                        fill="currentColor"
                      >
                        {item.count}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </section>

          {/* Teach-the-model LoRA Export Explainer */}
          <section
            aria-label="LoRA fine-tuning export"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-3"
          >
            <div className="flex items-start gap-3">
              <BookOpen
                className="w-5 h-5 text-brand mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Teach the model with your verified &amp; fixed answers
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Use <strong className="text-slate-900 dark:text-slate-100">Mark correct</strong> or{' '}
                  <strong className="text-slate-900 dark:text-slate-100">Fix the answer</strong> on any revealed solution in Chat, then export a sanitised chat-format JSONL file and run{' '}
                  <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                    python scripts/finetune_lora.py --data cluelens-training.jsonl --output adapters/my-adapter
                  </code>
                  . Launch <code className="font-mono text-xs">app.py</code> with{' '}
                  <code className="font-mono text-xs">USER_ADAPTER=adapters/my-adapter</code> to test your adapter.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Important: LoRA trains a small low-rank adapter on top of the
                  frozen Qwen3-1.7B weights. It does <strong>not</strong> grow
                  the model&apos;s parameter count.
                </p>
              </div>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
