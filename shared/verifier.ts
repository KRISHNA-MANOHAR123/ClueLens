import { parseReasoningOutput } from './reasoning.ts';

export type PuzzleCategory = 'series' | 'seating' | 'direction' | 'scheduling' | 'coding' | 'other';
export type VerificationStatus = 'correct' | 'wrong' | 'uncheckable';

export interface BrokenStepInfo {
  stepIndex: number;
  stepText: string;
  brokenClue: string;
  reason: string;
}

export interface SeatingDiagramData {
  layout: 'row' | 'circle';
  facing: 'north' | 'south' | 'center' | 'unspecified';
  people: string[];
  arrangement: string[];
  solutionCount: number;
  parsedClues: Array<{ text: string; parsed: boolean }>;
}

export interface PuzzleAnalysis {
  category: PuzzleCategory;
  checkable: boolean;
  reason: string;
  expectedAnswer?: string;
  acceptedAnswers?: string[];
  patternSummary?: string;
  seatingDiagram?: SeatingDiagramData;
}

export interface ModelVerificationResult {
  category: PuzzleCategory;
  status: VerificationStatus;
  label: 'Correct' | 'Wrong' | 'Could not check';
  expectedAnswer?: string;
  modelAnswer?: string;
  reason: string;
  brokenStep?: BrokenStepInfo;
}

export interface CombinedVerification {
  analysis: PuzzleAnalysis;
  base: ModelVerificationResult;
  fineTuned: ModelVerificationResult;
}

const UNREADABLE_RE =
  /^\s*(?:not\s+specified|no\s+answer(?:\s+(?:returned|extracted))?|n\/a|none|unknown|\?+|—|-)\s*$/i;

function isNearlyEqual(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
}

function formatNumber(n: number): string {
  const rounded = Math.round(n * 1e6) / 1e6;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

// ============================================================================
// PART 1: DETERMINISTIC SERIES SOLVER & VERIFIER
// ============================================================================

interface SeriesDetection {
  kind: 'numeric' | 'letter';
  tokens: Array<number | null>; // null marks the missing '?' slot
  missingIndex: number;
  rawSequence: string;
}

interface SeriesSolution {
  kind: 'numeric' | 'letter';
  expectedValue: number; // number or 0..25 letter index
  expectedLabel: string;
  patternSummary: string;
  expectedLastDiff?: number;
  tokens: Array<number | null>;
  missingIndex: number;
}

const SERIES_HINT_RE =
  /\b(?:series|sequence|next\s+(?:number|term|letter)|missing\s+(?:number|term|letter)|pattern|follows?\s+next|what\s+comes\s+next)\b/i;

function detectSeries(puzzle: string): SeriesDetection | null {
  // Match comma/semicolon-separated numeric list with optional '?' or '_'
  const numSeqRe =
    /(?:^|[\s:(])(-?\d+(?:\.\d+)?(?:\s*,\s*(?:-?\d+(?:\.\d+)?|\?|_{1,4})){2,}(?:\s*,\s*(?:-?\d+(?:\.\d+)?|\?|_{1,4}))?)/g;
  let bestNum: SeriesDetection | null = null;

  let m: RegExpExecArray | null = numSeqRe.exec(puzzle);
  while (m !== null) {
    const raw = m[1].trim();
    const parts = raw.split(/\s*,\s*/).map((p) => p.trim());
    const parsed: Array<number | null> = [];
    let missingIdx = -1;
    let valid = true;

    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === '?' || /^_+$/.test(parts[i])) {
        if (missingIdx !== -1) {
          valid = false;
          break;
        }
        missingIdx = i;
        parsed.push(null);
      } else {
        const val = Number(parts[i]);
        if (!Number.isFinite(val)) {
          valid = false;
          break;
        }
        parsed.push(val);
      }
    }

    const knownCount = parsed.filter((v) => v !== null).length;
    if (valid && knownCount >= 3 && (missingIdx !== -1 || SERIES_HINT_RE.test(puzzle))) {
      if (missingIdx === -1) {
        missingIdx = parsed.length;
        parsed.push(null);
      }
      if (!bestNum || parsed.length > bestNum.tokens.length) {
        bestNum = {
          kind: 'numeric',
          tokens: parsed,
          missingIndex: missingIdx,
          rawSequence: raw,
        };
      }
    }
    m = numSeqRe.exec(puzzle);
  }

  if (bestNum) return bestNum;

  // Match letter sequence like "A, C, F, J, ?" or "A, C, F, J, O, ?"
  const letterSeqRe =
    /(?:^|[\s:(])([A-Z](?:\s*,\s*(?:[A-Z]|\?|_{1,4})){2,}(?:\s*,\s*(?:[A-Z]|\?|_{1,4}))?)(?=$|[\s.!?):;])/g;
  let lm: RegExpExecArray | null = letterSeqRe.exec(puzzle);
  while (lm !== null) {
    const raw = lm[1].trim();
    const parts = raw.split(/\s*,\s*/).map((p) => p.trim());
    const parsed: Array<number | null> = [];
    let missingIdx = -1;
    let valid = true;

    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === '?' || /^_+$/.test(parts[i])) {
        if (missingIdx !== -1) {
          valid = false;
          break;
        }
        missingIdx = i;
        parsed.push(null);
      } else if (/^[A-Z]$/.test(parts[i])) {
        parsed.push(parts[i].charCodeAt(0) - 65);
      } else {
        valid = false;
        break;
      }
    }

    const knownCount = parsed.filter((v) => v !== null).length;
    // Avoid mistaking "A, B, C, D, E sit in a row" for a letter series!
    const looksLikeSeating = /\b(?:sit|sits|sitting|seated|row|circle|circular|table)\b/i.test(
      puzzle,
    );
    if (
      valid &&
      !looksLikeSeating &&
      knownCount >= 3 &&
      (missingIdx !== -1 || SERIES_HINT_RE.test(puzzle))
    ) {
      if (missingIdx === -1) {
        missingIdx = parsed.length;
        parsed.push(null);
      }
      return {
        kind: 'letter',
        tokens: parsed,
        missingIndex: missingIdx,
        rawSequence: raw,
      };
    }
    lm = letterSeqRe.exec(puzzle);
  }

  return null;
}

function solveLinearSystem3(
  pts: Array<[number, number]>,
): [number, number, number] | null {
  // Solve a*x^2 + b*x + c = y for 3 distinct x points
  const [[x0, y0], [x1, y1], [x2, y2]] = pts;
  const d0 = (x0 - x1) * (x0 - x2);
  const d1 = (x1 - x0) * (x1 - x2);
  const d2 = (x2 - x0) * (x2 - x1);
  if (d0 === 0 || d1 === 0 || d2 === 0) return null;
  const a = y0 / d0 + y1 / d1 + y2 / d2;
  const b =
    (-y0 * (x1 + x2)) / d0 + (-y1 * (x0 + x2)) / d1 + (-y2 * (x0 + x1)) / d2;
  const c =
    (y0 * x1 * x2) / d0 + (y1 * x0 * x2) / d1 + (y2 * x0 * x1) / d2;
  return [a, b, c];
}

const SMALL_PRIMES: number[] = (() => {
  const limit = 10000;
  const sieve = new Uint8Array(limit + 1);
  const primes: number[] = [];
  for (let i = 2; i <= limit; i++) {
    if (!sieve[i]) {
      primes.push(i);
      for (let j = i * i; j <= limit; j += i) {
        sieve[j] = 1;
      }
    }
  }
  return primes;
})();

const PRIME_INDEX_MAP = new Map<number, number>(
  SMALL_PRIMES.map((p, idx) => [p, idx]),
);

function formatSeriesExpected(kind: 'numeric' | 'letter', val: number): string | null {
  if (!Number.isFinite(val)) return null;
  if (kind === 'letter') {
    const rounded = Math.round(val);
    if (!isNearlyEqual(val, rounded) || rounded < 0 || rounded > 25) return null;
    return String.fromCharCode(65 + rounded);
  }
  return formatNumber(val);
}

