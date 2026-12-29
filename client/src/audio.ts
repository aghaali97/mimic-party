// Challenge audio: the Pop Culture voice pack (original ElevenLabs
// dialogue performances embedded as MP3s, see voicePack.ts) plus
// owner-uploaded library clips. No synthesized sound pack.

import { VOICE_AUDIO_B64 } from "./voiceAudioData";

export type ClipNote = {
  /** start offset in seconds */
  t: number;
  /** duration in seconds */
  d: number;
  /** start frequency Hz */
  f: number;
  /** end frequency Hz (slide) */
  f2?: number;
  type?: OscillatorType;
  /** vibrato depth in Hz */
  vib?: number;
  gain?: number;
  /** noise burst instead of a tone (machines, gasps) */
  noise?: number; // bandpass centre Hz
  /** vocal-tract formant resonances [F1,F2] Hz — makes tones voice/animal-like */
  formants?: [number, number];
  /** amplitude tremolo (goat bleat, frog pulse, purr) */
  amRate?: number; amDepth?: number;
  /** breath/noise mixed under the tone 0..1 */
  breath?: number;
};

export type Difficulty = "Easy" | "Medium" | "Hard" | "Expert";

/**
 * Scalable audio-library entry: an original dialogue challenge with its
 * transcript/translation metadata. Future licensed dialogue packs drop in
 * as new packs with `licensed: true` and their own challenge rows — no
 * game-code changes needed.
 */
export type Clip = {
  id: string;
  title: string;
  category: string;
  hint: string;
  phrase?: string;
  // Voice-challenge metadata (Pop Culture pack and future packs).
  kind?: "voice" | "custom";
  audioUrl?: string;
  description?: string;
  romanization?: string;
  translationHi?: string;
  packId?: string;
  subcategory?: string;
  language?: string; // BCP-47, e.g. "ja-JP"
  languageLabel?: string;
  transcript?: string;
  translation?: string;
  style?: string;
  difficulty?: Difficulty;
  licensed?: boolean;
  durationSec?: number;
  sourceType?: string;
  licenseStatus?: string;
  speech?: { lang: string; pitch: number; rate: number };
};

export type AudioPack = {
  id: string;
  title: string;
  description: string;
  /** false = original in-house performances; true = licensed dialogue pack */
  licensed: boolean;
  challengeIds: string[];
};

const n = (t: number, d: number, f: number, extra: Partial<ClipNote> = {}): ClipNote => ({ t, d, f, ...extra });

/* ------------------------------------------------------------------ */
/* POP CULTURE VOICE CHALLENGES                                        */
/* 35 original dialogue performances generated with ElevenLabs human   */
/* voices, embedded as MP3 game assets (see voicePack.ts). Real audio  */
/* playback — never device text-to-speech.                             */
/* ------------------------------------------------------------------ */

import { POP_CULTURE_CHALLENGES } from "./voicePack";
export { POP_CULTURE_CHALLENGES };

export const POP_SUBCATEGORIES = [
  "Anime Dialogue",
  "Cute Electric Mouse",
  "Telugu Dialogues",
  "Viral & Reels Reactions",
  "Dramatic Movie Lines",
  "Comedy Character Voices",
] as const;

export const CLIPS: Clip[] = [...POP_CULTURE_CHALLENGES];

/**
 * The scalable library: packs group challenges so licensed famous-dialogue
 * packs can be added later as new entries (licensed: true) without touching
 * game flow. Everything shipped today is original and unlicensed-free.
 */
export const AUDIO_PACKS: AudioPack[] = [
  {
    id: "pop-culture-originals",
    title: "Pop Culture Voice Challenges",
    description: "Original anime, cute electric mouse, Telugu, reels, movie and comedy dialogue in Japanese, English, Hindi, Spanish and Telugu.",
    licensed: false,
    challengeIds: POP_CULTURE_CHALLENGES.map((c) => c.id),
  },
];

export const clipById = (id: string | null): Clip | undefined => CLIPS.find((c) => c.id === id);
export const clipDuration = (clip: Clip): number => {
  if (clip.durationSec) return clip.durationSec;
  if (clip.kind === "custom") return 6;
  if (clip.kind === "voice" && clip.transcript) {
    // Rough speech estimate: ~13 chars/sec at rate 1.
    return Math.max(2, clip.transcript.length / (13 * (clip.speech?.rate ?? 1))) + 0.4;
  }
  return 3;
};

