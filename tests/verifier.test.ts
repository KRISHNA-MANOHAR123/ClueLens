import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzePuzzle,
  verifyModelResponse,
  analyzeAndVerify,
} from '../shared/verifier.ts';
import { routePuzzle } from '../shared/router.ts';
import { EXAMPLE_PUZZLES, lookupSampleResult } from '../shared/examples.ts';
import { buildChartsFromResults } from '../src/landing/chartsData.ts';

test('Series verifier solves arithmetic, geometric, quadratic, affine, Fibonacci, alternating, and letter series', () => {
  // Arithmetic
  const arith = analyzePuzzle('Find the next number in the series: 4, 9, 14, 19, 24, ?');
  assert.equal(arith.category, 'series');
  assert.equal(arith.checkable, true);
  assert.equal(arith.expectedAnswer, '29');

  // Geometric with interior missing term
  const geom = analyzePuzzle('What is the missing term in the sequence 3, 9, ?, 81, 243?');
  assert.equal(geom.category, 'series');
  assert.equal(geom.checkable, true);
  assert.equal(geom.expectedAnswer, '27');

  // Constant 2nd difference (quadratic)
  const quad = analyzePuzzle('Find the next number in the series: 2, 6, 12, 20, 30, ?');
  assert.equal(quad.category, 'series');
  assert.equal(quad.checkable, true);
  assert.equal(quad.expectedAnswer, '42');

  // Affine recurrence: next = 2 * prev + 1
  const affine = analyzePuzzle('Find the next term: 5, 11, 23, 47, ?');
  assert.equal(affine.category, 'series');
  assert.equal(affine.checkable, true);
  assert.equal(affine.expectedAnswer, '95');

  // Fibonacci-like additive
  const fib = analyzePuzzle('What comes next in the series: 1, 1, 2, 3, 5, 8, ?');
  assert.equal(fib.category, 'series');
  assert.equal(fib.checkable, true);
  assert.equal(fib.expectedAnswer, '13');

  // Alternating interleaved sub-series
  const alt = analyzePuzzle('Find the next number in the sequence: 2, 10, 4, 20, 6, 30, ?');
  assert.equal(alt.category, 'series');
  assert.equal(alt.checkable, true);
  assert.equal(alt.expectedAnswer, '8');

  // Letter series (+2, +3, +4, +5, +6 -> U)
  const letters = analyzePuzzle('Find the next letter in the series: A, C, F, J, O, ?');
  assert.equal(letters.category, 'series');
  assert.equal(letters.checkable, true);
  assert.equal(letters.expectedAnswer, 'U');
});

