export type ClueLockReason = 'question' | 'answer-format' | null;

export interface ClueSentence {
  id: string;
  originalText: string;
  text: string;
  enabled: boolean;
  locked: boolean;
  lockReason: ClueLockReason;
}

const QUESTION_START_RE =
  /^(how|what|which|who|where|when|why|find|calculate|compute|determine|solve|prove|show that|identify|which of)\b/i;

const ANSWER_FORMAT_RE =
  /^(give your answer|write your answer|express your answer|round your answer|round to|state the|state whether|answer in|answer as|reply with|format:|output only|leave your answer|provide your answer|enter your answer|choose the|use units)/i;

const ANSWER_FORMAT_PHRASE_RE =
  /\b(give your answer|write your answer|express your answer|round to the nearest|answer in (?:years|seconds|minutes|hours|degrees|meters|metres|percent|%)|state the type of each|as a whole number|to \d+ decimal places?)\b/i;

const ABBREVIATION_END_RE = /\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|approx|no|fig|eq)\.$/i;

export function detectLockReason(sentence: string): ClueLockReason {
  const trimmed = sentence.trim();
  if (!trimmed) return null;
  if (ANSWER_FORMAT_RE.test(trimmed) || ANSWER_FORMAT_PHRASE_RE.test(trimmed)) {
    return trimmed.endsWith('?') ? 'question' : 'answer-format';
  }
  if (trimmed.endsWith('?') || QUESTION_START_RE.test(trimmed)) {
    return 'question';
  }
  return null;
}

/**
 * Splits a puzzle into editable sentences while preserving decimals (3.15),
 * abbreviations (e.g., Mr.), and quoted statements ("B is a liar.").
 */
export function splitIntoRawSentences(puzzle: string): string[] {
  const normalized = puzzle.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const sentences: string[] = [];

  for (const para of paragraphs) {
    let current = '';
    let inSingleQuote = false;
    let inDoubleQuote = false;

    for (let i = 0; i < para.length; i++) {
      const ch = para[i];
      const prev = i > 0 ? para[i - 1] : '';
      const next = i + 1 < para.length ? para[i + 1] : '';
      const nextTwo = para.slice(i + 1, i + 3);

      // Track quotes carefully (ignore apostrophes inside words like B's or don't)
      if (ch === '"') {
        inDoubleQuote = !inDoubleQuote;
      } else if (ch === "'" && !(/[a-zA-Z0-9]/.test(prev) && /[a-zA-Z0-9]/.test(next))) {
        inSingleQuote = !inSingleQuote;
      }

      current += ch;

      const isEndPunct = ch === '.' || ch === '?' || ch === '!';
      if (!isEndPunct) continue;

      // Do not split inside decimal numbers like 97.5 or 3.14
      if (ch === '.' && /\d/.test(prev) && /\d/.test(next)) {
        continue;
      }

      // If punctuation is immediately followed by a closing quote, absorb the quote first
      let lookAheadIndex = i + 1;
      if (next === "'" || next === '"') {
        current += next;
        if (next === '"') inDoubleQuote = false;
        if (next === "'") inSingleQuote = false;
        i += 1;
        lookAheadIndex = i + 1;
      }

      if (inSingleQuote || inDoubleQuote) {
        continue;
      }

      const after = para[lookAheadIndex] ?? '';
      const isAtEnd = lookAheadIndex >= para.length;
      const followedByWhitespace = /\s/.test(after);

      if (!isAtEnd && !followedByWhitespace) {
        continue;
      }

      if (ch === '.' && ABBREVIATION_END_RE.test(current.trim())) {
        continue;
      }

      // Avoid splitting single-letter initials followed by lowercase continuation unless end of paragraph
      if (ch === '.' && nextTwo.length === 2 && /\s[a-z]/.test(nextTwo) && current.trim().length <= 3) {
        continue;
      }

      const trimmed = current.trim();
      if (trimmed) {
        sentences.push(trimmed);
      }
      current = '';
    }

    const tail = current.trim();
    if (tail) {
      sentences.push(tail);
    }
  }

  return sentences;
}

export function splitPuzzleIntoClues(puzzle: string): ClueSentence[] {
  const raw = splitIntoRawSentences(puzzle);
  const items: ClueSentence[] = raw.map((sentence, idx) => {
    const lockReason = detectLockReason(sentence);
    return {
      id: `clue-${idx + 1}`,
      originalText: sentence,
      text: sentence,
      enabled: true,
      locked: lockReason !== null,
      lockReason,
    };
  });

  // Guarantee at least the final sentence is locked as the question if none was detected
  if (items.length > 0 && !items.some((item) => item.locked)) {
    const last = items[items.length - 1];
    last.locked = true;
    last.lockReason = 'question';
  }

  return items;
}

export function rebuildPuzzleFromClues(clues: ClueSentence[]): string {
  return clues
    .filter((c) => c.locked || c.enabled)
    .map((c) => c.text.trim())
    .filter(Boolean)
    .join(' ');
}
