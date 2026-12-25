import type { ResultRow } from '../types.ts';

type ExtendedResultRow = ResultRow & { dataset?: string; notes?: string };

export type ChartKind =
  | 'dumbbell-lift'
  | 'epoch-ribbon'
  | 'radial-ease'
  | 'radar-mastery';

export interface ChartKpi {
  label: string;
  val: string;
  sub: string;
}

export interface FineTuneChart {
  id: string;
  code: string;
  shortLabel: string;
  title: string;
  miniTag: string;
  desc: string;
  subtitle: string;
  type: ChartKind;
  measured: boolean;
  legendA: string;
  legendB: string;
  labels: string[];
  /** Base model measured values */
  seriesA: number[];
  /** Fine-tuned model measured values */
  seriesB: number[];
  /** Per-point explanatory note derived from measured rows */
  insights: string[];
  unit: string;
  kpis: ChartKpi[];
  note: string;
}

function parseMeasuredNumber(raw: string | number): { value: number; unit: string } | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { value: raw, unit: '' };
  }
  const str = String(raw ?? '').trim();
  if (!str) return null;

  const pctMatch = str.match(/^(-?\d+(?:\.\d+)?)\s*%$/);
  if (pctMatch) {
    return { value: Number.parseFloat(pctMatch[1]), unit: '%' };
  }

  const fracMatch = str.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (fracMatch) {
    const num = Number.parseFloat(fracMatch[1]);
    const den = Number.parseFloat(fracMatch[2]);
    if (den > 0) {
      return { value: Math.round((num / den) * 1000) / 10, unit: '%' };
    }
  }

  const plainNum = str.match(/^(-?\d+(?:\.\d+)?)/);
  if (plainNum) {
    const parsed = Number.parseFloat(plainNum[1]);
    if (Number.isFinite(parsed)) {
      if (parsed > 0 && parsed <= 1 && /acc|rate|score|match|f1|exact/i.test(str)) {
        return { value: Math.round(parsed * 1000) / 10, unit: '%' };
      }
      return { value: parsed, unit: str.includes('%') ? '%' : '' };
    }
  }
  return null;
}

function isFineTunedModelName(model: string): boolean {
  return /fine[-\s]?tuned|tuned|lora|adapter|cluelens/i.test(model);
}

function isBaseModelName(model: string): boolean {
  return /\bbase\b/i.test(model) || !isFineTunedModelName(model);
}

function buildNotMeasuredChart(
  id: string,
  code: string,
  shortLabel: string,
  title: string,
  desc: string,
  type: ChartKind,
): FineTuneChart {
  return {
    id,
    code,
    shortLabel,
    title,
    miniTag: 'NOT MEASURED YET',
    desc,
    subtitle: 'Not measured yet — populate results.json to plot real evaluation runs.',
    type,
    measured: false,
    legendA: 'Base Model',
    legendB: 'Fine-Tuned',
    labels: [],
    seriesA: [],
    seriesB: [],
    insights: [],
    unit: '%',
    kpis: [
      { label: 'Base Model', val: 'Not measured yet', sub: 'No rows in results.json' },
      { label: 'Fine-Tuned', val: 'Not measured yet', sub: 'No rows in results.json' },
      { label: 'Measured Delta', val: 'Not measured yet', sub: 'Run evaluation to populate' },
    ],
    note: 'No evaluation numbers are fabricated here. Add real benchmark rows to results.json to display measured comparisons.',
  };
}