test('Series verifier grades correct, wrong (with broken step highlight), and unreadable answers', () => {
  const puzzle = 'Find the next number in the series: 2, 6, 12, 20, 30, ?';

  // Correct structured answer
  const correctRes = verifyModelResponse(
    puzzle,
    'FACTS: Terms are 2, 6, 12, 20, 30.\nGOAL: Find the next term.\nMODEL: 2nd difference = +2.\nSTEPS: Differences are 4, 6, 8, 10, so next is 12. 30 + 12 = 42.\nCHECK: 6 * 7 = 42.\nANSWER: 42',
  );
  assert.equal(correctRes.status, 'correct');
  assert.equal(correctRes.label, 'Correct');
  assert.equal(correctRes.brokenStep, undefined);

  // Wrong answer with detectable broken step (wrong increment 30 + 10 = 40)
  const wrongRes = verifyModelResponse(
    puzzle,
    'FACTS: Terms are 2, 6, 12, 20, 30.\nGOAL: Find next number.\nMODEL: Constant jump.\nSTEPS: Last difference was 10.\n30 + 10 = 40.\nCHECK: 40.\nANSWER: 40',
  );
  assert.equal(wrongRes.status, 'wrong');
  assert.equal(wrongRes.label, 'Wrong');
  assert.equal(wrongRes.expectedAnswer, '42');
  assert.equal(wrongRes.modelAnswer, '40');
  assert.ok(wrongRes.brokenStep, 'Expected brokenStep to identify the faulty 30 + 10 = 40 step');
  assert.match(wrongRes.brokenStep.stepText, /30 \+ 10 = 40/);

  // Wrong arithmetic inside step
  const badMathRes = verifyModelResponse(
    puzzle,
    'FACTS: Series.\nGOAL: Next term.\nMODEL: Diff.\nSTEPS: 30 + 12 = 41.\nCHECK: Done.\nANSWER: 41',
  );
  assert.equal(badMathRes.status, 'wrong');
  assert.ok(badMathRes.brokenStep);
  assert.match(badMathRes.brokenStep.reason, /equals 42/);

  // Unreadable / empty / Not Specified answers -> Could not check
  for (const unreadable of [
    '',
    'ANSWER: Not Specified',
    'FACTS: x\nGOAL: y\nMODEL: z\nSTEPS: hmm\nCHECK: ?\nANSWER: ???',
    'The pattern looks very interesting and mysterious indeed.',
  ]) {
    const res = verifyModelResponse(puzzle, unreadable);
    assert.equal(res.status, 'uncheckable', `Expected uncheckable for: ${unreadable}`);
    assert.equal(res.label, 'Could not check');
  }

  // Unsolvable arbitrary sequence -> Could not check
  const unsolvable = verifyModelResponse(
    'Find the next number in the series: 3, 19, 4, 102, 7, ?',
    'ANSWER: 55',
  );
  assert.equal(unsolvable.category, 'series');
  assert.equal(unsolvable.status, 'uncheckable');
  assert.equal(unsolvable.label, 'Could not check');
});

test('Seating verifier solves linear rows, builds diagram, grades answers, and highlights broken step', () => {
  const puzzle =
    'Five friends A, B, C, D, and E sit in a row facing north. A sits at the left end. B sits immediately to the right of A. E sits at the right end. D sits immediately to the left of E. Who sits in the middle?';

  const analysis = analyzePuzzle(puzzle);
  assert.equal(analysis.category, 'seating');
  assert.equal(analysis.checkable, true);
  assert.equal(analysis.expectedAnswer, 'C');
  assert.ok(analysis.seatingDiagram);
  assert.equal(analysis.seatingDiagram.layout, 'row');
  assert.equal(analysis.seatingDiagram.facing, 'north');
  assert.deepEqual(analysis.seatingDiagram.arrangement, ['A', 'B', 'C', 'D', 'E']);
  assert.equal(analysis.seatingDiagram.solutionCount, 1);

  // Correct answer
  const ok = verifyModelResponse(
    puzzle,
    'FACTS: Row of 5 facing north.\nGOAL: Find middle person.\nMODEL: 5 slots.\nSTEPS: A is seat 1, B is seat 2, E is seat 5, D is seat 4, so C is seat 3.\nCHECK: A, B, C, D, E.\nANSWER: C',
  );
  assert.equal(ok.status, 'correct');
  assert.equal(ok.label, 'Correct');
  assert.equal(ok.brokenStep, undefined);

  // Wrong answer with broken seating order in STEPS
  const wrongOrder = verifyModelResponse(
    puzzle,
    'FACTS: Five friends.\nGOAL: Middle.\nMODEL: Row.\nSTEPS: Place A at the left end and E at the right end.\nThe row order from left to right is A, B, D, C, E.\nTherefore D sits in the middle.\nCHECK: Done.\nANSWER: D',
  );
  assert.equal(wrongOrder.status, 'wrong');
  assert.equal(wrongOrder.label, 'Wrong');
  assert.equal(wrongOrder.expectedAnswer, 'C');
  assert.equal(wrongOrder.modelAnswer, 'D');
  assert.ok(wrongOrder.brokenStep, 'Expected brokenStep to catch invalid order A, B, D, C, E');
  assert.match(wrongOrder.brokenStep.stepText, /A, B, D, C, E/);
  assert.match(wrongOrder.brokenStep.brokenClue, /D sits immediately to the left of E/i);

  // Unreadable seating answers -> Could not check
  for (const unreadable of [
    '',
    'ANSWER: Not Specified',
    'ANSWER: Maybe one of the friends',
    'ANSWER: A, B, C, D',
  ]) {
    const res = verifyModelResponse(puzzle, unreadable);
    assert.equal(res.status, 'uncheckable', `Expected uncheckable for: ${unreadable}`);
    assert.equal(res.label, 'Could not check');
  }
});

