import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  Clock,
  Download,
  Flag,
  HelpCircle,
  Loader2,
  Moon,
  PanelLeft,
  PencilLine,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  splitPuzzleIntoClues,
  type ClueSentence,
} from '../../shared/clues.ts';
import { EXAMPLE_PUZZLES } from '../../shared/examples.ts';
import {
  applyCorrectedAnswer,
  HEADINGS,
  parseReasoningOutput,
} from '../../shared/reasoning.ts';
import { ClueTester } from '../components/ClueTester.tsx';
import { ReasoningStage } from '../components/ReasoningStage.tsx';
import { AboutView } from '../components/AboutView.tsx';
import { FlaggedDrawer } from '../components/FlaggedDrawer.tsx';
import { PracticeView } from '../components/PracticeView.tsx';
import { ProgressView } from '../components/ProgressView.tsx';
import { ResultsView } from '../components/ResultsView.tsx';
import { ShortcutsDialog } from '../components/ShortcutsDialog.tsx';
import {
  ApiClientError,
  fetchHealth,
  solveLivePuzzle,
  solveSamplePuzzle,
} from '../lib/api.ts';
import {
  buildChatMarkdown,
  classifyPuzzleTopic,
  clearFlaggedStorage,
  clearHistoryStorage,
  loadFlagged,
  loadHistory,
  saveFlagged,
  saveHistory,
  triggerFileDownload,
} from '../lib/storage.ts';
import { useTheme } from '../lib/theme.ts';
import { useFocusTrap } from '../lib/useFocusTrap.ts';
import type {
  ClueTestComparison,
  FlaggedItem,
  RunMode,
  SolveRecord,
} from '../types.ts';

export type ChatRouteTab = 'chat' | 'progress' | 'practice' | 'results' | 'about';

const MAX_PUZZLE_CHARS = 2000;

interface ChatAppProps {
  activeTab: ChatRouteTab;
}

interface ChatTurn {
  id: string;
  puzzle: string;
  mode: RunMode;
  status: 'loading' | 'done' | 'stopped' | 'error';
  error: string | null;
  record: SolveRecord | null;
  userGuess: string;
  guessLocked: boolean;
  revealedCount: number;
  clues: ClueSentence[];
  clueTesterOpen: boolean;
  isRerunningClues: boolean;
  clueError: string | null;
  clueComparison: ClueTestComparison | null;
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatShortTime(iso: string): string {
  try {
    const date = new Date(iso);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function ChatApp({ activeTab }: ChatAppProps) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<RunMode>('live');
  const [modelConfigured, setModelConfigured] = useState<boolean | null>(null);
  const [modelReachable, setModelReachable] = useState<boolean | null>(null);

  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  const [history, setHistory] = useState<SolveRecord[]>(() => loadHistory());
  const [flagged, setFlagged] = useState<FlaggedItem[]>(() => loadFlagged());
  const { theme, toggleTheme } = useTheme();
  const [flaggedOpen, setFlaggedOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const solveAbortRef = useRef<AbortController | null>(null);
  const activeLoadingTurnIdRef = useRef<string | null>(null);
  const clueAbortControllersRef = useRef<Map<string, AbortController>>(
    new Map(),
  );
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const mobileSidebarRef = useRef<HTMLDivElement | null>(null);
  const turnsRef = useRef<ChatTurn[]>(turns);
  turnsRef.current = turns;

  const handleBackNavigation = useCallback(() => {
    if (activeTab !== 'chat') {
      navigate('/chat');
      return;
    }
    navigate('/');
  }, [activeTab, navigate]);

  const isSolving = useMemo(
    () => turns.some((turn) => turn.status === 'loading'),
    [turns],
  );

  // Poll /api/health every 15s while tab is visible (pause while hidden)
  useEffect(() => {
    let activeController: AbortController | null = null;
    let intervalId: number | null = null;

    const pollHealth = () => {
      if (document.hidden) return;
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;

      fetchHealth(controller.signal)
        .then((health) => {
          if (controller.signal.aborted) return;
          setModelConfigured(health.modelConfigured);
          setModelReachable(health.modelReachable ?? false);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setModelConfigured(null);
            setModelReachable(false);
          }
        });
    };

    const startPolling = () => {
      if (intervalId !== null) return;
      intervalId = window.setInterval(pollHealth, 15_000);
    };

    const stopPolling = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
      activeController?.abort();
      activeController = null;
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        pollHealth();
        startPolling();
      }
    };

    if (!document.hidden) {
      pollHealth();
      startPolling();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      stopPolling();
    };
  }, []);

  // Abort any in-flight requests on unmount
  useEffect(() => {
    const clueControllers = clueAbortControllersRef.current;
    return () => {
      solveAbortRef.current?.abort();
      for (const controller of clueControllers.values()) {
        controller.abort();
      }
      clueControllers.clear();
    };
  }, []);

  // Trap focus inside mobile sidebar drawer when open
  const closeMobileSidebar = useCallback(() => setMobileSidebarOpen(false), []);
  useFocusTrap(mobileSidebarRef, mobileSidebarOpen, closeMobileSidebar);

  // Auto-scroll thread smoothly only when new turns are added or finish loading near bottom
  const latestTurnSignature = useMemo(() => {
    const last = turns[turns.length - 1];
    if (!last) return 'empty';
    return `${turns.length}:${last.id}:${last.status}:${last.clueComparison?.id ?? ''}`;
  }, [turns]);

