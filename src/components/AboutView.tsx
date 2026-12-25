import { useState } from 'react';
import {
  clearFlaggedStorage,
  clearHistoryStorage,
  PRACTICE_SRS_STORAGE_KEY,
} from '../lib/storage.ts';

interface AboutViewProps {
  onClearAllLocalData?: () => void;
}

export function AboutView({ onClearAllLocalData }: AboutViewProps) {
  const [clearedNotice, setClearedNotice] = useState(false);

  const handleEraseAllLocalData = () => {
    clearHistoryStorage();
    clearFlaggedStorage();
    try {
      window.localStorage.removeItem(PRACTICE_SRS_STORAGE_KEY);
      window.localStorage.removeItem('cluelens_theme_v1');
    } catch {
      // Ignore storage access errors
    }
    onClearAllLocalData?.();
    setClearedNotice(true);
  };

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <header className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-6">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          About ClueLens
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
          Inspecting how small models reason and react when a clue disappears
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
          ClueLens is an exam reasoning coach built to compare a base small
          language model and a fine-tuned checkpoint side by side, step by step,
          without hiding mistakes behind a single final answer.
        </p>
      </header>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            The problem
          </h2>
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            Small language models often produce plausible-looking solutions to
            exam word problems even when they skip a constraint, misread a
            quantity, or recall a familiar pattern instead of actually using the
            clues given in the prompt. Seeing only a final number makes it hard
            to tell whether the model reasoned through the facts or guessed.
          </p>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Who it helps
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Exam learners
              </span>{' '}
              who want to commit to their own guess first and then uncover
              FACTS, GOAL, MODEL, STEPS, CHECK, and ANSWER one stage at a time.
            </li>
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Educators and tutors
              </span>{' '}
              demonstrating why checking each premise matters and how small
              models behave under clue edits.
            </li>
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Students and engineers evaluating fine-tuning
              </span>{' '}
              who want a side-by-side comparison of base versus fine-tuned
              Qwen3-1.7B outputs and a local export log of suspicious answers.
            </li>
          </ul>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Limits
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <li>
              Small 1.7B parameter models can still make arithmetic, algebraic,
              and logical errors in both base and fine-tuned modes. Do not treat
              any output as an authoritative exam grade.
            </li>
            <li>
              Switching off a sentence in &ldquo;Test the clues&rdquo; shows
              model behaviour under an input edit, not a formal proof that a
              clue is logically necessary or redundant.
            </li>
            <li>
              Greedy decoding (
              <span className="font-mono text-xs">do_sample=False</span>)
              removes random sampling variance for a fixed checkpoint, but it
              does not guarantee correctness.
            </li>
            <li>
              Sample Mode uses hand-written illustrative text for the five
              built-in examples only and never replaces live model inference
              silently.
            </li>
            <li>
              Exporting corrected items for{' '}
              <span className="font-mono text-xs">scripts/finetune_lora.py</span>{' '}
              trains a small LoRA adapter on top of the frozen weights — it does
              not grow the model&apos;s parameter count.
            </li>
            <li>
              No user accounts or server-side history are stored. Recent puzzles
              (up to 20), flagged items, study stats, and spaced-repetition
              schedules live only in your browser&apos;s{' '}
              <span className="font-mono text-xs">localStorage</span>.
            </li>
          </ul>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Licences &amp; media rights
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Qwen3-1.7B
              </span>{' '}
              (base model): Apache License 2.0.
            </li>
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Web &amp; Python stack
              </span>
              : React, TypeScript, Vite, Tailwind CSS, Express, Zod, Helmet,
              Gradio, PyTorch, Hugging Face Transformers, and PEFT under their
              respective open-source licences.
            </li>
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                Original procedural visuals
              </span>
              : All 3D waterfall textures, geometry, and SVG diagrams are
              generated procedurally in code — no copyrighted third-party stock
              photography is bundled.
            </li>
          </ul>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-2">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            AI tools used
          </h2>
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            Live puzzle inference runs exclusively through the configured Gradio
            model server hosting base{' '}
            <span className="font-mono text-xs">Qwen/Qwen3-1.7B</span> and the
            user&apos;s fine-tuned checkpoint via Transformers and PEFT.
            ClueLens never calls external third-party LLM APIs to solve puzzles.
          </p>
        </div>

        <div
          id="privacy-compliance"
          className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4"
        >
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Privacy, DPDP Act 2023 &amp; Transparency
            </h2>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              ClueLens follows strict data minimisation: there are no user
              accounts, no tracking cookies, no third-party analytics or ad
              trackers, no paid plans or hidden charges, no fake reviews, and no
              countdown timers. When you solve a puzzle in Live Mode, only the
              puzzle text you submit is sent to the configured model server and
              is not stored in a database.
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              <li>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  Browser-only storage &amp; right to erasure
                </span>
                : Recent history, flagged items, and review intervals stay only
                in your browser&apos;s{' '}
                <span className="font-mono text-xs">localStorage</span>. You can
                clear all stored browser data immediately below.
              </li>
              <li>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  Third-party font stylesheets
                </span>
                : Typography stylesheets are loaded from Google Fonts (
                <span className="font-mono text-xs">fonts.googleapis.com</span>
                ). No third-party marketing embeds or behavioural trackers are
                loaded.
              </li>
              <li>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  Children&apos;s data note (DPDP Act 2023, Section 9)
                </span>
                : Because ClueLens does not collect or store personal data on
                its servers, no verifiable parental consent workflow is required
                for the browser-only edition. If you add accounts, analytics, or
                payments before commercial launch in India, implement explicit
                consent notices, age-gating/parental consent for users under 18,
                and full Consumer Protection (E-Commerce) Rules disclosures.
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleEraseAllLocalData}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Clear all browser data
            </button>
            {clearedNotice && (
              <span
                role="status"
                className="text-xs text-emerald-700 dark:text-emerald-400 font-medium"
              >
                All local history, flags, and study schedules cleared from this
                browser.
              </span>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Operator &amp; Grievance Officer Details (India Pre-Launch)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Replace the placeholders below with your verified legal entity and
              Grievance Officer contact details before operating commercially in
              India (IT Rules 2021 / DPDP Act 2023).
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs text-slate-700 dark:text-slate-300 pt-1">
              <div>
                <dt className="font-medium text-slate-900 dark:text-slate-100">
                  Legal Business Name
                </dt>
                <dd className="font-mono">
                  [Configure before commercial launch]
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-900 dark:text-slate-100">
                  Registered Business Address
                </dt>
                <dd className="font-mono">
                  [Configure before commercial launch]
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-900 dark:text-slate-100">
                  Grievance Officer Name
                </dt>
                <dd className="font-mono">
                  [Configure before commercial launch]
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-900 dark:text-slate-100">
                  Grievance Officer Contact Email
                </dt>
                <dd className="font-mono">
                  [Configure before commercial launch]
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
    </main>
  );
}