test('Seating verifier supports named people, order questions, and circular tables', () => {
  // Named people with negative adjacency and order question
  const namedPuzzle =
    'Four friends Alice, Bob, Carol, and David sit in a row facing north. Alice sits at the left end. David sits at the right end. Carol does not sit next to Alice. What is the seating order from left to right?';
  const namedAnalysis = analyzePuzzle(namedPuzzle);
  assert.equal(namedAnalysis.category, 'seating');
  assert.equal(namedAnalysis.checkable, true);
  assert.equal(namedAnalysis.expectedAnswer, 'Alice, Bob, Carol, David');
  assert.deepEqual(namedAnalysis.seatingDiagram?.arrangement, [
    'Alice',
    'Bob',
    'Carol',
    'David',
  ]);

  assert.equal(
    verifyModelResponse(namedPuzzle, 'ANSWER: Alice, Bob, Carol, David').status,
    'correct',
  );
  assert.equal(
    verifyModelResponse(namedPuzzle, 'ANSWER: Alice, Carol, Bob, David').status,
    'wrong',
  );
  assert.equal(
    verifyModelResponse(namedPuzzle, 'ANSWER: Alice and Bob').status,
    'uncheckable',
  );

  // Circular 4-person table
  const circlePuzzle =
    'Four friends P, Q, R, and S sit around a circular table facing the center. Q sits immediately to the left of P. S sits immediately to the right of P. Who sits opposite P?';
  const circleAnalysis = analyzePuzzle(circlePuzzle);
  assert.equal(circleAnalysis.category, 'seating');
  assert.equal(circleAnalysis.checkable, true);
  assert.equal(circleAnalysis.expectedAnswer, 'R');
  assert.equal(circleAnalysis.seatingDiagram?.layout, 'circle');
  assert.equal(verifyModelResponse(circlePuzzle, 'ANSWER: R').status, 'correct');
  assert.equal(verifyModelResponse(circlePuzzle, 'ANSWER: Q').status, 'wrong');
});

test('Seating verifier returns Could not check on contradictory, underconstrained, or non-seating puzzles', () => {
  // Contradictory clues
  const contradictory =
    'Four friends A, B, C, and D sit in a row facing north. A sits at the left end. A sits at the right end. Who sits in the middle?';
  const contraRes = verifyModelResponse(contradictory, 'ANSWER: B');
  assert.equal(contraRes.category, 'seating');
  assert.equal(contraRes.status, 'uncheckable');
  assert.equal(contraRes.label, 'Could not check');

  // Underconstrained clues (multiple possible answers for left end)
  const underconstrained =
    'Four friends A, B, C, and D sit in a row facing north. A sits next to B. Who sits at the left end?';
  const underRes = verifyModelResponse(underconstrained, 'ANSWER: A');
  assert.equal(underRes.category, 'seating');
  assert.equal(underRes.status, 'uncheckable');
  assert.equal(underRes.label, 'Could not check');

  // Non-Series / Non-Seating puzzle (Age word problem)
  const ageRes = verifyModelResponse(
    'Today, Maya is three times as old as Liam. In 12 years, Maya will be twice as old as Liam. How old is Maya today?',
    'ANSWER: 36',
  );
  assert.equal(ageRes.category, 'other');
  assert.equal(ageRes.status, 'uncheckable');
  assert.equal(ageRes.label, 'Could not check');
});