function solveNumericSeries(det: SeriesDetection): SeriesSolution | null {
  const { tokens, missingIndex } = det;
  const known: Array<[number, number]> = [];
  for (let i = 0; i < tokens.length; i++) {
    const v = tokens[i];
    if (v !== null) known.push([i, v]);
  }
  if (known.length < 3) return null;

  const candidates: SeriesSolution[] = [];
  const pushCandidate = (
    expectedValue: number,
    patternSummary: string,
    expectedLastDiff?: number,
  ) => {
    const expectedLabel = formatSeriesExpected(det.kind, expectedValue);
    if (!expectedLabel) return;
    candidates.push({
      kind: det.kind,
      expectedValue,
      expectedLabel,
      patternSummary,
      expectedLastDiff,
      tokens,
      missingIndex,
    });
  };

  // 1. Arithmetic progression: y = d*x + c
  {
    const [x0, y0] = known[0];
    const [x1, y1] = known[1];
    const d = (y1 - y0) / (x1 - x0);
    const c = y0 - d * x0;
    if (known.every(([x, y]) => isNearlyEqual(d * x + c, y))) {
      const val = d * missingIndex + c;
      const sign = d >= 0 ? `+${formatNumber(d)}` : formatNumber(d);
      pushCandidate(val, `Arithmetic progression (${sign} each step)`, d);
    }
  }

  // 2. Geometric progression (numeric only): y = a * r^x
  if (det.kind === 'numeric' && known.every(([, y]) => !isNearlyEqual(y, 0))) {
    const [x0, y0] = known[0];
    const [x1, y1] = known[1];
    const step = x1 - x0;
    const rawRatio = y1 / y0;
    if (step === 1 || rawRatio > 0) {
      const r =
        step === 1
          ? rawRatio
          : Math.sign(rawRatio) * Math.pow(Math.abs(rawRatio), 1 / step);
      const a = y0 / Math.pow(r, x0);
      if (
        Number.isFinite(r) &&
        Number.isFinite(a) &&
        !isNearlyEqual(r, 1) &&
        known.every(([x, y]) => isNearlyEqual(a * Math.pow(r, x), y, 1e-5))
      ) {
        const val = a * Math.pow(r, missingIndex);
        pushCandidate(val, `Geometric progression (×${formatNumber(r)} each step)`);
      }
    }
  }

  // 3. Constant 2nd difference / quadratic: a*x^2 + b*x + c (requires >= 4 known points to verify!)
  if (known.length >= 4) {
    const coeffs = solveLinearSystem3([known[0], known[1], known[2]]);
    if (coeffs) {
      const [a, b, c] = coeffs;
      if (known.every(([x, y]) => isNearlyEqual(a * x * x + b * x + c, y, 1e-5))) {
        const val = a * missingIndex * missingIndex + b * missingIndex + c;
        const secondDiff = 2 * a;
        const prevDiff =
          missingIndex > 0 && tokens[missingIndex - 1] !== null
            ? val - (tokens[missingIndex - 1] as number)
            : undefined;
        pushCandidate(
          val,
          `Constant 2nd difference (${secondDiff >= 0 ? '+' : ''}${formatNumber(secondDiff)} on each step's increment)`,
          prevDiff,
        );
      }
    }
  }

  // 4. Consecutive prime numbers (ascending or descending, works for end or interior '?')
  if (det.kind === 'numeric' && known.length >= 4) {
    const allIntPrimes = known.every(
      ([, y]) => Number.isInteger(y) && PRIME_INDEX_MAP.has(y),
    );
    if (allIntPrimes) {
      const [x0, y0] = known[0];
      const pIdx0 = PRIME_INDEX_MAP.get(y0)!;
      for (const dir of [1, -1] as const) {
        const startIdx = pIdx0 - dir * x0;
        const fits = known.every(([x, y]) => {
          const pi = startIdx + dir * x;
          return pi >= 0 && pi < SMALL_PRIMES.length && SMALL_PRIMES[pi] === y;
        });
        if (fits) {
          const targetIdx = startIdx + dir * missingIndex;
          if (targetIdx >= 0 && targetIdx < SMALL_PRIMES.length) {
            const val = SMALL_PRIMES[targetIdx];
            const prevDiff =
              missingIndex > 0 && tokens[missingIndex - 1] !== null
                ? val - (tokens[missingIndex - 1] as number)
                : undefined;
            pushCandidate(
              val,
              dir === 1
                ? 'Consecutive prime numbers (ascending)'
                : 'Consecutive prime numbers (descending)',
              prevDiff,
            );
          }
        }
      }
    }
  }

  // 5. Cube patterns (works for >= 4 known points, end or interior '?'):
  //    (k + s*x)^3 + c   (e.g. n^3, n^3 - 1 like 7, 26, 63, 124, ? -> 215, n^3 + 1)
  //    and (k + s*x)^3 ± (k + s*x) + c
  if (det.kind === 'numeric' && known.length >= 4) {
    const [x0, y0] = known[0];
    let cubeMatched = false;

    for (const m of [0, 1, -1] as const) {
      if (cubeMatched) break;
      for (const s of [1, -1, 2, -2] as const) {
        if (cubeMatched) break;
        for (let k = -25; k <= 60; k++) {
          const base0 = k + s * x0;
          const c = y0 - (base0 * base0 * base0 + m * base0);
          if (!Number.isFinite(c) || Math.abs(c) > 5000) continue;
          const fits = known.every(([x, y]) => {
            const b = k + s * x;
            return isNearlyEqual(b * b * b + m * b + c, y, 1e-5);
          });
          if (fits) {
            const bt = k + s * missingIndex;
            const val = bt * bt * bt + m * bt + c;
            const prevDiff =
              missingIndex > 0 && tokens[missingIndex - 1] !== null
                ? val - (tokens[missingIndex - 1] as number)
                : undefined;
            const mStr = m === 0 ? '' : m === 1 ? ' + n' : ' - n';
            const cStr =
              isNearlyEqual(c, 0)
                ? ''
                : c > 0
                  ? ` + ${formatNumber(c)}`
                  : ` - ${formatNumber(Math.abs(c))}`;
            pushCandidate(
              val,
              `Cube pattern: n³${mStr}${cStr} (starting at n = ${k}${s === 1 ? '' : `, step ${s}`})`,
              prevDiff,
            );
            cubeMatched = true;
            break;
          }
        }
      }
    }
  }

  // Below rules assume missing term is at the end (most common exam format)
  if (missingIndex === tokens.length - 1 && det.kind === 'numeric') {
    const seq = tokens.slice(0, missingIndex) as number[];

    // 6. Affine recurrence: a[i] = m * a[i-1] + c (requires >= 4 terms)
    if (seq.length >= 4) {
      const d0 = seq[1] - seq[0];
      const d1 = seq[2] - seq[1];
      if (!isNearlyEqual(d0, 0)) {
        const m = d1 / d0;
        const c = seq[1] - m * seq[0];
        let ok = Number.isFinite(m) && Number.isFinite(c);
        for (let i = 1; ok && i < seq.length; i++) {
          if (!isNearlyEqual(m * seq[i - 1] + c, seq[i], 1e-5)) ok = false;
        }
        if (ok) {
          const val = m * seq[seq.length - 1] + c;
          const cStr =
            isNearlyEqual(c, 0)
              ? ''
              : c > 0
                ? ` + ${formatNumber(c)}`
                : ` - ${formatNumber(Math.abs(c))}`;
          pushCandidate(
            val,
            `Recurrence: next = ${formatNumber(m)} × prev${cStr}`,
            val - seq[seq.length - 1],
          );
        }
      }
    }

    // 7. Additive Fibonacci-like: a[i] = a[i-1] + a[i-2] (requires >= 4 terms)
    if (seq.length >= 4) {
      let fibOk = true;
      for (let i = 2; i < seq.length; i++) {
        if (!isNearlyEqual(seq[i], seq[i - 1] + seq[i - 2])) {
          fibOk = false;
          break;
        }
      }
      if (fibOk) {
        const val = seq[seq.length - 1] + seq[seq.length - 2];
        pushCandidate(
          val,
          'Additive recurrence: each term equals the sum of the previous two',
          seq[seq.length - 2],
        );
      }
    }

    // 8. Constant 3rd difference (cubic, requires >= 5 terms)
    if (seq.length >= 5) {
      const d1 = seq.slice(1).map((v, i) => v - seq[i]);
      const d2 = d1.slice(1).map((v, i) => v - d1[i]);
      const d3 = d2.slice(1).map((v, i) => v - d2[i]);
      if (d3.every((v) => isNearlyEqual(v, d3[0], 1e-5))) {
        const nextD2 = d2[d2.length - 1] + d3[0];
        const nextD1 = d1[d1.length - 1] + nextD2;
        const val = seq[seq.length - 1] + nextD1;
        pushCandidate(val, `Constant 3rd difference (${formatNumber(d3[0])})`, nextD1);
      }
    }

    // 9. Interleaved / alternating two arithmetic or geometric sub-series (requires >= 6 terms)
    if (seq.length >= 6) {
      const even = seq.filter((_, i) => i % 2 === 0);
      const odd = seq.filter((_, i) => i % 2 === 1);
      const targetSub = missingIndex % 2 === 0 ? even : odd;
      const otherSub = missingIndex % 2 === 0 ? odd : even;

      const checkSub = (arr: number[]): { next: number; desc: string } | null => {
        if (arr.length < 3) return null;
        const diff = arr[1] - arr[0];
        if (arr.every((v, i) => i === 0 || isNearlyEqual(v - arr[i - 1], diff))) {
          return {
            next: arr[arr.length - 1] + diff,
            desc: `${diff >= 0 ? '+' : ''}${formatNumber(diff)}`,
          };
        }
        if (arr.every((v) => !isNearlyEqual(v, 0))) {
          const ratio = arr[1] / arr[0];
          if (arr.every((v, i) => i === 0 || isNearlyEqual(v / arr[i - 1], ratio, 1e-5))) {
            return {
              next: arr[arr.length - 1] * ratio,
              desc: `×${formatNumber(ratio)}`,
            };
          }
        }
        return null;
      };

      const targetRule = checkSub(targetSub);
      const otherRule = checkSub(otherSub);
      if (targetRule && otherRule) {
        pushCandidate(
          targetRule.next,
          `Alternating series (odd positions ${checkSub(even)?.desc}, even positions ${checkSub(odd)?.desc})`,
        );
      }
    }
  }

  if (candidates.length === 0) return null;

  // Ambiguity guard: if multiple valid rules match and predict DIFFERENT answers, never guess.
  const distinctAnswers = new Set(candidates.map((c) => c.expectedLabel));
  if (distinctAnswers.size > 1) {
    return null;
  }

  // Extra ambiguity guard for 3-term sequences (e.g. "1, 2, 4, ?" could be geometric -> 8 or 2nd-diff -> 7)
  if (known.length === 3 && det.kind === 'numeric') {
    const primary = candidates[0];
    const coeffs = solveLinearSystem3([known[0], known[1], known[2]]);
    if (coeffs) {
      const [a, b, c] = coeffs;
      const quadVal = a * missingIndex * missingIndex + b * missingIndex + c;
      if (!isNearlyEqual(quadVal, primary.expectedValue)) {
        return null;
      }
    }
  }

  return candidates[0];
}

