import { EXAMPLE_PUZZLES } from '../../shared/examples.ts';
import {
  applyCorrectedAnswer,
  buildTrainingChatExample,
  parseReasoningOutput,
  sanitizeCsvCell,
} from '../../shared/reasoning.ts';
import type {
  FlaggedItem,
  PracticeSrsEntry,
  SolveRecord,
} from '../types.ts';

export const HISTORY_STORAGE_KEY = 'cluelens_history_v1';
export const FLAGGED_STORAGE_KEY = 'cluelens_flagged_v1';
export const PRACTICE_SRS_STORAGE_KEY = 'cluelens_srs_v1';
export const MAX_HISTORY_ITEMS = 20;
export const MAX_FLAGGED_ITEMS = 100;

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidSolveRecord(item: unknown): item is SolveRecord {
  if (!isRecordObject(item)) return false;
  return (
    typeof item.id === 'string' &&
    typeof item.puzzle === 'string' &&
    typeof item.base === 'string' &&
    typeof item.fineTuned === 'string' &&
    (item.mode === 'live' || item.mode === 'sample') &&
    typeof item.createdAt === 'string'
  );
}

function isValidFlaggedItem(item: unknown): item is FlaggedItem {
  if (!isRecordObject(item)) return false;
  return (
    typeof item.id === 'string' &&
    (item.kind === 'solve' || item.kind === 'clue-test') &&
    typeof item.puzzle === 'string' &&
    (item.mode === 'live' || item.mode === 'sample') &&
    typeof item.base === 'string' &&
    typeof item.fineTuned === 'string' &&
    typeof item.note === 'string' &&
    typeof item.flaggedAt === 'string'
  );
}

function isValidSrsEntry(item: unknown): item is PracticeSrsEntry {
  if (!isRecordObject(item)) return false;
  return (
    typeof item.key === 'string' &&
    (item.intervalDays === 1 ||
      item.intervalDays === 3 ||
      item.intervalDays === 7) &&
    typeof item.nextReviewAt === 'string' &&
    typeof item.lastReviewedAt === 'string' &&
    typeof item.repetitions === 'number'
  );
}

export function classifyPuzzleTopic(puzzle: string): string {
  const normalized = puzzle.trim().replace(/\s+/g, ' ').toLowerCase();
  for (const example of EXAMPLE_PUZZLES) {
    if (example.puzzle.trim().replace(/\s+/g, ' ').toLowerCase() === normalized) {
      return example.topic;
    }
  }
  if (/\b(train|speed|km\/h|m\/s|distance|velocity|platform|pole|time)\b/.test(normalized)) {
    return 'Kinematics';
  }
  if (/\b(truth|liar|knights?|knaves?|islander|says|logic|always lies)\b/.test(normalized)) {
    return 'Logic';
  }
  if (/\b(angle|clock|triangle|circle|degree|radius|area|perimeter|polygon)\b/.test(normalized)) {
    return 'Geometry';
  }
  if (/\b(handshake|combination|permutation|ways|choose|probability|dice|cards?)\b/.test(normalized)) {
    return 'Combinatorics';
  }
  if (/\b(old|age|twice|times|ratio|equation|sum|percent|cost|price|x\b)\b/.test(normalized)) {
    return 'Linear algebra';
  }
  return 'General';
}

function normalizeAnswerToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[,.$%]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPrimaryNumber(raw: string): string | null {
  const match = raw.match(/-?\d+(?:\.\d+)?/);
  return match ? String(Number(match[0])) : null;
}

export function answersRoughlyMatch(guess: string, answer: string): boolean {
  const g = normalizeAnswerToken(guess);
  const a = normalizeAnswerToken(answer);
  if (!g || !a) return false;
  if (g === a || a.includes(g) || g.includes(a)) return true;

  const gNum = extractPrimaryNumber(g);
  const aNum = extractPrimaryNumber(a);
  if (gNum !== null && aNum !== null && gNum === aNum) {
    return true;
  }
  return false;
}

export interface TopicStat {
  topic: string;
  count: number;
  guesses: number;
  baseMatches: number;
  fineTunedMatches: number;
}