test('Built-in Series and Seating sample examples verify Base as Wrong with broken step and Fine-tuned as Correct', () => {
  const seriesEx = EXAMPLE_PUZZLES.find((e) => e.id === 'number-series');
  assert.ok(seriesEx, 'number-series example must exist');
  const seriesPair = lookupSampleResult(seriesEx.puzzle);
  assert.ok(seriesPair, 'number-series sample output must exist');
  const seriesCheck = analyzeAndVerify(
    seriesEx.puzzle,
    seriesPair.base,
    seriesPair.fineTuned,
  );
  assert.equal(seriesCheck.analysis.checkable, true);
  assert.equal(seriesCheck.base.status, 'wrong');
  assert.ok(seriesCheck.base.brokenStep, 'Base sample should highlight broken series step');
  assert.equal(seriesCheck.fineTuned.status, 'correct');

  const seatingEx = EXAMPLE_PUZZLES.find((e) => e.id === 'seating-row');
  assert.ok(seatingEx, 'seating-row example must exist');
  const seatingPair = lookupSampleResult(seatingEx.puzzle);
  assert.ok(seatingPair, 'seating-row sample output must exist');
  const seatingCheck = analyzeAndVerify(
    seatingEx.puzzle,
    seatingPair.base,
    seatingPair.fineTuned,
  );
  assert.equal(seatingCheck.analysis.checkable, true);
  assert.ok(seatingCheck.analysis.seatingDiagram);
  assert.deepEqual(seatingCheck.analysis.seatingDiagram.arrangement, ['A', 'B', 'C', 'D', 'E']);
  assert.equal(seatingCheck.base.status, 'wrong');
  assert.ok(seatingCheck.base.brokenStep, 'Base sample should highlight broken seating step');
  assert.equal(seatingCheck.fineTuned.status, 'correct');
});

test('Landing chartsData never fabricates figures when results.json is empty and plots measured rows when present', () => {
  const emptyCharts = buildChartsFromResults([]);
  assert.ok(emptyCharts.length >= 2);
  for (const chart of emptyCharts) {
    assert.equal(chart.measured, false);
    assert.equal(chart.labels.length, 0);
    assert.match(chart.miniTag, /not measured yet/i);
    assert.ok(chart.kpis.every((k) => /not measured yet/i.test(k.val)));
  }

  const measuredCharts = buildChartsFromResults([
    { metric: 'Exact Match', model: 'Base Qwen3-1.7B', value: '52%', dataset: 'Series' },
    { metric: 'Exact Match', model: 'Fine-Tuned Adapter', value: '76%', dataset: 'Series' },
  ]);
  assert.equal(measuredCharts[0].measured, true);
  assert.deepEqual(measuredCharts[0].seriesA, [52]);
  assert.deepEqual(measuredCharts[0].seriesB, [76]);
  assert.equal(measuredCharts[0].kpis[2].val, '+24%');
});

test('Verifier handles letter series A, C, F, J, ?, prime numbers, and cube patterns (right & wrong answers)', () => {
  // 1. Letter series: A, C, F, J, ? -> O
  const letterPuzzle = 'Find the next letter: A, C, F, J, ?';
  const letterAnalysis = analyzePuzzle(letterPuzzle);
  assert.equal(letterAnalysis.category, 'series');
  assert.equal(letterAnalysis.checkable, true);
  assert.equal(letterAnalysis.expectedAnswer, 'O');
  assert.equal(verifyModelResponse(letterPuzzle, 'ANSWER: O').label, 'Correct');
  assert.equal(verifyModelResponse(letterPuzzle, 'ANSWER: N').label, 'Wrong');
  assert.equal(verifyModelResponse(letterPuzzle, 'ANSWER: Not Specified').label, 'Could not check');

  // 2. Prime numbers: 2, 3, 5, 7, 11, ? -> 13 (and interior missing prime)
  const primePuzzle = 'Find the next number in the series: 2, 3, 5, 7, 11, ?';
  const primeAnalysis = analyzePuzzle(primePuzzle);
  assert.equal(primeAnalysis.category, 'series');
  assert.equal(primeAnalysis.checkable, true);
  assert.equal(primeAnalysis.expectedAnswer, '13');
  assert.equal(verifyModelResponse(primePuzzle, 'ANSWER: 13').label, 'Correct');
  assert.equal(verifyModelResponse(primePuzzle, 'ANSWER: 12').label, 'Wrong');

  const interiorPrime = analyzePuzzle('Missing term: 2, 3, ?, 7, 11');
  assert.equal(interiorPrime.checkable, true);
  assert.equal(interiorPrime.expectedAnswer, '5');

  // 3. Cube patterns: 7, 26, 63, 124, ? -> 215 (n^3 - 1)
  const cubePuzzle = 'What comes next: 7, 26, 63, 124, ?';
  const cubeAnalysis = analyzePuzzle(cubePuzzle);
  assert.equal(cubeAnalysis.category, 'series');
  assert.equal(cubeAnalysis.checkable, true);
  assert.equal(cubeAnalysis.expectedAnswer, '215');
  assert.equal(verifyModelResponse(cubePuzzle, 'ANSWER: 215').label, 'Correct');
  const wrongCube = verifyModelResponse(cubePuzzle, 'ANSWER: 216');
  assert.equal(wrongCube.status, 'wrong');
  assert.equal(wrongCube.label, 'Wrong');

  // Additional cube forms: pure cubes (n^3) and n^3 - n
  assert.equal(analyzePuzzle('1, 8, 27, 64, ?').expectedAnswer, '125');
  assert.equal(analyzePuzzle('0, 6, 24, 60, ?').expectedAnswer, '120');
});

