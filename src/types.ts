export type AppTab = 'coach' | 'results' | 'about' | 'progress' | 'practice';

export type RunMode = 'live' | 'sample';

export type AnswerFeedbackStatus = 'correct' | 'fixed';

export interface SolveRecord {
  id: string;
  puzzle: string;
  base: string;
  fineTuned: string;
  mode: RunMode;
  createdAt: string;
  userGuess?: string;
  topic?: string;
  feedback?: AnswerFeedbackStatus;
  correctedAnswer?: string;
  correctedFineTuned?: string;
  correctedAt?: string;
}

export interface PracticeSrsEntry {
  key: string;
  intervalDays: 1 | 3 | 7;
  nextReviewAt: string;
  lastReviewedAt: string;
  repetitions: number;
}

export interface ClueTestComparison {
  id: string;
  originalPuzzle: string;
  modifiedPuzzle: string;
  removedClues: string[];
  editedClues: Array<{ from: string; to: string }>;
  oldBase: string;
  oldFineTuned: string;
  newBase: string;
  newFineTuned: string;
  mode: RunMode;
  createdAt: string;
}

export interface FlaggedItem {
  id: string;
  kind: 'solve' | 'clue-test';
  puzzle: string;
  modifiedPuzzle?: string;
  mode: RunMode;
  base: string;
  fineTuned: string;
  note: string;
  flaggedAt: string;
}

export interface ResultRow {
  model: string;
  metric: string;
  value: string | number;
}

export interface ResultsApiResponse {
  status: 'measured' | 'empty' | 'invalid';
  rows: ResultRow[];
  message?: string;
}

export interface HealthApiResponse {
  ok: boolean;
  modelConfigured: boolean;
  modelReachable?: boolean;
}