function extractSeriesCandidateFromAnswer(
  extractedAnswer: string,
  kind: 'numeric' | 'letter',
): { value: number; display: string } | null {
  const trimmed = extractedAnswer.trim();
  if (!trimmed || UNREADABLE_RE.test(trimmed)) return null;
  if (/cannot\s+be\s+(?:uniquely\s+)?determined|insufficient\s+information/i.test(trimmed)) {
    return null;
  }

  if (kind === 'numeric') {
    // Reject if the answer just echoes a comma-separated list of 3+ numbers with no isolated final answer
    const afterEq = trimmed.includes('=')
      ? trimmed.slice(trimmed.lastIndexOf('=') + 1).trim()
      : trimmed;
    const numMatches = afterEq.match(/-?\d+(?:\.\d+)?/g);
    if (!numMatches || numMatches.length === 0) return null;
    if (numMatches.length > 2 && /,/.test(afterEq)) {
      // Take the last number if formatted like "2, 6, 12, 20, 30, 42"
      const last = Number(numMatches[numMatches.length - 1]);
      return Number.isFinite(last) ? { value: last, display: formatNumber(last) } : null;
    }
    const candidate = Number(numMatches[numMatches.length - 1]);
    return Number.isFinite(candidate)
      ? { value: candidate, display: formatNumber(candidate) }
      : null;
  }

  // Letter series: look for a standalone single capital letter
  const standalone = trimmed.match(/\b([A-Z])\b/g);
  if (!standalone || standalone.length === 0) return null;
  const ch = standalone[standalone.length - 1];
  return { value: ch.charCodeAt(0) - 65, display: ch };
}

function findFirstBrokenSeriesStep(
  stepsText: string,
  sol: SeriesSolution,
): BrokenStepInfo | undefined {
  if (!stepsText.trim() || sol.kind !== 'numeric') return undefined;
  const lines = stepsText
    .split(/(?:\n+|(?<=[.!?])\s+)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const prevTerm =
    sol.missingIndex > 0 ? sol.tokens[sol.missingIndex - 1] : null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Check explicit arithmetic equations like "30 + 10 = 40" or "30 + 12 = 41"
    const eqMatch = line.match(
      /(-?\d+(?:\.\d+)?)\s*([+\-*×x/])\s*(-?\d+(?:\.\d+)?)\s*=\s*(-?\d+(?:\.\d+)?)/,
    );
    if (eqMatch) {
      const a = Number(eqMatch[1]);
      const op = eqMatch[2];
      const b = Number(eqMatch[3]);
      const claimed = Number(eqMatch[4]);
      const actual =
        op === '+'
          ? a + b
          : op === '-'
            ? a - b
            : op === '/'
              ? b !== 0
                ? a / b
                : NaN
              : a * b;
      if (Number.isFinite(actual) && !isNearlyEqual(actual, claimed)) {
        return {
          stepIndex: i,
          stepText: line,
          brokenClue: `Arithmetic check (${a} ${op} ${b} = ${formatNumber(actual)})`,
          reason: `Step claims ${a} ${op} ${b} = ${claimed}, but it equals ${formatNumber(actual)}.`,
        };
      }
      // Also catch using the wrong increment from the previous known term
      if (
        prevTerm !== null &&
        sol.expectedLastDiff !== undefined &&
        op === '+' &&
        isNearlyEqual(a, prevTerm) &&
        !isNearlyEqual(b, sol.expectedLastDiff)
      ) {
        return {
          stepIndex: i,
          stepText: line,
          brokenClue: sol.patternSummary,
          reason: `Step adds ${formatNumber(b)} to ${formatNumber(prevTerm)}, but the series pattern requires adding ${formatNumber(sol.expectedLastDiff)} (giving ${sol.expectedLabel}).`,
        };
      }
    }

    // Check direct wrong next-term claims
    const nextClaim = line.match(
      /(?:next|missing)\s+(?:number|term)\s*(?:is|=|becomes)\s*(-?\d+(?:\.\d+)?)/i,
    );
    if (nextClaim) {
      const claimed = Number(nextClaim[1]);
      if (Number.isFinite(claimed) && !isNearlyEqual(claimed, sol.expectedValue)) {
        return {
          stepIndex: i,
          stepText: line,
          brokenClue: sol.patternSummary,
          reason: `Step concludes the missing term is ${formatNumber(claimed)}, which breaks the pattern (${sol.expectedLabel}).`,
        };
      }
    }
  }

  return undefined;
}

// ============================================================================
// PART 2: DETERMINISTIC SEATING SOLVER, DIAGRAM BUILDER & VERIFIER
// ============================================================================

const SEATING_HINT_RE =
  /\b(?:sit|sits|sitting|seated|seating|bench|round\s+table|circular\s+table|in\s+a\s+(?:row|line|circle))\b/i;

const NON_PERSON_WORDS = new Set([
  'A',
  'I',
  'An',
  'The',
  'In',
  'On',
  'At',
  'To',
  'Of',
  'If',
  'Is',
  'It',
  'As',
  'By',
  'Or',
  'No',
  'All',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'One',
  'Who',
  'What',
  'Which',
  'Where',
  'How',
  'Find',
  'Give',
  'State',
  'Tell',
  'North',
  'South',
  'East',
  'West',
  'Left',
  'Right',
  'Center',
  'Centre',
  'Middle',
  'End',
  'Ends',
  'Extreme',
  'Immediate',
  'Immediately',
  'Between',
  'Next',
  'Opposite',
  'Facing',
  'Row',
  'Line',
  'Circle',
  'Circular',
  'Table',
  'Bench',
  'Friends',
  'People',
  'Persons',
  'Students',
  'Members',
  'Boys',
  'Girls',
  'Exactly',
  'Only',
  'Neither',
  'Nor',
  'Both',
  'Answer',
  'Seat',
  'Seats',
  'Position',
  'Order',
]);

const ORDINAL_MAP: Record<string, number> = {
  first: 1,
  '1st': 1,
  second: 2,
  '2nd': 2,
  third: 3,
  '3rd': 3,
  fourth: 4,
  '4th': 4,
  fifth: 5,
  '5th': 5,
  sixth: 6,
  '6th': 6,
  seventh: 7,
  '7th': 7,
  eighth: 8,
  '8th': 8,
};

const COUNT_WORD_MAP: Record<string, number> = {
  zero: 0,
  no: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  '0': 0,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
};

function extractPeopleFromSeatingPuzzle(puzzle: string): string[] {
  // 1. Explicit list of single uppercase letters: "A, B, C, D, and E" or "P, Q, R, S, T"
  const singleListRe =
    /\b([A-Z](?:\s*,\s*[A-Z]){2,}(?:\s*,?\s*and\s+[A-Z])?)\b/;
  const singleMatch = puzzle.match(singleListRe);
  if (singleMatch) {
    const items = singleMatch[1]
      .split(/\s*(?:,\s*and\s+|,\s*|\s+and\s+)\s*/)
      .map((s) => s.trim())
      .filter((s) => /^[A-Z]$/.test(s));
    const unique = Array.from(new Set(items));
    if (unique.length >= 3 && unique.length <= 8) return unique;
  }

  // 2. Explicit list of capitalized proper names: "Alice, Bob, Carol, David, and Eve"
  const nameListRe =
    /\b([A-Z][a-z]{1,14}(?:\s*,\s*[A-Z][a-z]{1,14}){2,}(?:\s*,?\s*and\s+[A-Z][a-z]{1,14})?)\b/;
  const nameMatch = puzzle.match(nameListRe);
  if (nameMatch) {
    const items = nameMatch[1]
      .split(/\s*(?:,\s*and\s+|,\s*|\s+and\s+)\s*/)
      .map((s) => s.trim())
      .filter((s) => /^[A-Z][a-z]{1,14}$/.test(s) && !NON_PERSON_WORDS.has(s));
    const unique = Array.from(new Set(items));
    if (unique.length >= 3 && unique.length <= 8) return unique;
  }

  // 3. Fallback: gather repeated capitalized names referenced in seating clauses
  const found = new Set<string>();
  const tokenRe = /\b([A-Z][a-z]{1,14})\b/g;
  let tm: RegExpExecArray | null = tokenRe.exec(puzzle);
  while (tm !== null) {
    if (!NON_PERSON_WORDS.has(tm[1])) found.add(tm[1]);
    tm = tokenRe.exec(puzzle);
  }
  const list = Array.from(found);
  if (list.length >= 3 && list.length <= 8) return list;

  return [];
}