  useEffect(() => {
    if (activeTab !== 'chat' || turns.length === 0) {
      setShowJumpToLatest(false);
      return;
    }
    const container = threadScrollRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceFromBottom < 360) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeTab, latestTurnSignature, turns.length]);

  const handleThreadScroll = useCallback(() => {
    const container = threadScrollRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    setShowJumpToLatest(distanceFromBottom > 280);
  }, []);

  // Auto-resize composer textarea cleanly up to max-h-40
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 160);
    el.style.height = `${Math.max(44, nextHeight)}px`;
  }, [draft]);

  const flaggedPuzzles = useMemo(
    () => new Set(flagged.map((item) => `${item.puzzle}::${item.base}`)),
    [flagged],
  );

  const updateTurn = useCallback(
    (turnId: string, updater: (turn: ChatTurn) => ChatTurn) => {
      setTurns((prev) =>
        prev.map((turn) => (turn.id === turnId ? updater(turn) : turn)),
      );
    },
    [],
  );

  const handleStopSolve = useCallback(() => {
    const controller = solveAbortRef.current;
    const loadingTurnId = activeLoadingTurnIdRef.current;
    if (controller) {
      controller.abort();
      solveAbortRef.current = null;
    }
    if (loadingTurnId) {
      activeLoadingTurnIdRef.current = null;
      updateTurn(loadingTurnId, (turn) =>
        turn.status === 'loading'
          ? {
              ...turn,
              status: 'stopped',
              error: null,
            }
          : turn,
      );
      setStatusMessage('Request stopped.');
    }
  }, [updateTurn]);

  const runPuzzleTurn = useCallback(
    async (rawPuzzle: string, runMode: RunMode, replaceTurnId?: string) => {
      const trimmed = rawPuzzle.trim();
      if (!trimmed) return;

      if (trimmed.length > MAX_PUZZLE_CHARS) {
        setStatusMessage(
          `Puzzle must be at most ${MAX_PUZZLE_CHARS} characters.`,
        );
        return;
      }

      // Abort any previous running solve
      if (solveAbortRef.current) {
        solveAbortRef.current.abort();
        const prevLoadingId = activeLoadingTurnIdRef.current;
        if (prevLoadingId && prevLoadingId !== replaceTurnId) {
          updateTurn(prevLoadingId, (t) =>
            t.status === 'loading' ? { ...t, status: 'stopped' } : t,
          );
        }
      }

      const turnId = replaceTurnId ?? createId();
      const newTurn: ChatTurn = {
        id: turnId,
        puzzle: trimmed,
        mode: runMode,
        status: 'loading',
        error: null,
        record: null,
        userGuess: '',
        guessLocked: false,
        revealedCount: 0,
        clues: splitPuzzleIntoClues(trimmed),
        clueTesterOpen: false,
        isRerunningClues: false,
        clueError: null,
        clueComparison: null,
      };

      setTurns((prev) => {
        if (replaceTurnId) {
          return prev.map((t) => (t.id === replaceTurnId ? newTurn : t));
        }
        return [...prev, newTurn];
      });
      setActiveHistoryId(null);
      setStatusMessage(
        runMode === 'sample'
          ? 'Loading sample comparison…'
          : 'Running base and fine-tuned Qwen3-1.7B…',
      );

      const controller = new AbortController();
      solveAbortRef.current = controller;
      activeLoadingTurnIdRef.current = turnId;

      try {
        const result =
          runMode === 'sample'
            ? solveSamplePuzzle(trimmed)
            : await solveLivePuzzle(trimmed, controller.signal);

        if (controller.signal.aborted) return;

        const record: SolveRecord = {
          id: createId(),
          puzzle: trimmed,
          base: result.base,
          fineTuned: result.fineTuned,
          mode: runMode,
          createdAt: new Date().toISOString(),
          topic: classifyPuzzleTopic(trimmed),
        };

        updateTurn(turnId, (turn) => ({
          ...turn,
          status: 'done',
          error: null,
          record,
          clues: splitPuzzleIntoClues(trimmed),
        }));
        setActiveHistoryId(record.id);
        setHistory((prev) => saveHistory([record, ...prev]));
        setStatusMessage('Model comparison ready. Enter your guess to reveal steps.');
      } catch (err) {
        if (controller.signal.aborted) return;
        const message =
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : 'Could not run the puzzle right now.';
        updateTurn(turnId, (turn) => ({
          ...turn,
          status: 'error',
          error: message,
        }));
        setStatusMessage(message);
      } finally {
        if (solveAbortRef.current === controller) {
          solveAbortRef.current = null;
          activeLoadingTurnIdRef.current = null;
        }
      }
    },
    [updateTurn],
  );

  const handleSendDraft = useCallback(() => {
    if (isSolving) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (trimmed.length > MAX_PUZZLE_CHARS) return;
    setDraft('');
    void runPuzzleTurn(trimmed, mode);
  }, [draft, isSolving, mode, runPuzzleTurn]);

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSendDraft();
    }
  };

  const handleNewChat = useCallback(() => {
    if (solveAbortRef.current) {
      solveAbortRef.current.abort();
      solveAbortRef.current = null;
      activeLoadingTurnIdRef.current = null;
    }
    for (const controller of clueAbortControllersRef.current.values()) {
      controller.abort();
    }
    clueAbortControllersRef.current.clear();

    setTurns([]);
    setActiveHistoryId(null);
    setDraft('');
    setMobileSidebarOpen(false);
    setStatusMessage('Started a new chat.');
    window.setTimeout(() => {
      composerRef.current?.focus();
    }, 0);
  }, []);

  // Global keyboard shortcuts: / focuses composer, Ctrl/Cmd+K starts new chat, ? opens shortcuts dialog
  useEffect(() => {
    const onGlobalKeyDown = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        handleNewChat();
        return;
      }

      if (isEditing || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (event.key === '/') {
        if (activeTab === 'chat' && composerRef.current) {
          event.preventDefault();
          composerRef.current.focus();
        }
      } else if (event.key === '?') {
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [activeTab, handleNewChat]);

  const handleSelectHistory = useCallback((record: SolveRecord) => {
    if (solveAbortRef.current) {
      solveAbortRef.current.abort();
      solveAbortRef.current = null;
      activeLoadingTurnIdRef.current = null;
    }
    const restoredTurn: ChatTurn = {
      id: `restored-${record.id}`,
      puzzle: record.puzzle,
      mode: record.mode,
      status: 'done',
      error: null,
      record,
      userGuess: record.userGuess ?? '',
      guessLocked: true,
      revealedCount: HEADINGS.length,
      clues: splitPuzzleIntoClues(record.puzzle),
      clueTesterOpen: false,
      isRerunningClues: false,
      clueError: null,
      clueComparison: null,
    };
    setMode(record.mode);
    setTurns([restoredTurn]);
    setActiveHistoryId(record.id);
    setMobileSidebarOpen(false);
    setStatusMessage('Restored saved puzzle into chat.');
  }, []);

  const handleClearHistory = useCallback(() => {
    clearHistoryStorage();
    setHistory([]);
    setActiveHistoryId(null);
    setConfirmClearHistory(false);
    setStatusMessage('Cleared recent puzzle history.');
  }, []);

  const handleLockGuess = useCallback(
    (turnId: string, skip: boolean) => {
      const target = turnsRef.current.find((t) => t.id === turnId);
      if (!target) return;
      const nextGuess = skip ? '' : target.userGuess.trim();
      const updatedRecord: SolveRecord | null =
        target.record && nextGuess
          ? { ...target.record, userGuess: nextGuess }
          : target.record;

      setTurns((prev) =>
        prev.map((turn) => {
          if (turn.id !== turnId) return turn;
          return {
            ...turn,
            userGuess: nextGuess,
            guessLocked: true,
            revealedCount: Math.max(turn.revealedCount, 1),
            ...(updatedRecord ? { record: updatedRecord } : {}),
          };
        }),
      );

      if (updatedRecord && nextGuess) {
        setHistory((histPrev) =>
          saveHistory(
            histPrev.map((item) =>
              item.id === updatedRecord.id ? updatedRecord : item,
            ),
          ),
        );
      }
    },
    [],
  );

  const handleStopClueRerun = useCallback(
    (turnId: string) => {
      const controller = clueAbortControllersRef.current.get(turnId);
      if (controller) {
        controller.abort();
        clueAbortControllersRef.current.delete(turnId);
      }
      updateTurn(turnId, (turn) => ({
        ...turn,
        isRerunningClues: false,
        clueError: 'Clue rerun stopped.',
      }));
      setStatusMessage('Clue rerun stopped.');
    },
    [updateTurn],
  );

  const handleRerunClues = useCallback(
    async (turnId: string, modifiedPuzzle: string) => {
      const targetTurn = turns.find((t) => t.id === turnId);
      if (!targetTurn || !targetTurn.record) return;

      const trimmed = modifiedPuzzle.trim();
      if (!trimmed) {
        updateTurn(turnId, (t) => ({
          ...t,
          clueError: 'Keep at least one sentence active to rerun.',
        }));
        return;
      }

      const prevController = clueAbortControllersRef.current.get(turnId);
      prevController?.abort();

      const controller = new AbortController();
      clueAbortControllersRef.current.set(turnId, controller);

      updateTurn(turnId, (t) => ({
        ...t,
        isRerunningClues: true,
        clueError: null,
      }));
      setStatusMessage('Rerunning puzzle with modified clues…');

      const record = targetTurn.record;
      const runMode = targetTurn.mode;
      const cluesSnapshot = targetTurn.clues;

      try {
        const result =
          runMode === 'sample'
            ? solveSamplePuzzle(trimmed)
            : await solveLivePuzzle(trimmed, controller.signal);

        if (controller.signal.aborted) return;

        const removedClues = cluesSnapshot
          .filter((c) => !c.locked && !c.enabled)
          .map((c) => c.originalText);
        const editedClues = cluesSnapshot
          .filter(
            (c) =>
              !c.locked &&
              c.enabled &&
              c.text.trim() !== c.originalText.trim(),
          )
          .map((c) => ({ from: c.originalText, to: c.text.trim() }));

        const comparison: ClueTestComparison = {
          id: createId(),
          originalPuzzle: record.puzzle,
          modifiedPuzzle: trimmed,
          removedClues,
          editedClues,
          oldBase: record.base,
          oldFineTuned: record.fineTuned,
          newBase: result.base,
          newFineTuned: result.fineTuned,
          mode: runMode,
          createdAt: new Date().toISOString(),
        };

        updateTurn(turnId, (t) => ({
          ...t,
          isRerunningClues: false,
          clueError: null,
          clueComparison: comparison,
        }));
        setStatusMessage('Clue comparison complete.');
      } catch (err) {
        if (controller.signal.aborted) return;
        const message =
          err instanceof ApiClientError || err instanceof Error
            ? err.message
            : 'Could not rerun with the edited clues.';
        updateTurn(turnId, (t) => ({
          ...t,
          isRerunningClues: false,
          clueError: message,
        }));
        setStatusMessage(message);
      } finally {
        if (clueAbortControllersRef.current.get(turnId) === controller) {
          clueAbortControllersRef.current.delete(turnId);
        }
      }
    },
    [turns, updateTurn],
  );

  const handleFlagSolve = useCallback((record: SolveRecord, note: string) => {
    const item: FlaggedItem = {
      id: createId(),
      kind: 'solve',
      puzzle: record.puzzle,
      mode: record.mode,
      base: record.base,
      fineTuned: record.fineTuned,
      note,
      flaggedAt: new Date().toISOString(),
    };
    setFlagged((prev) => saveFlagged([item, ...prev]));
    setStatusMessage('Saved output to flagged list.');
  }, []);

  const handleFlagComparison = useCallback(
    (comparison: ClueTestComparison, note: string) => {
      const item: FlaggedItem = {
        id: createId(),
        kind: 'clue-test',
        puzzle: comparison.originalPuzzle,
        modifiedPuzzle: comparison.modifiedPuzzle,
        mode: comparison.mode,
        base: comparison.newBase,
        fineTuned: comparison.newFineTuned,
        note,
        flaggedAt: new Date().toISOString(),
      };
      setFlagged((prev) => saveFlagged([item, ...prev]));
      setStatusMessage('Saved clue-test result to flagged list.');
    },
    [],
  );

  const handleRemoveFlagged = useCallback((id: string) => {
    setFlagged((prev) => saveFlagged(prev.filter((item) => item.id !== id)));
  }, []);

  const handleClearFlagged = useCallback(() => {
    clearFlaggedStorage();
    setFlagged([]);
  }, []);

  const handleMarkCorrect = useCallback((turnId: string) => {
    const target = turnsRef.current.find((t) => t.id === turnId);
    if (!target || !target.record) return;
    const updatedRecord: SolveRecord = {
      ...target.record,
      feedback: 'correct',
      correctedAnswer: undefined,
      correctedFineTuned: undefined,
      correctedAt: new Date().toISOString(),
    };
    setTurns((prev) =>
      prev.map((turn) =>
        turn.id === turnId ? { ...turn, record: updatedRecord } : turn,
      ),
    );
    setHistory((histPrev) =>
      saveHistory(
        histPrev.map((item) =>
          item.id === updatedRecord.id ? updatedRecord : item,
        ),
      ),
    );
    setStatusMessage(
      'Marked answer as correct and saved locally for LoRA JSONL export.',
    );
  }, []);

  const handleFixAnswer = useCallback((turnId: string, correctedAnswer: string) => {
    const cleaned = correctedAnswer.trim();
    if (!cleaned) return;
    const target = turnsRef.current.find((t) => t.id === turnId);
    if (!target || !target.record) return;
    const updatedRecord: SolveRecord = {
      ...target.record,
      feedback: 'fixed',
      correctedAnswer: cleaned,
      correctedFineTuned: applyCorrectedAnswer(
        target.record.fineTuned,
        cleaned,
      ),
      correctedAt: new Date().toISOString(),
    };
    setTurns((prev) =>
      prev.map((turn) =>
        turn.id === turnId ? { ...turn, record: updatedRecord } : turn,
      ),
    );
    setHistory((histPrev) =>
      saveHistory(
        histPrev.map((item) =>
          item.id === updatedRecord.id ? updatedRecord : item,
        ),
      ),
    );
    setStatusMessage(
      'Saved corrected answer locally for Practice mode and LoRA JSONL export.',
    );
  }, []);

  const handleClearAllLocalData = useCallback(() => {
    setHistory([]);
    setFlagged([]);
    setTurns([]);
    setActiveHistoryId(null);
    setStatusMessage('Cleared all local browser data.');
  }, []);

  const handleExportChatMarkdown = useCallback(() => {
    const completed = turns.filter((t) => t.record !== null);
    if (completed.length === 0) return;
    const md = buildChatMarkdown(
      completed.map((t) => ({
        puzzle: t.puzzle,
        mode: t.mode,
        userGuess: t.userGuess,
        base: t.record!.base,
        fineTuned: t.record!.fineTuned,
        correctedAnswer: t.record!.correctedAnswer,
      })),
    );
    triggerFileDownload(
      md,
      `cluelens-chat-${new Date().toISOString().slice(0, 10)}.md`,
      'text/markdown;charset=utf-8',
    );
    setStatusMessage('Exported chat thread as Markdown.');
  }, [turns]);

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-slate-200 dark:border-white/[0.08] flex items-center gap-2">
        <button
          type="button"
          onClick={handleNewChat}
          className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-3.5 py-2 text-sm font-medium text-white bg-brand rounded-xl transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New chat</span>
        </button>

        {mobileSidebarOpen ? (
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close recent puzzles menu"
            className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-white/[0.07] bg-slate-50/70 dark:bg-white/[0.02]">
        <div>
          <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
            Recent puzzles
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {history.length} / 20 saved locally
          </p>
        </div>

        {history.length > 0 ? (
          confirmClearHistory ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleClearHistory}
                className="min-h-[36px] px-2.5 py-1 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-md whitespace-nowrap"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearHistory(false)}
                className="min-h-[36px] px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearHistory(true)}
              className="inline-flex items-center gap-1 min-h-[36px] px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )
        ) : null}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5">
        {history.length === 0 ? (
          <div className="py-10 px-3 text-center space-y-1.5">
            <Clock
              className="w-5 h-5 text-slate-400 mx-auto"
              aria-hidden="true"
            />
            <p className="text-sm text-slate-600 dark:text-slate-300">
              No puzzles saved yet.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your last 20 solved puzzles stay in this browser only.
            </p>
          </div>
        ) : (
          <ul className="space-y-1">
            {history.map((item) => {
              const isActive = item.id === activeHistoryId;
              const tunedAnswer = parseReasoningOutput(
                item.fineTuned,
              ).extractedAnswer;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectHistory(item)}
                    className={`w-full text-left min-h-[44px] p-2.5 rounded-xl transition-colors space-y-1 ${
                      isActive
                        ? 'bg-slate-900 dark:bg-white/[0.11] text-white border border-transparent dark:border-white/[0.14]'
                        : 'hover:bg-slate-100 dark:hover:bg-white/[0.06] text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <p className="text-xs leading-snug line-clamp-2 break-words">
                      {item.puzzle}
                    </p>
                    <div
                      className={`flex items-center justify-between gap-2 text-[11px] font-mono ${
                        isActive
                          ? 'text-slate-300 dark:text-slate-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <span className="truncate">
                        {item.mode === 'sample' ? 'Sample' : 'Live'} ·{' '}
                        {tunedAnswer}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {formatShortTime(item.createdAt)}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );

  const isOverLimit = draft.length > MAX_PUZZLE_CHARS;
  const canSend = !isSolving && draft.trim().length > 0 && !isOverLimit;

  return (
    <div
      className={
        activeTab === 'chat'
          ? 'h-dvh flex flex-col bg-slate-50 dark:bg-[#020408] text-slate-900 dark:text-slate-100 overflow-hidden'
          : 'min-h-screen flex flex-col bg-slate-50 dark:bg-[#020408] text-slate-900 dark:text-slate-100'
      }
    >
      {/* Visually hidden live region for screen reader announcements */}
      <div className="sr-only" aria-live="polite" role="status">
        {statusMessage}
      </div>

      {/* Top Navigation Bar */}
      <header className="shrink-0 z-30 bg-white dark:bg-[#03070e]/90 dark:backdrop-blur-md border-b border-slate-200 dark:border-white/[0.08]">
        <div className="px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-4 min-w-0">
            <button
              type="button"
              onClick={handleBackNavigation}
              aria-label={
                activeTab === 'chat'
                  ? 'Back to 3D waterfall landing page'
                  : 'Back to chat'
              }
              title={
                activeTab === 'chat'
                  ? 'Back to waterfall'
                  : 'Back to chat'
              }
              data-testid="chat-back-btn"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.1] hover:bg-slate-100 dark:hover:bg-white/[0.1] hover:text-slate-900 dark:hover:text-white rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{activeTab === 'chat' ? 'Waterfall' : 'Back'}</span>
            </button>

            {activeTab === 'chat' ? (
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open recent puzzles and new chat menu"
                className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
              >
                <PanelLeft className="w-5 h-5" aria-hidden="true" />
              </button>
            ) : null}

            <Link
              to="/"
              className="flex items-center gap-2 text-slate-900 dark:text-slate-100 hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 min-h-[44px]"
              aria-label="ClueLens home"
            >
              <span className="text-lg font-semibold tracking-tight">ClueLens</span>
              <span className="hidden xl:inline text-xs text-slate-500 dark:text-slate-400 border-l border-slate-200 dark:border-white/[0.12] pl-2">
                Exam Reasoning Studio
              </span>
            </Link>

            <nav
              aria-label="Primary"
              className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto"
            >
              {(
                [
                  { id: 'chat', label: 'Chat', to: '/chat' },
                  { id: 'progress', label: 'Progress', to: '/progress' },
                  { id: 'practice', label: 'Practice', to: '/practice' },
                  { id: 'results', label: 'Results', to: '/results' },
                  { id: 'about', label: 'About', to: '/about' },
                ] as const
              ).map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <Link
                    key={tab.id}
                    to={tab.to}
                    aria-current={isActive ? 'page' : undefined}
                    className={`min-h-[44px] px-2 sm:px-3 inline-flex items-center text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'border-brand text-slate-900 dark:text-slate-100'
                        : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Model status indicator — reflects live /api/health polling or Sample mode */}
            {(() => {
              const liveReady =
                modelConfigured === true && modelReachable === true;
              const isSample = mode === 'sample';
              const label = isSample
                ? 'Sample mode'
                : liveReady
                  ? 'Live model ready'
                  : modelConfigured === null
                    ? 'Checking model…'
                    : 'Live offline';
              const isLivePill = !isSample && liveReady;
              return (
                <button
                  type="button"
                  onClick={() => setMode(isSample ? 'live' : 'sample')}
                  title={
                    isLivePill
                      ? 'Live Qwen3-1.7B endpoint reachable — click to switch to Sample mode'
                      : isSample
                        ? 'Using static sample data — click to switch to Live model'
                        : 'Live model server offline — click to switch to Sample mode'
                  }
                  className={`hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 ${
                    isLivePill
                      ? 'bg-emerald-50 dark:bg-emerald-950/70 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                      : 'bg-amber-50 dark:bg-amber-950/70 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                  }`}
                  data-testid="model-status-pill"
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isLivePill ? 'bg-emerald-600' : 'bg-amber-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </button>
              );
            })()}

            {activeTab === 'chat' && turns.some((t) => t.record !== null) ? (
              <button
                type="button"
                onClick={handleExportChatMarkdown}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                aria-label="Export chat as Markdown"
                title="Export chat thread as Markdown (.md)"
              >
                <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <span className="hidden md:inline">Export .md</span>
              </button>
            ) : null}

            {activeTab === 'chat' && turns.length > 0 ? (
              <button
                type="button"
                onClick={handleNewChat}
                className="lg:hidden inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] px-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                aria-label="Start a new chat"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">New chat</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
              }
              title={
                theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
              }
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Open keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="hidden sm:inline-flex min-w-[44px] min-h-[44px] items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setFlaggedOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 sm:px-3 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Flag className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <span className="hidden md:inline">Flagged</span>
              <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                ({flagged.length})
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Prominent SAMPLE DATA banner whenever Sample Mode is selected */}
      {mode === 'sample' && activeTab === 'chat' ? (
        <div
          role="status"
          className="shrink-0 bg-amber-100 border-b border-amber-300 text-amber-950"
        >
          <div className="px-3 sm:px-6 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle
                className="w-4 h-4 text-amber-800 shrink-0"
                aria-hidden="true"
              />
              <span>
                SAMPLE DATA — Displaying static illustrative outputs for the 5
                example puzzles, not live model inference.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMode('live')}
              className="self-start sm:self-auto min-h-[36px] px-3 py-1 text-xs font-medium bg-amber-950 text-amber-50 hover:bg-amber-900 rounded-md whitespace-nowrap shrink-0"
            >
              Switch to Live Model
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      {activeTab === 'chat' ? (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Desktop History Sidebar */}
          <aside
            aria-label="Chat history"
            className="hidden lg:flex lg:flex-col w-72 shrink-0 border-r border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#040912]"
          >
            {renderSidebarContent()}
          </aside>

          {/* Mobile History Drawer */}
          {mobileSidebarOpen ? (
            <div
              className="fixed inset-0 z-50 lg:hidden flex bg-black/70 backdrop-blur-xs"
              role="dialog"
              aria-modal="true"
              aria-label="Recent puzzles"
              onClick={(e) => {
                if (e.target === e.currentTarget) setMobileSidebarOpen(false);
              }}
            >
              <div
                ref={mobileSidebarRef}
                className="w-[min(86vw,320px)] h-full bg-white dark:bg-[#040912] border-r border-slate-200 dark:border-white/[0.08] shadow-2xl"
              >
                {renderSidebarContent()}
              </div>
            </div>
          ) : null}

          {/* Chat Thread + Pinned Composer */}
          <main className="relative flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50 dark:chat-nocturnal-stage">
            {/* Scrollable thread */}
            <div
              ref={threadScrollRef}
              onScroll={handleThreadScroll}
              className="flex-1 overflow-y-auto overscroll-y-contain px-3 sm:px-6 py-6 sm:py-8"
            >
              <div className="max-w-3xl mx-auto">
                {turns.length === 0 ? (
                  /* Nocturnal Companion Empty State matching user reference */
                  <div className="py-2 sm:py-6 space-y-8">
                    {/* Signature Glowing Twin-Orb Companion Eyes */}
                    <div
                      className="relative flex flex-col items-center justify-center pt-4 pb-2"
                      aria-hidden="true"
                    >
                      <div className="relative flex items-center justify-center w-36 h-24">
                        <div className="chat-orb-halo absolute inset-0 rounded-full" />
                        <div className="relative flex items-center gap-4">
                          <span className="chat-orb-eye block w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-slate-800 dark:bg-[#f5efe0]" />
                          <span className="chat-orb-eye block w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-slate-800 dark:bg-[#f5efe0]" />
                        </div>
                      </div>
                    </div>

                    {/* Conversational Midnight-Glass Greeting Bubbles */}
                    <div className="space-y-3.5 max-w-xl mx-auto">
                      <div className="flex justify-start">
                        <h1 className="px-4 py-2.5 rounded-2xl rounded-tl-md bg-white dark:chat-glass-bubble border border-slate-200 dark:border-white/[0.09] text-sm sm:text-[15px] font-normal text-slate-900 dark:text-slate-100 leading-relaxed">
                          Hey — welcome to ClueLens.
                        </h1>
                      </div>

                      <div className="flex justify-end">
                        <div className="px-4 py-2.5 rounded-2xl rounded-tr-md bg-slate-900 dark:chat-glass-bubble-user text-sm sm:text-[15px] text-white leading-relaxed">
                          Wait — what can we test here?
                        </div>
                      </div>

                      <div className="flex justify-start">
                        <div className="max-w-md px-4 py-3.5 rounded-2xl rounded-tl-md bg-white dark:chat-glass-bubble border border-slate-200 dark:border-white/[0.09] text-sm sm:text-[15px] text-slate-800 dark:text-slate-100/95 leading-relaxed space-y-1.5">
                          <p>
                            I compare <span className="font-medium text-slate-950 dark:text-white">Base</span> and{' '}
                            <span className="font-medium text-brand">Fine-tuned Qwen3-1.7B</span> step by step.
                          </p>
                          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300/90">
                            Lock your guess first, reveal all six reasoning stages, then toggle individual clues off to stress-test each derivation.
                          </p>
                        </div>
                      </div>

                      {/* Sleek Floating Pill Action Bar echoing reference CTA */}
                      <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5">
                        <Link
                          to="/demo"
                          className="flex-1 inline-flex items-center justify-center gap-2.5 min-h-[48px] px-5 py-2.5 text-sm font-medium text-slate-900 dark:text-white bg-white dark:bg-white/[0.04] hover:bg-slate-100 dark:hover:bg-white/[0.09] border border-slate-300 dark:border-white/[0.11] rounded-2xl transition-all whitespace-nowrap"
                        >
                          <span>How does that work?</span>
                          <span className="inline-flex items-center gap-1" aria-hidden="true">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-900 dark:bg-[#f5efe0]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-900 dark:bg-[#f5efe0]" />
                          </span>
                        </Link>
                        <Link
                          to="/progress"
                          className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-white/[0.03] hover:bg-slate-100 dark:hover:bg-white/[0.08] border border-slate-300 dark:border-white/[0.09] rounded-2xl transition-all whitespace-nowrap"
                        >
                          <BarChart3 className="w-4 h-4 text-brand" aria-hidden="true" />
                          <span>Study Progress</span>
                        </Link>
                      </div>

                      {mode === 'live' &&
                      (modelConfigured === false || modelReachable === false) ? (
                        <div className="text-xs text-slate-700 dark:text-slate-200 bg-white dark:chat-glass-bubble border border-slate-200 dark:border-white/[0.09] rounded-2xl px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-2.5">
                          <span>
                            {modelConfigured === false
                              ? 'Live Gradio backend is not configured yet (add GRADIO_URL, GRADIO_USER, and GRADIO_PASS in Secrets).'
                              : 'Live Gradio backend is offline or unreachable right now.'}{' '}
                            Or explore the 5 worked examples in Sample Mode:
                          </span>
                          <button
                            type="button"
                            onClick={() => setMode('sample')}
                            className="min-h-[36px] px-3.5 py-1.5 text-xs font-medium text-white bg-brand rounded-xl whitespace-nowrap shrink-0"
                          >
                            Switch to Sample Mode
                          </button>
                        </div>
                      ) : null}
                    </div>

                    {/* Translucent Exam Puzzle Deck */}
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between px-0.5">
                        <h2 className="text-xs font-mono uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                          Pick an exam puzzle to start
                        </h2>
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          5 worked cases
                        </span>
                      </div>
                      <ul
                        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
                        aria-label="Five one-click example puzzles"
                      >
                        {EXAMPLE_PUZZLES.map((example, idx) => {
                          const topic = classifyPuzzleTopic(example.puzzle);
                          return (
                            <li key={example.id} className="flex">
                              <button
                                type="button"
                                onClick={() =>
                                  void runPuzzleTurn(example.puzzle, mode)
                                }
                                className="w-full text-left min-h-[44px] p-4 bg-white dark:chat-glass-bubble border border-slate-200 dark:border-white/[0.08] hover:border-brand dark:hover:border-white/25 hover:-translate-y-0.5 rounded-2xl transition-all duration-150 flex flex-col justify-between gap-3 group"
                              >
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                    <span className="tabular-nums text-brand font-medium">
                                      0{idx + 1} · {topic}
                                    </span>
                                  </div>
                                  <p className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                                    {example.title}
                                  </p>
                                  <p className="text-xs text-slate-600 dark:text-slate-300/90 leading-relaxed line-clamp-3 break-words">
                                    {example.puzzle}
                                  </p>
                                </div>
                                <span className="text-xs font-medium text-brand group-hover:underline">
                                  Compare models →
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
                ) : (
                  /* Active Conversation Thread */
                  <div className="space-y-7 pb-6 max-w-4xl mx-auto">
                    {/* In-thread Back to puzzles + subtle twin-orb companion */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-white/[0.08]">
                      <button
                        type="button"
                        onClick={handleNewChat}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.1] hover:border-slate-400 dark:hover:border-white/25 rounded-xl transition-colors whitespace-nowrap"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Back to puzzles</span>
                      </button>

                      <div className="flex items-center gap-3">
                        <span
                          className="inline-flex items-center gap-1.5"
                          aria-hidden="true"
                          title="ClueLens companion active"
                        >
                          <span className="chat-orb-eye block w-2 h-2 rounded-full bg-slate-800 dark:bg-[#f5efe0]" />
                          <span className="chat-orb-eye block w-2 h-2 rounded-full bg-slate-800 dark:bg-[#f5efe0]" />
                        </span>
                        <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {turns.length} {turns.length === 1 ? 'puzzle' : 'puzzles'} in session
                        </span>
                      </div>
                    </div>

                    {turns.map((turn, turnIdx) => {
                      const record = turn.record;
                      const isFlagged = record
                        ? flaggedPuzzles.has(`${record.puzzle}::${record.base}`)
                        : false;
                      const turnTopic = classifyPuzzleTopic(turn.puzzle);

                      return (
                        <article
                          key={turn.id}
                          className="space-y-4"
                          aria-label="Puzzle turn"
                        >
                          {/* User puzzle frosted midnight bubble */}
                          <div className="flex justify-end">
                            <div className="max-w-2xl w-full sm:w-auto bg-slate-900 dark:chat-glass-bubble-user border border-slate-800 dark:border-white/[0.12] text-slate-50 rounded-2xl rounded-tr-md px-4 py-3.5 space-y-2">
                              <div className="flex items-center justify-between gap-4 text-[11px] font-mono text-slate-300">
                                <span>
                                  Puzzle {String(turnIdx + 1).padStart(2, '0')} · {turnTopic}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDraft(turn.puzzle);
                                    composerRef.current?.focus();
                                  }}
                                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                                  title="Load this puzzle back into the composer to tweak it"
                                >
                                  <PencilLine className="w-3 h-3" aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                              </div>
                              <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-white">
                                {turn.puzzle}
                              </p>
                            </div>
                          </div>

                          {/* Assistant response card */}
                          <div className="space-y-3">
                            {turn.status === 'loading' ? (
                              <div
                                aria-live="polite"
                                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-center justify-between gap-4"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <Loader2
                                    className="w-5 h-5 text-brand animate-spin shrink-0"
                                    aria-hidden="true"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                      {turn.mode === 'sample'
                                        ? 'Loading sample comparison…'
                                        : 'Running Base and Fine-tuned Qwen3-1.7B…'}
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400">
                                      Press Stop below to cancel this request.
                                    </p>
                                  </div>
                                </div>
                              </div>
                            ) : turn.status === 'stopped' ? (
                              <div
                                aria-live="polite"
                                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3"
                              >
                                <p className="text-sm text-slate-700 dark:text-slate-300">
                                  Request stopped before the models responded.
                                </p>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void runPuzzleTurn(
                                      turn.puzzle,
                                      turn.mode,
                                      turn.id,
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                                >
                                  <RotateCcw
                                    className="w-4 h-4"
                                    aria-hidden="true"
                                  />
                                  <span>Retry</span>
                                </button>
                              </div>
                            ) : turn.status === 'error' ? (
                              <div
                                role="alert"
                                className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-900 dark:text-red-100 rounded-2xl p-4 sm:p-5 space-y-3"
                              >
                                <div className="flex items-start gap-2.5 text-sm">
                                  <AlertCircle
                                    className="w-4 h-4 text-red-700 dark:text-red-400 mt-0.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <p className="break-words">{turn.error}</p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void runPuzzleTurn(
                                        turn.puzzle,
                                        turn.mode,
                                        turn.id,
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-medium text-red-900 dark:text-red-100 bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-lg whitespace-nowrap"
                                  >
                                    <RotateCcw
                                      className="w-3.5 h-3.5"
                                      aria-hidden="true"
                                    />
                                    <span>Retry</span>
                                  </button>
                                  {turn.mode === 'live' ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMode('sample');
                                        void runPuzzleTurn(
                                          turn.puzzle,
                                          'sample',
                                          turn.id,
                                        );
                                      }}
                                      className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-amber-950 bg-amber-100 border border-amber-300 hover:bg-amber-200 rounded-lg whitespace-nowrap"
                                    >
                                      Switch to Sample Mode &amp; retry
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            ) : record ? (
                              <div className="space-y-3">
                                <ReasoningStage
                                  record={record}
                                  revealedCount={turn.revealedCount}
                                  guessLocked={turn.guessLocked}
                                  userGuess={turn.userGuess}
                                  onGuessChange={(value) =>
                                    updateTurn(turn.id, (t) => ({
                                      ...t,
                                      userGuess: value,
                                    }))
                                  }
                                  onLockGuess={(skip) =>
                                    handleLockGuess(turn.id, skip)
                                  }
                                  onRevealNext={() =>
                                    updateTurn(turn.id, (t) => ({
                                      ...t,
                                      revealedCount: Math.min(
                                        HEADINGS.length,
                                        t.revealedCount + 1,
                                      ),
                                    }))
                                  }
                                  onRevealAll={() =>
                                    updateTurn(turn.id, (t) => ({
                                      ...t,
                                      revealedCount: HEADINGS.length,
                                    }))
                                  }
                                  onResetReveal={() =>
                                    updateTurn(turn.id, (t) => ({
                                      ...t,
                                      revealedCount: 0,
                                      guessLocked: false,
                                    }))
                                  }
                                  onJumpToStage={(stage) =>
                                    updateTurn(turn.id, (t) => ({
                                      ...t,
                                      revealedCount: Math.max(
                                        0,
                                        Math.min(HEADINGS.length, stage),
                                      ),
                                    }))
                                  }
                                  onFlagWrong={(note) =>
                                    handleFlagSolve(record, note)
                                  }
                                  alreadyFlagged={isFlagged}
                                  onMarkCorrect={() =>
                                    handleMarkCorrect(turn.id)
                                  }
                                  onFixAnswer={(corrected) =>
                                    handleFixAnswer(turn.id, corrected)
                                  }
                                />

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    aria-expanded={turn.clueTesterOpen}
                                    onClick={() =>
                                      updateTurn(turn.id, (t) => ({
                                        ...t,
                                        clueTesterOpen: !t.clueTesterOpen,
                                      }))
                                    }
                                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap"
                                  >
                                    <SlidersHorizontal
                                      className="w-4 h-4 text-brand"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {turn.clueTesterOpen
                                        ? 'Hide "Test the clues"'
                                        : 'Test the clues'}
                                    </span>
                                  </button>
                                </div>

                                {turn.clueTesterOpen ? (
                                  <ClueTester
                                    turnId={turn.id}
                                    clues={turn.clues}
                                    mode={turn.mode}
                                    isRunning={turn.isRerunningClues}
                                    error={turn.clueError}
                                    comparison={turn.clueComparison}
                                    onToggleClue={(clueId) =>
                                      updateTurn(turn.id, (t) => ({
                                        ...t,
                                        clues: t.clues.map((c) =>
                                          c.id === clueId && !c.locked
                                            ? { ...c, enabled: !c.enabled }
                                            : c,
                                        ),
                                      }))
                                    }
                                    onEditClue={(clueId, nextText) =>
                                      updateTurn(turn.id, (t) => ({
                                        ...t,
                                        clues: t.clues.map((c) =>
                                          c.id === clueId && !c.locked
                                            ? { ...c, text: nextText }
                                            : c,
                                        ),
                                      }))
                                    }
                                    onResetClues={() =>
                                      updateTurn(turn.id, (t) => ({
                                        ...t,
                                        clues: splitPuzzleIntoClues(
                                          record.puzzle,
                                        ),
                                        clueError: null,
                                        clueComparison: null,
                                      }))
                                    }
                                    onRerunClues={(modified) =>
                                      void handleRerunClues(turn.id, modified)
                                    }
                                    onStopRerun={() =>
                                      handleStopClueRerun(turn.id)
                                    }
                                    onFlagComparison={handleFlagComparison}
                                  />
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </article>
                      );
                    })}
                    <div ref={threadEndRef} />
                  </div>
                )}
              </div>
            </div>

            {/* Floating Jump-to-latest button when user scrolls up */}
            {showJumpToLatest && turns.length > 0 ? (
              <div className="pointer-events-none absolute bottom-32 left-0 right-0 flex justify-center z-20">
                <button
                  type="button"
                  onClick={() =>
                    threadEndRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'end',
                    })
                  }
                  className="pointer-events-auto inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900/90 dark:bg-slate-100/95 dark:text-slate-950 rounded-full shadow-md hover:opacity-95 transition-opacity"
                >
                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Jump to latest</span>
                </button>
              </div>
            ) : null}

            {/* Pinned Bottom Composer — nocturnal floating glass dock */}
            <div className="shrink-0 border-t border-slate-200 dark:border-white/[0.08] bg-white/95 dark:bg-[#03070e]/95 backdrop-blur-md px-3 sm:px-6 py-3">
              <div className="max-w-3xl mx-auto space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label="Inference mode"
                    className="inline-flex rounded-xl border border-slate-300 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.03] p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={mode === 'live'}
                      onClick={() => setMode('live')}
                      className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                        mode === 'live'
                          ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Live model
                    </button>
                    <button
                      type="button"
                      aria-pressed={mode === 'sample'}
                      onClick={() => setMode('sample')}
                      className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                        mode === 'sample'
                          ? 'bg-amber-100 text-amber-950 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Sample mode
                    </button>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span className="hidden sm:inline">
                      Enter to send · / to focus · ? for shortcuts
                    </span>
                    <span
                      className={`font-mono tabular-nums ${
                        isOverLimit
                          ? 'text-red-700 dark:text-red-400 font-medium'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {draft.length} / {MAX_PUZZLE_CHARS}
                    </span>
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendDraft();
                  }}
                  className="flex items-end gap-2 bg-slate-50 dark:bg-white/[0.04] border border-slate-300 dark:border-white/[0.1] focus-within:border-brand dark:focus-within:border-white/30 rounded-2xl p-1.5 transition-colors"
                >
                  <label htmlFor="chat-composer-input" className="sr-only">
                    Enter an exam puzzle
                  </label>
                  <textarea
                    ref={composerRef}
                    id="chat-composer-input"
                    rows={1}
                    value={draft}
                    maxLength={MAX_PUZZLE_CHARS + 50}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    placeholder="Ask or paste an exam word problem…"
                    className="flex-1 min-h-[44px] max-h-40 px-3 py-2 text-sm leading-relaxed bg-transparent border-0 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400/80 resize-none focus:outline-none"
                  />

                  {isSolving ? (
                    <button
                      type="button"
                      onClick={handleStopSolve}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-4 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 rounded-xl transition-colors whitespace-nowrap shrink-0"
                    >
                      <Square
                        className="w-3.5 h-3.5 fill-current"
                        aria-hidden="true"
                      />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!canSend}
                      aria-label="Send puzzle"
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-4 py-2 text-sm font-medium text-white bg-brand disabled:bg-slate-300 dark:disabled:bg-white/[0.08] disabled:text-slate-500 dark:disabled:text-slate-400 disabled:cursor-not-allowed rounded-xl transition-colors whitespace-nowrap shrink-0"
                    >
                      <ArrowUp className="w-4 h-4" aria-hidden="true" />
                      <span className="hidden sm:inline">Send</span>
                    </button>
                  )}
                </form>
              </div>
            </div>
          </main>
        </div>
      ) : activeTab === 'progress' ? (
        <div className="flex-1">
          <Suspense fallback={null}>
            <ProgressView history={history} flagged={flagged} />
          </Suspense>
        </div>
      ) : activeTab === 'practice' ? (
        <div className="flex-1">
          <Suspense fallback={null}>
            <PracticeView history={history} flagged={flagged} />
          </Suspense>
        </div>
      ) : activeTab === 'results' ? (
        <div className="flex-1">
          <Suspense fallback={null}>
            <ResultsView />
          </Suspense>
        </div>
      ) : (
        <div className="flex-1">
          <Suspense fallback={null}>
            <AboutView onClearAllLocalData={handleClearAllLocalData} />
          </Suspense>
        </div>
      )}

      {/* Local Flagged Items & Formula-Safe Export Drawer */}
      {flaggedOpen ? (
        <Suspense fallback={null}>
          <FlaggedDrawer
            open={flaggedOpen}
            items={flagged}
            history={history}
            onClose={() => setFlaggedOpen(false)}
            onRemoveItem={handleRemoveFlagged}
            onClearAll={handleClearFlagged}
          />
        </Suspense>
      ) : null}

      {/* Keyboard Shortcuts Dialog */}
      {shortcutsOpen ? (
        <Suspense fallback={null}>
          <ShortcutsDialog
            open={shortcutsOpen}
            onClose={() => setShortcutsOpen(false)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
