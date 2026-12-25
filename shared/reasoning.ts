export const HEADINGS = [
  'FACTS',
  'GOAL',
  'MODEL',
  'STEPS',
  'CHECK',
  'ANSWER',
] as const;

export type HeadingName = (typeof HEADINGS)[number];

export interface ParsedReasoning {
  structured: boolean;
  sections: Record<HeadingName, string>;
  rawText: string;
  extractedAnswer: string;
}

export const MAX_MODEL_OUTPUT_CHARS = 12000;

const DISALLOWED_CONTROL_CHARS_GLOBAL =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

// Some model servers wrap answers in HTML. Remove layout markup, inline styles,
// server banners, and non-English script so learners only see readable English
// text. Only formatting tags are matched, so puzzle notation such as "A < B"
// is left alone.
const STYLE_BLOCK_RE = /<style\b[^<>]*>[\s\S]*?<\/style>/gi;
const BLOCK_TAG_RE =
  /<\/?(?:div|p|h[1-6]|ul|ol|li|br|hr|table|thead|tbody|tfoot|tr|section|article|header|footer|blockquote)(?:\s+[\w-]+\s*=[^<>]*)?\s*\/?>/gi;
const INLINE_TAG_RE =
  /<\/?(?:span|b|i|u|s|em|strong|small|mark|code|pre|td|th|font|label|sup|sub|a)(?:\s+[\w-]+\s*=[^<>]*)?\s*\/?>/gi;
// Non-English scripts (CJK, Kana, Hangul, Cyrillic, Arabic, Hebrew, Devanagari & Indic, Thai, Greek letters kept? Wait: strip non-Latin scripts while keeping ASCII math, Latin punctuation, and common math symbols like × ÷ − ≤ ≥ ≠ ≈ →)
const NON_ENGLISH_SCRIPT_RE =
  /[\u0400-\u052F\u0590-\u06FF\u0750-\u077F\u08A0-\u08FF\u0900-\u0DFF\u0E00-\u0E7F\u0E80-\u0EFF\u1000-\u109F\u1100-\u11FF\u3000-\u303F\u3040-\u30FF\u3130-\u318F\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/g;
const SERVER_BANNER_RE =
  /Hello! ClueLens is optimized specifically[\s\S]*?accuracy may vary\./gi;
const MODEL_TITLE_RE = /^Qwen3-1\.7B \((?:Base|Fine-tuned)\)$/gm;

function decodeSafeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x27;/gi, "'");
}

export function toPlainText(raw: string): string {
  const hasFormattingMarkup =
    STYLE_BLOCK_RE.test(raw) ||
    BLOCK_TAG_RE.test(raw) ||
    INLINE_TAG_RE.test(raw) ||
    SERVER_BANNER_RE.test(raw);
  STYLE_BLOCK_RE.lastIndex = 0;
  BLOCK_TAG_RE.lastIndex = 0;
  INLINE_TAG_RE.lastIndex = 0;
  SERVER_BANNER_RE.lastIndex = 0;

  if (!hasFormattingMarkup) {
    return raw.replace(NON_ENGLISH_SCRIPT_RE, '');
  }

  const stripped = decodeSafeHtmlEntities(
    raw
      .replace(STYLE_BLOCK_RE, '\n')
      .replace(BLOCK_TAG_RE, '\n')
      .replace(INLINE_TAG_RE, ''),
  )
    .replace(SERVER_BANNER_RE, '')
    .replace(NON_ENGLISH_SCRIPT_RE, '')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(MODEL_TITLE_RE, '')
    .replace(/\n{2,}/g, '\n')
    .trim();

  return stripped;
}

