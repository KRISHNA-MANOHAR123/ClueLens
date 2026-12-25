import { lookupSampleResult } from '../../shared/examples.ts';
import type { HealthApiResponse, ResultsApiResponse } from '../types.ts';

export class ApiClientError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
  }
}

export interface SolveApiResponse {
  base: string;
  fineTuned: string;
}

export async function fetchHealth(
  signal?: AbortSignal,
): Promise<HealthApiResponse> {
  const response = await fetch('/api/health', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    throw new ApiClientError('Could not reach ClueLens server.', response.status);
  }
  return (await response.json()) as HealthApiResponse;
}

export async function fetchResults(
  signal?: AbortSignal,
): Promise<ResultsApiResponse> {
  const response = await fetch('/api/results', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    throw new ApiClientError('Could not load evaluation results.', response.status);
  }
  return (await response.json()) as ResultsApiResponse;
}

export async function solveLivePuzzle(
  puzzle: string,
  signal?: AbortSignal,
): Promise<SolveApiResponse> {
  const response = await fetch('/api/solve', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ puzzle }),
    signal,
  });

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const serverMessage =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof (payload as { error: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : 'The model request could not be completed.';
    throw new ApiClientError(serverMessage, response.status);
  }

  if (
    !payload ||
    typeof payload !== 'object' ||
    typeof (payload as { base?: unknown }).base !== 'string' ||
    typeof (payload as { fineTuned?: unknown }).fineTuned !== 'string'
  ) {
    throw new ApiClientError(
      'The server returned an unexpected response format.',
      502,
    );
  }

  return {
    base: (payload as { base: string }).base,
    fineTuned: (payload as { fineTuned: string }).fineTuned,
  };
}

export function solveSamplePuzzle(puzzle: string): SolveApiResponse {
  const sample = lookupSampleResult(puzzle);
  if (!sample) {
    throw new ApiClientError(
      'Sample Mode only includes the 5 example puzzles and their single-clue removal previews. Switch to Live Model to run custom text.',
      400,
    );
  }
  return sample;
}
