import { z } from 'zod';
import { sanitizeModelText } from '../shared/reasoning.ts';

export const MIN_PUZZLE_LENGTH = 1;
export const MAX_PUZZLE_LENGTH = 2000;

export const DISALLOWED_CONTROL_CHAR_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

export const solveRequestSchema = z
  .object({
    puzzle: z
      .string({
        error: 'Puzzle text must be a string.',
      })
      .max(MAX_PUZZLE_LENGTH, {
        error: `Puzzle must be at most ${MAX_PUZZLE_LENGTH} characters.`,
      })
      .refine((val) => !DISALLOWED_CONTROL_CHAR_RE.test(val), {
        error: 'Puzzle contains unsupported control characters.',
      })
      .transform((val) => val.trim())
      .refine((val) => val.length >= MIN_PUZZLE_LENGTH, {
        error: 'Enter a puzzle of 1 to 2000 characters.',
      }),
  })
  .strict();

export type SolveRequest = z.infer<typeof solveRequestSchema>;

const rawModelOutputsSchema = z
  .object({
    base: z.string(),
    fineTuned: z.string(),
  })
  .strict();

export interface ValidatedModelOutput {
  base: string;
  fineTuned: string;
}

export function validateAndCapModelOutput(
  candidate: unknown,
): ValidatedModelOutput {
  const parsed = rawModelOutputsSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new Error('INVALID_MODEL_RESPONSE');
  }
  return {
    base: sanitizeModelText(parsed.data.base),
    fineTuned: sanitizeModelText(parsed.data.fineTuned),
  };
}

export const resultRowSchema = z
  .object({
    model: z.string().min(1).max(200),
    metric: z.string().min(1).max(200),
    value: z.union([z.string().max(200), z.number().finite()]),
  })
  .strict();

export const resultsFileSchema = z
  .object({
    rows: z.array(resultRowSchema).max(500),
  })
  .strict();

export type ResultsFile = z.infer<typeof resultsFileSchema>;
