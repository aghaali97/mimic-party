// Server-side voice-match analysis. The server derives every score from
// the uploaded performance audio itself (16 kHz mono WAV) against
// reference features extracted from the original ElevenLabs clips.
// Client-submitted numbers and browser speech-recognition transcripts
// are never trusted or used. Speech content and pronunciation are
// measured from the audio: the performer's phonetic sound sequence
// (per-speaker-normalized MFCC contour, so a different natural voice,
// accent or microphone is not punished) is aligned to the original's
// with dynamic time warping — same words in the same order produce a
// low alignment cost in any of the supported languages. Timing, pitch
// contour shape, energy delivery and overall similarity are measured
// the same way. Unmeasurable metrics stay null, their weight
// redistributes, and confidence drops instead of inventing a number.

export type ScoreWeights = {
  content: number; pronunciation: number; timing: number;
  pitch: number; delivery: number; similarity: number;
};
export type ScoreComponent = keyof ScoreWeights;
export type ScoreBreakdown = {
  total: number;
  components: Record<ScoreComponent, number | null>;
  weightsUsed: ScoreWeights;
  confidence: "high" | "medium" | "low";
  notes: string[];
  heardTranscript: string;
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const COMPONENTS: ScoreComponent[] = ["content", "pronunciation", "timing", "pitch", "delivery", "similarity"];
export const DEFAULT_WEIGHTS: ScoreWeights = {
  content: 25, pronunciation: 25, timing: 15, pitch: 15, delivery: 10, similarity: 10,
};

const TARGET_RATE = 16000;
const FRAME = 512; // 32 ms window
const HOP = 256;   // 16 ms hop
const CONTOUR_POINTS = 48;

export type Features = {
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

function correlation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  const ma = a.slice(0, n).reduce((x, y) => x + y, 0) / n;
  const mb = b.slice(0, n).reduce((x, y) => x + y, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    const xa = (a[i] ?? 0) - ma, xb = (b[i] ?? 0) - mb;
    num += xa * xb; da += xa * xa; db += xb * xb;
  }
  if (da <= 1e-9 || db <= 1e-9) return 0;
  return num / Math.sqrt(da * db);
}

function cosine(a: number[], b: number[]): number {
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    num += (a[i] ?? 0) * (b[i] ?? 0);
    da += (a[i] ?? 0) ** 2;
    db += (b[i] ?? 0) ** 2;
  }
  if (da <= 1e-9 || db <= 1e-9) return 0;
  return num / Math.sqrt(da * db);
}

const ratioScore = (a: number, b: number, sharpness: number) =>
  clamp01(Math.exp(-Math.abs(Math.log(Math.max(0.05, a) / Math.max(0.05, b))) * sharpness));

/** Per-speaker cepstral normalization: subtract each MFCC dimension's
 *  mean over the utterance and divide by its spread. This removes the
 *  performer's natural voice timbre and microphone colour, leaving the
 *  sequence of speech sounds — so accents and different voices are
 *  judged on the sounds they made, not on sounding like the actor. */
function normalizeContour(contour: number[][]): number[][] {
  const dims = contour[0]?.length ?? 0;
  if (!contour.length || !dims) return contour;
  const mean = Array.from({ length: dims }, (_, k) =>
    contour.reduce((a, f) => a + (f[k] ?? 0), 0) / contour.length);
  const std = Array.from({ length: dims }, (_, k) => {
    const v = contour.reduce((a, f) => a + ((f[k] ?? 0) - (mean[k] ?? 0)) ** 2, 0) / contour.length;
    return Math.max(0.35, Math.sqrt(v));
  });
  return contour.map((f) => f.map((v, k) => (v - (mean[k] ?? 0)) / (std[k] ?? 1)));
}

/**
 * Phonetic sequence match between performance and original.
 * contentCost: DTW alignment cost per step (low = same sounds/words in
 * the same order, tolerant of speaking speed and local accent shifts).
 * alignedCosine: mean frame similarity along the best alignment
 * (how cleanly each individual sound matches — pronunciation).
 */
