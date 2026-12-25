import { HEADINGS } from './reasoning.ts';

export interface ExamplePuzzle {
  id: string;
  title: string;
  topic: string;
  puzzle: string;
}

export interface SamplePair {
  base: string;
  fineTuned: string;
}

function buildStructured(
  facts: string,
  goal: string,
  model: string,
  steps: string,
  check: string,
  answer: string,
): string {
  const values = [facts, goal, model, steps, check, answer];
  return HEADINGS.map((h, i) => `${h}: ${values[i]}`).join('\n');
}

export const EXAMPLE_PUZZLES: ExamplePuzzle[] = [
  {
    id: 'age-algebra',
    title: 'Age ratio in 12 years',
    topic: 'Linear algebra',
    puzzle:
      'Alice is 3 times as old as Ben. In 12 years, Alice will be twice as old as Ben. How old is Alice now? Give your answer in years.',
  },
  {
    id: 'train-platform',
    title: 'Train crossing a platform',
    topic: 'Kinematics',
    puzzle:
      'A train is 150 m long. It passes a stationary pole in 10 seconds at constant speed. The train then crosses a 300 m long platform. How long does it take to cross the platform completely? Give your answer in seconds.',
  },
  {
    id: 'knights-knaves',
    title: 'Truth-tellers and liars',
    topic: 'Logic',
    puzzle:
      "Every islander either always tells the truth or always lies. Person A says: 'Person B is a liar.' Person B says: 'Person A and I are the same type.' What are Person A and Person B? State the type of each person.",
  },
  {
    id: 'clock-angle',
    title: 'Clock hands at 3:15',
    topic: 'Geometry',
    puzzle:
      'Consider a standard 12-hour analogue clock with continuous hand movement. The time is 3:15. What is the smaller angle between the hour hand and the minute hand? Give your answer in degrees.',
  },
  {
    id: 'handshakes',
    title: 'Meeting handshakes',
    topic: 'Combinatorics',
    puzzle:
      'Six people attend a small meeting. Every person shakes hands exactly once with every other person. No one shakes hands with themselves. How many handshakes happen in total? Give your answer as a whole number.',
  },
  {
    id: 'number-series',
    title: 'Quadratic number series',
    topic: 'Series',
    puzzle:
      'Find the next number in the series: 2, 6, 12, 20, 30, ?. Give your answer as a whole number.',
  },
  {
    id: 'seating-row',
    title: 'Five friends in a row',
    topic: 'Seating',
    puzzle:
      'Five friends A, B, C, D, and E sit in a row facing north. A sits at the left end. B sits to the immediate right of A. E sits at the right end. C sits between B and D. Who sits in the middle? Give the person letter.',
  },
];

/**
 * Hand-written illustrative sample outputs used ONLY when the user explicitly
 * enables Sample Mode (displayed with a prominent SAMPLE DATA banner).
 * Never used silently as a fallback for live model errors.
 */