type SeatingConstraint = {
  clueText: string;
  check: (pos: Map<string, number>, n: number) => boolean;
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPersonPattern(people: string[]): string {
  // Sort longest first to avoid prefix collisions
  return [...people]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');
}

function parseSeatingClause(
  clause: string,
  people: string[],
  layout: 'row' | 'circle',
  facing: 'north' | 'south' | 'center' | 'unspecified',
): SeatingConstraint | null {
  const text = clause.trim();
  if (!text) return null;
  const P = buildPersonPattern(people);

  // Direction helper: delta for "k steps to the left/right of Y"
  // Row facing north/unspecified: left = -k, right = +k
  // Row facing south: left = +k, right = -k
  // Circle facing center: immediate left (clockwise) = +k, immediate right (counter-clockwise) = -k
  const dirStep = (side: 'left' | 'right', k: number): number => {
    if (layout === 'circle') {
      return side === 'left' ? k : -k;
    }
    const base = side === 'left' ? -k : k;
    return facing === 'south' ? -base : base;
  };

  // 1. "X sits/is immediately to the left/right of Y" OR "X sits/is to/on the immediate left/right of Y"
  {
    const re = new RegExp(
      `\\b(${P})\\b\\s+(?:sits?|is(?:\\s+seated)?)\\s+(?:(?:immediately|just|directly)\\s+(?:(?:to|on)\\s+the\\s+)?(left|right)|(?:(?:to|on)\\s+the\\s+)?(?:immediate|direct)\\s+(left|right))\\s+of\\s+\\b(${P})\\b`,
      'i',
    );
    const m = text.match(re);
    if (m) {
      const x = people.find((p) => p.toLowerCase() === m[1].toLowerCase()) ?? m[1];
      const side = (m[2] || m[3]).toLowerCase() as 'left' | 'right';
      const y = people.find((p) => p.toLowerCase() === m[4].toLowerCase()) ?? m[4];
      if (x !== y) {
        const delta = dirStep(side, 1);
        return {
          clueText: text,
          check: (pos, n) => {
            const px = pos.get(x)!;
            const py = pos.get(y)!;
            return layout === 'circle'
              ? ((py + delta) % n + n) % n === px
              : py + delta === px;
          },
        };
      }
    }
  }

  // 2. "X sits/is 2nd/second/3rd/third to the left/right of Y"
  {
    const ordKeys = Object.keys(ORDINAL_MAP).join('|');
    const re = new RegExp(
      `\\b(${P})\\b\\s+(?:sits?|is(?:\\s+seated)?)\\s+(${ordKeys})\\s+(?:(?:to|on)\\s+the\\s+)?(left|right)\\s+of\\s+\\b(${P})\\b`,
      'i',
    );
    const m = text.match(re);
    if (m) {
      const x = people.find((p) => p.toLowerCase() === m[1].toLowerCase()) ?? m[1];
      const k = ORDINAL_MAP[m[2].toLowerCase()];
      const side = m[3].toLowerCase() as 'left' | 'right';
      const y = people.find((p) => p.toLowerCase() === m[4].toLowerCase()) ?? m[4];
      if (x !== y && k) {
        const delta = dirStep(side, k);
        return {
          clueText: text,
          check: (pos, n) => {
            const px = pos.get(x)!;
            const py = pos.get(y)!;
            return layout === 'circle'
              ? ((py + delta) % n + n) % n === px
              : py + delta === px;
          },
        };
      }
    }
  }

  // 3. "X sits/is opposite Y" (circle)
  if (layout === 'circle') {
    const re = new RegExp(
      `\\b(${P})\\b\\s+(?:sits?|is(?:\\s+seated)?)\\s+(?:directly\\s+)?(?:opposite(?:\\s+to)?|facing)\\s+\\b(${P})\\b`,
      'i',
    );
    const m = text.match(re);
    if (m) {
      const x = people.find((p) => p.toLowerCase() === m[1].toLowerCase()) ?? m[1];
      const y = people.find((p) => p.toLowerCase() === m[2].toLowerCase()) ?? m[2];
      if (x !== y) {
        return {
          clueText: text,
          check: (pos, n) => n % 2 === 0 && ((pos.get(x)! - pos.get(y)! + n) % n) === n / 2,
        };
      }
    }
  }

  // 4. "Exactly N people sit between X and Y" / "There is/are N person(s) between X and Y"
  {
    const cntKeys = Object.keys(COUNT_WORD_MAP).join('|');
    const re = new RegExp(
      `(?:exactly\\s+|only\\s+|there\\s+(?:is|are)\\s+)?(${cntKeys})\\s+(?:people|persons?|friends?|students?|seats?)\\s+(?:sit|sits|sitting|seated|are)?\\s*between\\s+\\b(${P})\\b\\s+and\\s+\\b(${P})\\b`,
      'i',
    );
    const m = text.match(re);
    if (m) {
      const count = COUNT_WORD_MAP[m[1].toLowerCase()];
      const x = people.find((p) => p.toLowerCase() === m[2].toLowerCase()) ?? m[2];
      const y = people.find((p) => p.toLowerCase() === m[3].toLowerCase()) ?? m[3];
      if (x !== y && count !== undefined) {
        return {
          clueText: text,
          check: (pos, n) => {
            const diff = Math.abs(pos.get(x)! - pos.get(y)!);
            if (layout === 'circle') {
              const cwGap = diff - 1;
              const ccwGap = n - diff - 1;
              return cwGap === count || ccwGap === count;
            }
            return diff - 1 === count;
          },
        };
      }
    }
  }

  // 5. "X sits/is (immediately/directly/exactly) between Y and Z"
  {
    const re = new RegExp(
      `\\b(${P})\\b\\s+(?:sits?|is)\\s+(?:(immediately|directly|right|exactly)\\s+)?between\\s+\\b(${P})\\b\\s+and\\s+\\b(${P})\\b`,
    );
    const m = text.match(re);
    if (m) {
      const x = m[1];
      const strict = Boolean(m[2]);
      const y = m[3];
      const z = m[4];
      if (x !== y && x !== z && y !== z) {
        return {
          clueText: text,
          check: (pos, n) => {
            const px = pos.get(x)!;
            const py = pos.get(y)!;
            const pz = pos.get(z)!;
            if (layout === 'circle') {
              const adjY = Math.abs(px - py) === 1 || Math.abs(px - py) === n - 1;
              const adjZ = Math.abs(px - pz) === 1 || Math.abs(px - pz) === n - 1;
              return adjY && adjZ;
            }
            if (strict) {
              return (
                (py === px - 1 && pz === px + 1) ||
                (pz === px - 1 && py === px + 1)
              );
            }
            return (py < px && px < pz) || (pz < px && px < py);
          },
        };
      }
    }
  }

  // 6. Negative adjacency: "X does not sit next to / is not adjacent to Y" / "X and Y do not sit next to each other / together"
  {
    const re1 = new RegExp(
      `\\b(${P})\\b\\s+(?:does\\s+not\\s+sit|is\\s+not|cannot\\s+sit)\\s+(?:next\\s+to|adjacent\\s+to|beside|an?\\s+(?:immediate\\s+)?neighbou?r\\s+of)\\s+\\b(${P})\\b`,
    );
    const re2 = new RegExp(
      `\\b(${P})\\b\\s+and\\s+\\b(${P})\\b\\s+(?:do\\s+not\\s+sit|are\\s+not|cannot\\s+sit)\\s+(?:next\\s+to\\s+each\\s+other|adjacent|together|neighbou?rs)`,
    );
    const m = text.match(re1) || text.match(re2);
    if (m && m[1] !== m[2]) {
      const x = m[1];
      const y = m[2];
      return {
        clueText: text,
        check: (pos, n) => {
          const diff = Math.abs(pos.get(x)! - pos.get(y)!);
          return layout === 'circle'
            ? diff !== 1 && diff !== n - 1
            : diff !== 1;
        },
      };
    }
  }

  // 7. Positive adjacency: "X sits next to / adjacent to / beside Y" / "X and Y sit together"
  {
    const re1 = new RegExp(
      `\\b(${P})\\b\\s+(?:sits?|is)\\s+(?:next\\s+to|adjacent\\s+to|beside|an?\\s+(?:immediate\\s+)?neighbou?r\\s+of)\\s+\\b(${P})\\b`,
    );
    const re2 = new RegExp(
      `\\b(${P})\\b\\s+and\\s+\\b(${P})\\b\\s+(?:sit|are)\\s+(?:next\\s+to\\s+each\\s+other|adjacent|together|immediate\\s+neighbou?rs)`,
    );
    const m = text.match(re1) || text.match(re2);
    if (m && m[1] !== m[2]) {
      const x = m[1];
      const y = m[2];
      return {
        clueText: text,
        check: (pos, n) => {
          const diff = Math.abs(pos.get(x)! - pos.get(y)!);
          return layout === 'circle'
            ? diff === 1 || diff === n - 1
            : diff === 1;
        },
      };
    }
  }

  // 8. Row-only positional constraints
  if (layout === 'row') {
    // Not at either end
    {
      const re = new RegExp(
        `\\b(${P})\\b\\s+(?:does\\s+not\\s+sit|is\\s+not|cannot\\s+sit)\\s+at\\s+(?:any|either|an?\\s+(?:extreme\\s+)?)?end`,
      );
      const m = text.match(re);
      if (m) {
        const x = m[1];
        return {
          clueText: text,
          check: (pos, n) => {
            const px = pos.get(x)!;
            return px !== 0 && px !== n - 1;
          },
        };
      }
    }

    // Left end / right end
    {
      const re = new RegExp(
        `\\b(${P})\\b\\s+(?:sits?|is)\\s+at\\s+the\\s+(?:extreme\\s+)?(left|right)(?:\\s+end)?`,
      );
      const m = text.match(re);
      if (m) {
        const x = m[1];
        const side = m[2] as 'left' | 'right';
        return {
          clueText: text,
          check: (pos, n) => {
            const target =
              (side === 'left') !== (facing === 'south') ? 0 : n - 1;
            return pos.get(x)! === target;
          },
        };
      }
    }

    // Either extreme end
    {
      const re = new RegExp(
        `\\b(${P})\\b\\s+(?:sits?|is)\\s+at\\s+(?:an\\s+extreme\\s+end|one\\s+of\\s+the\\s+(?:extreme\\s+)?ends|an\\s+end)`,
      );
      const m = text.match(re);
      if (m) {
        const x = m[1];
        return {
          clueText: text,
          check: (pos, n) => {
            const px = pos.get(x)!;
            return px === 0 || px === n - 1;
          },
        };
      }
    }

    // Middle
    {
      const re = new RegExp(
        `\\b(${P})\\b\\s+(?:sits?|is)\\s+(?:in\\s+the\\s+(?:exact\\s+)?middle|at\\s+the\\s+centre|at\\s+the\\s+center)`,
      );
      const m = text.match(re);
      if (m) {
        const x = m[1];
        return {
          clueText: text,
          check: (pos, n) => n % 2 === 1 && pos.get(x)! === Math.floor(n / 2),
        };
      }
    }

    // Fixed ordinal from left/right: "X is 2nd from the left" / "X sits in seat 3"
    {
      const ordKeys = Object.keys(ORDINAL_MAP).join('|');
      const re = new RegExp(
        `\\b(${P})\\b\\s+(?:sits?|is)\\s+(${ordKeys})\\s+from\\s+the\\s+(left|right)(?:\\s+end)?`,
        'i',
      );
      const m = text.match(re);
      if (m) {
        const x = people.find((p) => p.toLowerCase() === m[1].toLowerCase()) ?? m[1];
        const k = ORDINAL_MAP[m[2].toLowerCase()];
        const side = m[3].toLowerCase() as 'left' | 'right';
        if (k) {
          return {
            clueText: text,
            check: (pos, n) => {
              const target =
                (side === 'left') !== (facing === 'south') ? k - 1 : n - k;
              return pos.get(x)! === target;
            },
          };
        }
      }
    }

    // Seat N: "X is in seat 2" / "X sits in position 3"
    {
      const re = new RegExp(
        `\\b(${P})\\b\\s+(?:sits?|is)\\s+(?:in|at)\\s+(?:seat|position)\\s+(\\d+)`,
      );
      const m = text.match(re);
      if (m) {
        const x = m[1];
        const seat = Number(m[2]);
        if (seat >= 1) {
          return {
            clueText: text,
            check: (pos) => pos.get(x)! === seat - 1,
          };
        }
      }
    }

    // General left/right (non-immediate): "X sits to the left/right of Y"
    {
      const re = new RegExp(
        `\\b(${P})\\b\\s+(?:sits?|is)\\s+(?:somewhere\\s+)?to\\s+the\\s+(left|right)\\s+of\\s+\\b(${P})\\b`,
      );
      const m = text.match(re);
      if (m && m[1] !== m[3]) {
        const x = m[1];
        const side = m[2] as 'left' | 'right';
        const y = m[3];
        const wantLess = (side === 'left') !== (facing === 'south');
        return {
          clueText: text,
          check: (pos) =>
            wantLess
              ? pos.get(x)! < pos.get(y)!
              : pos.get(x)! > pos.get(y)!,
        };
      }
    }
  }

  return null;
}

interface SeatingQuestion {
  kind: 'person' | 'count' | 'order' | 'pair';
  evaluate: (arrangement: string[]) => string;
}

function parseSeatingQuestion(
  puzzle: string,
  people: string[],
  layout: 'row' | 'circle',
  facing: 'north' | 'south' | 'center' | 'unspecified',
): SeatingQuestion | null {
  // Isolate the question sentence (prefer last sentence containing '?')
  const sentences = puzzle
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const qSentence =
    [...sentences].reverse().find((s) => s.includes('?')) ||
    sentences[sentences.length - 1] ||
    puzzle;

  const P = buildPersonPattern(people);

  const dirStep = (side: 'left' | 'right', k: number): number => {
    if (layout === 'circle') {
      return side === 'left' ? k : -k;
    }
    const base = side === 'left' ? -k : k;
    return facing === 'south' ? -base : base;
  };

  // 1. "Who sits in the middle?"
  if (/\bmiddle\b|\bcent(?:er|re)\b/i.test(qSentence) && layout === 'row') {
    return {
      kind: 'person',
      evaluate: (arr) =>
        arr.length % 2 === 1 ? arr[Math.floor(arr.length / 2)] : '',
    };
  }

  // 2. "Who sits at the left/right end?"
  {
    const m = qSentence.match(/\b(?:extreme\s+)?(left|right)(?:\s+end)?\b/i);
    // "second from the left" is an ordinal question (rule 8), not an end-seat question.
    if (m && /\bwho\b/i.test(qSentence) && layout === 'row' && !/\b(?:of|from)\b/i.test(qSentence)) {
      const side = m[1].toLowerCase() as 'left' | 'right';
      return {
        kind: 'person',
        evaluate: (arr) =>
          (side === 'left') !== (facing === 'south')
            ? arr[0]
            : arr[arr.length - 1],
      };
    }
  }

  // 3. "Who sits to the immediate left/right of X?"
  {
    const re = new RegExp(
      `(?:immediate(?:ly)?\\s+(?:(?:to|on)\\s+the\\s+)?(left|right)|(?:(?:to|on)\\s+the\\s+)?immediate\\s+(left|right))\\s+of\\s+\\b(${P})\\b`,
      'i',
    );
    const m = qSentence.match(re);
    if (m) {
      const side = (m[1] || m[2]).toLowerCase() as 'left' | 'right';
      const y = people.find((p) => p.toLowerCase() === m[3].toLowerCase()) ?? m[3];
      const delta = dirStep(side, 1);
      return {
        kind: 'person',
        evaluate: (arr) => {
          const idx = arr.indexOf(y);
          if (idx === -1) return '';
          const target =
            layout === 'circle'
              ? ((idx + delta) % arr.length + arr.length) % arr.length
              : idx + delta;
          return target >= 0 && target < arr.length ? arr[target] : '';
        },
      };
    }
  }

  // 4. "Who sits 2nd/3rd to the left/right of X?"
  {
    const ordKeys = Object.keys(ORDINAL_MAP).join('|');
    const re = new RegExp(
      `(${ordKeys})\\s+(?:(?:to|on)\\s+the\\s+)?(left|right)\\s+of\\s+\\b(${P})\\b`,
      'i',
    );
    const m = qSentence.match(re);
    if (m) {
      const k = ORDINAL_MAP[m[1].toLowerCase()];
      const side = m[2].toLowerCase() as 'left' | 'right';
      const y = people.find((p) => p.toLowerCase() === m[3].toLowerCase()) ?? m[3];
      const delta = dirStep(side, k);
      return {
        kind: 'person',
        evaluate: (arr) => {
          const idx = arr.indexOf(y);
          if (idx === -1) return '';
          const target =
            layout === 'circle'
              ? ((idx + delta) % arr.length + arr.length) % arr.length
              : idx + delta;
          return target >= 0 && target < arr.length ? arr[target] : '';
        },
      };
    }
  }

  // 5. "Who sits opposite X?"
  if (layout === 'circle') {
    const re = new RegExp(`(?:opposite(?:\\s+to)?|facing)\\s+\\b(${P})\\b`, 'i');
    const m = qSentence.match(re);
    if (m) {
      const y = people.find((p) => p.toLowerCase() === m[1].toLowerCase()) ?? m[1];
      return {
        kind: 'person',
        evaluate: (arr) => {
          const idx = arr.indexOf(y);
          if (idx === -1 || arr.length % 2 !== 0) return '';
          return arr[(idx + arr.length / 2) % arr.length];
        },
      };
    }
  }

  // 6. "How many people sit between X and Y?"
  {
    const re = new RegExp(
      `how\\s+many\\s+(?:people|persons?|friends?|students?)\\s+(?:sit|are)?\\s*between\\s+\\b(${P})\\b\\s+and\\s+\\b(${P})\\b`,
      'i',
    );
    const m = qSentence.match(re);
    if (m) {
      const x = people.find((p) => p.toLowerCase() === m[1].toLowerCase()) ?? m[1];
      const y = people.find((p) => p.toLowerCase() === m[2].toLowerCase()) ?? m[2];
      return {
        kind: 'count',
        evaluate: (arr) => {
          const ix = arr.indexOf(x);
          const iy = arr.indexOf(y);
          if (ix === -1 || iy === -1) return '';
          const diff = Math.abs(ix - iy);
          const gap = layout === 'circle' ? Math.min(diff, arr.length - diff) - 1 : diff - 1;
          return String(Math.max(0, gap));
        },
      };
    }
  }

  // 7. "Who sits between X and Y?"
  {
    const re = new RegExp(`between\\s+\\b(${P})\\b\\s+and\\s+\\b(${P})\\b`);
    const m = qSentence.match(re);
    if (m && /\bwho\b/i.test(qSentence)) {
      const x = m[1];
      const y = m[2];
      return {
        kind: 'person',
        evaluate: (arr) => {
          const ix = arr.indexOf(x);
          const iy = arr.indexOf(y);
          if (ix === -1 || iy === -1) return '';
          if (layout === 'row' && Math.abs(ix - iy) === 2) {
            return arr[Math.min(ix, iy) + 1];
          }
          if (layout === 'circle') {
            const mid1 = (ix + 1) % arr.length;
            if ((mid1 + 1) % arr.length === iy) return arr[mid1];
            const mid2 = (iy + 1) % arr.length;
            if ((mid2 + 1) % arr.length === ix) return arr[mid2];
          }
          return '';
        },
      };
    }
  }

  // 8. "Who sits 2nd/3rd from the left/right?"
  if (layout === 'row') {
    const ordKeys = Object.keys(ORDINAL_MAP).join('|');
    const re = new RegExp(
      `(${ordKeys})\\s+from\\s+the\\s+(left|right)(?:\\s+end)?`,
      'i',
    );
    const m = qSentence.match(re);
    if (m) {
      const k = ORDINAL_MAP[m[1].toLowerCase()];
      const side = m[2].toLowerCase() as 'left' | 'right';
      return {
        kind: 'person',
        evaluate: (arr) => {
          const idx =
            (side === 'left') !== (facing === 'south') ? k - 1 : arr.length - k;
          return idx >= 0 && idx < arr.length ? arr[idx] : '';
        },
      };
    }
  }

  // 9. "What is the seating order from left to right?"
  if (
    layout === 'row' &&
    /\b(?:order|arrangement|sequence)\b/i.test(qSentence) &&
    /\bleft\s+to\s+right\b/i.test(qSentence)
  ) {
    return {
      kind: 'order',
      evaluate: (arr) => arr.join(', '),
    };
  }

  return null;
}

interface InternalSeatingResult {
  analysis: PuzzleAnalysis;
  people: string[];
  layout: 'row' | 'circle';
  facing: 'north' | 'south' | 'center' | 'unspecified';
  constraints: SeatingConstraint[];
  solutions: string[][];
  question: SeatingQuestion | null;
}

function solveSeatingInternal(puzzle: string): InternalSeatingResult | null {
  if (!SEATING_HINT_RE.test(puzzle)) return null;
  const people = extractPeopleFromSeatingPuzzle(puzzle);
  if (people.length < 3 || people.length > 8) return null;

  const layout: 'row' | 'circle' =
    /\b(?:circle|circular|round\s+table)\b/i.test(puzzle) ? 'circle' : 'row';
  const facing: 'north' | 'south' | 'center' | 'unspecified' =
    layout === 'circle'
      ? 'center'
      : /\bfacing\s+south\b/i.test(puzzle)
        ? 'south'
        : /\bfacing\s+north\b/i.test(puzzle)
          ? 'north'
          : 'unspecified';

  // Split into sentences and sub-clauses separated by ';' or ', and ' / ', while ' / ', but '
  const rawSentences = puzzle
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const SETUP_SENTENCE_RE =
    /\b(?:(?:give|state|write|name|return)\s+(?:your\s+answer|the\s+(?:person|letter|name|order|answer|number|seat))|(?:sit|sits|sitting|seated)\s+(?:in|around|at)\s+a|all\s+(?:of\s+them\s+)?(?:are\s+)?facing\s+(?:the\s+)?(?:center|centre|north|south))\b/i;

  const clauses: string[] = [];
  for (const s of rawSentences) {
    if (s.includes('?')) continue; // Question sentence isn't a constraint clue
    const semiParts = s
      .split(/;\s*/)
      .map((p) => p.replace(/[.]+$/, '').trim())
      .filter(Boolean);
    for (const part of semiParts) {
      if (SETUP_SENTENCE_RE.test(part) && !parseSeatingClause(part, people, layout, facing)) {
        continue;
      }
      const subParts = part
        .split(/,\s+(?:and|but|while)\s+/i)
        .map((p) => p.replace(/[.]+$/, '').trim())
        .filter(Boolean);
      clauses.push(...subParts);
    }
  }

  const constraints: SeatingConstraint[] = [];
  const parsedClues: Array<{ text: string; parsed: boolean }> = [];

  for (const clause of clauses) {
    const parsed = parseSeatingClause(clause, people, layout, facing);
    if (parsed) {
      constraints.push(parsed);
      parsedClues.push({ text: clause, parsed: true });
    } else if (!SETUP_SENTENCE_RE.test(clause)) {
      parsedClues.push({ text: clause, parsed: false });
    }
  }

  if (constraints.length === 0) {
    return {
      analysis: {
        category: 'seating',
        checkable: false,
        reason: 'Could not parse structured seating clues from the prompt.',
      },
      people,
      layout,
      facing,
      constraints,
      solutions: [],
      question: null,
    };
  }

  // Never guess if any genuine clue sentence could not be parsed
  const unparsedClues = parsedClues.filter((c) => !c.parsed);
  if (unparsedClues.length > 0) {
    return {
      analysis: {
        category: 'seating',
        checkable: false,
        reason: `Could not safely parse all seating clues (${unparsedClues.length} unrecognized clue${unparsedClues.length === 1 ? '' : 's'}).`,
      },
      people,
      layout,
      facing,
      constraints,
      solutions: [],
      question: null,
    };
  }

  // Backtracking solver over permutations (pin people[0] at index 0 for circles)
  const n = people.length;
  const solutions: string[][] = [];
  const MAX_SOLUTIONS = 64;
  const used = new Array<boolean>(n).fill(false);
  const current: string[] = new Array<string>(n);
  const posMap = new Map<string, number>();

  const backtrack = (idx: number) => {
    if (solutions.length >= MAX_SOLUTIONS) return;
    if (idx === n) {
      for (const c of constraints) {
        if (!c.check(posMap, n)) return;
      }
      solutions.push([...current]);
      return;
    }

    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      if (layout === 'circle' && idx === 0 && i !== 0) continue;
      used[i] = true;
      current[idx] = people[i];
      posMap.set(people[i], idx);
      backtrack(idx + 1);
      posMap.delete(people[i]);
      used[i] = false;
    }
  };
  backtrack(0);

  if (solutions.length === 0) {
    return {
      analysis: {
        category: 'seating',
        checkable: false,
        reason: 'No seating arrangement satisfies all parsed clues (contradictory clues).',
      },
      people,
      layout,
      facing,
      constraints,
      solutions,
      question: null,
    };
  }

  const diagram: SeatingDiagramData = {
    layout,
    facing,
    people,
    arrangement: solutions[0],
    solutionCount: solutions.length,
    parsedClues,
  };

  const question = parseSeatingQuestion(puzzle, people, layout, facing);
  if (!question) {
    return {
      analysis: {
        category: 'seating',
        checkable: false,
        reason:
          'Built the seating diagram from clues, but could not automatically map the question to a single checkable target.',
        seatingDiagram: diagram,
      },
      people,
      layout,
      facing,
      constraints,
      solutions,
      question: null,
    };
  }

  const allAnswers = Array.from(
    new Set(solutions.map((sol) => question.evaluate(sol)).filter(Boolean)),
  );
  if (allAnswers.length !== 1) {
    return {
      analysis: {
        category: 'seating',
        checkable: false,
        reason:
          allAnswers.length === 0
            ? 'Could not derive a single target seat from the question.'
            : `Clues allow multiple valid answers (${allAnswers.join(' or ')}).`,
        seatingDiagram: diagram,
      },
      people,
      layout,
      facing,
      constraints,
      solutions,
      question,
    };
  }

  const expectedAnswer = allAnswers[0];
  return {
    analysis: {
      category: 'seating',
      checkable: true,
      reason: `Verified deterministically across ${solutions.length} valid arrangement${solutions.length === 1 ? '' : 's'}.`,
      expectedAnswer,
      acceptedAnswers: [expectedAnswer],
      patternSummary: `${layout === 'circle' ? 'Circular table' : 'Linear row'} (${solutions[0].join(' · ')})`,
      seatingDiagram: diagram,
    },
    people,
    layout,
    facing,
    constraints,
    solutions,
    question,
  };
}