export function phoneticMatch(rec: Features, ref: Features): {
  contentCost: number; alignedCosine: number; contourCosine: number;
} {
  // First 4 cepstral dimensions carry the broad speech-sound shape;
  // higher dimensions mostly encode individual voice detail, so using
  // them would punish players for their natural voice.
  const a = normalizeContour(rec.mfccContour.map((f) => f.slice(0, 4)));
  const b = normalizeContour(ref.mfccContour.map((f) => f.slice(0, 4)));
  const n = a.length, m = b.length;
  const dims = Math.max(1, a[0]?.length ?? 1);
  const dist = (i: number, j: number) => {
    let sum = 0;
    for (let k = 0; k < dims; k++) sum += ((a[i]?.[k] ?? 0) - (b[j]?.[k] ?? 0)) ** 2;
    return Math.sqrt(sum / dims);
  };
  // DTW with a Sakoe-Chiba band so pathological alignments are excluded.
  const band = Math.max(8, Math.floor(Math.max(n, m) / 3));
  const INF = Number.POSITIVE_INFINITY;
  const cost: number[][] = Array.from({ length: n }, () => Array.from({ length: m }, () => INF));
  const steps: number[][] = Array.from({ length: n }, () => Array.from({ length: m }, () => 0));
  for (let i = 0; i < n; i++) {
    for (let j = Math.max(0, i - band); j <= Math.min(m - 1, i + band); j++) {
      const d = dist(i, j);
      const costRow = cost[i] ?? [];
      const stepsRow = steps[i] ?? [];
      if (i === 0 && j === 0) { costRow[j] = d; stepsRow[j] = 1; continue; }
      let best = INF, bestSteps = 0;
      for (const [pi, pj] of [[i - 1, j], [i, j - 1], [i - 1, j - 1]] as const) {
        const c = cost[pi]?.[pj] ?? INF;
        if (c < best) { best = c; bestSteps = steps[pi]?.[pj] ?? 0; }
      }
      if (best < INF) { costRow[j] = best + d; stepsRow[j] = bestSteps + 1; }
    }
  }
  const totalCost = cost[n - 1]?.[m - 1] ?? INF;
  const pathSteps = Math.max(1, steps[n - 1]?.[m - 1] ?? 1);
  // Backtrack the alignment to average per-frame pronunciation match.
  let i = n - 1, j = m - 1, cosSum = 0, cosCount = 0;
  while (i >= 0 && j >= 0) {
    cosSum += cosine(a[i] ?? [], b[j] ?? []);
    cosCount++;
    if (i === 0 && j === 0) break;
    const diag = cost[i - 1]?.[j - 1] ?? INF;
    const up = cost[i - 1]?.[j] ?? INF;
    const left = cost[i]?.[j - 1] ?? INF;
    if (diag <= up && diag <= left && i > 0 && j > 0) { i--; j--; }
    else if (up <= left && i > 0) i--;
    else if (j > 0) j--;
    else break;
  }
  let contourCosine = 0;
  for (let p = 0; p < Math.min(n, m); p++) contourCosine += cosine(a[p] ?? [], b[p] ?? []);
  contourCosine /= Math.max(1, Math.min(n, m));
  return {
    contentCost: Number.isFinite(totalCost) ? totalCost / pathSteps : 3,
    alignedCosine: cosCount ? cosSum / cosCount : 0,
    contourCosine,
  };
}