export const SAMPLE_OUTPUTS: Record<string, SamplePair> = {
  [EXAMPLE_PUZZLES[0].puzzle]: {
    base: buildStructured(
      'Alice is 3 times Ben, and in 12 years Alice is 2 times Ben.',
      "Find Alice's current age.",
      'Set Ben = x, Alice = 3x, then 3x + 12 = 2x + 12.',
      'Subtract 2x from both sides: x + 12 = 12, or try Ben = 6, Alice = 18; in 12 years 30 and 18. Try Ben = 12, Alice = 24.',
      '24 + 12 = 36, which is close to twice 12.',
      '24 years',
    ),
    fineTuned: buildStructured(
      'Let A = Alice now, B = Ben now. A = 3B. In 12 years: A + 12 = 2(B + 12).',
      "Find Alice's current age A in years.",
      'Two linear equations in two unknowns (A and B).',
      'Substitute A = 3B into the second equation: 3B + 12 = 2B + 24. Subtract 2B and 12: B = 12. Then A = 3 * 12 = 36.',
      'Now: 36 = 3 * 12. In 12 years: Alice is 48 and Ben is 24, and 48 = 2 * 24.',
      '36 years',
    ),
  },
  [EXAMPLE_PUZZLES[1].puzzle]: {
    base: buildStructured(
      'Train length 150 m, pole time 10 s, platform length 300 m.',
      'Time to cross the 300 m platform.',
      'Speed = 150 / 10 = 15 m/s; time = platform length / speed.',
      'Divide 300 m by 15 m/s to get 20 seconds.',
      '15 * 20 = 300 m.',
      '20 seconds',
    ),
    fineTuned: buildStructured(
      'Train length = 150 m. Time to pass pole = 10 s. Platform length = 300 m. Constant speed.',
      'Find the time to cross the platform completely.',
      'Speed = train length / pole time. Total distance to clear platform = train length + platform length.',
      'Speed = 150 m / 10 s = 15 m/s. Total distance = 150 m + 300 m = 450 m. Time = 450 m / 15 m/s = 30 s.',
      'At 15 m/s for 30 s, the front travels 450 m, so the rear clears the 300 m platform.',
      '30 seconds',
    ),
  },
  [EXAMPLE_PUZZLES[2].puzzle]: {
    base: buildStructured(
      'A says B lies. B says A and B are the same type.',
      'Find whether A and B tell the truth or lie.',
      'If A and B are both liars, B saying they are the same type fits.',
      'Assume both lie, then A calling B a liar would be true, which contradicts. Assume both tell the truth.',
      'Both telling the truth matches B.',
      'Both A and B tell the truth',
    ),
    fineTuned: buildStructured(
      'Every islander always tells the truth (T) or always lies (L). A claims "B is L". B claims "A and B have the same type".',
      'Determine the type of Person A and Person B.',
      'Exhaustive case analysis on A being T or L.',
      'Case 1: A is L. Then A\'s statement ("B is L") is false, so B must be T. If B is T, B\'s claim ("same type") must be true, contradicting A=L and B=T. Case 2: A is T. Then B is L. B\'s claim ("same type") is false, consistent with B being L.',
      'A=T makes "B is L" true; B=L makes "same type" false. Both statements hold.',
      'Person A tells the truth, Person B lies',
    ),
  },
  [EXAMPLE_PUZZLES[3].puzzle]: {
    base: buildStructured(
      'Standard 12-hour clock showing 3:15.',
      'Find the smaller angle between the hands.',
      'At 3:15, both the hour hand and the minute hand point at the 3.',
      'Angle between 3 and 3 is 0 degrees.',
      '3 is at 90 degrees and 15 minutes is at 90 degrees.',
      '0 degrees',
    ),
    fineTuned: buildStructured(
      '12-hour analogue clock with continuous hand motion. Time is 3:15.',
      'Find the smaller angle between the hour and minute hands in degrees.',
      'Minute hand angle = 6 * minutes. Hour hand angle = 30 * hours + 0.5 * minutes.',
      'Minute hand: 6 * 15 = 90 degrees. Hour hand: 30 * 3 + 0.5 * 15 = 90 + 7.5 = 97.5 degrees. Difference = |97.5 - 90| = 7.5 degrees.',
      'In 15 minutes (1/4 hour), the hour hand moves 1/4 of 30 degrees = 7.5 degrees past 3.',
      '7.5 degrees',
    ),
  },
  [EXAMPLE_PUZZLES[4].puzzle]: {
    base: buildStructured(
      '6 people shake hands once with every other person.',
      'Count total handshakes.',
      'Multiply 6 people by 5 other people.',
      '6 * 5 = 30 handshakes.',
      'Each of the 6 people shakes 5 hands.',
      '30',
    ),
    fineTuned: buildStructured(
      '6 people at a meeting. Each distinct unordered pair shakes hands once; no self-handshakes.',
      'Find the total number of handshakes.',
      'Combinations of 2 from n: n(n - 1) / 2.',
      'With n = 6: 6 * 5 / 2 = 30 / 2 = 15.',
      'Listing sequentially: 5 + 4 + 3 + 2 + 1 = 15.',
      '15',
    ),
  },
  [EXAMPLE_PUZZLES[5].puzzle]: {
    base: buildStructured(
      'Sequence is 2, 6, 12, 20, 30, ?.',
      'Find the next number.',
      'Add 10 to the last number because the previous step added 10.',
      'The last difference is 30 - 20 = 10.\nNext term: 30 + 10 = 40.',
      '40 follows 30.',
      '40',
    ),
    fineTuned: buildStructured(
      'Sequence: 2, 6, 12, 20, 30, ?.',
      'Find the 6th term in the series.',
      'Inspect first differences: 4, 6, 8, 10 (constant second difference of +2).',
      'First differences increase by 2 each step: 6 - 2 = 4, 12 - 6 = 6, 20 - 12 = 8, 30 - 20 = 10.\nNext difference is 10 + 2 = 12.\nNext term: 30 + 12 = 42.',
      'Formula n(n + 1): 1*2=2, 2*3=6, 3*4=12, 4*5=20, 5*6=30, 6*7=42.',
      '42',
    ),
  },
  [EXAMPLE_PUZZLES[6].puzzle]: {
    base: buildStructured(
      'Five friends A, B, C, D, E sit in a row facing north. A is at the left end, B is right of A, E is at the right end, C is between B and D.',
      'Find who sits in the middle.',
      'Place A, B, D, C, E in order from left to right.',
      'A sits at the left end and B sits to the immediate right of A.\nPlace D in the middle so order from left to right is A, B, D, C, E.\nThus D is in seat 3.',
      'E is at the right end.',
      'D',
    ),
    fineTuned: buildStructured(
      '5 friends (A, B, C, D, E) in a row facing north. A at seat 1 (left end). B immediately right of A (seat 2). E at seat 5 (right end). C between B and D.',
      'Find the person in seat 3 (the middle).',
      'Assign seats 1 to 5 left-to-right.',
      'Seat 1 is A (left end).\nSeat 2 is B (immediate right of A).\nSeat 5 is E (right end).\nFor C to sit between B (seat 2) and D, C must be in seat 3 and D in seat 4, giving order A, B, C, D, E.',
      'Check all clues on A, B, C, D, E: A is left end, B is immediate right of A, E is right end, C is between B and D. Middle seat 3 is C.',
      'C',
    ),
  },
};