function gradeSeatingModelAnswer(
  extractedAnswer: string,
  seating: InternalSeatingResult,
): { status: VerificationStatus; modelAnswer?: string; reason: string } {
  const trimmed = extractedAnswer.trim();
  const expected = seating.analysis.expectedAnswer;
  if (!expected || !seating.question) {
    return {
      status: 'uncheckable',
      modelAnswer: trimmed || undefined,
      reason: seating.analysis.reason,
    };
  }
  if (!trimmed || UNREADABLE_RE.test(trimmed)) {
    return {
      status: 'uncheckable',
      modelAnswer: trimmed || undefined,
      reason: 'Model answer is empty or unreadable.',
    };
  }
  if (/cannot\s+be\s+(?:uniquely\s+)?determined|insufficient/i.test(trimmed)) {
    return {
      status: 'wrong',
      modelAnswer: trimmed,
      reason: `Clues uniquely determine ${expected}, but the model said it could not be determined.`,
    };
  }

  if (seating.question.kind === 'count') {
    const numMatch = trimmed.match(/\b(\d+)\b/);
    const wordMatch = trimmed.match(/\b(zero|one|two|three|four|five|six)\b/i);
    const extracted = numMatch
      ? numMatch[1]
      : wordMatch
        ? String(COUNT_WORD_MAP[wordMatch[1].toLowerCase()])
        : null;
    if (extracted === null) {
      return {
        status: 'uncheckable',
        modelAnswer: trimmed,
        reason: 'Could not extract a numeric count from the model answer.',
      };
    }
    return extracted === expected
      ? {
          status: 'correct',
          modelAnswer: extracted,
          reason: `Matches deterministic seating count (${expected}).`,
        }
      : {
          status: 'wrong',
          modelAnswer: extracted,
          reason: `Model answered ${extracted}, but the clues require ${expected}.`,
        };
  }

  if (seating.question.kind === 'order') {
    const P = buildPersonPattern(seating.people);
    const re = new RegExp(`\\b(${P})\\b`, 'g');
    const seq: string[] = [];
    let m: RegExpExecArray | null = re.exec(trimmed);
    while (m !== null) {
      if (!seq.includes(m[1])) seq.push(m[1]);
      m = re.exec(trimmed);
    }
    if (seq.length !== seating.people.length) {
      return {
        status: 'uncheckable',
        modelAnswer: trimmed,
        reason: 'Could not read a complete seating order from the model answer.',
      };
    }
    const modelOrder = seq.join(', ');
    const validOrders = new Set(seating.solutions.map((s) => s.join(', ')));
    return validOrders.has(modelOrder)
      ? {
          status: 'correct',
          modelAnswer: modelOrder,
          reason: `Order (${modelOrder}) satisfies every seating clue.`,
        }
      : {
          status: 'wrong',
          modelAnswer: modelOrder,
          reason: `Order (${modelOrder}) breaks at least one seating clue; valid order is ${expected}.`,
        };
  }

  // kind === 'person': match mentioned known people in the answer
  const P = buildPersonPattern(seating.people);
  const re = new RegExp(`\\b(${P})\\b`, 'g');
  const mentioned: string[] = [];
  let m: RegExpExecArray | null = re.exec(trimmed);
  while (m !== null) {
    if (!mentioned.includes(m[1])) mentioned.push(m[1]);
    m = re.exec(trimmed);
  }

  if (mentioned.length === 0) {
    return {
      status: 'uncheckable',
      modelAnswer: trimmed,
      reason: 'Could not identify any person from the puzzle in the model answer.',
    };
  }

  // If the answer mentions only one person, grade cleanly; if it says "Person X sits...", take the subject/first person unless it lists everyone
  if (mentioned.length > 2) {
    return {
      status: 'uncheckable',
      modelAnswer: trimmed,
      reason: 'Answer names multiple people without a single clear selection.',
    };
  }

  const chosen = mentioned[0];
  if (chosen === expected) {
    return {
      status: 'correct',
      modelAnswer: chosen,
      reason: `Matches deterministic check (${expected}).`,
    };
  }
  return {
    status: 'wrong',
    modelAnswer: chosen,
    reason: `Model answered ${chosen}, but the seating clues require ${expected}.`,
  };
}

