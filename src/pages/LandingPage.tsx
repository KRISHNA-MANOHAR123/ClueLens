import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare } from 'lucide-react';
import {
  buildChartsFromResults,
  NOT_MEASURED_CHARTS,
  SANCTUARY_PILLARS,
  type FineTuneChart,
} from '../landing/chartsData.ts';
import { LandingChartSvg } from '../landing/LandingCharts.tsx';
import {
  hasWebGLSupport,
  mountWaterfallScene,
  type WaterfallSceneController,
} from '../landing/waterfallScene.ts';
import { fetchResults } from '../lib/api.ts';
import { useFocusTrap } from '../lib/useFocusTrap.ts';
import '../styles/landing.css';

const DEPTH_STATIONS = [
  { target: 0.0, title: '01 · Canyon Overlook', label: '01 · Overlook' },
  { target: 0.27, title: '02 · Behind the Curtain', label: '02 · Curtain' },
  { target: 0.45, title: '03 · Measured Results', label: '03 · Results' },
  { target: 0.64, title: '04 · Dataset Splits', label: '04 · Splits' },
  { target: 0.96, title: '05 · Skylight Sanctuary', label: '05 · Sanctuary' },
] as const;

type FallbackReason = 'no-webgl' | null;

function detectInitialFallback(): FallbackReason {
  if (typeof window === 'undefined') return 'no-webgl';
  if (!hasWebGLSupport()) {
    return 'no-webgl';
  }
  return null;
}