test('Verifier handles circular seating with second-to-the-left and immediate-right clues, plus ambiguous puzzles', () => {
  // 6-person circular table facing center (clockwise: A, F, C, D, E, B)
  // Check clues:
  // - C sits second to the left of A (A=0 -> C=2)
  // - B sits to the immediate right of A (A=0 -> B=5)
  // - D sits opposite A (A=0 -> D=3)
  // - E sits to the immediate left of D (D=3 -> E=4)
  // Remaining seat 1 must be F!
  // Question: Who sits to the immediate right of C? (C=2 -> right is 1 -> F)
  const circlePuzzle =
    'Six friends A, B, C, D, E, and F sit around a circular table facing the center. C sits second to the left of A. B sits to the immediate right of A. D sits opposite A. E sits to the immediate left of D. Who sits to the immediate right of C?';

  const analysis = analyzePuzzle(circlePuzzle);
  assert.equal(analysis.category, 'seating');
  assert.equal(analysis.checkable, true);
  assert.equal(analysis.expectedAnswer, 'F');
  assert.equal(analysis.seatingDiagram?.layout, 'circle');
  assert.equal(analysis.seatingDiagram?.solutionCount, 1);

  assert.equal(verifyModelResponse(circlePuzzle, 'ANSWER: F').label, 'Correct');
  const wrongCircle = verifyModelResponse(circlePuzzle, 'ANSWER: D');
  assert.equal(wrongCircle.status, 'wrong');
  assert.equal(wrongCircle.label, 'Wrong');

  // Ambiguous circular seating: several answers fit the clues -> Could not check
  const ambiguousCircle =
    'Six friends A, B, C, D, E, and F sit around a circular table facing the center. C sits second to the left of A. B sits to the immediate right of A. Who sits opposite A?';
  const ambCircleAnalysis = analyzePuzzle(ambiguousCircle);
  assert.equal(ambCircleAnalysis.category, 'seating');
  assert.equal(ambCircleAnalysis.checkable, false);
  const ambCircleRes = verifyModelResponse(ambiguousCircle, 'ANSWER: D');
  assert.equal(ambCircleRes.status, 'uncheckable');
  assert.equal(ambCircleRes.label, 'Could not check');

  // Ambiguous short series: 1, 2, 4, ? (could be ×2 -> 8 or +1,+2,+3 -> 7) -> Could not check
  const ambSeries = verifyModelResponse('Find the next number: 1, 2, 4, ?', 'ANSWER: 8');
  assert.equal(ambSeries.category, 'series');
  assert.equal(ambSeries.status, 'uncheckable');
  assert.equal(ambSeries.label, 'Could not check');

  // Ambiguous 3-term prime/Fibonacci series: 2, 3, 5, ? -> Could not check
  const ambPrimeFib = verifyModelResponse('Find the next number: 2, 3, 5, ?', 'ANSWER: 7');
  assert.equal(ambPrimeFib.status, 'uncheckable');
  assert.equal(ambPrimeFib.label, 'Could not check');
});