function findFirstBrokenSeatingStep(
  stepsText: string,
  seating: InternalSeatingResult,
): BrokenStepInfo | undefined {
  if (!stepsText.trim() || seating.solutions.length === 0) return undefined;

  const lines = stepsText
    .split(/(?:\n+|(?<=[.!?])\s+)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const P = buildPersonPattern(seating.people);
  const personRe = new RegExp(`\\b(${P})\\b`, 'g');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // 1. Check if this step proposes a complete seating order like "A, B, C, D, E" or "A - B - C - D - E"
    const orderCandidate: string[] = [];
    let pm: RegExpExecArray | null = personRe.exec(line);
    while (pm !== null) {
      if (!orderCandidate.includes(pm[1])) orderCandidate.push(pm[1]);
      pm = personRe.exec(line);
    }
    personRe.lastIndex = 0;

    if (
      orderCandidate.length === seating.people.length &&
      /(?:order|arrangement|row|from\s+left|->|→|-|,)/i.test(line)
    ) {
      const posMap = new Map<string, number>();
      orderCandidate.forEach((p, idx) => posMap.set(p, idx));
      for (const c of seating.constraints) {
        if (!c.check(posMap, seating.people.length)) {
          return {
            stepIndex: i,
            stepText: line,
            brokenClue: c.clueText,
            reason: `Proposed arrangement (${orderCandidate.join(', ')}) breaks the clue "${c.clueText}".`,
          };
        }
      }
    }

    // 2. Check if this step makes an individual seating claim that contradicts ALL valid solutions
    const stepConstraint = parseSeatingClause(
      line,
      seating.people,
      seating.layout,
      seating.facing,
    );
    if (stepConstraint) {
      const consistentWithAny = seating.solutions.some((sol) => {
        const map = new Map<string, number>();
        sol.forEach((p, idx) => map.set(p, idx));
        return stepConstraint.check(map, sol.length);
      });

      if (!consistentWithAny) {
        // Find which clue mentions any of the same people to point out the broken clue clearly
        const linePeople = new Set<string>();
        let lm: RegExpExecArray | null = personRe.exec(line);
        while (lm !== null) {
          linePeople.add(lm[1]);
          lm = personRe.exec(line);
        }
        personRe.lastIndex = 0;

        const relatedClue =
          seating.constraints.find((c) =>
            Array.from(linePeople).some((p) =>
              new RegExp(`\\b${escapeRegExp(p)}\\b`).test(c.clueText),
            ),
          )?.clueText ?? seating.constraints[0]?.clueText ?? 'puzzle clues';

        return {
          stepIndex: i,
          stepText: line,
          brokenClue: relatedClue,
          reason: `This step conflicts with the seating clues (in particular "${relatedClue}").`,
        };
      }
    }
  }

  return undefined;
}