/** True when the device has an installed speech voice for this language. */
export function hasVoiceFor(lang: string): boolean {
  try {
    if (!("speechSynthesis" in window)) return false;
    const prefix = lang.split("-")[0]?.toLowerCase();
    return window.speechSynthesis.getVoices()
      .some((v) => v.lang.toLowerCase().startsWith(prefix ?? ""));
  } catch { return false; }
}

let currentAudio: HTMLAudioElement | null = null;
let audioUnlocked = false;

/**
 * One shared <audio> element for every recorded voice. Browsers only let
 * audio start from a user gesture; once this element has played inside a
 * tap, later programmatic plays (listen phase, blind playback) on the
 * SAME element are allowed. Creating a fresh `new Audio()` per clip from
 * a polling effect is exactly what autoplay policy blocks — silently.
 */
export function sharedAudioEl(): HTMLAudioElement {
  if (!currentAudio) {
    currentAudio = new Audio();
    currentAudio.preload = "auto";
  }
  return currentAudio;
}

/** Call from any tap/click: primes the shared element + AudioContext. */
export function unlockAudio(): void {
  try { audioCtx(); } catch { /* synth unavailable — recorded voices still work */ }
  if (audioUnlocked) return;
  const el = sharedAudioEl();
  // 0.05s of silence, played inside the gesture to unlock the element.
  el.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
  el.muted = true;
  void el.play().then(() => {
    el.pause();
    el.muted = false;
    audioUnlocked = true;
  }).catch(() => { el.muted = false; });
}

export type PlaybackError = { message: string; blocked: boolean };

const voiceBlobUrls = new Map<string, string>();

/** Embedded Pop Culture MP3 bytes → cached blob URL (no asset URL fetch). */
function embeddedVoiceUrl(clipId: string): string | null {
  const cached = voiceBlobUrls.get(clipId);
  if (cached) return cached;
  const b64 = VOICE_AUDIO_B64[clipId];
  if (!b64) return null;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
  voiceBlobUrls.set(clipId, url);
  return url;
}

/**
 * Plays recorded audio (embedded voice pack or a library clip URL) on the
 * shared element. Failures are reported via onError — never swallowed —
 * so the UI can show a tap-to-play prompt instead of silence.
 */
/* Playback loudness envelope, decoded once per clip and cached as
 * RMS-per-50ms values. Mouths/waveforms follow the actual recorded
 * audio without routing the shared element through an analyser graph
 * (which could silence cross-origin library clips). */
const envelopeCache = new Map<string, Promise<Float32Array | null>>();
function levelEnvelope(src: string): Promise<Float32Array | null> {
  const cached = envelopeCache.get(src);
  if (cached) return cached;
  const promise = (async (): Promise<Float32Array | null> => {
    try {
      const res = await fetch(src);
      if (!res.ok) return null;
      const bytes = await res.arrayBuffer();
      const ctx = audioCtx();
      const buffer = await ctx.decodeAudioData(bytes);
      const data = buffer.getChannelData(0);
      const hop = Math.max(1, Math.floor(buffer.sampleRate * 0.05));
      const frames = Math.max(1, Math.floor(data.length / hop));
      const env = new Float32Array(frames);
      let peak = 0;
      for (let f = 0; f < frames; f++) {
        let sum = 0;
        const start = f * hop;
        for (let i = start; i < start + hop && i < data.length; i += 4) {
          const v = data[i] ?? 0;
          sum += v * v;
        }
        env[f] = Math.sqrt(sum / (hop / 4));
        if (env[f]! > peak) peak = env[f]!;
      }
      if (peak > 0) for (let f = 0; f < frames; f++) env[f] = Math.min(1, (env[f]! / peak) ** 0.65);
      return env;
    } catch { return null; }
  })();
  envelopeCache.set(src, promise);
  return promise;
}