export function buildChartsFromResults(rows: ExtendedResultRow[]): FineTuneChart[] {
  const emptyAccuracy = buildNotMeasuredChart(
    'accuracy',
    'CHART 01 · MEASURED METRICS',
    '01 · Accuracy',
    'Base vs Fine-Tuned Results',
    'Compares real recorded evaluation metrics from results.json between Base Qwen3-1.7B and the fine-tuned adapter.',
    'dumbbell-lift',
  );

  const emptyByDataset = buildNotMeasuredChart(
    'datasets',
    'CHART 02 · BY DATASET',
    '02 · Datasets',
    'Dataset Breakdown',
    'Shows measured performance grouped by puzzle dataset or benchmark split from results.json.',
    'radial-ease',
  );

  if (!rows || rows.length === 0) {
    return [emptyAccuracy, emptyByDataset];
  }

  interface MetricEntry {
    base?: number;
    tuned?: number;
    unit: string;
    dataset?: string;
    notes?: string;
  }

  // Group rows by metric name (and dataset if present) for Chart 01
  const byMetric = new Map<string, MetricEntry>();
  const byDataset = new Map<
    string,
    { baseVals: number[]; tunedVals: number[]; unit: string }
  >();

  for (const row of rows) {
    const parsed = parseMeasuredNumber(row.value);
    if (!parsed) continue;

    const metricKey = row.dataset ? `${row.metric} (${row.dataset})` : row.metric;
    const entry: MetricEntry = byMetric.get(metricKey) ?? {
      unit: parsed.unit || '%',
      dataset: row.dataset,
      notes: row.notes,
    };
    if (isFineTunedModelName(row.model)) {
      entry.tuned = parsed.value;
    } else if (isBaseModelName(row.model)) {
      entry.base = parsed.value;
    }
    if (!entry.notes && row.notes) entry.notes = row.notes;
    byMetric.set(metricKey, entry);

    const dsKey = row.dataset?.trim() || row.metric.trim();
    const dsEntry = byDataset.get(dsKey) ?? {
      baseVals: [],
      tunedVals: [],
      unit: parsed.unit || '%',
    };
    if (isFineTunedModelName(row.model)) {
      dsEntry.tunedVals.push(parsed.value);
    } else {
      dsEntry.baseVals.push(parsed.value);
    }
    byDataset.set(dsKey, dsEntry);
  }

  const metricEntries = Array.from(byMetric.entries()).slice(0, 8);
  let accuracyChart = emptyAccuracy;

  if (metricEntries.length > 0) {
    const labels: string[] = [];
    const seriesA: number[] = [];
    const seriesB: number[] = [];
    const insights: string[] = [];
    let unit = '%';

    for (const [label, item] of metricEntries) {
      labels.push(label);
      seriesA.push(item.base ?? 0);
      seriesB.push(item.tuned ?? 0);
      unit = item.unit || unit;
      const baseStr = item.base !== undefined ? `${item.base}${item.unit}` : 'Not measured';
      const tunedStr = item.tuned !== undefined ? `${item.tuned}${item.unit}` : 'Not measured';
      insights.push(
        item.notes
          ? `${label}: Base ${baseStr}, Fine-tuned ${tunedStr}. ${item.notes}`
          : `${label}: Base ${baseStr}, Fine-tuned ${tunedStr} (from results.json).`,
      );
    }

    const baseMeasured = metricEntries
      .map(([, v]) => v.base)
      .filter((v): v is number => v !== undefined);
    const tunedMeasured = metricEntries
      .map(([, v]) => v.tuned)
      .filter((v): v is number => v !== undefined);
    const pairedDeltas = metricEntries
      .filter(([, v]) => v.base !== undefined && v.tuned !== undefined)
      .map(([, v]) => (v.tuned as number) - (v.base as number));

    const avg = (arr: number[]) =>
      Math.round((arr.reduce((s, n) => s + n, 0) / arr.length) * 10) / 10;

    const avgBase = baseMeasured.length > 0 ? `${avg(baseMeasured)}${unit}` : 'Not measured yet';
    const avgTuned = tunedMeasured.length > 0 ? `${avg(tunedMeasured)}${unit}` : 'Not measured yet';
    const avgDelta =
      pairedDeltas.length > 0
        ? `${avg(pairedDeltas) >= 0 ? '+' : ''}${avg(pairedDeltas)}${unit}`
        : 'Not measured yet';

    accuracyChart = {
      ...emptyAccuracy,
      measured: true,
      miniTag: `MEASURED · ${rows.length} ROW${rows.length === 1 ? '' : 'S'}`,
      subtitle: `Measured values loaded directly from results.json (${rows.length} recorded row${rows.length === 1 ? '' : 's'}).`,
      labels,
      seriesA,
      seriesB,
      insights,
      unit,
      kpis: [
        { label: 'Base Average', val: avgBase, sub: `${baseMeasured.length} measured metric${baseMeasured.length === 1 ? '' : 's'}` },
        { label: 'Fine-Tuned Avg', val: avgTuned, sub: `${tunedMeasured.length} measured metric${tunedMeasured.length === 1 ? '' : 's'}` },
        { label: 'Measured Delta', val: avgDelta, sub: 'Paired rows in results.json' },
      ],
      note: 'All figures above are computed directly from results.json with no synthetic interpolation.',
    };
  }

  const datasetEntries = Array.from(byDataset.entries()).slice(0, 4);
  let datasetChart = emptyByDataset;

  if (datasetEntries.length > 0) {
    const labels: string[] = [];
    const seriesA: number[] = [];
    const seriesB: number[] = [];
    const insights: string[] = [];
    let unit = '%';

    const avg = (arr: number[]) =>
      arr.length > 0
        ? Math.round((arr.reduce((s, n) => s + n, 0) / arr.length) * 10) / 10
        : 0;

    for (const [ds, item] of datasetEntries) {
      labels.push(ds);
      const bAvg = avg(item.baseVals);
      const tAvg = avg(item.tunedVals);
      seriesA.push(bAvg);
      seriesB.push(tAvg);
      unit = item.unit || unit;
      insights.push(
        `${ds}: Base ${item.baseVals.length > 0 ? `${bAvg}${item.unit}` : 'Not measured'}, Fine-tuned ${item.tunedVals.length > 0 ? `${tAvg}${item.unit}` : 'Not measured'}.`,
      );
    }

    datasetChart = {
      ...emptyByDataset,
      measured: true,
      miniTag: `MEASURED · ${datasetEntries.length} SPLIT${datasetEntries.length === 1 ? '' : 'S'}`,
      subtitle: 'Measured split breakdown computed directly from results.json.',
      labels,
      seriesA,
      seriesB,
      insights,
      unit,
      kpis: [
        { label: 'Splits Recorded', val: String(datasetEntries.length), sub: 'From results.json' },
        { label: 'Total Rows', val: String(rows.length), sub: 'Validated evaluation entries' },
        { label: 'Source', val: 'results.json', sub: 'Live /api/results feed' },
      ],
      note: 'Rendered strictly from results.json via /api/results.',
    };
  }

  return [accuracyChart, datasetChart];
}

