// Voice-match scoring types + reference-feature extraction.
//
// Official scores are calculated ONLY on the server
// (server/src/analysis.ts) from the uploaded performance audio against
// the original clip's reference features — six categories totalling
// exactly 100 points. The client never scores a performance and no
// browser speech-recognition transcript is used anywhere. This module
// only (a) defines the shared weight shape and (b) extracts reference
// features from a library clip at upload time so the server can score
// against it later.

export type ScoreWeights = {
  content: number;
  pronunciation: number;
  timing: number;
  pitch: number;
  delivery: number;
  similarity: number;
};

export const DEFAULT_WEIGHTS: ScoreWeights = {
  content: 25, pronunciation: 25, timing: 15, pitch: 15, delivery: 10, similarity: 10,
};

export type ScoreComponent = keyof ScoreWeights;

export type ScoreBreakdown = {
  /** 0–100 voice-match score. */
  total: number;
  /** Per-metric score 0–1, or null when it could not be measured. */
  components: Record<ScoreComponent, number | null>;
  /** Effective weights after redistribution (sums to 100). */
  weightsUsed: ScoreWeights;
  confidence: "high" | "medium" | "low";
  /** Plain-language caveats shown next to the score. */
  notes: string[];
  heardTranscript: string;
};

/* ---------------- audio feature extraction ---------------- */

const TARGET_RATE = 16000;
const FRAME = 512; // 32 ms window
const HOP = 256;   // 16 ms hop
const CONTOUR_POINTS = 48;

type Features = {
  durationSec: number;
  voicedStartSec: number;
  voicedEndSec: number;
  voicedFraction: number;
  peakRms: number;
  /** log-energy contour over the voiced span, resampled. */
  energyContour: number[];
  /** relative-semitone pitch contour (nulls interpolated), resampled. */
  pitchContour: number[] | null;
  pitchRangeSemitones: number;
  pitchedFrames: number;
  /** voiced/unvoiced mask over the voiced span, resampled 0..1. */
  pausePattern: number[];
  onsetCount: number;
  dynamicRangeDb: number;
  mfccMean: number[];
  mfccContour: number[][];
};

async function decodeMono16k(blob: Blob): Promise<Float32Array> {
  const buf = await blob.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, TARGET_RATE);
  const decoded = await ctx.decodeAudioData(buf.slice(0));
  const len = decoded.length;
  const mono = new Float32Array(len);
  for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
    const data = decoded.getChannelData(ch);
    for (let i = 0; i < len; i++) mono[i] = (mono[i] ?? 0) + (data[i] ?? 0) / decoded.numberOfChannels;
  }
  if (decoded.sampleRate === TARGET_RATE) return mono;
  const ratio = decoded.sampleRate / TARGET_RATE;
  const outLen = Math.floor(len / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(len, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += mono[j] ?? 0;
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

/** Iterative radix-2 FFT magnitude spectrum. */
function fftMagnitudes(frame: Float32Array): Float64Array {
  const n = frame.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // Hann window.
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    re[i] = (frame[i] ?? 0) * w;
  }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] ?? 0, re[i] ?? 0];
      [im[i], im[j]] = [im[j] ?? 0, im[i] ?? 0];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cwr = 1, cwi = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k] ?? 0, ui = im[i + k] ?? 0;
        const vr = (re[i + k + len / 2] ?? 0) * cwr - (im[i + k + len / 2] ?? 0) * cwi;
        const vi = (re[i + k + len / 2] ?? 0) * cwi + (im[i + k + len / 2] ?? 0) * cwr;
        re[i + k] = ur + vr; im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const nwr = cwr * wr - cwi * wi;
        cwi = cwr * wi + cwi * wr;
        cwr = nwr;
      }
    }
  }
  const mags = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) mags[i] = Math.hypot(re[i] ?? 0, im[i] ?? 0);
  return mags;
}

const MEL_FILTERS = 20;
const MFCC_COUNT = 12;
let melBank: { start: number; peak: number; end: number }[] | null = null;