export function playRecordedAudio(
  src: string,
  opts: {
    onDone?: () => void;
    onError?: (err: PlaybackError) => void;
    onProgress?: (currentTime: number, duration: number) => void;
    /** Live 0–1 loudness of the playing audio, for mouth sync. */
    onLevel?: (level: number) => void;
    fallbackSec?: number;
  } = {},
): void {
  const el = sharedAudioEl();
  let finished = false;
  let levelRaf = 0;
  const stopLevel = () => {
    cancelAnimationFrame(levelRaf);
    opts.onLevel?.(0);
  };
  const finish = () => { if (!finished) { finished = true; stopLevel(); opts.onDone?.(); } };
  const fail = (err: PlaybackError) => {
    if (finished) return;
    finished = true;
    stopLevel();
    opts.onError?.(err);
    opts.onDone?.();
  };
  if (opts.onLevel) {
    const onLevel = opts.onLevel;
    void levelEnvelope(src).then((env) => {
      if (!env || finished) return;
      let smoothed = 0;
      const tick = () => {
        if (finished || el.paused) { onLevel(0); return; }
        const frame = Math.min(env.length - 1, Math.floor(el.currentTime / 0.05));
        const raw = env[Math.max(0, frame)] ?? 0;
        smoothed = Math.max(raw, smoothed * 0.68);
        onLevel(smoothed);
        levelRaf = requestAnimationFrame(tick);
      };
      tick();
    });
  }
  el.pause();
  el.onended = finish;
  el.onerror = () => fail({ message: "The voice file could not be loaded on this device.", blocked: false });
  el.ontimeupdate = opts.onProgress
    ? () => opts.onProgress?.(el.currentTime, Number.isFinite(el.duration) ? el.duration : 0)
    : null;
  el.muted = false;
  el.volume = 1;
  el.src = src;
  el.currentTime = 0;
  void el.play().catch((e: unknown) => {
    const name = e instanceof Error ? e.name : "";
    if (name === "NotAllowedError") {
      fail({ message: "Your browser blocked auto-play. Tap Play to hear the voice.", blocked: true });
    } else if (name !== "AbortError") {
      fail({ message: "Audio playback failed on this device. Tap Play to try again.", blocked: false });
    }
  });
  if (opts.fallbackSec) setTimeout(finish, (opts.fallbackSec + 4) * 1000);
}

export function cancelSpeech(): void {
  try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch { /* noop */ }
  // Pause but keep the shared element: discarding it would re-lock audio.
  try { currentAudio?.pause(); } catch { /* noop */ }
}

/**
 * Performs an original voice challenge with the device's human speech voice
 * in the challenge language, shaped by pitch/rate for the character style.
 * Returns estimated seconds; onDone fires when the voice actually finishes
 * (or errors), so the UI never pretends it played.
 */
export function playVoiceChallenge(clip: Clip, onDone?: () => void): number {
  const est = clipDuration(clip);
  if (!clip.transcript || !("speechSynthesis" in window)) {
    onDone?.();
    return 0;
  }
  const synth = window.speechSynthesis;
  synth.cancel();
  const lang = clip.speech?.lang ?? clip.language ?? "en-US";
  const prefix = lang.split("-")[0]?.toLowerCase() ?? "en";
  const voices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith(prefix));
  // Prefer natural/neural voices when the device offers them.
  const score = (v: SpeechSynthesisVoice) =>
    (v.lang.toLowerCase() === lang.toLowerCase() ? 4 : 0) +
    (/natural|neural|google|premium|enhanced/i.test(v.name) ? 3 : 0) +
    (v.localService ? 0 : 1);
  const match = [...voices].sort((a, b) => score(b) - score(a))[0];
  // Split on punctuation so delivery breathes: pauses + pitch contour
  // instead of one flat robotic read. This is device TTS, not a recording.
  const segments = clip.transcript.split(/(?<=[.!?！？…])\s*/).filter(Boolean);
  const parts = segments.length ? segments : [clip.transcript];
  let remaining = parts.length;
  let done = false;
  const finish = () => { if (!done) { done = true; onDone?.(); } };
  parts.forEach((part, i) => {
    const utter = new SpeechSynthesisUtterance(part);
    utter.lang = lang;
    const contour = parts.length > 1 ? (i === parts.length - 1 ? 0.08 : i === 0 ? 0.04 : 0) : 0;
    utter.pitch = Math.min(2, Math.max(0, (clip.speech?.pitch ?? 1) + contour));
    utter.rate = Math.min(2, Math.max(0.5, (clip.speech?.rate ?? 1) * (i === parts.length - 1 ? 0.96 : 1)));
    utter.volume = 1;
    if (match) utter.voice = match;
    const step = () => { remaining -= 1; if (remaining <= 0) finish(); };
    utter.onend = step;
    utter.onerror = step;
    synth.speak(utter);
  });
  setTimeout(finish, (est + 5) * 1000);
  return est;
}