test('"second from the left" is not read as the left end', () => {
  const p =
    'A, B, C, D and E sit in a row facing north. B is at the left end. C is immediately right of B. E is at the right end. D is not adjacent to E. Who is second from the left?';
  const r = analyzeAndVerify(p, 'ANSWER: B', 'ANSWER: C');
  assert.equal(r.base.status, 'wrong');
  assert.equal(r.fineTuned.status, 'correct');
});

test('Direction verifier checks compass directions and rejects distance questions', () => {
  const p =
    'A student walks 5 km north, then turns and walks 3 km east. In which direction is the student from the starting point?';
  const analysis = analyzePuzzle(p);
  assert.equal(analysis.category, 'direction');
  assert.equal(analysis.checkable, true);
  assert.equal(analysis.expectedAnswer, 'north-east');

  assert.equal(verifyModelResponse(p, 'ANSWER: north-east').status, 'correct');
  assert.equal(verifyModelResponse(p, 'ANSWER: NE').status, 'correct');
  assert.equal(verifyModelResponse(p, 'ANSWER: south-west').status, 'wrong');
  assert.equal(verifyModelResponse(p, 'ANSWER: unknown').status, 'uncheckable');

  const distQ = 'A student walks 3 km north and 4 km east. How far is the student from the start?';
  assert.equal(analyzePuzzle(distQ).category, 'other');
});

test('Scheduling verifier checks modulo-7 weekday offsets (later & earlier)', () => {
  const later =
    'A project review is scheduled on Monday. The follow-up meeting is exactly 10 days later. On which day of the week is the follow-up meeting?';
  const a1 = analyzePuzzle(later);
  assert.equal(a1.category, 'scheduling');
  assert.equal(a1.expectedAnswer, 'Thursday');
  assert.equal(verifyModelResponse(later, 'ANSWER: Thursday').status, 'correct');
  assert.equal(verifyModelResponse(later, 'ANSWER: Friday').status, 'wrong');

  const earlier =
    'If the workshop falls on Tuesday, what day of the week is 9 days preceding the workshop?';
  const a2 = analyzePuzzle(earlier);
  assert.equal(a2.category, 'scheduling');
  assert.equal(a2.expectedAnswer, 'Sunday');
  assert.equal(verifyModelResponse(earlier, 'ANSWER: Sunday').status, 'correct');
});

test('Caesar coding verifier checks constant letter shifts and rejects inconsistent ciphers', () => {
  const p = 'In a certain code, CAT is written as DBU. How is DOG written in that code?';
  const a = analyzePuzzle(p);
  assert.equal(a.category, 'coding');
  assert.equal(a.checkable, true);
  assert.equal(a.expectedAnswer, 'EPH');
  assert.equal(verifyModelResponse(p, 'ANSWER: EPH').status, 'correct');
  assert.equal(verifyModelResponse(p, 'ANSWER: FQI').status, 'wrong');

  // Non-constant shift -> Could not check
  const bad = 'In a certain code, CAT is written as DBV. How is DOG written in that code?';
  assert.equal(analyzePuzzle(bad).checkable, false);
  assert.equal(verifyModelResponse(bad, 'ANSWER: EPH').label, 'Could not check');
});

test('Router routes validation-selected types and defaults unknown types to base', () => {
  assert.equal(routePuzzle('Find the next number: 2, 4, 6, 8, ?').selectedModel, 'v3');
  assert.equal(
    routePuzzle('A student walks 3 km north, then 4 km east. In which direction is the student from the starting point?').selectedModel,
    'v3',
  );
  assert.equal(
    routePuzzle('A meeting is on Monday. Another is 10 days later. Which day of the week is it?').selectedModel,
    'v3',
  );
  assert.equal(
    routePuzzle('In a certain code, CAT is written as DBU. How is DOG written in that code?').selectedModel,
    'v3',
  );
  assert.equal(
    routePuzzle('Alice is twice as old as Bob. What is the age of Alice?').selectedModel,
    'base',
  );
  assert.equal(routePuzzle('Who wrote Hamlet?').category, 'other');
});

