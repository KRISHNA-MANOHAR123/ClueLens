import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Compass, Home, MessageSquare } from 'lucide-react';

export function NotFoundPage() {
  const location = useLocation();

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link
            to="/"
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 min-h-[44px] inline-flex items-center"
          >
            ClueLens
          </Link>
          <Link
            to="/chat"
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-brand rounded-lg"
          >
            <span>Open Chat</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-16">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10 text-center space-y-5">
          <p className="text-xs font-mono uppercase tracking-widest text-brand font-semibold">
            Error 404
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
            Page not found
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
            No ClueLens route matches{' '}
            <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 break-all">
              {location.pathname}
            </code>
            . Jump straight into the reasoning coach or return to the landing
            page.
          </p>

          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <Link
              to="/chat"
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-brand rounded-lg"
            >
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
              <span>Open Chat</span>
            </Link>
            <Link
              to="/demo"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg"
            >
              <Compass className="w-4 h-4" aria-hidden="true" />
              <span>60-second demo</span>
            </Link>
            <Link
              to="/"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg"
            >
              <Home className="w-4 h-4" aria-hidden="true" />
              <span>Home</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