let sharedCtx: AudioContext | null = null;
export function audioCtx(): AudioContext {
  if (!sharedCtx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedCtx = new AC();
  }
  if (sharedCtx.state === "suspended") void sharedCtx.resume();
  return sharedCtx;
}

function playNote(ctx: AudioContext, dest: AudioNode, note: ClipNote, startAt: number): void {
  const t0 = startAt + note.t;
  const gain = ctx.createGain();
  const peak = note.gain ?? 0.6;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.06, note.d / 3));
  gain.gain.setValueAtTime(peak, t0 + Math.max(0.06, note.d - 0.09));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.d);
  gain.connect(dest);

  if (note.noise) {
    const len = Math.floor(ctx.sampleRate * note.d);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = note.noise;
    filter.Q.value = 0.9;
    src.connect(filter).connect(gain);
    src.start(t0);
    return;
  }

  const osc = ctx.createOscillator();
  osc.type = note.type ?? "triangle";
  osc.frequency.setValueAtTime(note.f, t0);
  if (note.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(30, note.f2), t0 + note.d);
  if (note.vib) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = note.vib;
    lfo.connect(lfoGain).connect(osc.frequency);
    lfo.start(t0);
    lfo.stop(t0 + note.d + 0.05);
  }
  // A quiet octave-up harmonic makes it feel voice-like instead of beepy.
  const harm = ctx.createOscillator();
  harm.type = "sine";
  harm.frequency.setValueAtTime(note.f * 2, t0);
  if (note.f2) harm.frequency.exponentialRampToValueAtTime(Math.max(60, note.f2 * 2), t0 + note.d);
  const harmGain = ctx.createGain();
  harmGain.gain.value = 0.22;
  // Vocal-tract colour: parallel formant bandpasses + a dry path.
  const voiceBus = ctx.createGain();
  voiceBus.gain.value = 1;
  osc.connect(voiceBus);
  harm.connect(harmGain).connect(voiceBus);
  const dry = ctx.createGain(); dry.gain.value = note.formants ? 0.45 : 1;
  voiceBus.connect(dry).connect(gain);
  if (note.formants) {
    for (const [idx, freq] of note.formants.entries()) {
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass"; bp.frequency.value = freq; bp.Q.value = idx === 0 ? 1.1 : 2.2;
      const fg = ctx.createGain(); fg.gain.value = idx === 0 ? 1.15 : 0.8;
      voiceBus.connect(bp).connect(fg).connect(gain);
    }
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 4200;
    const lpg = ctx.createGain(); lpg.gain.value = 0.25;
    voiceBus.connect(lp).connect(lpg).connect(gain);
  }
  if (note.amRate) {
    const am = ctx.createOscillator(); am.frequency.value = note.amRate;
    const amGain = ctx.createGain(); amGain.gain.value = (note.amDepth ?? 0.5) * peak * 0.5;
    am.connect(amGain).connect(gain.gain);
    am.start(t0); am.stop(t0 + note.d + 0.05);
  }
  if (note.breath) {
    const len = Math.floor(ctx.sampleRate * note.d);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.35 * w) / 1.35; data[i] = last * 2.2; }
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
    bp.frequency.value = Math.max(500, note.f * 2.2); bp.Q.value = 0.7;
    const bg = ctx.createGain(); bg.gain.value = note.breath;
    src.connect(bp).connect(bg).connect(gain);
    src.start(t0);
  }
  osc.start(t0);
  harm.start(t0);
  osc.stop(t0 + note.d + 0.05);
  harm.stop(t0 + note.d + 0.05);
}

/** Plays a clip; returns its duration in seconds. Voice challenges play
 *  their real embedded MP3 recording — never device TTS or beeps.
 *  Playback failures surface via onError instead of silent nothing. */