// ============================================================================
// PART 3: DETERMINISTIC DIRECTION, SCHEDULING, AND CAESAR CODING VERIFIERS
// ============================================================================

const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

interface DirectionSolution {
  expectedAnswer: string;
  dx: number;
  dy: number;
  patternSummary: string;
}

function solveDirection(puzzle: string): DirectionSolution | null {
  const legRe =
    /\b(-?\d+(?:\.\d+)?)\s*(?:km|kilometers?|kilometres?|m|meters?|metres?|miles?|mi|units?)\s+(?:due\s+|toward\s+the\s+|towards?\s+the\s+)?(north|south|east|west)\b/gi;
  const legs: Array<{ dist: number; dir: string }> = [];
  let m: RegExpExecArray | null = legRe.exec(puzzle);
  while (m !== null) {
    const dist = Number(m[1]);
    if (Number.isFinite(dist) && dist > 0) {
      legs.push({ dist, dir: m[2].toLowerCase() });
    }
    m = legRe.exec(puzzle);
  }
  if (legs.length < 2) return null;
  if (!/\b(?:direction|compass|from\s+(?:the\s+)?(?:start|starting\s+point|origin|home))\b/i.test(puzzle)) {
    return null;
  }
  // Avoid hijacking puzzles that ask for distance rather than direction
  if (/\bhow\s+far\b|\bshortest\s+distance\b|\btotal\s+distance\b/i.test(puzzle)) {
    return null;
  }

  let dx = 0;
  let dy = 0;
  for (const leg of legs) {
    if (leg.dir === 'north') dy += leg.dist;
    else if (leg.dir === 'south') dy -= leg.dist;
    else if (leg.dir === 'east') dx += leg.dist;
    else if (leg.dir === 'west') dx -= leg.dist;
  }

  const ns = dy > 1e-9 ? 'north' : dy < -1e-9 ? 'south' : '';
  const ew = dx > 1e-9 ? 'east' : dx < -1e-9 ? 'west' : '';
  if (!ns && !ew) return null;
  const expectedAnswer = ns && ew ? `${ns}-${ew}` : ns || ew;
  return {
    expectedAnswer,
    dx,
    dy,
    patternSummary: `Net displacement: x=${formatNumber(dx)}, y=${formatNumber(dy)}`,
  };
}

function normalizeDirectionText(raw: string): string | null {
  const lower = raw.toLowerCase().trim();
  if (!lower || UNREADABLE_RE.test(lower)) return null;
  if (/\b(north[\s-]*east|ne)\b/.test(lower)) return 'north-east';
  if (/\b(north[\s-]*west|nw)\b/.test(lower)) return 'north-west';
  if (/\b(south[\s-]*east|se)\b/.test(lower)) return 'south-east';
  if (/\b(south[\s-]*west|sw)\b/.test(lower)) return 'south-west';
  const card = lower.match(/\b(north|south|east|west)\b/g);
  if (card && card.length > 0) return card[card.length - 1];
  return null;
}

interface SchedulingSolution {
  expectedAnswer: string;
  startDay: string;
  offset: number;
  direction: 'later' | 'earlier';
  patternSummary: string;
}

function solveScheduling(puzzle: string): SchedulingSolution | null {
  const dayRe = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
  const dayMatch = puzzle.match(dayRe);
  if (!dayMatch) return null;

  const offMatch = puzzle.match(
    /\b(\d{1,4})\s+days?\s+(later|after|following|earlier|before|preceding)\b/i,
  );
  if (!offMatch) return null;

  const startIdx = WEEKDAYS.findIndex(
    (d) => d.toLowerCase() === dayMatch[1].toLowerCase(),
  );
  const offset = Number(offMatch[1]);
  if (startIdx < 0 || !Number.isInteger(offset) || offset < 0) return null;

  const rel = offMatch[2].toLowerCase();
  const isLater = rel === 'later' || rel === 'after' || rel === 'following';
  const delta = isLater ? offset : -offset;
  const endIdx = (((startIdx + delta) % 7) + 7) % 7;
  const expectedAnswer = WEEKDAYS[endIdx];
  const op = isLater ? '+' : '-';
  return {
    expectedAnswer,
    startDay: WEEKDAYS[startIdx],
    offset,
    direction: isLater ? 'later' : 'earlier',
    patternSummary: `${WEEKDAYS[startIdx]} ${op} ${offset} mod 7 = ${expectedAnswer}`,
  };
}

interface CodingSolution {
  expectedAnswer: string;
  shift: number;
  sourceWord: string;
  patternSummary: string;
}

function solveCaesarCoding(puzzle: string): CodingSolution | null {
  const exampleMatch = puzzle.match(
    /\b(?:code|cipher|rule|becomes?|written\s+as|coded\s+as|converts?)\b[\s\S]{0,40}?\b([A-Z]{2,12})\b\s+(?:is\s+written\s+as|is\s+coded\s+as|into|becomes|to)\s+\b([A-Z]{2,12})\b/,
  );
  if (!exampleMatch) return null;
  const w1 = exampleMatch[1];
  const c1 = exampleMatch[2];
  if (w1.length !== c1.length) return null;

  const shifts = new Set<number>();
  for (let i = 0; i < w1.length; i++) {
    const s = ((c1.charCodeAt(i) - w1.charCodeAt(i)) % 26 + 26) % 26;
    shifts.add(s);
  }
  if (shifts.size !== 1) return null;
  const shift = Array.from(shifts)[0];
  if (shift === 0) return null;

  const afterExample = puzzle.slice((exampleMatch.index ?? 0) + exampleMatch[0].length);
  const targetMatch = afterExample.match(
    /\b(?:how\s+is|code\s+for|encode|what\s+does|for)\s+\b([A-Z]{2,12})\b/i,
  );
  if (!targetMatch) return null;
  const w2 = targetMatch[1];
  if (!/^[A-Z]{2,12}$/.test(w2)) return null;

  let encoded = '';
  for (let i = 0; i < w2.length; i++) {
    encoded += String.fromCharCode(((w2.charCodeAt(i) - 65 + shift) % 26) + 65);
  }
  return {
    expectedAnswer: encoded,
    shift,
    sourceWord: w2,
    patternSummary: `Constant Caesar shift (+${shift} mod 26): ${w2} -> ${encoded}`,
  };
}

