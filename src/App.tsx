import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { ChatApp } from './pages/ChatApp.tsx';
import { DemoTourPage } from './pages/DemoTourPage.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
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
      </BrowserRouter>
    </ErrorBoundary>
  );
}