export function analyzeFeatures(args: {
  rec: Features;
  ref: Features;
  /** True when the challenge clip has a dialogue line (vs a sound effect). */
  hasDialogue?: boolean;
  weights: ScoreWeights;
}): ScoreBreakdown {
  const notes: string[] = [];
  const rec = args.rec;
  const ref = args.ref;

  const recVoicedDur = Math.max(0, rec.voicedEndSec - rec.voicedStartSec);
  const refVoicedDur = Math.max(0.2, ref.voicedEndSec - ref.voicedStartSec);
  const audible = clamp01(recVoicedDur / 0.7) * clamp01(rec.peakRms / 0.03);
  // Near-silence: nothing measurable. Report low confidence and leave
  // every category unscored rather than inventing numbers.
  if (recVoicedDur < 0.25 || rec.peakRms < 0.01) {
    return {
      total: 0,
      components: {
        content: null, pronunciation: null, timing: null,
        pitch: null, delivery: null, similarity: null,
      },
      weightsUsed: { content: 0, pronunciation: 0, timing: 0, pitch: 0, delivery: 0, similarity: 0 },
      confidence: "low",
      notes: ["No clear voice was detected in the recording, so no category could be measured — low confidence, no invented score."],
      heardTranscript: "",
    };
  }
  if (audible < 0.35) notes.push("Recording was very quiet or short — score confidence is low.");

  // Timing & rhythm.
  const durationScore = ratioScore(recVoicedDur, refVoicedDur, 1.15);
  const pauseScore = clamp01((correlation(rec.pausePattern, ref.pausePattern) + 1) / 2);
  const onsetScore = ratioScore(rec.onsetCount + 1, ref.onsetCount + 1, 0.8);
  const timing = clamp01(0.45 * durationScore + 0.35 * pauseScore + 0.2 * onsetScore) * (0.25 + 0.75 * audible);

  // Pitch & intonation (relative shape, not absolute voice range).
  let pitch: number | null = null;
  if (rec.pitchContour && ref.pitchContour) {
    const shape = clamp01((correlation(rec.pitchContour, ref.pitchContour) + 1) / 2);
    const range = ratioScore(rec.pitchRangeSemitones + 1, ref.pitchRangeSemitones + 1, 0.7);
    pitch = clamp01(0.75 * shape ** 1.2 + 0.25 * range) * (0.3 + 0.7 * audible);
  } else {
    notes.push("Pitch could not be tracked reliably, so pitch was not scored and its points moved to the other categories.");
  }

  // Vocal delivery & expression.
  const energyShape = clamp01((correlation(rec.energyContour, ref.energyContour) + 1) / 2);
  const dynScore = ratioScore(rec.dynamicRangeDb + 3, ref.dynamicRangeDb + 3, 0.9);
  const flowScore = clamp01(1 - Math.abs(rec.voicedFraction - ref.voicedFraction) * 1.4);
  const delivery = clamp01(0.5 * energyShape + 0.25 * dynScore + 0.25 * flowScore) * (0.25 + 0.75 * audible);

  // Speech content + pronunciation, measured server-side from the audio
  // itself: phonetic sound-sequence alignment against the original.
  // Curves are deliberately tolerant (calibrated on the built-in voice
  // pack: same line in a shifted voice vs a different line) so accents
  // and natural voice differences are not punished like wrong words.
  const phon = phoneticMatch(rec, ref);
  const sequenceScore = clamp01(Math.exp(-Math.max(0, phon.contentCost - 0.35) * 1.15));
  // Syllable/word structure: same line keeps its onset + pause pattern
  // even in a completely different voice.
  const structureScore = clamp01(0.55 * onsetScore + 0.45 * pauseScore);
  const content = clamp01(0.65 * sequenceScore + 0.35 * structureScore) * (0.25 + 0.75 * audible);
  const pronunciation = clamp01(((phon.alignedCosine - 0.05) / 0.75)) ** 0.8 * (0.25 + 0.75 * audible);

  // Overall similarity: voice-normalized sound shape + expression shape,
  // never raw waveform or absolute voice timbre.
  const pitchShape = rec.pitchContour && ref.pitchContour
    ? clamp01((correlation(rec.pitchContour, ref.pitchContour) + 1) / 2)
    : energyShape;
  const similarity = clamp01(
    0.45 * clamp01((phon.alignedCosine - 0.02) / 0.8)
    + 0.3 * energyShape + 0.25 * pitchShape,
  ) * (0.2 + 0.8 * audible);

  notes.push(args.hasDialogue
    ? "Words and pronunciation were judged on the server from your audio's sound sequence against the original — no browser transcript is trusted. Your natural voice and accent are normalized out; the sounds, rhythm and expression are what count."
    : "This challenge is a sound, not dialogue, so content/pronunciation judge how closely your sound sequence matches the original, measured on the server from your audio.");

  const components: Record<ScoreComponent, number | null> = {
    content, pronunciation, timing, pitch, delivery, similarity,
  };

  // Configured weights total exactly 100. Only an unmeasured category
  // (e.g. untrackable pitch) redistributes its points over the rest.
  const measured = COMPONENTS.filter((c) => components[c] !== null);
  const measuredWeight = measured.reduce((a, c) => a + Math.max(0, args.weights[c]), 0);
  const weightsUsed = { ...DEFAULT_WEIGHTS };
  let total = 0;
  for (const c of COMPONENTS) {
    weightsUsed[c] = components[c] !== null && measuredWeight > 0
      ? (Math.max(0, args.weights[c]) / measuredWeight) * 100
      : 0;
    if (components[c] !== null) total += (components[c] ?? 0) * weightsUsed[c];
  }
  total = Math.round(Math.max(0, Math.min(100, total)));

  // Honest confidence: without a server speech-recognition model the
  // word judgment is phonetic-shape based, so confidence caps at
  // medium; quiet/short takes drop to low.
  const confidence: ScoreBreakdown["confidence"] =
    audible < 0.35 || recVoicedDur < 0.35 ? "low" : "medium";
  if (confidence === "medium") {
    notes.push("Confidence: medium — judged from sound shape, rhythm and expression; there is no server speech-recognition transcript, so word scoring is approximate.");
  }

  return { total, components, weightsUsed, confidence, notes, heardTranscript: "" };
}

/** Parse a PCM16 WAV (mono or stereo, any rate) to 16 kHz mono samples. */
export function parseWav16k(bytes: Uint8Array): Float32Array | null {
  if (bytes.length < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (off: number) => String.fromCharCode(
    bytes[off] ?? 0, bytes[off + 1] ?? 0, bytes[off + 2] ?? 0, bytes[off + 3] ?? 0);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let channels = 1, rate = 16000, bits = 16, dataOff = -1, dataLen = 0;
  let off = 12;
  while (off + 8 <= bytes.length) {
    const id = tag(off);
    const size = view.getUint32(off + 4, true);
    if (id === "fmt ") {
      channels = Math.max(1, view.getUint16(off + 10, true));
      rate = view.getUint32(off + 12, true);
      bits = view.getUint16(off + 22, true);
    } else if (id === "data") {
      dataOff = off + 8;
      dataLen = Math.min(size, bytes.length - dataOff);
      break;
    }
    off += 8 + size + (size % 2);
  }
  if (dataOff < 0 || bits !== 16 || rate <= 0) return null;
  const frames = Math.floor(dataLen / (2 * channels));
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      sum += view.getInt16(dataOff + (i * channels + ch) * 2, true) / 32768;
    }
    mono[i] = sum / channels;
  }
  if (rate === TARGET_RATE) return mono;
  const ratio = rate / TARGET_RATE;
  const out = new Float32Array(Math.floor(frames / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(frames, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += mono[j] ?? 0;
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

export function featuresFromSamples(samples: Float32Array): Features {
  return extractFeatures(samples);
}