export interface StudyStats {
  totalSolves: number;
  guessesMade: number;
  baseMatchCount: number;
  baseMatchRate: number | null;
  fineTunedMatchCount: number;
  fineTunedMatchRate: number | null;
  streakDays: number;
  correctedCount: number;
  topicBreakdown: TopicStat[];
}

function toLocalDayKey(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeStudyStats(history: SolveRecord[]): StudyStats {
  let guessesMade = 0;
  let baseMatchCount = 0;
  let fineTunedMatchCount = 0;
  let correctedCount = 0;

  const topicMap = new Map<string, TopicStat>();
  const activeDayKeys = new Set<string>();

  for (const record of history) {
    const topic = record.topic || classifyPuzzleTopic(record.puzzle);
    const existing = topicMap.get(topic) ?? {
      topic,
      count: 0,
      guesses: 0,
      baseMatches: 0,
      fineTunedMatches: 0,
    };
    existing.count += 1;

    if (record.feedback === 'fixed' || record.feedback === 'correct') {
      correctedCount += 1;
    }

    const dayKey = toLocalDayKey(record.createdAt);
    if (dayKey) activeDayKeys.add(dayKey);

    const guess = (record.userGuess ?? '').trim();
    if (guess.length > 0) {
      guessesMade += 1;
      existing.guesses += 1;

      const baseAnswer = parseReasoningOutput(record.base).extractedAnswer;
      const fineTunedAnswer = record.correctedAnswer
        ? record.correctedAnswer
        : parseReasoningOutput(record.fineTuned).extractedAnswer;

      if (answersRoughlyMatch(guess, baseAnswer)) {
        baseMatchCount += 1;
        existing.baseMatches += 1;
      }
      if (answersRoughlyMatch(guess, fineTunedAnswer)) {
        fineTunedMatchCount += 1;
        existing.fineTunedMatches += 1;
      }
    }

    topicMap.set(topic, existing);
  }

  // Compute consecutive-day streak ending today (or yesterday if not yet studied today)
  let streakDays = 0;
  if (activeDayKeys.size > 0) {
    const cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    const todayKey = toLocalDayKey(cursor.toISOString());
    if (todayKey && !activeDayKeys.has(todayKey)) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (true) {
      const key = toLocalDayKey(cursor.toISOString());
      if (key && activeDayKeys.has(key)) {
        streakDays += 1;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }
  }

  const topicBreakdown = Array.from(topicMap.values()).sort(
    (a, b) => b.count - a.count || a.topic.localeCompare(b.topic),
  );

  return {
    totalSolves: history.length,
    guessesMade,
    baseMatchCount,
    baseMatchRate:
      guessesMade > 0 ? Math.round((baseMatchCount / guessesMade) * 100) : null,
    fineTunedMatchCount,
    fineTunedMatchRate:
      guessesMade > 0
        ? Math.round((fineTunedMatchCount / guessesMade) * 100)
        : null,
    streakDays,
    correctedCount,
    topicBreakdown,
  };
}

export function loadHistory(): SolveRecord[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidSolveRecord).slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export function saveHistory(items: SolveRecord[]): SolveRecord[] {
  const capped = items.slice(0, MAX_HISTORY_ITEMS);
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(capped));
  } catch {
    // Ignore storage quota failures gracefully
  }
  return capped;
}