function melFilterbank(): { start: number; peak: number; end: number }[] {
  if (melBank) return melBank;
  const hzToMel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
  const melToHz = (mel: number) => 700 * (10 ** (mel / 2595) - 1);
  const low = hzToMel(80), high = hzToMel(7600);
  const points: number[] = [];
  for (let i = 0; i < MEL_FILTERS + 2; i++) {
    const hz = melToHz(low + ((high - low) * i) / (MEL_FILTERS + 1));
    points.push(Math.floor(((FRAME / 2) * hz) / (TARGET_RATE / 2)));
  }
  melBank = [];
  for (let i = 0; i < MEL_FILTERS; i++) {
    melBank.push({ start: points[i] ?? 0, peak: points[i + 1] ?? 0, end: points[i + 2] ?? 0 });
  }
  return melBank;
}

function mfccOfFrame(mags: Float64Array): number[] {
  const bank = melFilterbank();
  const logEnergies: number[] = [];
  for (const f of bank) {
    let energy = 0;
    for (let bin = f.start; bin < f.end; bin++) {
      const w = bin <= f.peak
        ? (bin - f.start) / Math.max(1, f.peak - f.start)
        : (f.end - bin) / Math.max(1, f.end - f.peak);
      energy += w * (mags[bin] ?? 0) ** 2;
    }
    logEnergies.push(Math.log(energy + 1e-10));
  }
  const coeffs: number[] = [];
  for (let k = 1; k <= MFCC_COUNT; k++) {
    let sum = 0;
    for (let i = 0; i < MEL_FILTERS; i++) {
      sum += (logEnergies[i] ?? 0) * Math.cos((Math.PI * k * (i + 0.5)) / MEL_FILTERS);
    }
    coeffs.push(sum);
  }
  return coeffs;
}

/** Autocorrelation pitch for one frame; null when unvoiced/unclear. */
function framePitch(frame: Float32Array, rms: number): number | null {
  if (rms < 0.012) return null;
  const minLag = Math.floor(TARGET_RATE / 600);
  const maxLag = Math.min(FRAME - 1, Math.ceil(TARGET_RATE / 55));
  let bestLag = -1;
  let bestCorr = 0;
  let energy = 0;
  for (let i = 0; i < FRAME; i++) energy += (frame[i] ?? 0) ** 2;
  if (energy <= 0) return null;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i + lag < FRAME; i++) corr += (frame[i] ?? 0) * (frame[i + lag] ?? 0);
    const norm = corr / energy;
    if (norm > bestCorr) { bestCorr = norm; bestLag = lag; }
  }
  if (bestLag < 0 || bestCorr < 0.32) return null;
  // Prefer the fundamental over a strong sub-harmonic double-lag.
  return TARGET_RATE / bestLag;
}

function resample(values: number[], points: number): number[] {
  if (!values.length) return Array.from({ length: points }, () => 0);
  if (values.length === 1) return Array.from({ length: points }, () => values[0] ?? 0);
  const out: number[] = [];
  for (let i = 0; i < points; i++) {
    const pos = (i / (points - 1)) * (values.length - 1);
    const lo = Math.floor(pos), hi = Math.min(values.length - 1, lo + 1);
    const frac = pos - lo;
    out.push((values[lo] ?? 0) * (1 - frac) + (values[hi] ?? 0) * frac);
  }
  return out;
}