// ============================================================================
// PUBLIC API
// ============================================================================

export function analyzePuzzle(puzzle: string): PuzzleAnalysis {
  // Check Seating first when seating cues are explicit
  const seating = solveSeatingInternal(puzzle);
  if (seating) {
    return seating.analysis;
  }

  // Check Series
  const seriesDet = detectSeries(puzzle);
  if (seriesDet) {
    const sol = solveNumericSeries(seriesDet);
    if (sol) {
      return {
        category: 'series',
        checkable: true,
        reason: `Solved deterministically: ${sol.patternSummary}.`,
        expectedAnswer: sol.expectedLabel,
        acceptedAnswers: [sol.expectedLabel],
        patternSummary: sol.patternSummary,
      };
    }
    return {
      category: 'series',
      checkable: false,
      reason: 'Detected a sequence, but it does not match a verified deterministic progression.',
    };
  }

  // Check Direction
  const dirSol = solveDirection(puzzle);
  if (dirSol) {
    return {
      category: 'direction',
      checkable: true,
      reason: `Solved deterministically: ${dirSol.patternSummary}.`,
      expectedAnswer: dirSol.expectedAnswer,
      acceptedAnswers: [dirSol.expectedAnswer],
      patternSummary: dirSol.patternSummary,
    };
  }

  // Check Scheduling
  const schedSol = solveScheduling(puzzle);
  if (schedSol) {
    return {
      category: 'scheduling',
      checkable: true,
      reason: `Solved deterministically: ${schedSol.patternSummary}.`,
      expectedAnswer: schedSol.expectedAnswer,
      acceptedAnswers: [schedSol.expectedAnswer],
      patternSummary: schedSol.patternSummary,
    };
  }

  // Check Letter-shift Coding
  const codingSol = solveCaesarCoding(puzzle);
  if (codingSol) {
    return {
      category: 'coding',
      checkable: true,
      reason: `Solved deterministically: ${codingSol.patternSummary}.`,
      expectedAnswer: codingSol.expectedAnswer,
      acceptedAnswers: [codingSol.expectedAnswer],
      patternSummary: codingSol.patternSummary,
    };
  }

  return {
    category: 'other',
    checkable: false,
    reason: 'Automatic verifier supports Series, Seating, Direction, Scheduling, and Caesar Coding puzzles.',
  };
}

export function verifyModelResponse(
  puzzle: string,
  modelRawOutput: string,
): ModelVerificationResult {
  const parsed = parseReasoningOutput(modelRawOutput);
  const stepsToInspect = parsed.structured
    ? parsed.sections.STEPS
    : parsed.rawText;

  // 1. Seating verification
  const seating = solveSeatingInternal(puzzle);
  if (seating) {
    const brokenStep = findFirstBrokenSeatingStep(stepsToInspect, seating);
    if (!seating.analysis.checkable) {
      return {
        category: 'seating',
        status: 'uncheckable',
        label: 'Could not check',
        modelAnswer: parsed.extractedAnswer,
        reason: seating.analysis.reason,
        brokenStep,
      };
    }
    const graded = gradeSeatingModelAnswer(parsed.extractedAnswer, seating);
    return {
      category: 'seating',
      status: graded.status,
      label:
        graded.status === 'correct'
          ? 'Correct'
          : graded.status === 'wrong'
            ? 'Wrong'
            : 'Could not check',
      expectedAnswer: seating.analysis.expectedAnswer,
      modelAnswer: graded.modelAnswer,
      reason: graded.reason,
      brokenStep: graded.status === 'wrong' ? brokenStep : undefined,
    };
  }

  // 2. Series verification
  const seriesDet = detectSeries(puzzle);
  if (seriesDet) {
    const sol = solveNumericSeries(seriesDet);
    if (!sol) {
      return {
        category: 'series',
        status: 'uncheckable',
        label: 'Could not check',
        modelAnswer: parsed.extractedAnswer,
        reason: 'Could not identify a unique verified rule for this series.',
      };
    }
    const candidate = extractSeriesCandidateFromAnswer(
      parsed.extractedAnswer,
      sol.kind,
    );
    const brokenStep = findFirstBrokenSeriesStep(stepsToInspect, sol);

    if (!candidate) {
      return {
        category: 'series',
        status: 'uncheckable',
        label: 'Could not check',
        expectedAnswer: sol.expectedLabel,
        modelAnswer: parsed.extractedAnswer,
        reason: 'Model answer could not be read as a valid series term.',
        brokenStep,
      };
    }

    const expectedCompare =
      sol.kind === 'letter'
        ? (((Math.round(sol.expectedValue) % 26) + 26) % 26)
        : sol.expectedValue;
    const isCorrect = isNearlyEqual(candidate.value, expectedCompare);

    return {
      category: 'series',
      status: isCorrect ? 'correct' : 'wrong',
      label: isCorrect ? 'Correct' : 'Wrong',
      expectedAnswer: sol.expectedLabel,
      modelAnswer: candidate.display,
      reason: isCorrect
        ? `Matches ${sol.patternSummary} (${sol.expectedLabel}).`
        : `Model answered ${candidate.display}, but ${sol.patternSummary} gives ${sol.expectedLabel}.`,
      brokenStep: isCorrect ? undefined : brokenStep,
    };
  }

  // 3. Direction verification
  const dirSol = solveDirection(puzzle);
  if (dirSol) {
    const modelDir = normalizeDirectionText(parsed.extractedAnswer);
    if (!modelDir) {
      return {
        category: 'direction',
        status: 'uncheckable',
        label: 'Could not check',
        expectedAnswer: dirSol.expectedAnswer,
        modelAnswer: parsed.extractedAnswer,
        reason: 'Model answer could not be read as a compass direction.',
      };
    }
    const isCorrect = modelDir === dirSol.expectedAnswer;
    return {
      category: 'direction',
      status: isCorrect ? 'correct' : 'wrong',
      label: isCorrect ? 'Correct' : 'Wrong',
      expectedAnswer: dirSol.expectedAnswer,
      modelAnswer: modelDir,
      reason: isCorrect
        ? `Matches ${dirSol.patternSummary} (${dirSol.expectedAnswer}).`
        : `Model answered ${modelDir}, but ${dirSol.patternSummary} gives ${dirSol.expectedAnswer}.`,
    };
  }

  // 4. Scheduling verification
  const schedSol = solveScheduling(puzzle);
  if (schedSol) {
    const foundDays = parsed.extractedAnswer.match(
      /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
    );
    if (!foundDays || foundDays.length === 0) {
      return {
        category: 'scheduling',
        status: 'uncheckable',
        label: 'Could not check',
        expectedAnswer: schedSol.expectedAnswer,
        modelAnswer: parsed.extractedAnswer,
        reason: 'Model answer could not be read as a day of the week.',
      };
    }
    const modelDay =
      WEEKDAYS.find(
        (d) => d.toLowerCase() === foundDays[foundDays.length - 1].toLowerCase(),
      ) ?? foundDays[foundDays.length - 1];
    const isCorrect = modelDay.toLowerCase() === schedSol.expectedAnswer.toLowerCase();
    return {
      category: 'scheduling',
      status: isCorrect ? 'correct' : 'wrong',
      label: isCorrect ? 'Correct' : 'Wrong',
      expectedAnswer: schedSol.expectedAnswer,
      modelAnswer: modelDay,
      reason: isCorrect
        ? `Matches ${schedSol.patternSummary}.`
        : `Model answered ${modelDay}, but ${schedSol.patternSummary}.`,
    };
  }

  // 5. Caesar letter-shift Coding verification
  const codingSol = solveCaesarCoding(puzzle);
  if (codingSol) {
    const re = new RegExp(`\\b([A-Z]{${codingSol.sourceWord.length}})\\b`, 'g');
    const matches = parsed.extractedAnswer.toUpperCase().match(re);
    if (!matches || matches.length === 0) {
      return {
        category: 'coding',
        status: 'uncheckable',
        label: 'Could not check',
        expectedAnswer: codingSol.expectedAnswer,
        modelAnswer: parsed.extractedAnswer,
        reason: `Model answer could not be read as a ${codingSol.sourceWord.length}-letter encoded word.`,
      };
    }
    const modelWord = matches[matches.length - 1];
    const isCorrect = modelWord === codingSol.expectedAnswer;
    return {
      category: 'coding',
      status: isCorrect ? 'correct' : 'wrong',
      label: isCorrect ? 'Correct' : 'Wrong',
      expectedAnswer: codingSol.expectedAnswer,
      modelAnswer: modelWord,
      reason: isCorrect
        ? `Matches ${codingSol.patternSummary}.`
        : `Model answered ${modelWord}, but ${codingSol.patternSummary}.`,
    };
  }

  return {
    category: 'other',
    status: 'uncheckable',
    label: 'Could not check',
    modelAnswer: parsed.extractedAnswer,
    reason: 'Automatic verifier supports Series, Seating, Direction, Scheduling, and Caesar Coding puzzles.',
  };
}

export function analyzeAndVerify(
  puzzle: string,
  baseRawOutput: string,
  fineTunedRawOutput: string,
): CombinedVerification {
  return {
    analysis: analyzePuzzle(puzzle),
    base: verifyModelResponse(puzzle, baseRawOutput),
    fineTuned: verifyModelResponse(puzzle, fineTunedRawOutput),
  };
}