export function sanitizeModelText(raw: string): string {
  const normalized = toPlainText(raw)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(DISALLOWED_CONTROL_CHARS_GLOBAL, '');
  if (normalized.length <= MAX_MODEL_OUTPUT_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_MODEL_OUTPUT_CHARS)}\n[Output truncated to ${MAX_MODEL_OUTPUT_CHARS} characters]`;
}

function unwrapCodeFence(block: string): string {
  const trimmed = block.trim();
  const fenced = trimmed.match(/^```[a-zA-Z0-9_-]*\n?([\s\S]*?)\n?```$/);
  if (fenced) {
    return fenced[1].trim();
  }
  return trimmed;
}

export function parseReasoningOutput(rawInput: string): ParsedReasoning {
  const cleaned = unwrapCodeFence(sanitizeModelText(rawInput));
  const emptySections: Record<HeadingName, string> = {
    FACTS: '',
    GOAL: '',
    MODEL: '',
    STEPS: '',
    CHECK: '',
    ANSWER: '',
  };

  const headingPattern = new RegExp(
    `^[#*\\s]*(${HEADINGS.join('|')})\\b[*\\s]*:?[*\\s]*`,
    'gm',
  );

  const matches: Array<{ heading: HeadingName; index: number; end: number }> =
    [];
  let match: RegExpExecArray | null = headingPattern.exec(cleaned);
  while (match !== null) {
    matches.push({
      heading: match[1] as HeadingName,
      index: match.index,
      end: match.index + match[0].length,
    });
    match = headingPattern.exec(cleaned);
  }

  const foundOrder = matches.map((m) => m.heading);
  const hasAllInOrder =
    foundOrder.length === HEADINGS.length &&
    HEADINGS.every((h, idx) => foundOrder[idx] === h);

  if (hasAllInOrder) {
    const sections = { ...emptySections };
    for (let i = 0; i < matches.length; i++) {
      const start = matches[i].end;
      const end = i + 1 < matches.length ? matches[i + 1].index : cleaned.length;
      sections[matches[i].heading] = unwrapCodeFence(cleaned.slice(start, end));
    }
    return {
      structured: true,
      sections,
      rawText: cleaned,
      extractedAnswer: sections.ANSWER || 'No answer extracted',
    };
  }

  const answerLineMatch = cleaned.match(
    /^[#*\s]*ANSWER\b[*\s]*:?[*\s]*([^\n]+)/im,
  );
  const lines = cleaned
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const extractedAnswer = answerLineMatch
    ? unwrapCodeFence(answerLineMatch[1])
    : lines[lines.length - 1] || 'No answer returned';

  return {
    structured: false,
    sections: emptySections,
    rawText: cleaned,
    extractedAnswer,
  };
}

const FORMULA_PREFIX_RE = /^[\s]*[=+\-@\t\r]/;

export const CLUELENS_SYSTEM_PROMPT =
  'Solve the exam reasoning puzzle. Reply with exactly these headings, each on its own line: FACTS:, GOAL:, MODEL:, STEPS:, CHECK:, ANSWER:';

export function sanitizeCsvCell(value: string): string {
  const safeStr = String(value ?? '');
  const guarded =
    FORMULA_PREFIX_RE.test(safeStr) ||
    safeStr.startsWith('=') ||
    safeStr.startsWith('+') ||
    safeStr.startsWith('-') ||
    safeStr.startsWith('@') ||
    safeStr.startsWith('\t') ||
    safeStr.startsWith('\r')
      ? `'${safeStr}`
      : safeStr;
  return `"${guarded.replace(/"/g, '""')}"`;
}

/**
 * Sanitises every field destined for JSONL LoRA training exports:
 * strips disallowed control characters, normalises line endings, caps length,
 * and neutralises spreadsheet formula prefixes on each line just like CSV export.
 */
export function sanitizeTrainingField(value: string): string {
  const cleaned = sanitizeModelText(String(value ?? '')).trim();
  return cleaned
    .split('\n')
    .map((line) => {
      if (
        FORMULA_PREFIX_RE.test(line) ||
        line.startsWith('=') ||
        line.startsWith('+') ||
        line.startsWith('-') ||
        line.startsWith('@') ||
        line.startsWith('\t') ||
        line.startsWith('\r')
      ) {
        return `'${line}`;
      }
      return line;
    })
    .join('\n');
}

/**
 * Rewrites the ANSWER section of a structured model output with the learner's
 * corrected answer while preserving FACTS through CHECK when available.
 */
export function applyCorrectedAnswer(
  originalOutput: string,
  correctedAnswer: string,
): string {
  const safeAnswer = sanitizeModelText(correctedAnswer).trim();
  const parsed = parseReasoningOutput(originalOutput);
  if (parsed.structured) {
    return HEADINGS.map((h) => {
      const val = h === 'ANSWER' ? safeAnswer : parsed.sections[h];
      return `${h}: ${val}`;
    }).join('\n');
  }
  const baseText = parsed.rawText.trim();
  if (/^ANSWER\s*:/im.test(baseText)) {
    return baseText.replace(/^ANSWER\s*:.*$/im, `ANSWER: ${safeAnswer}`);
  }
  return `${baseText}\nANSWER: ${safeAnswer}`;
}

export interface TrainingChatExample {
  messages: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string;
  }>;
}

export function buildTrainingChatExample(
  puzzle: string,
  assistantText: string,
): TrainingChatExample {
  return {
    messages: [
      { role: 'system', content: CLUELENS_SYSTEM_PROMPT },
      { role: 'user', content: sanitizeTrainingField(puzzle) },
      { role: 'assistant', content: sanitizeTrainingField(assistantText) },
    ],
  };
}