function extractFeatures(samples: Float32Array): Features {
  const frameCount = Math.max(0, Math.floor((samples.length - FRAME) / HOP) + 1);
  const rmsArr: number[] = [];
  const pitchArr: (number | null)[] = [];
  const mfccArr: number[][] = [];
  const frame = new Float32Array(FRAME);
  for (let f = 0; f < frameCount; f++) {
    const offset = f * HOP;
    let sumSq = 0;
    for (let i = 0; i < FRAME; i++) {
      const v = samples[offset + i] ?? 0;
      frame[i] = v;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / FRAME);
    rmsArr.push(rms);
    pitchArr.push(framePitch(frame, rms));
    mfccArr.push(mfccOfFrame(fftMagnitudes(frame)));
  }
  const sortedRms = [...rmsArr].sort((a, b) => a - b);
  const peakRms = sortedRms[sortedRms.length - 1] ?? 0;
  const noiseFloor = sortedRms[Math.floor(sortedRms.length * 0.2)] ?? 0;
  const threshold = Math.max(0.008, noiseFloor * 2.6, peakRms * 0.09);
  const voiced = rmsArr.map((r) => r >= threshold);
  let first = voiced.indexOf(true);
  let last = voiced.lastIndexOf(true);
  if (first < 0) { first = 0; last = Math.max(0, frameCount - 1); }
  const spanFrames = Math.max(1, last - first + 1);
  const voicedInSpan = voiced.slice(first, last + 1).filter(Boolean).length;

  const logEnergy = rmsArr.map((r) => Math.log(r + 1e-5));
  const spanEnergy = logEnergy.slice(first, last + 1);
  const energyMean = spanEnergy.reduce((a, b) => a + b, 0) / spanEnergy.length;
  const energyContour = resample(spanEnergy.map((v) => v - energyMean), CONTOUR_POINTS);
  const sortedEnergy = [...spanEnergy].sort((a, b) => a - b);
  const dynDb = ((sortedEnergy[Math.floor(sortedEnergy.length * 0.9)] ?? 0)
    - (sortedEnergy[Math.floor(sortedEnergy.length * 0.15)] ?? 0)) * 8.686;

  const pitched = pitchArr.slice(first, last + 1)
    .map((p, i) => ({ p, i })).filter((x): x is { p: number; i: number } => x.p !== null);
  let pitchContour: number[] | null = null;
  let pitchRange = 0;
  if (pitched.length >= 6) {
    const freqs = pitched.map((x) => x.p).sort((a, b) => a - b);
    const median = freqs[Math.floor(freqs.length / 2)] ?? 150;
    const semis = pitched.map((x) => 12 * Math.log2(x.p / median));
    const sortedSemis = [...semis].sort((a, b) => a - b);
    pitchRange = (sortedSemis[Math.floor(sortedSemis.length * 0.92)] ?? 0)
      - (sortedSemis[Math.floor(sortedSemis.length * 0.08)] ?? 0);
    // Fill unpitched gaps by interpolation across the span.
    const filled: number[] = [];
    let cursor = 0;
    for (let i = 0; i < spanFrames; i++) {
      while (cursor < pitched.length - 1 && (pitched[cursor + 1]?.i ?? Infinity) <= i) cursor++;
      const cur = pitched[cursor];
      const next = pitched[cursor + 1];
      if (!cur) { filled.push(0); continue; }
      const curSemi = 12 * Math.log2(cur.p / median);
      if (!next || i <= cur.i) filled.push(curSemi);
      else {
        const nextSemi = 12 * Math.log2(next.p / median);
        filled.push(curSemi + ((nextSemi - curSemi) * (i - cur.i)) / Math.max(1, next.i - cur.i));
      }
    }
    pitchContour = resample(filled, CONTOUR_POINTS);
  }

  let onsets = 0;
  for (let i = first + 1; i <= last; i++) {
    if (voiced[i] && !voiced[i - 1]) onsets++;
  }

  const voicedMfcc = mfccArr.slice(first, last + 1)
    .filter((_, i) => voiced[first + i]);
  const mfccMean = Array.from({ length: MFCC_COUNT }, (_, k) =>
    voicedMfcc.length
      ? voicedMfcc.reduce((a, m) => a + (m[k] ?? 0), 0) / voicedMfcc.length
      : 0);
  const mfccContour: number[][] = [];
  for (let p = 0; p < CONTOUR_POINTS; p++) {
    const idx = Math.min(voicedMfcc.length - 1,
      Math.floor((p / CONTOUR_POINTS) * Math.max(1, voicedMfcc.length)));
    mfccContour.push(voicedMfcc[idx] ?? mfccMean);
  }

  return {
    durationSec: samples.length / TARGET_RATE,
    voicedStartSec: (first * HOP) / TARGET_RATE,
    voicedEndSec: ((last * HOP) + FRAME) / TARGET_RATE,
    voicedFraction: voicedInSpan / spanFrames,
    peakRms,
    energyContour,
    pitchContour,
    pitchRangeSemitones: pitchRange,
    pitchedFrames: pitched.length,
    pausePattern: resample(voiced.slice(first, last + 1).map((v) => (v ? 1 : 0)), CONTOUR_POINTS),
    onsetCount: onsets,
    dynamicRangeDb: dynDb,
    mfccMean,
    mfccContour,
  };
}

/** Reference features for a library clip, stored server-side at upload
 *  so official scores can be derived from performance audio. */
export async function extractReferenceFeatures(blob: Blob): Promise<string> {
  const f = extractFeatures(await decodeMono16k(blob));
  const { durationSec: _d, pitchedFrames: _p, ...rest } = f;
  return JSON.stringify(rest);
}