export const NOT_MEASURED_CHARTS: FineTuneChart[] = buildChartsFromResults([]);

export interface SanctuaryPillar {
  kicker: string;
  title: string;
  desc: string;
  tilt: number;
}

export const SANCTUARY_PILLARS: SanctuaryPillar[] = [
  {
    kicker: 'KEY BENEFIT · 01',
    title: 'Easy to Read & Understand',
    desc: 'No dense walls of text. ClueLens walks through FACTS, GOAL, MODEL, STEPS, CHECK, and ANSWER so you can see where every deduction comes from.',
    tilt: -0.1,
  },
  {
    kicker: 'KEY BENEFIT · 02',
    title: 'Built with Focused Fine-Tuning',
    desc: 'Fine-tuned on Qwen3-1.7B with a clean structured-reasoning adapter and served side by side with the Base model so you can compare them directly.',
    tilt: 0.0,
  },
  {
    kicker: 'KEY BENEFIT · 03',
    title: 'Interactive Clue Testing',
    desc: 'Guess first, reveal one step at a time, and run single-clue ablations to see how removing one fact changes the fine-tuned answer.',
    tilt: 0.1,
  },
];

export interface DepthStation {
  label: string;
  title: string;
  target: number;
}

export const DEPTH_STATIONS: DepthStation[] = [
  { label: 'Overlook', title: 'Overlook (0%)', target: 0 },
  { label: 'Cascade', title: 'Cascade (27%)', target: 0.27 },
  { label: 'Results', title: 'Measured Results (45%)', target: 0.45 },
  { label: 'Splits', title: 'Dataset Splits (64%)', target: 0.64 },
  { label: 'Summary', title: 'Key Benefits (96%)', target: 0.96 },
];
