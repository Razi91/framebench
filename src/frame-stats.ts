export type FrameSummary = {
  sampleCount: number;
  meanFrameTimeMs: number | null;
  minFrameTimeMs: number | null;
  maxFrameTimeMs: number | null;
  p50FrameTimeMs: number | null;
  p95FrameTimeMs: number | null;
  p99FrameTimeMs: number | null;
  fps: number | null;
  longFrameCount: number;
};

function validSample(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function cleanSamples(values: ArrayLike<number> | null | undefined): Float64Array {
  if (values === null || values === undefined) return new Float64Array(0);

  const length = typeof values.length === "number" ? values.length : 0;
  let validCount = 0;

  for (let index = 0; index < length; index += 1) {
    if (validSample(values[index])) validCount += 1;
  }

  const samples = new Float64Array(validCount);
  let writeIndex = 0;

  for (let index = 0; index < length; index += 1) {
    const value = values[index];
    if (!validSample(value)) continue;
    samples[writeIndex] = value;
    writeIndex += 1;
  }

  return samples;
}

function percentileFromSortedSamples(sortedSamples: Float64Array, p: number): number | null {
  if (!sortedSamples.length) return null;
  if (typeof p !== "number" || !Number.isFinite(p)) return null;

  const clamped = Math.min(100, Math.max(0, p));
  const index = Math.max(0, Math.ceil((clamped / 100) * sortedSamples.length) - 1);
  return sortedSamples[Math.min(sortedSamples.length - 1, index)] ?? null;
}

export function percentile(values: ArrayLike<number>, p: number): number | null {
  const samples = cleanSamples(values);
  samples.sort();
  return percentileFromSortedSamples(samples, p);
}

export function summarize(values: ArrayLike<number>, longFrameThresholdMs = 50): FrameSummary {
  const samples = cleanSamples(values);
  const sampleCount = samples.length;
  const threshold =
    typeof longFrameThresholdMs === "number" &&
    Number.isFinite(longFrameThresholdMs) &&
    longFrameThresholdMs > 0
      ? longFrameThresholdMs
      : 50;

  if (!sampleCount) {
    return {
      sampleCount: 0,
      meanFrameTimeMs: null,
      minFrameTimeMs: null,
      maxFrameTimeMs: null,
      p50FrameTimeMs: null,
      p95FrameTimeMs: null,
      p99FrameTimeMs: null,
      fps: null,
      longFrameCount: 0,
    };
  }

  let total = 0;
  let longFrameCount = 0;

  for (let index = 0; index < sampleCount; index += 1) {
    const value = samples[index] ?? 0;
    total += value;
    if (value > threshold) longFrameCount += 1;
  }

  samples.sort();

  const meanFrameTimeMs = total / sampleCount;

  return {
    sampleCount,
    meanFrameTimeMs,
    minFrameTimeMs: samples[0] ?? null,
    maxFrameTimeMs: samples[sampleCount - 1] ?? null,
    p50FrameTimeMs: percentileFromSortedSamples(samples, 50),
    p95FrameTimeMs: percentileFromSortedSamples(samples, 95),
    p99FrameTimeMs: percentileFromSortedSamples(samples, 99),
    fps: 1000 / meanFrameTimeMs,
    longFrameCount,
  };
}