export function clearHistoryStorage(): void {
  try {
    window.localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadFlagged(): FlaggedItem[] {
  try {
    const raw = window.localStorage.getItem(FLAGGED_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidFlaggedItem).slice(0, MAX_FLAGGED_ITEMS);
  } catch {
    return [];
  }
}

export function saveFlagged(items: FlaggedItem[]): FlaggedItem[] {
  const capped = items.slice(0, MAX_FLAGGED_ITEMS);
  try {
    window.localStorage.setItem(FLAGGED_STORAGE_KEY, JSON.stringify(capped));
  } catch {
    // Ignore storage quota failures gracefully
  }
  return capped;
}

export function clearFlaggedStorage(): void {
  try {
    window.localStorage.removeItem(FLAGGED_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadPracticeSrs(): Record<string, PracticeSrsEntry> {
  try {
    const raw = window.localStorage.getItem(PRACTICE_SRS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecordObject(parsed)) return {};
    const valid: Record<string, PracticeSrsEntry> = Object.create(null);
    for (const [k, v] of Object.entries(parsed)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
        continue;
      }
      if (isValidSrsEntry(v)) {
        valid[k] = v;
      }
    }
    return valid;
  } catch {
    return {};
  }
}

export function savePracticeSrs(
  entries: Record<string, PracticeSrsEntry>,
): Record<string, PracticeSrsEntry> {
  try {
    window.localStorage.setItem(
      PRACTICE_SRS_STORAGE_KEY,
      JSON.stringify(entries),
    );
  } catch {
    // Ignore quota errors
  }
  return entries;
}

export function nextSrsEntry(
  key: string,
  prev: PracticeSrsEntry | undefined,
  gotIt: boolean,
  now: Date = new Date(),
): PracticeSrsEntry {
  let nextInterval: 1 | 3 | 7 = 1;
  let repetitions = 0;
  if (gotIt) {
    if (!prev || prev.repetitions === 0) {
      nextInterval = 1;
    } else if (prev.intervalDays === 1) {
      nextInterval = 3;
    } else {
      nextInterval = 7;
    }
    repetitions = (prev?.repetitions ?? 0) + 1;
  } else {
    nextInterval = 1;
    repetitions = 0;
  }

  const nextDate = new Date(now.getTime() + nextInterval * 24 * 60 * 60 * 1000);
  return {
    key,
    intervalDays: nextInterval,
    nextReviewAt: nextDate.toISOString(),
    lastReviewedAt: now.toISOString(),
    repetitions,
  };
}

export function buildFlaggedCsv(items: FlaggedItem[]): string {
  const headers = [
    'flagged_at',
    'kind',
    'mode',
    'puzzle',
    'modified_puzzle',
    'base_output',
    'fine_tuned_output',
    'note',
  ];

  const rows = items.map((item) =>
    [
      item.flaggedAt,
      item.kind,
      item.mode,
      item.puzzle,
      item.modifiedPuzzle ?? '',
      item.base,
      item.fineTuned,
      item.note,
    ]
      .map((cell) => sanitizeCsvCell(cell))
      .join(','),
  );

  return [headers.join(','), ...rows].join('\r\n');
}

export function buildFlaggedJson(items: FlaggedItem[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      count: items.length,
      items,
    },
    null,
    2,
  );
}

export function buildTrainingJsonl(records: SolveRecord[]): string {
  const eligible = records.filter(
    (r) => r.feedback === 'fixed' || r.feedback === 'correct',
  );
  return eligible
    .map((record) => {
      const assistantText =
        record.feedback === 'fixed' && record.correctedAnswer
          ? record.correctedFineTuned ||
            applyCorrectedAnswer(record.fineTuned, record.correctedAnswer)
          : record.fineTuned;
      return JSON.stringify(
        buildTrainingChatExample(record.puzzle, assistantText),
      );
    })
    .join('\n');
}

export interface MarkdownTurnInput {
  puzzle: string;
  mode: 'live' | 'sample';
  userGuess: string;
  base: string;
  fineTuned: string;
  correctedAnswer?: string;
}

export function buildChatMarkdown(turns: MarkdownTurnInput[]): string {
  const lines: string[] = [
    '# ClueLens Study Transcript',
    '',
    `Exported: ${new Date().toISOString()}`,
    '',
  ];

  turns.forEach((turn, idx) => {
    lines.push(`## Puzzle ${idx + 1} (${turn.mode === 'sample' ? 'Sample data' : 'Live model'})`);
    lines.push('');
    lines.push('**Prompt**');
    lines.push('');
    lines.push(`> ${turn.puzzle.replace(/\n/g, '\n> ')}`);
    lines.push('');
    lines.push(`**Your guess:** ${turn.userGuess.trim() || 'Skipped'}`);
    lines.push('');
    if (turn.correctedAnswer) {
      lines.push(`**Your corrected answer:** ${turn.correctedAnswer}`);
      lines.push('');
    }
    lines.push('### Base model (Qwen3-1.7B)');
    lines.push('');
    lines.push('```text');
    lines.push(turn.base.trim());
    lines.push('```');
    lines.push('');
    lines.push('### Fine-tuned model (Qwen3-1.7B)');
    lines.push('');
    lines.push('```text');
    lines.push(turn.fineTuned.trim());
    lines.push('```');
    lines.push('');
  });

  return lines.join('\n');
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