export function playClip(
  clip: Clip,
  onDone?: () => void,
  onError?: (err: PlaybackError) => void,
  onProgress?: (currentTime: number, duration: number) => void,
  onLevel?: (level: number) => void,
): number {
  const embedded = embeddedVoiceUrl(clip.id);
  const src = embedded ?? clip.audioUrl;
  if (src) {
    // Real recorded/generated audio (ElevenLabs voice pack, library clips).
    try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch { /* noop */ }
    playRecordedAudio(src, { onDone, onError, onProgress, onLevel, fallbackSec: clipDuration(clip) });
    return clipDuration(clip);
  }
  if (clip.kind === "voice") return playVoiceChallenge(clip, onDone);
  onError?.({ message: "This challenge has no audio to play.", blocked: false });
  onDone?.();
  return 0;
}

/** Short UI blip (countdown ticks, vote confirm). */
export function blip(freq = 880, dur = 0.12): void {
  try {
    const ctx = audioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.25, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  } catch { /* audio unavailable — stay silent */ }
}

/**
 * Mic-denied fallback: renders a silly synth imitation of the clip as a WAV
 * blob so the player can still submit an entry.
 */
export async function synthImitationWav(clip: Clip | undefined): Promise<Blob> {
  const rate = 22050;
  const seconds = 3.2;
  const offline = new OfflineAudioContext(1, rate * seconds, rate);
  const master = offline.createGain();
  master.gain.value = 0.9;
  master.connect(offline.destination);
  // Spaceless scripts (Japanese) chunk into syllable-sized pieces so
  // the fallback is a full-length performance, not one short blip.
  const transcriptPieces = clip?.transcript
    ? (() => {
        const words = clip.transcript.split(/\s+/).filter(Boolean);
        if (words.length >= 4) return words.slice(0, 14);
        const chars = [...clip.transcript.replace(/[^\p{L}\p{N}]/gu, "")];
        const size = Math.max(1, Math.ceil(chars.length / 12));
        const pieces: string[] = [];
        for (let i = 0; i < chars.length && pieces.length < 14; i += size) {
          pieces.push(chars.slice(i, i + size).join(""));
        }
        return pieces.length ? pieces : words;
      })()
    : [];
  const voiceNotes = (clip?.kind === "voice" || clip?.kind === "custom") && transcriptPieces.length
    ? transcriptPieces.map((word, i) =>
        n(i * 0.21, 0.18, (clip.speech?.pitch ?? 1) * (300 + (word.length % 5) * 55),
          { f2: (clip.speech?.pitch ?? 1) * (260 + (word.length % 4) * 60), vib: 22 }))
    : null;
  const notes = voiceNotes
    ?? [n(0, 0.5, 440, { f2: 660 }), n(0.7, 0.6, 660, { f2: 440 })];
  // Wobbly detuned copy of the original melody = instant funny imitation.
  const wobble = notes.map((note) => ({
    ...note,
    f: note.f ? note.f * 1.18 : 0,
    f2: note.f2 ? note.f2 * 0.86 : undefined,
    vib: (note.vib ?? 0) + 34,
    type: "sawtooth" as OscillatorType,
    gain: Math.min(0.5, note.gain ?? 0.45),
  }));
  for (const note of wobble) playNote(offline as unknown as AudioContext, master, note, 0.1);
  const rendered = await offline.startRendering();
  return encodeWav(rendered);
}

function encodeWav(buffer: AudioBuffer): Blob {
  const samples = buffer.getChannelData(0);
  const rate = buffer.sampleRate;
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); writeStr(8, "WAVE");
  writeStr(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  writeStr(36, "data"); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, Math.floor(v * 32767), true);
  }
  return new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" });
}

/** Decode any recorded blob to 16 kHz mono WAV so the server can
 *  independently analyze the performance audio when scoring. */
export async function blobToWav16k(blob: Blob): Promise<Blob> {
  const buf = await blob.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const decoded = await ctx.decodeAudioData(buf.slice(0));
  const frames = Math.floor(decoded.duration * 16000);
  const render = new OfflineAudioContext(1, Math.max(1, frames), 16000);
  const src = render.createBufferSource();
  src.buffer = decoded;
  src.connect(render.destination);
  src.start();
  return encodeWav(await render.startRendering());
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const { bytesToBase64 } = await import("@hatch/space-sdk/client");
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}
