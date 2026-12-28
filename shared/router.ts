import { analyzePuzzle, type PuzzleCategory } from './verifier.ts';

export type RoutedModel = 'base' | 'v3';

export interface RouteDecision {
  category: PuzzleCategory;
  selectedModel: RoutedModel;
  label: string;
  reason: string;
}

/**
 * Chosen strictly from validation set (data/val.jsonl) accuracy:
 *   Scheduling: v3 (100.0% vs Base 90.0%)
 *   Direction:  v3 (100.0% vs Base 67.5%)
 *   Seating:    v3 (100.0% vs Base 30.0%)
 *   Series:     v3 (97.5% vs Base 65.0%)
 *   Coding:     v3 (70.0% vs Base 22.5%)
 *   Other / unknown types always fall back to Base.
 *
 * Mirror of eval_results/routing.json.
 */
export const ROUTE_TABLE: Record<PuzzleCategory, RoutedModel> = {
  series: 'v3',
  seating: 'v3',
  direction: 'v3',
  scheduling: 'v3',
  coding: 'v3',
  other: 'base',
};

export function routePuzzle(puzzle: string): RouteDecision {
  const analysis = analyzePuzzle(puzzle);
  const selectedModel = ROUTE_TABLE[analysis.category] ?? 'base';
  if (selectedModel === 'v3') {
    return {
      category: analysis.category,
      selectedModel: 'v3',
      label: 'Answered by: Fine-tuned v3',
      reason: `Validation-selected router assigns ${analysis.category} puzzles to v3.`,
    };
  }
  return {
    category: analysis.category,
    selectedModel: 'base',
    label: 'Answered by: Base Qwen3-1.7B',
    reason:
      analysis.category === 'other'
        ? 'Unknown puzzle type — routed to Base Qwen3-1.7B.'
        : `Validation-selected router assigns ${analysis.category} puzzles to Base Qwen3-1.7B.`,
  };
}