/**
 * Hand-written illustrative clue-removal sample responses keyed by the exact
 * puzzle text produced when one clue is switched off from the 5 examples.
 */
export const SAMPLE_ABLATED_OUTPUTS: Record<string, SamplePair> = {
  // Age puzzle without clue 1 ("Alice is 3 times as old as Ben.")
  'In 12 years, Alice will be twice as old as Ben. How old is Alice now? Give your answer in years.': {
    base: buildStructured(
      'In 12 years Alice will be twice as old as Ben.',
      'Find Alice now.',
      'Assume Ben is 12 now so Alice is 36.',
      'If B = 12 then A + 12 = 48 = 2(24).',
      'Matches the 12-year ratio.',
      '36 years',
    ),
    fineTuned: buildStructured(
      'Only one relation is given: A + 12 = 2(B + 12), so A = 2B + 12.',
      "Find Alice's current age A.",
      'One linear equation with two unknowns (A and B).',
      'Without a second condition linking A and B now, infinitely many pairs satisfy A = 2B + 12 (for example B = 1, A = 14 or B = 12, A = 36).',
      'Cannot uniquely determine A from a single equation.',
      'Cannot be uniquely determined (missing current age relation)',
    ),
  },
  // Age puzzle without clue 2 ("In 12 years, Alice will be twice as old as Ben.")
  'Alice is 3 times as old as Ben. How old is Alice now? Give your answer in years.': {
    base: buildStructured(
      'Alice is 3 times as old as Ben.',
      'Find Alice now.',
      'Pick Ben = 10.',
      '3 * 10 = 30.',
      '30 is 3 times 10.',
      '30 years',
    ),
    fineTuned: buildStructured(
      'A = 3B, and no numerical age or future relation is provided.',
      "Find Alice's current age A.",
      'One equation with two unknowns.',
      'A = 3B allows any positive B (e.g., B = 5 gives A = 15; B = 12 gives A = 36).',
      'Insufficient information to find a unique number.',
      'Cannot be uniquely determined (missing second condition)',
    ),
  },
  // Train puzzle without clue 1 ("A train is 150 m long.")
  'It passes a stationary pole in 10 seconds at constant speed. The train then crosses a 300 m long platform. How long does it take to cross the platform completely? Give your answer in seconds.': {
    base: buildStructured(
      'Passes pole in 10 s; platform is 300 m long.',
      'Find crossing time.',
      'Speed = 300 / 10 = 30 m/s.',
      '300 / 30 = 10 seconds plus 10 seconds = 20 seconds.',
      'Estimate 20 seconds.',
      '20 seconds',
    ),
    fineTuned: buildStructured(
      'Pole time = 10 s, platform length = 300 m, train length L is unknown.',
      'Find time to cross platform.',
      'Speed = L / 10, so crossing time = (L + 300) / (L / 10) = 10 + 3000 / L.',
      'Because L is not given, the time 10 + 3000 / L depends on the unknown train length L.',
      'Different values of L yield different times (e.g., L=100 gives 40 s; L=150 gives 30 s).',
      'Cannot be determined without the train length',
    ),
  },
  // Train puzzle without clue 2 ("It passes a stationary pole in 10 seconds at constant speed.")
  'A train is 150 m long. The train then crosses a 300 m long platform. How long does it take to cross the platform completely? Give your answer in seconds.': {
    base: buildStructured(
      'Train 150 m, platform 300 m.',
      'Find time.',
      'Total distance 450 m; assume speed 15 m/s.',
      '450 / 15 = 30 seconds.',
      'Assumed 15 m/s.',
      '30 seconds',
    ),
    fineTuned: buildStructured(
      'Train length = 150 m, platform length = 300 m. Speed is not provided.',
      'Find crossing time.',
      'Time = (150 + 300) / v = 450 / v.',
      'Without the speed v (or time to pass a pole), 450 / v cannot be evaluated numerically.',
      'Distance alone does not determine time.',
      'Cannot be determined without the train speed',
    ),
  },
  // Train puzzle without clue 3 ("The train then crosses a 300 m long platform.")
  'A train is 150 m long. It passes a stationary pole in 10 seconds at constant speed. How long does it take to cross the platform completely? Give your answer in seconds.': {
    base: buildStructured(
      'Train 150 m passes pole in 10 s.',
      'Find platform crossing time.',
      'Speed is 15 m/s.',
      '150 / 15 = 10 seconds.',
      'Matches pole time.',
      '10 seconds',
    ),
    fineTuned: buildStructured(
      'Train length = 150 m, pole time = 10 s, speed = 15 m/s. Platform length P is missing.',
      'Find crossing time.',
      'Time = (150 + P) / 15.',
      'Speed is 15 m/s, but without platform length P the total crossing distance is unknown.',
      'Needs P to calculate (150 + P) / 15.',
      'Cannot be determined without the platform length',
    ),
  },
  // Knights & knaves without clue 1 ("Every islander either always tells the truth or always lies.")
  "Person A says: 'Person B is a liar.' Person B says: 'Person A and I are the same type.' What are Person A and Person B? State the type of each person.": {
    base: buildStructured(
      'A says B lies. B says A and B are the same type.',
      'Find types of A and B.',
      'Assume standard knights and knaves.',
      'A tells the truth and B lies.',
      'Fits the usual puzzle.',
      'Person A tells the truth, Person B lies',
    ),
    fineTuned: buildStructured(
      'A calls B a liar; B claims they are the same type. No rule states that every person must always tell the truth or always lie.',
      'Determine the type of Person A and Person B.',
      'Without the binary truth-teller/liar constraint, speakers could tell the truth sometimes and lie other times.',
      'If people are not restricted to always-truth or always-lie, multiple assignments are possible (e.g., an inconsistent speaker).',
      'The domain rule is required to force a unique solution.',
      'Cannot be uniquely determined without the always-truth or always-lie rule',
    ),
  },
  // Knights & knaves without clue 2 (A's statement)
  "Every islander either always tells the truth or always lies. Person B says: 'Person A and I are the same type.' What are Person A and Person B? State the type of each person.": {
    base: buildStructured(
      'B says A and B are the same type.',
      'Find types of A and B.',
      'If B tells the truth, both tell the truth.',
      'Both A and B tell the truth.',
      'Consistent with B.',
      'Both A and B tell the truth',
    ),
    fineTuned: buildStructured(
      'Islanders are T or L. Only B speaks: "A and B are the same type."',
      'Find types of A and B.',
      'Check both cases for B.',
      'If B is T, then A is also T. If B is L, then A and B must differ, so A is T. Thus A must be T, while B can be either T or L.',
      'Both (A=T, B=T) and (A=T, B=L) satisfy B\'s statement.',
      'Person A tells the truth; Person B cannot be uniquely determined',
    ),
  },
  // Knights & knaves without clue 3 (B's statement)
  "Every islander either always tells the truth or always lies. Person A says: 'Person B is a liar.' What are Person A and Person B? State the type of each person.": {
    base: buildStructured(
      'Islanders always tell the truth or always lie. A says B is a liar.',
      'Find types of A and B.',
      'Assume A tells the truth.',
      'If A tells the truth, B is a liar.',
      'Matches A.',
      'Person A tells the truth, Person B lies',
    ),
    fineTuned: buildStructured(
      'Islanders are T or L. Only A speaks: "B is L".',
      'Find types of A and B.',
      'Case analysis on A.',
      'If A is T, then B is L. If A is L, then A\'s statement is false so B is T. Both (A=T, B=L) and (A=L, B=T) are consistent.',
      'Without B\'s statement, we only know A and B are opposite types.',
      'Cannot be uniquely determined (A and B are opposite types)',
    ),
  },
  // Clock angle without clue 1 (continuous movement)
  'The time is 3:15. What is the smaller angle between the hour hand and the minute hand? Give your answer in degrees.': {
    base: buildStructured(
      'Time is 3:15.',
      'Find smaller angle.',
      'Both hands point to 3.',
      '90 - 90 = 0 degrees.',
      'Hands overlap at 3.',
      '0 degrees',
    ),
    fineTuned: buildStructured(
      'Time is 3:15 on a standard clock.',
      'Find smaller angle between hour and minute hands.',
      'Minute angle = 6 * 15 = 90 deg; hour angle = 30 * 3 + 0.5 * 15 = 97.5 deg.',
      'Difference = 97.5 - 90 = 7.5 degrees.',
      'Hour hand advances a quarter of 30 degrees past 3.',
      '7.5 degrees',
    ),
  },
  // Clock angle without clue 2 ("The time is 3:15.")
  'Consider a standard 12-hour analogue clock with continuous hand movement. What is the smaller angle between the hour hand and the minute hand? Give your answer in degrees.': {
    base: buildStructured(
      'Standard 12-hour analogue clock.',
      'Find angle between hands.',
      'Assume 3:00.',
      '3 * 30 = 90 degrees.',
      'Right angle at 3:00.',
      '90 degrees',
    ),
    fineTuned: buildStructured(
      'Standard 12-hour analogue clock with continuous hands, but no specific time is given.',
      'Find the smaller angle between hour and minute hands.',
      'Angle = |30H - 5.5M| (or 360 minus that if > 180).',
      'Because neither the hour H nor minute M is specified, the angle can be any value from 0 to 180 degrees.',
      'Time is required to compute a specific angle.',
      'Cannot be determined without the time',
    ),
  },
  // Handshakes without clue 1 ("Six people attend a small meeting.")
  'Every person shakes hands exactly once with every other person. No one shakes hands with themselves. How many handshakes happen in total? Give your answer as a whole number.': {
    base: buildStructured(
      'Every person shakes hands once with every other person.',
      'Find total handshakes.',
      'Assume 6 people.',
      '6 * 5 / 2 = 15.',
      '15 handshakes.',
      '15',
    ),
    fineTuned: buildStructured(
      'Each distinct pair of attendees shakes hands once; no self-handshakes. Total number of people n is missing.',
      'Find total handshakes.',
      'Combinations n(n - 1) / 2.',
      'Without the number of people n, the total n(n - 1) / 2 cannot be evaluated to a single number.',
      'Different group sizes produce different counts.',
      'Cannot be determined without the number of people',
    ),
  },
  // Handshakes without clue 2 ("Every person shakes hands exactly once with every other person.")
  'Six people attend a small meeting. No one shakes hands with themselves. How many handshakes happen in total? Give your answer as a whole number.': {
    base: buildStructured(
      'Six people at a meeting, no self-handshakes.',
      'Count total handshakes.',
      'Assume everyone shakes hands once.',
      '6 * 5 / 2 = 15.',
      'Standard handshake formula gives 15.',
      '15',
    ),
    fineTuned: buildStructured(
      '6 people attend; no one shakes hands with themselves. No rule specifies how many pairs actually shake hands.',
      'Find total handshakes.',
      'Unconstrained count between 0 and many handshakes.',
      'Without stating that every pair shakes hands exactly once, people could shake hands zero times, some pairs only, or multiple times.',
      'Cannot deduce a single count from group size alone.',
      'Cannot be determined without the handshake rule',
    ),
  },
  // Handshakes without clue 3 ("No one shakes hands with themselves.")
  'Six people attend a small meeting. Every person shakes hands exactly once with every other person. How many handshakes happen in total? Give your answer as a whole number.': {
    base: buildStructured(
      '6 people shake hands with every other person.',
      'Count handshakes.',
      '6 * 5 = 30.',
      '30 handshakes.',
      'Each person shakes 5 hands.',
      '30',
    ),
    fineTuned: buildStructured(
      '6 people; each shakes hands once with every other person.',
      'Count distinct handshakes.',
      'Unordered pairs among 6 people: 6 * 5 / 2.',
      '6 * 5 / 2 = 15 (the phrase "every other person" already excludes self-handshakes).',
      '5 + 4 + 3 + 2 + 1 = 15.',
      '15',
    ),
  },
};

export function lookupSampleResult(puzzle: string): SamplePair | null {
  const normalized = puzzle.trim().replace(/\s+/g, ' ');
  for (const [key, value] of Object.entries(SAMPLE_OUTPUTS)) {
    if (key.trim().replace(/\s+/g, ' ') === normalized) {
      return value;
    }
  }
  for (const [key, value] of Object.entries(SAMPLE_ABLATED_OUTPUTS)) {
    if (key.trim().replace(/\s+/g, ' ') === normalized) {
      return value;
    }
  }
  return null;
}