export function LandingPage() {
  const [fallbackReason, setFallbackReason] = useState<FallbackReason>(() =>
    detectInitialFallback(),
  );
  const [charts, setCharts] = useState<FineTuneChart[]>(NOT_MEASURED_CHARTS);
  const [activeChartIdx, setActiveChartIdx] = useState(0);
  const [miniChartIdx, setMiniChartIdx] = useState(0);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [activePillarIdx, setActivePillarIdx] = useState(0);
  const [activeStation, setActiveStation] = useState(0);
  const [soundOn, setSoundOn] = useState(false);
  const [shutterCrisp, setShutterCrisp] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dropletCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const preloaderRef = useRef<HTMLDivElement | null>(null);
  const loaderBarRef = useRef<HTMLDivElement | null>(null);
  const loaderMetaRef = useRef<HTMLDivElement | null>(null);
  const heroCardRef = useRef<HTMLElement | null>(null);
  const heroLine1Ref = useRef<HTMLSpanElement | null>(null);
  const heroLine2Ref = useRef<HTMLSpanElement | null>(null);
  const heroRuleRef = useRef<HTMLSpanElement | null>(null);
  const heroKickerRef = useRef<HTMLSpanElement | null>(null);
  const heroDeckRef = useRef<HTMLParagraphElement | null>(null);
  const curtainCardRef = useRef<HTMLDivElement | null>(null);
  const specimenCardRef = useRef<HTMLElement | null>(null);
  const sanctuaryPanelRef = useRef<HTMLElement | null>(null);
  const sideRailLeftRef = useRef<HTMLElement | null>(null);
  const sideRailRightRef = useRef<HTMLElement | null>(null);
  const railTrackFillRef = useRef<HTMLDivElement | null>(null);
  const scrubberFillRef = useRef<HTMLDivElement | null>(null);
  const scrubberPlayheadRef = useRef<HTMLDivElement | null>(null);
  const scrubberPctRef = useRef<HTMLSpanElement | null>(null);
  const scrollCueRef = useRef<HTMLDivElement | null>(null);

  const controllerRef = useRef<WaterfallSceneController | null>(null);
  const inspectorOpenRef = useRef(false);
  const inspectorShellRef = useRef<HTMLDivElement | null>(null);

  // Load real measured benchmark rows from results.json via /api/results
  useEffect(() => {
    const controller = new AbortController();
    fetchResults(controller.signal)
      .then((data) => {
        if (data.status === 'measured' && data.rows.length > 0) {
          setCharts(buildChartsFromResults(data.rows));
        } else {
          setCharts(NOT_MEASURED_CHARTS);
        }
      })
      .catch(() => {
        setCharts(NOT_MEASURED_CHARTS);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    inspectorOpenRef.current = inspectorOpen;
    document.documentElement.style.overflow = inspectorOpen ? 'hidden' : '';
    return () => {
      document.documentElement.style.overflow = '';
    };
  }, [inspectorOpen]);

  const chartsLengthRef = useRef(charts.length);
  chartsLengthRef.current = charts.length;

  const openInspector = useCallback((idx: number) => {
    const len = Math.max(1, chartsLengthRef.current);
    const normalized = ((idx % len) + len) % len;
    setActiveChartIdx(normalized);
    setInspectorOpen(true);
  }, []);

  const closeInspector = useCallback(() => {
    setInspectorOpen(false);
  }, []);

  // Note: prefers-reduced-motion is handled gracefully inside waterfallScene.ts
  // so users always land on the waterfall scene instead of a blank static section.

  useEffect(() => {
    const htmlEl = document.documentElement;
    if (fallbackReason !== null) {
      htmlEl.classList.remove('is-landing-page');
      controllerRef.current?.dispose();
      controllerRef.current = null;
      return;
    }

    htmlEl.classList.add('is-landing-page');
    window.scrollTo({ top: 0 });

    if (
      !rootRef.current ||
      !webglCanvasRef.current ||
      !dropletCanvasRef.current ||
      !preloaderRef.current ||
      !loaderBarRef.current ||
      !loaderMetaRef.current ||
      !heroCardRef.current ||
      !heroLine1Ref.current ||
      !heroLine2Ref.current ||
      !heroRuleRef.current ||
      !heroKickerRef.current ||
      !heroDeckRef.current ||
      !curtainCardRef.current ||
      !specimenCardRef.current ||
      !sanctuaryPanelRef.current ||
      !sideRailLeftRef.current ||
      !sideRailRightRef.current ||
      !railTrackFillRef.current ||
      !scrubberFillRef.current ||
      !scrubberPlayheadRef.current ||
      !scrubberPctRef.current ||
      !scrollCueRef.current
    ) {
      return () => {
        htmlEl.classList.remove('is-landing-page');
      };
    }

    let cancelled = false;
    let bootRaf = 0;

    bootRaf = window.requestAnimationFrame(() => {
      if (
        cancelled ||
        !rootRef.current ||
        !webglCanvasRef.current ||
        !dropletCanvasRef.current ||
        !preloaderRef.current ||
        !loaderBarRef.current ||
        !loaderMetaRef.current ||
        !heroCardRef.current ||
        !heroLine1Ref.current ||
        !heroLine2Ref.current ||
        !heroRuleRef.current ||
        !heroKickerRef.current ||
        !heroDeckRef.current ||
        !curtainCardRef.current ||
        !specimenCardRef.current ||
        !sanctuaryPanelRef.current ||
        !sideRailLeftRef.current ||
        !sideRailRightRef.current ||
        !railTrackFillRef.current ||
        !scrubberFillRef.current ||
        !scrubberPlayheadRef.current ||
        !scrubberPctRef.current ||
        !scrollCueRef.current
      ) {
        return;
      }

      try {
        const ctrl = mountWaterfallScene(
          {
            rootEl: rootRef.current,
            webglCanvas: webglCanvasRef.current,
            dropletCanvas: dropletCanvasRef.current,
            preloaderEl: preloaderRef.current,
            loaderBarEl: loaderBarRef.current,
            loaderMetaEl: loaderMetaRef.current,
            heroCardEl: heroCardRef.current,
            heroLine1El: heroLine1Ref.current,
            heroLine2El: heroLine2Ref.current,
            heroRuleEl: heroRuleRef.current,
            heroKickerEl: heroKickerRef.current,
            heroDeckEl: heroDeckRef.current,
            curtainCardEl: curtainCardRef.current,
            specimenCardEl: specimenCardRef.current,
            sanctuaryPanelEl: sanctuaryPanelRef.current,
            sideRailLeftEl: sideRailLeftRef.current,
            sideRailRightEl: sideRailRightRef.current,
            railTrackFillEl: railTrackFillRef.current,
            scrubberFillEl: scrubberFillRef.current,
            scrubberPlayheadEl: scrubberPlayheadRef.current,
            scrubberPctEl: scrubberPctRef.current,
            scrollCueEl: scrollCueRef.current,
          },
          {
            isInspectorOpen: () => inspectorOpenRef.current,
            onMonolithClick: (idx) => openInspector(idx),
            onActiveSpecimenChange: (idx) => setMiniChartIdx(idx),
            onStationChange: (station) => setActiveStation(station),
          },
        );
        controllerRef.current = ctrl;
      } catch {
        setFallbackReason('no-webgl');
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(bootRaf);
      controllerRef.current?.dispose();
      controllerRef.current = null;
      htmlEl.classList.remove('is-landing-page');
      document.documentElement.style.overflow = '';
    };
  }, [fallbackReason, openInspector]);

  useFocusTrap(inspectorShellRef, inspectorOpen, closeInspector);

  const handleSelectPillar = (idx: number) => {
    const next =
      ((idx % SANCTUARY_PILLARS.length) + SANCTUARY_PILLARS.length) %
      SANCTUARY_PILLARS.length;
    setActivePillarIdx(next);
    controllerRef.current?.setSanctuaryTilt(SANCTUARY_PILLARS[next].tilt);
  };

  const handleToggleSound = () => {
    const next = controllerRef.current?.toggleSound() ?? false;
    setSoundOn(next);
  };

  const handleToggleShutter = () => {
    const next = controllerRef.current?.toggleShutter() ?? false;
    setShutterCrisp(next);
  };

  const handleScrubberClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = (e.clientX - rect.left) / Math.max(1, rect.width);
    controllerRef.current?.scrollToProgress(pct);
  };

  const activeChart = charts[activeChartIdx % charts.length] ?? charts[0];
  const miniChart = charts[miniChartIdx % charts.length] ?? charts[0];
  const currentPillar = SANCTUARY_PILLARS[activePillarIdx];

  const renderInspectorOverlay = () => (
    <section
      id="inspector-overlay"
      className={inspectorOpen ? 'open' : ''}
      role="dialog"
      aria-modal="true"
      aria-labelledby="inspector-title"
      aria-hidden={!inspectorOpen}
    >
      <div ref={inspectorShellRef} className="inspector-shell">
        <div className="inspector-topbar">
          <div className="inspector-kicker">
            CLUELENS · {activeChart.code}
          </div>
          <div className="inspector-topbar-actions">
            <Link
              to="/results"
              className="field-btn"
              data-specular=""
              data-magnetic=""
            >
              <span>Full Results</span>
            </Link>
            <Link
              to="/chat"
              className="field-btn primary"
              data-specular=""
              data-magnetic=""
            >
              <span>Skip to chat</span>
              <span aria-hidden="true">↗</span>
            </Link>
            <button
              type="button"
              className="field-btn"
              data-specular=""
              data-magnetic=""
              onClick={closeInspector}
            >
              <span>Close</span>
              <span aria-hidden="true">✕</span>
            </button>
          </div>
        </div>

        <div
          className={`hairline-rule${inspectorOpen ? ' is-expanded' : ''}`}
          aria-hidden="true"
        />

        <div
          className="specimen-strip"
          role="tablist"
          aria-label="Select evaluation chart"
        >
          {charts.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={idx === activeChartIdx}
              className={`specimen-pill${idx === activeChartIdx ? ' active' : ''}`}
              data-specular=""
              onClick={() => setActiveChartIdx(idx)}
            >
              {item.shortLabel}
            </button>
          ))}
        </div>

        <div className="chart-stage-card" data-specular="">
          <div className="chart-head-row">
            <div>
              <h2
                className="inspector-title clip-reveal is-revealed"
                id="inspector-title"
              >
                {activeChart.title}
              </h2>
              <p className="chart-subtitle reveal-stagger is-revealed">
                {activeChart.subtitle}
              </p>
            </div>
            {activeChart.measured ? (
              <div className="chart-legend-row">
                <span className="legend-item">
                  <span className="legend-swatch base" />
                  <span>{activeChart.legendA}</span>
                </span>
                <span className="legend-item">
                  <span className="legend-swatch ft" />
                  <span>{activeChart.legendB}</span>
                </span>
              </div>
            ) : null}
          </div>

          <div className="chart-canvas-wrap reveal-stagger is-revealed">
            <LandingChartSvg
              chart={activeChart}
              isMini={false}
              className="full-chart-svg"
              ariaLabel={`${activeChart.title} chart`}
            />
          </div>

          <div className="chart-kpi-row">
            {activeChart.kpis.map((kpi) => (
              <div
                key={kpi.label}
                className="chart-kpi-card reveal-stagger is-revealed"
                data-specular=""
              >
                <div className="chart-kpi-label">{kpi.label}</div>
                <div className="chart-kpi-val">{kpi.val}</div>
                <div className="chart-kpi-sub">{kpi.sub}</div>
              </div>
            ))}
          </div>

          <p className="inspector-note">{activeChart.note}</p>
        </div>
      </div>
    </section>
  );

  // Standalone HTML waterfall animation backdrop when WebGL is unavailable
  if (fallbackReason !== null) {
    return (
      <div ref={rootRef} className="landing-root waterfall-html-fallback">
        <iframe
          src="/waterfall-animation.html?embed=1"
          title="ClueLens animated waterfall canyon"
          className="waterfall-animation-frame"
        />

        <div className="waterfall-fallback-hud">
          <header className="top-bar">
            <Link to="/" className="brand-lockup" aria-label="ClueLens home">
              <span className="brand-emblem" aria-hidden="true">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                >
                  <path d="M12 3C7 10 5 13.5 5 16a7 7 0 0 0 14 0c0-2.5-2-6-7-13z" />
                </svg>
              </span>
              <span className="brand-name">ClueLens</span>
              <span className="brand-sub">Exam Reasoning Coach</span>
            </Link>

            <div className="top-actions">
              <button
                type="button"
                className="field-btn top-charts-btn"
                onClick={() => openInspector(activeChartIdx)}
              >
                <span>Results</span>
              </button>
              <Link
                to="/chat"
                className="field-btn primary top-chat-icon-btn"
                aria-label="Skip to ClueLens Chat"
              >
                <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Skip to chat</span>
              </Link>
            </div>
          </header>

          <section
            id="act-hero-card"
            className="waterfall-fallback-hero"
            aria-label="Waterfall Sanctuary Introduction"
          >
            <div className="hero-eyebrow">
              <span className="rule" />
              <span>CLUELENS · WATERFALL SANCTUARY</span>
            </div>
            <h1 className="hero-headline">
              Descend behind the <em>falling water</em> veil.
            </h1>
            <p className="hero-deck">
              Compare Base and Fine-Tuned Qwen3-1.7B side by side on exam word problems, reveal reasoning one stage at a time, and test individual clues live.
            </p>
            <div className="hero-cta-row">
              <Link to="/chat" className="field-btn primary">
                <span>Skip to chat</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link to="/demo" className="field-btn">
                <span>60-second demo</span>
                <span aria-hidden="true">▶</span>
              </Link>
              <button
                type="button"
                className="field-btn"
                onClick={() => openInspector(0)}
              >
                <span>Measured results</span>
              </button>
            </div>
          </section>

          <footer className="landing-honest-footer waterfall-fallback-footer">
            <span>
              History, flagged items, and progress stay only in your browser&apos;s localStorage.
            </span>
            <div className="landing-footer-links">
              <span>Model licence: Qwen3-1.7B (Apache 2.0)</span>
              <Link to="/about#privacy-compliance" className="landing-footer-link">
                Privacy &amp; Grievance
              </Link>
              <Link to="/about" className="landing-footer-link">
                About &amp; Limits
              </Link>
              <a
                href="https://github.com/QwenLM/Qwen3"
                target="_blank"
                rel="noopener noreferrer"
                className="landing-footer-link"
              >
                GitHub · Qwen3
              </a>
            </div>
          </footer>
        </div>

        {renderInspectorOverlay()}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="landing-root">
      {/* Cinema Letterbox Bars */}
      <div className="cinema-bar top" aria-hidden="true" />
      <div className="cinema-bar bottom" aria-hidden="true" />

      {/* Brief Preloader with instant Skip to chat */}
      <div id="preloader" ref={preloaderRef} aria-live="polite">
        <div className="loader-title">ClueLens</div>
        <div className="loader-bar-wrap">
          <div className="loader-bar-fill" ref={loaderBarRef} />
        </div>
        <div className="loader-meta" ref={loaderMetaRef}>
          PREPARING WATERFALL SCENE
        </div>
        <Link to="/chat" className="preloader-skip-link">
          <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Skip to chat</span>
        </Link>
      </div>

      {/* Global Procedural SVG Micro-Grain Overlay */}
      <svg id="surface-micrograin" aria-hidden="true">
        <filter id="mineral-grain-filter">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.85"
            numOctaves="4"
            stitchTiles="stitch"
          />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#mineral-grain-filter)" />
      </svg>

      {/* Full-bleed WebGL Post-Processed Canvas + Atmospheric Depth + Droplets */}
      <canvas
        id="webgl-canvas"
        ref={webglCanvasRef}
        role="img"
        aria-label="Interactive 3D waterfall canyon with basalt cliffs, conifers, and subterranean ravine"
      />
      <div id="atmospheric-depth-veil" aria-hidden="true" />
      <div id="ambient-caustic-drift" aria-hidden="true" />
      <canvas id="lens-droplets" ref={dropletCanvasRef} aria-hidden="true" />

      {/* Native Scroll Timeline Driver */}
      <div id="scroll-track" aria-hidden="true" />

      {/* HUD */}
      <div id="hud">
        <header className="top-bar">
          <button
            type="button"
            className="brand-lockup"
            onClick={() => controllerRef.current?.scrollToProgress(0)}
            title="Return to waterfall overlook"
          >
            <span className="brand-emblem" aria-hidden="true">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
              >
                <path d="M12 3C7 10 5 13.5 5 16a7 7 0 0 0 14 0c0-2.5-2-6-7-13z" />
              </svg>
            </span>
            <span className="brand-name">ClueLens</span>
            <span className="brand-sub">Exam Reasoning Coach</span>
          </button>

          <nav className="top-nav-options" aria-label="Measured evaluation charts">
            {charts.map((chart, idx) => (
              <button
                key={chart.id}
                type="button"
                className={`top-opt-btn${activeChartIdx === idx ? ' active' : ''}`}
                data-specular=""
                onClick={() => openInspector(idx)}
              >
                {chart.shortLabel}
              </button>
            ))}
          </nav>

          <div className="top-actions">
            <button
              type="button"
              className="field-btn top-charts-btn"
              data-specular=""
              data-magnetic=""
              onClick={() => openInspector(activeChartIdx)}
            >
              <span>Results</span>
            </button>
            <Link
              to="/chat"
              className="field-btn primary top-chat-icon-btn"
              data-specular=""
              data-magnetic=""
              title="Skip to ClueLens Chat"
              aria-label="Skip to chat"
            >
              <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Skip to chat</span>
            </Link>
          </div>
        </header>

        {/* ACT I: Clean Waterfall Overlook Title */}
        <section
          id="act-hero-card"
          ref={heroCardRef}
          aria-label="Waterfall Overlook Introduction"
        >
          <div className="hero-eyebrow">
            <span className="rule" ref={heroRuleRef} />
            <span ref={heroKickerRef}>CLUELENS · WATERFALL SANCTUARY</span>
          </div>
          <h1 className="hero-headline">
            <span className="mask-line">
              <span className="mask-inner" ref={heroLine1Ref}>
                Descend behind the
              </span>
            </span>
            <span className="mask-line">
              <span className="mask-inner" ref={heroLine2Ref}>
                <em>falling water</em> veil.
              </span>
            </span>
          </h1>
          <p className="hero-deck" ref={heroDeckRef}>
            Scroll to descend from the overlook into the ravine, or select Skip to chat to compare Base and Fine-Tuned Qwen3-1.7B live.
          </p>
        </section>

        {/* ACT II: Curtain Card */}
        <div id="act-curtain-card" ref={curtainCardRef}>
          <div className="curtain-kicker">ACT 02 · BEHIND THE WATERFALL</div>
          <div className="curtain-title">Through the Water Veil</div>
        </div>

        {/* ACT III: Inside-the-Waterfall Real Evidence Card */}
        <article
          id="act-specimen-card"
          ref={specimenCardRef}
          aria-live="polite"
          data-specular=""
        >
          <div className="spec-header-row">
            <span>{miniChart.code}</span>
            <div className="mini-chart-switcher" role="tablist" aria-label="Switch evaluation view">
              {charts.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={miniChartIdx === idx}
                  className={`mini-switch-btn${miniChartIdx === idx ? ' active' : ''}`}
                  onClick={() => setMiniChartIdx(idx)}
                  title={c.title}
                >
                  0{idx + 1}
                </button>
              ))}
            </div>
          </div>
          <div className="hairline-rule is-expanded spec-rule" aria-hidden="true" />
          <h2 className="spec-title">{miniChart.title}</h2>
          <p className="spec-desc">{miniChart.desc}</p>
          <div className="mini-chart-box">
            <div className="mini-chart-legend">
              <span>{miniChart.miniTag}</span>
              {miniChart.measured ? (
                <span className="legend-pair">
                  <span className="legend-item">
                    <span className="legend-swatch base" />
                    <span>Base</span>
                  </span>
                  <span className="legend-item">
                    <span className="legend-swatch ft" />
                    <span>Tuned</span>
                  </span>
                </span>
              ) : null}
            </div>
            <LandingChartSvg
              chart={miniChart}
              isMini={true}
              className="mini-chart-svg"
              ariaLabel={`${miniChart.title} measured results chart`}
            />
          </div>
          <div className="spec-actions">
            <button
              type="button"
              className="field-btn"
              data-specular=""
              data-magnetic=""
              onClick={() => openInspector(miniChartIdx)}
            >
              <span>Inspect Results</span>
            </button>
            <Link
              to="/chat"
              className="field-btn primary"
              data-specular=""
              data-magnetic=""
            >
              <span>Try it in Chat</span>
              <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </article>

        {/* ACT IV: Skylight Amphitheater Sanctuary Panel */}
        <section
          id="act-sanctuary-panel"
          ref={sanctuaryPanelRef}
          aria-label="Skylight Sanctuary Architecture"
        >
          <div className="sanctuary-header">
            <div className="sanctuary-kicker">{currentPillar.kicker}</div>
            <h2 className="sanctuary-title">{currentPillar.title}</h2>
            <p className="sanctuary-desc">{currentPillar.desc}</p>

            {/* Compact Base vs Fine-tuned structural comparison (zero fabricated stats) */}
            <div className="sanctuary-compare-grid" aria-label="Base versus fine-tuned structure">
              <div className="sanctuary-compare-card">
                <div className="sanctuary-compare-label">Base · Qwen3-1.7B</div>
                <div>Free-form response that can skip intermediate setup or hide which clue drove the answer.</div>
              </div>
              <div className="sanctuary-compare-card tuned">
                <div className="sanctuary-compare-label">Fine-tuned · Structured</div>
                <div>FACTS → GOAL → MODEL → STEPS → CHECK → ANSWER, revealed one step at a time alongside Base.</div>
              </div>
            </div>

            <div className="sanctuary-footer-bar" aria-label="Project details and privacy">
              <span>History stored only in your browser</span>
              <span aria-hidden="true">·</span>
              <span>Qwen3-1.7B · Apache 2.0</span>
              <span aria-hidden="true">·</span>
              <Link to="/about#privacy-compliance" className="landing-footer-link">
                Privacy &amp; Grievance
              </Link>
              <span aria-hidden="true">·</span>
              <a
                href="https://github.com/QwenLM/Qwen3"
                target="_blank"
                rel="noopener noreferrer"
                className="landing-footer-link"
              >
                GitHub
              </a>
            </div>
          </div>

          <div
            className="sanctuary-dock"
            role="tablist"
            aria-label="Sanctuary highlights"
            data-specular=""
          >
            <button
              type="button"
              className="dock-arrow"
              aria-label="Previous highlight"
              data-specular=""
              data-magnetic=""
              onClick={() => handleSelectPillar(activePillarIdx - 1)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            {(['01 · Clarity', '02 · Fine-Tuning', '03 · Clue Tests'] as const).map(
              (label, idx) => (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={activePillarIdx === idx}
                  className={`dock-tab${activePillarIdx === idx ? ' active' : ''}`}
                  data-specular=""
                  onClick={() => handleSelectPillar(idx)}
                >
                  {label}
                </button>
              ),
            )}
            <button
              type="button"
              className="dock-arrow"
              aria-label="Next highlight"
              data-specular=""
              data-magnetic=""
              onClick={() => handleSelectPillar(activePillarIdx + 1)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
            <Link
              to="/chat"
              className="field-btn primary"
              data-specular=""
              data-magnetic=""
            >
              <span>Skip to chat</span>
              <span aria-hidden="true">↗</span>
            </Link>
          </div>
        </section>

        {/* Left Side Icon Rail */}
        <nav
          id="side-rail-left"
          ref={sideRailLeftRef}
          aria-label="Waterfall depth chapters"
        >
          <div className="rail-track" aria-hidden="true">
            <div className="rail-track-fill" ref={railTrackFillRef} />
          </div>

          {DEPTH_STATIONS.map((st, idx) => (
            <button
              key={st.label}
              type="button"
              className={`side-icon-btn${activeStation === idx ? ' active' : ''}`}
              title={st.title}
              onClick={() => controllerRef.current?.scrollToProgress(st.target)}
            >
              <span className="side-icon-box">
                {idx === 0 ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M4 6h16M8 6v13M12 6v13M16 6v9" />
                    <path d="M3 19c3 0 5-1.5 9-1.5s6 1.5 9 1.5" />
                  </svg>
                ) : idx === 1 ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M4 19V9a8 8 0 0 1 16 0v10" />
                    <path d="M9 19v-7a3 3 0 0 1 6 0v7" />
                  </svg>
                ) : idx === 2 ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M4 20h16M7 17v-6M12 17V7M17 17v-9" />
                  </svg>
                ) : idx === 3 ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <polyline points="4 17 9 12 13 14 20 7" />
                    <path d="M4 20h16" />
                  </svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <ellipse cx="12" cy="17" rx="8.5" ry="3" />
                    <path d="M12 3v12" />
                    <path d="M8 6l4-3 4 3" />
                  </svg>
                )}
              </span>
              <span className="side-tooltip">{st.label}</span>
            </button>
          ))}
        </nav>

        {/* Right Side Action Icon Rail */}
        <aside
          id="side-rail-right"
          ref={sideRailRightRef}
          aria-label="Observatory field controls"
        >
          <button
            type="button"
            className="side-icon-btn"
            title="Open Measured Results"
            onClick={() => openInspector(0)}
          >
            <span className="side-icon-box">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M4 20h16M7 17v-6M12 17V7M17 17v-9" />
              </svg>
            </span>
            <span className="side-tooltip">Results</span>
          </button>

          <button
            type="button"
            className="side-icon-btn"
            title="Open Dataset Splits"
            onClick={() => openInspector(1)}
          >
            <span className="side-icon-box">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <polyline points="4 17 9 12 13 14 20 7" />
                <path d="M4 20h16" />
              </svg>
            </span>
            <span className="side-tooltip">Splits</span>
          </button>

          <button
            type="button"
            className={`side-icon-btn${shutterCrisp ? ' active' : ''}`}
            title="Toggle Optical Shutter (Silky vs Crisp)"
            onClick={handleToggleShutter}
          >
            <span className="side-icon-box">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <circle cx="12" cy="12" r="8" />
                <path d="M12 4l4 8M12 20l-4-8M4 12h8" />
              </svg>
            </span>
            <span className="side-tooltip">
              {shutterCrisp ? 'Shutter · 1/500s' : 'Shutter · 1/60s'}
            </span>
          </button>

          <button
            type="button"
            className={`side-icon-btn${soundOn ? ' active' : ''}`}
            title="Toggle Cascade Audio"
            onClick={handleToggleSound}
          >
            <span className="side-icon-box">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <polygon points="11 5 6 9 3 9 3 15 6 15 11 19 11 5" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
              </svg>
            </span>
            <span className="side-tooltip">Acoustics</span>
          </button>

          <button
            type="button"
            className="side-icon-btn"
            title="Return to Overlook"
            onClick={() => controllerRef.current?.scrollToProgress(0)}
          >
            <span className="side-icon-box">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <line x1="12" y1="19" x2="12" y2="5" />
                <polyline points="6 11 12 5 18 11" />
              </svg>
            </span>
            <span className="side-tooltip">Surface</span>
          </button>
        </aside>

        {/* Bottom Timeline Scrubber Bar */}
        <footer className="bottom-bar">
          <button
            type="button"
            className={`sound-pill${soundOn ? ' active' : ''}`}
            aria-pressed={soundOn}
            data-specular=""
            data-magnetic=""
            onClick={handleToggleSound}
          >
            <span className="sound-bars" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
            <span>{soundOn ? 'Audio · On' : 'Audio · Off'}</span>
          </button>

          <div className="timeline-scrubber" aria-label="Scroll timeline scrubber">
            <span>00%</span>
            <div
              className="scrubber-rail"
              title="Click to scrub timeline"
              onClick={handleScrubberClick}
            >
              <div className="scrubber-bg">
                <div className="scrubber-fill" ref={scrubberFillRef} />
                <div className="scrubber-playhead" ref={scrubberPlayheadRef} />
              </div>
              <div className="scrubber-ticks" aria-hidden="true">
                <span className="tick-27" />
                <span className="tick-45" />
                <span className="tick-64" />
                <span className="tick-96" />
              </div>
            </div>
            <span ref={scrubberPctRef}>00%</span>
          </div>

          <div className="scroll-cue" ref={scrollCueRef}>
            <span>Scroll to descend</span>
            <span aria-hidden="true">↓</span>
          </div>
        </footer>
      </div>

      {/* Interactive Measured Results Overlay Modal */}
      {renderInspectorOverlay()}
    </div>
  );
}
