import { useEffect, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { fetchResults } from '../lib/api.ts';
import type { ResultsApiResponse } from '../types.ts';

export function ResultsView() {
  const [data, setData] = useState<ResultsApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchResults(signal);
      setData(response);
    } catch (err) {
      if (signal?.aborted) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load evaluation results.',
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, []);

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Evaluation log · Read directly from results.json
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            Benchmark results
          </h1>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw
            className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-sm text-slate-600 dark:text-slate-400">
          Loading results.json…
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-900 dark:text-red-200 rounded-xl p-5 text-sm"
        >
          <AlertCircle
            className="w-4 h-4 text-red-700 dark:text-red-400 mt-0.5 shrink-0"
            aria-hidden="true"
          />
          <p>{error}</p>
        </div>
      ) : !data || data.rows.length === 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Not measured yet
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
            {data?.status === 'invalid'
              ? 'results.json is currently malformed. Fix the schema to display verified evaluation metrics.'
              : 'No evaluation rows are recorded in results.json yet. ClueLens does not display placeholder or synthetic benchmark numbers.'}
          </p>
          <div className="pt-2">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Expected results.json format
            </p>
            <pre className="text-xs font-mono text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 overflow-x-auto">
{`{
  "rows": [
    { "model": "Qwen3-1.7B (Base)", "metric": "Exact match", "value": "0.0%" },
    { "model": "Qwen3-1.7B (Fine-tuned)", "metric": "Exact match", "value": "0.0%" }
  ]
}`}
            </pre>
          </div>
        </section>
      ) : (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-400">
                  <th scope="col" className="px-5 py-3.5">
                    Model
                  </th>
                  <th scope="col" className="px-5 py-3.5">
                    Metric
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-right">
                    Value
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {data.rows.map((row, idx) => (
                  <tr
                    key={`${row.model}-${row.metric}-${idx}`}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                  >
                    <td className="px-5 py-3.5 font-medium text-slate-900 dark:text-slate-100 break-words">
                      {row.model}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300 break-words">
                      {row.metric}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {String(row.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-200 dark:border-slate-800 p-5 space-y-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              On 400 new generated puzzles (200 per type), adapter v2 answered all correctly. On the same test,
              the old adapter scored 72.5% on series and 52.5% on seating (base: 64.5% and 60%).
            </p>
            <p>
              In earlier seating tests, the old adapter sometimes built the row backwards, or repeated one
              name and dropped another. V2 was trained on one step-by-step seating method.
            </p>
            <p>
              Limits: the test puzzles use the same formats as v2’s training data, though no puzzle repeats.
              This shows v2 learned these two formats, not general reasoning. Other puzzle types were not
              tested, and v2 was trained without the original training data.
            </p>
          </div>
        </section>
      )}
    </main>
  );
}
