import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';

const LandingPage = lazy(() =>
  import('./pages/LandingPage.tsx').then((m) => ({ default: m.LandingPage })),
);
const ChatApp = lazy(() =>
  import('./pages/ChatApp.tsx').then((m) => ({ default: m.ChatApp })),
);
const DemoTourPage = lazy(() =>
  import('./pages/DemoTourPage.tsx').then((m) => ({ default: m.DemoTourPage })),
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage.tsx').then((m) => ({ default: m.NotFoundPage })),
);

function RouteFallback() {
  return (
    <div
      className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 text-sm"
      role="status"
      aria-live="polite"
    >
      Loading ClueLens…
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/index.html" element={<LandingPage />} />
            <Route path="/water-landing.html" element={<LandingPage />} />
            <Route path="/demo" element={<DemoTourPage />} />
            <Route
              path="/chat"
              element={
                <ErrorBoundary>
                  <ChatApp activeTab="chat" />
                </ErrorBoundary>
              }
            />
            <Route
              path="/progress"
              element={
                <ErrorBoundary>
                  <ChatApp activeTab="progress" />
                </ErrorBoundary>
              }
            />
            <Route
              path="/practice"
              element={
                <ErrorBoundary>
                  <ChatApp activeTab="practice" />
                </ErrorBoundary>
              }
            />
            <Route
              path="/results"
              element={
                <ErrorBoundary>
                  <ChatApp activeTab="results" />
                </ErrorBoundary>
              }
            />
            <Route
              path="/about"
              element={
                <ErrorBoundary>
                  <ChatApp activeTab="about" />
                </ErrorBoundary>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
