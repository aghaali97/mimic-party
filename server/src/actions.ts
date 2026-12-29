// Mimic Party — server-authoritative multiplayer voice imitation game.
//
// Rooms of 4–8 players (bots can fill seats for solo testing), 5 rounds.
// Each round: everyone hears the same original challenge, then players
// perform ONE BY ONE at the central microphone — walk in, one 8-second
// recording attempt, submit for server analysis, IMMEDIATE voice-match
// score reveal (0–100 with category breakdown) while the performer is
// still at the mic, funny reaction, walk back, next performer — while
// everyone else watches the same synchronized stage. The next turn can
// never start before the current result is published. There is no
// voting: each imitation is scored automatically against the original
// audio (content 25, pronunciation 25, timing 15, pitch 15, delivery
// 10, similarity 10; configurable weights totalling 100) and the
// highest cumulative score wins. Ties share the rank. Recordings live
// as temporary blobs and are deleted when the game ends.
//
// Sync model: actions + ctx.invalidateQueries, plus a 1s client poll so
// time-based phase transitions advance even for share-link guests.
// Identity is the room join code + a per-player secret token (guests have
// no verified viewer identity), checked on every action.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, gt, lt } from "drizzle-orm";
import * as schema from "./schema";
import { analyzeFeatures, featuresFromSamples, parseWav16k, type ScoreBreakdown } from "./analysis";
import { REFERENCE_FEATURES, REFERENCE_TRANSCRIPTS, type ReferenceFeatures } from "./referenceFeatures";

const THEMES = ["all", "anime", "mouse", "telugu", "reels", "movie", "comedy", "custom"] as const;
type Theme = (typeof THEMES)[number];
const LEVELS = ["casual", "party", "expert"] as const;
type Level = (typeof LEVELS)[number];
/** Later rounds are worth more: round 1 x1, then +0.25 each round. */
const roundMultiplier = (round: number) => 1 + Math.max(0, round - 1) * 0.25;
const totalRoundsOf = (room: Room) => (room.totalRounds === 7 ? 7 : 5);
const MIN_PLAYERS = 4;
const MAX_PLAYERS = 8;
const RECORD_MS = 8_000;
const BOT_RECORD_MS = 4_200;
const PHASE_MS: Record<string, number> = {
  listen: 14_000,
  scoring: 30_000,
  results: 22_000,
};
// One performer's stage turn: walk to the mic, record, wait for the
// server's actual analysis, reveal the score at the mic, walk back.
// Every client animates from these server timestamps, so all screens
// show the same character moving at the same time. "analyzing" is the
// wait-for-backend window (upload + retry); it only expires into an
// honest error/no-take reveal so a vanished performer cannot deadlock
// the room — a real score is never invented to fill it.
const TURN_MS: Record<string, number> = {
  "walk-in": 2_800,
  record: RECORD_MS,
  analyzing: 30_000,
  reveal: 12_000,
  "walk-back": 2_400,
};
const REVEAL_ERROR_MS = 7_000;
export type ScoreWeights = {
  content: number; pronunciation: number; timing: number;
  pitch: number; delivery: number; similarity: number;
};
const DEFAULT_WEIGHTS: ScoreWeights = {
  content: 25, pronunciation: 25, timing: 15, pitch: 15, delivery: 10, similarity: 10,
};
const WEIGHT_KEYS = Object.keys(DEFAULT_WEIGHTS) as (keyof ScoreWeights)[];
/** Weights always total exactly 100 (integer points, largest remainder). */
function normalizeWeights(w: ScoreWeights): ScoreWeights {
  const total = WEIGHT_KEYS.reduce((a, k) => a + Math.max(0, w[k]), 0);
  if (total <= 0) return { ...DEFAULT_WEIGHTS };
  const exact = WEIGHT_KEYS.map((k) => (Math.max(0, w[k]) / total) * 100);
  const out = { ...DEFAULT_WEIGHTS };
  let assigned = 0;
  WEIGHT_KEYS.forEach((k, i) => { out[k] = Math.floor(exact[i] ?? 0); assigned += out[k]; });
  const byRemainder = WEIGHT_KEYS
    .map((k, i) => ({ k, r: (exact[i] ?? 0) - Math.floor(exact[i] ?? 0) }))
    .sort((a, b) => b.r - a.r);
  for (let i = 0; assigned < 100 && i < byRemainder.length; i++, assigned++) {
    const key = byRemainder[i]?.k;
    if (key) out[key] += 1;
  }
  return out;
}
function parseWeights(raw: string): ScoreWeights {
  try {
    const parsed = JSON.parse(raw) as Partial<ScoreWeights>;
    // Rooms created before the 25/25 rebalance stored the old default
    // (30/20/15/15/10/10); upgrade those to the current default. A host
    // who deliberately set exactly those numbers gets the new default
    // too — they can re-drag the sliders in the lobby.
    if (parsed.content === 30 && parsed.pronunciation === 20
      && parsed.timing === 15 && parsed.pitch === 15
      && parsed.delivery === 10 && parsed.similarity === 10) {
      return { ...DEFAULT_WEIGHTS };
    }
    const out = { ...DEFAULT_WEIGHTS };
    for (const k of WEIGHT_KEYS) {
      const v = parsed[k];
      if (typeof v === "number" && Number.isFinite(v)) out[k] = Math.max(0, Math.min(100, v));
    }
    return normalizeWeights(out);
  } catch { return { ...DEFAULT_WEIGHTS }; }
}
function parseTurnOrder(raw: string): number[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is number => typeof x === "number") : [];
  } catch { return []; }
}
const AWAY_MS = 25_000;
const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_AUDIO_B64 = 3_500_000;
const MAX_CLIP_B64 = 9_000_000; // ~6.7 MB uploaded challenge clip
const PACKS = ["pop-culture", "mixed", "custom"] as const;
type Pack = (typeof PACKS)[number];
/** Rooms saved before the Classic Sounds pack was removed play Pop Culture. */
const normalizePack = (pack: string): Pack =>
  (PACKS as readonly string[]).includes(pack) ? (pack as Pack) : "pop-culture";

// Original built-in clip library: Pop Culture challenges are original
// dialogue performed by the ElevenLabs human voices embedded in the
// client; the server picks ids. Adding a future licensed dialogue
// pack = new ids here + client rows.
// POP CULTURE VOICE CHALLENGES — 35 original ElevenLabs-generated human
// voice recordings embedded in the client (client/src/assets/voices/):
// anime (incl. wall/giant adventure lines), cute electric mouse squeaks,
// Telugu dialogues, reels, movie and comedy. Each Pop Culture round
// picks a random subcategory different from the previous round's, so
// every style — Telugu and mouse included — comes up across games.
const POP_GROUPS: readonly (readonly string[])[] = [
  ["anime-01-power-up", "anime-02-victory", "anime-03-villain-laugh", "anime-04-shock", "anime-05-emotional",
   "anime-extra-01-freedom", "anime-extra-02-comrades", "anime-extra-03-walls", "anime-extra-04-giant-steps", "anime-extra-05-promise"],
  ["mouse-01-spark", "mouse-02-surprise", "mouse-03-happy"],
  ["telugu-01-mass-entry", "telugu-02-plan", "telugu-03-overaction", "telugu-04-final-word",
   "telugu-05-surprise", "telugu-06-no-fear", "telugu-07-biryani"],
  ["reels-01-surprise", "reels-02-sarcastic", "reels-03-spanish", "reels-04-confused", "reels-05-laugh"],
  ["movie-01-villain", "movie-02-hero", "movie-03-farewell", "movie-04-spanish-villain", "movie-05-victory"],
  ["comedy-01-hindi", "comedy-02-baby", "comedy-03-sneeze", "comedy-04-announcer", "comedy-05-nervous"],
];
const POP_CLIP_IDS = POP_GROUPS.flat();
const THEME_GROUP: Partial<Record<Theme, number>> = {
  anime: 0, mouse: 1, telugu: 2, reels: 3, movie: 4, comedy: 5,
};
/** Built-in clip difficulty (mirrors client voicePack metadata) for level filtering. */
const CLIP_DIFFICULTY: Record<string, string> = {
  "anime-01-power-up": "Hard", "anime-02-victory": "Medium", "anime-03-villain-laugh": "Medium",
  "anime-04-shock": "Easy", "anime-05-emotional": "Hard", "anime-extra-01-freedom": "Hard",
  "anime-extra-02-comrades": "Medium", "anime-extra-03-walls": "Medium",
  "anime-extra-04-giant-steps": "Medium", "anime-extra-05-promise": "Hard",
  "mouse-01-spark": "Easy", "mouse-02-surprise": "Easy", "mouse-03-happy": "Easy",
  "telugu-01-mass-entry": "Medium", "telugu-02-plan": "Medium", "telugu-03-overaction": "Easy",
  "telugu-04-final-word": "Medium", "telugu-05-surprise": "Easy", "telugu-06-no-fear": "Medium",
  "telugu-07-biryani": "Easy", "reels-01-surprise": "Easy", "reels-02-sarcastic": "Easy",
  "reels-03-spanish": "Medium", "reels-04-confused": "Easy", "reels-05-laugh": "Medium",
  "movie-01-villain": "Medium", "movie-02-hero": "Medium", "movie-03-farewell": "Hard",
  "movie-04-spanish-villain": "Hard", "movie-05-victory": "Medium",
  "comedy-01-hindi": "Medium", "comedy-02-baby": "Medium", "comedy-03-sneeze": "Easy",
  "comedy-04-announcer": "Hard", "comedy-05-nervous": "Medium",
};
const LEVEL_DIFFICULTIES: Record<Level, string[] | null> = {
  casual: ["Easy", "Medium"], party: null, expert: ["Medium", "Hard", "Expert"],
};

const BOT_NAMES = ["Beep", "Wobble", "Noodle", "Pickle", "Biscuit", "Ziggy", "Momo"];

type Room = typeof schema.rooms.$inferSelect;
type Player = typeof schema.players.$inferSelect;
type Phase = Room["phase"];

const now = () => Date.now();
const rand = (n: number) => Math.floor(Math.random() * n);
const pick = <T,>(arr: readonly T[]): T => arr[rand(arr.length)] as T;

function makeCode(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 5 }, () => chars[rand(chars.length)]).join("");
}
function makeToken(): string {
  return Array.from({ length: 24 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[rand(36)]).join("");
}

async function loadRoom(ctx: Ctx, code: string): Promise<Room> {
  const db = ctx.db<typeof schema>();
  const [room] = await db.select().from(schema.rooms).where(eq(schema.rooms.code, code.toUpperCase()));
  if (!room) throw new Error("Room not found. Check the join code.");
  return room;
}

async function loadPlayers(ctx: Ctx, roomId: number): Promise<Player[]> {
  return ctx.db<typeof schema>().select().from(schema.players)
    .where(eq(schema.players.roomId, roomId)).orderBy(asc(schema.players.id));
}

async function authPlayer(ctx: Ctx, code: string, token: string): Promise<{ room: Room; me: Player }> {
  const room = await loadRoom(ctx, code);
  const players = await loadPlayers(ctx, room.id);
  const me = players.find((p) => p.token === token && p.isBot === 0);
  if (!me) throw new Error("You are not in this room anymore. Join again with the code.");
  return { room, me };
}

async function setPhase(
  ctx: Ctx, room: Room, phase: Phase, extra: Partial<Room> = {},
  durationMs?: number | null,
): Promise<Room> {
  const db = ctx.db<typeof schema>();
  const started = now();
  const duration = durationMs === undefined ? (PHASE_MS[phase] ?? null) : durationMs;
  const endsAt = duration ? started + duration : null;
  const [updated] = await db.update(schema.rooms)
    .set({ ...extra, phase, phaseStartedAt: started, phaseEndsAt: endsAt, updatedAt: started })
    .where(eq(schema.rooms.id, room.id)).returning();
  return updated ?? { ...room, ...extra, phase, phaseStartedAt: started, phaseEndsAt: endsAt };
}

/** Funny synth "voice" WAV for bots — chirps with vibrato, encoded as PCM16. */
function botWav(seed: number): Uint8Array {
  const rate = 16000;
  const seconds = 2.5 + (seed % 3);
  const samples = Math.floor(rate * seconds);
  const data = new Int16Array(samples);
  let s = seed * 7919 + 13;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  let t = 0;
  while (t < seconds - 0.3) {
    const dur = 0.18 + rnd() * 0.35;
    const f0 = 220 + rnd() * 520;
    const f1 = 220 + rnd() * 520;
    const start = Math.floor(t * rate);
    const len = Math.floor(dur * rate);
    for (let i = 0; i < len && start + i < samples; i++) {
      const p = i / len;
      const freq = f0 + (f1 - f0) * p + Math.sin(p * Math.PI * 10) * 30;
      const env = Math.sin(p * Math.PI);
      const phase = 2 * Math.PI * freq * (i / rate);
      const v = (Math.sin(phase) * 0.7 + Math.sin(phase * 2) * 0.25) * env * 0.8;
      data[start + i] = Math.max(-32767, Math.min(32767, Math.floor(v * 32767)));
    }
    t += dur + 0.06 + rnd() * 0.15;
  }
  const buf = new Uint8Array(44 + samples * 2);
  const view = new DataView(buf.buffer);
  const writeStr = (off: number, str: string) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
  writeStr(0, "RIFF"); view.setUint32(4, 36 + samples * 2, true); writeStr(8, "WAVE");
  writeStr(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  writeStr(36, "data"); view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, data[i] ?? 0, true);
  return buf;
}

async function deleteRoomRecordings(ctx: Ctx, roomId: number): Promise<void> {
  const db = ctx.db<typeof schema>();
  const recs = await db.select().from(schema.recordings).where(eq(schema.recordings.roomId, roomId));
  for (const r of recs) await ctx.blobs.delete(r.blobKey).catch(() => undefined);
  await db.delete(schema.recordings).where(eq(schema.recordings.roomId, roomId));
  await db.delete(schema.votes).where(eq(schema.votes.roomId, roomId));
  await db.delete(schema.reactions).where(eq(schema.reactions.roomId, roomId));
}

async function eligibleCustomClipIds(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.db<typeof schema>().select().from(schema.audioClips)
    .where(and(eq(schema.audioClips.enabled, 1), eq(schema.audioClips.licenseStatus, "verified")));
  return rows.map((r) => `custom:${r.clipKey}`);
}

async function startRound(ctx: Ctx, room: Room, round: number): Promise<Room> {
  let used: string[] = [];
  try { used = JSON.parse(room.usedClips) as string[]; } catch { used = []; }
  let pool: readonly string[];
  const customIds = await eligibleCustomClipIds(ctx);
  const pack = normalizePack(room.pack);
  const theme = (THEMES as readonly string[]).includes(room.theme) ? room.theme : "all";
  const themeGroup = THEME_GROUP[theme];
  if (theme === "custom") {
    pool = customIds.length ? customIds : [...POP_CLIP_IDS];
  } else if (themeGroup !== undefined) {
    // Host picked a theme: every round stays in that theme.
    pool = POP_GROUPS[themeGroup] ?? [...POP_CLIP_IDS];
  } else if (pack === "pop-culture") {
    // Random subcategory each round, never the same style twice in a row.
    const lastGroup = POP_GROUPS.findIndex((g) => room.clipId !== null && g.includes(room.clipId));
    const choices = POP_GROUPS.filter((_, i) => i !== lastGroup);
    pool = pick(choices.length ? choices : POP_GROUPS);
  } else if (pack === "custom") {
    pool = customIds.length ? customIds : [...POP_CLIP_IDS];
  } else {
    pool = [...POP_CLIP_IDS, ...customIds];
  }
  // Level filter: Casual = Easy/Medium, Expert = Medium/Hard/Expert.
  const level = (LEVELS as readonly string[]).includes(room.level) ? room.level : "party";
  const allowed = LEVEL_DIFFICULTIES[level];
  if (allowed) {
    const customDifficulty = new Map<string, string>();
    if (pool.some((c) => c.startsWith("custom:"))) {
      const rows = await ctx.db<typeof schema>().select().from(schema.audioClips)
        .where(and(eq(schema.audioClips.enabled, 1), eq(schema.audioClips.licenseStatus, "verified")));
      for (const r of rows) customDifficulty.set(`custom:${r.clipKey}`, r.difficulty);
    }
    const filtered = pool.filter((c) => allowed.includes(CLIP_DIFFICULTY[c] ?? customDifficulty.get(c) ?? "Medium"));
    if (filtered.length) pool = filtered;
  }
  const fresh = pool.filter((c) => !used.includes(c));
  const clipId = pick(fresh.length ? fresh : pool);
  // Turn order: everyone active this round, rotated each round so the
  // same player does not always perform first (fairness).
  const players = await loadPlayers(ctx, room.id);
  const active = players.filter((p) => p.activeFromRound <= round).map((p) => p.id);
  const rotate = active.length ? (round - 1) % active.length : 0;
  const turnOrder = [...active.slice(rotate), ...active.slice(0, rotate)];
  return setPhase(ctx, room, "listen", {
    round, clipId, usedClips: JSON.stringify([...used, clipId]),
    turnIndex: 0, turnOrder: JSON.stringify(turnOrder), turnStage: "walk-in",
  });
}

function currentPerformerId(room: Room): number | null {
  return parseTurnOrder(room.turnOrder)[room.turnIndex] ?? null;
}

async function botRecordingFor(ctx: Ctx, room: Room, bot: Player): Promise<void> {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.recordings).where(and(
    eq(schema.recordings.roomId, room.id),
    eq(schema.recordings.round, room.round),
    eq(schema.recordings.playerId, bot.id),
  ));
  if (existing.length) return;
  const key = `echo/${room.code}/${room.round}/${makeToken()}.wav`;
  await ctx.blobs.put(key, botWav(bot.id * 31 + room.round * 7), { contentType: "audio/wav" });
  await db.insert(schema.recordings).values({
    roomId: room.id, round: room.round, playerId: bot.id,
    blobKey: key, mime: "audio/wav", shuffleOrder: rand(100000), createdAt: now(),
  });
}

/** Move the stage to a performer's walk-in (or scoring when done). */
async function enterTurn(ctx: Ctx, room: Room, turnIndex: number): Promise<Room> {
  const order = parseTurnOrder(room.turnOrder);
  if (turnIndex >= order.length) return enterScoring(ctx, room);
  return setPhase(ctx, room, "perform",
    { turnIndex, turnStage: "walk-in" }, TURN_MS["walk-in"]);
}

/** The current performer's recording this round, if it has landed. */
async function recordingFor(ctx: Ctx, room: Room, playerId: number) {
  const [rec] = await ctx.db<typeof schema>().select().from(schema.recordings).where(and(
    eq(schema.recordings.roomId, room.id),
    eq(schema.recordings.round, room.round),
    eq(schema.recordings.playerId, playerId),
  ));
  return rec ?? null;
}

/**
 * Publish the current performer's result at the microphone. Scored
 * reveals get the full celebration window; error/no-take reveals are
 * shorter but still shown to everyone before the walk-back, so the
 * next performer never starts before the current result is known.
 */
async function enterReveal(ctx: Ctx, room: Room, scored: boolean): Promise<Room> {
  return setPhase(ctx, room, "perform", { turnStage: "reveal" },
    scored ? TURN_MS["reveal"] : REVEAL_ERROR_MS);
}

async function enterPerform(ctx: Ctx, room: Room): Promise<Room> {
  // Rebuild the order if it is empty (legacy rooms / late joiners).
  if (!parseTurnOrder(room.turnOrder).length) {
    const players = await loadPlayers(ctx, room.id);
    const active = players.filter((p) => p.activeFromRound <= room.round).map((p) => p.id);
    room = { ...room, turnOrder: JSON.stringify(active) };
  }
  return enterTurn(ctx, room, 0);
}

async function enterScoring(ctx: Ctx, room: Room): Promise<Room> {
  const recs = await ctx.db<typeof schema>().select().from(schema.recordings)
    .where(and(eq(schema.recordings.roomId, room.id), eq(schema.recordings.round, room.round)));
  if (recs.length === 0) return enterResults(ctx, room);
  if (recs.every((r) => r.scoreTotal !== null)) return enterResults(ctx, room);
  return setPhase(ctx, room, "scoring");
}

type RoundScore = { round: number; score: number; earned?: number; bonus?: number; multiplier?: number };
function parseRoundScores(raw: string): RoundScore[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is RoundScore =>
      !!x && typeof x === "object"
      && typeof (x as RoundScore).round === "number"
      && typeof (x as RoundScore).score === "number");
  } catch { return []; }
}

async function enterResults(ctx: Ctx, room: Room): Promise<Room> {
  const db = ctx.db<typeof schema>();
  const recs = await db.select().from(schema.recordings)
    .where(and(eq(schema.recordings.roomId, room.id), eq(schema.recordings.round, room.round)));
  // Award each performer's automatic voice-match score once and store
  // it in their per-round history for the final leaderboard. Unscored
  // or missing performances honestly earn 0 for the round. The stored
  // history doubles as the guard against double-awarding a round.
  const players = await loadPlayers(ctx, room.id);
  // Cumulative points: base voice-match x round multiplier + bonuses
  // (top mimic +10, 85+ star +5, good vibes received +2 each, cap +10).
  const multiplier = roundMultiplier(room.round);
  const scoredTotals = recs.map((r) => r.scoreTotal ?? 0);
  const topScore = scoredTotals.length ? Math.max(...scoredTotals) : 0;
  const vibeRows = await db.select().from(schema.reactions).where(and(
    eq(schema.reactions.roomId, room.id), eq(schema.reactions.round, room.round),
    eq(schema.reactions.kind, "vibes"),
  ));
  for (const playerId of parseTurnOrder(room.turnOrder)) {
    const player = players.find((p) => p.id === playerId);
    if (!player) continue;
    const history = parseRoundScores(player.roundScores);
    if (history.some((h) => h.round === room.round)) continue;
    const roundScore = recs.find((r) => r.playerId === playerId)?.scoreTotal ?? 0;
    const vibes = vibeRows.filter((v) => v.targetPlayerId === playerId).length;
    const bonus = (roundScore > 0 && roundScore === topScore ? 10 : 0)
      + (roundScore >= 85 ? 5 : 0) + Math.min(10, vibes * 2);
    const earned = Math.round(roundScore * multiplier) + bonus;
    await db.update(schema.players)
      .set({
        score: player.score + earned,
        roundScores: JSON.stringify([...history,
          { round: room.round, score: roundScore, earned, bonus, multiplier }]),
      })
      .where(eq(schema.players.id, player.id));
  }
  return setPhase(ctx, room, "results");
}

async function enterFinished(ctx: Ctx, room: Room): Promise<Room> {
  // Temporary recordings are deleted as soon as the game ends.
  await deleteRoomRecordings(ctx, room.id);
  return setPhase(ctx, room, "finished", { clipId: null });
}

/** Advance time-based phases/turns. Loops so an unwatched room catches up. */
async function maybeAdvance(ctx: Ctx, roomIn: Room): Promise<Room> {
  let room = roomIn;
  // Legacy rooms from the voting era land in the new flow safely.
  const legacy = room.phase as string;
  if (["countdown", "record", "collect"].includes(legacy)) {
    room = await enterPerform(ctx, room);
  } else if (["playback", "voting"].includes(legacy)) {
    room = await enterScoring(ctx, room);
  }
  for (let i = 0; i < 40; i++) {
    if (!room.phaseEndsAt || now() < room.phaseEndsAt) break;
    switch (room.phase) {
      case "listen":
        room = await enterPerform(ctx, room);
        break;
      case "perform": {
        const performerId = currentPerformerId(room);
        const players = await loadPlayers(ctx, room.id);
        const performer = players.find((p) => p.id === performerId);
        if (room.turnStage === "walk-in") {
          // A performer who vanished is skipped, never blocking the stage.
          if (!performer || (performer.isBot === 0 && now() - performer.lastSeenAt > 15_000)) {
            room = await enterTurn(ctx, room, room.turnIndex + 1);
          } else {
            if (performer.isBot === 1) await botRecordingFor(ctx, room, performer);
            room = await setPhase(ctx, room, "perform", { turnStage: "record" },
              performer.isBot === 1 ? BOT_RECORD_MS : RECORD_MS);
          }
        } else if (room.turnStage === "record") {
          // Recording window over: wait for the actual server score.
          // Bots are analyzed right here from their stored take; humans
          // go to "analyzing" until their upload lands and is scored
          // (submitRecording then publishes the reveal immediately).
          if (performer?.isBot === 1) {
            await botRecordingFor(ctx, room, performer);
            const rec = await recordingFor(ctx, room, performer.id);
            if (rec && rec.scoreTotal === null) {
              const derived = await serverScore(ctx, room,
                botWav(performer.id * 31 + room.round * 7));
              if (derived) {
                await ctx.db<typeof schema>().update(schema.recordings)
                  .set(scoreColumns(derived)).where(eq(schema.recordings.id, rec.id));
              }
            }
            const finalRec = await recordingFor(ctx, room, performer.id);
            room = await enterReveal(ctx, room,
              finalRec !== null && finalRec.scoreTotal !== null);
          } else {
            const rec = performerId ? await recordingFor(ctx, room, performerId) : null;
            room = rec !== null && rec.scoreTotal !== null
              ? await enterReveal(ctx, room, true)
              : await setPhase(ctx, room, "perform", { turnStage: "analyzing" },
                  TURN_MS["analyzing"]);
          }
        } else if (room.turnStage === "analyzing") {
          // Analysis window expired without a published score: show the
          // honest error/no-take reveal (never an invented number),
          // then walk back. A late scored upload during reveal replaces
          // it with the real result.
          const rec = performerId ? await recordingFor(ctx, room, performerId) : null;
          room = await enterReveal(ctx, room, rec !== null && rec.scoreTotal !== null);
        } else if (room.turnStage === "reveal") {
          room = await setPhase(ctx, room, "perform", { turnStage: "walk-back" }, TURN_MS["walk-back"]);
        } else {
          room = await enterTurn(ctx, room, room.turnIndex + 1);
        }
        break;
      }
      case "scoring":
        room = await enterResults(ctx, room);
        break;
      case "results":
        room = room.round >= totalRoundsOf(room)
          ? await enterFinished(ctx, room)
          : await startRound(ctx, room, room.round + 1);
        break;
      default:
        return room;
    }
    ctx.invalidateQueries();
  }
  return room;
}

/** Early advance when every recording has its automatic score. */
async function checkEarlyAdvance(ctx: Ctx, room: Room): Promise<Room> {
  if (room.phase !== "scoring") return room;
  const recs = await ctx.db<typeof schema>().select().from(schema.recordings)
    .where(and(eq(schema.recordings.roomId, room.id), eq(schema.recordings.round, room.round)));
  if (recs.length && recs.every((r) => r.scoreTotal !== null)) {
    return enterResults(ctx, room);
  }
  return room;
}

async function cleanupOldRooms(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const old = await db.select().from(schema.rooms).where(lt(schema.rooms.createdAt, now() - ROOM_TTL_MS)).limit(10);
  for (const room of old) {
    await deleteRoomRecordings(ctx, room.id);
    await db.delete(schema.players).where(eq(schema.players.roomId, room.id));
    await db.delete(schema.rooms).where(eq(schema.rooms.id, room.id));
  }
}

const joinResponse = z.object({
  code: z.string(), token: z.string(), playerId: z.number(),
  spectator: z.boolean(), activeFromRound: z.number(),
});

const weightsSchema = z.object({
  content: z.number(), pronunciation: z.number(), timing: z.number(),
  pitch: z.number(), delivery: z.number(), similarity: z.number(),
});

const stateResponse = z.object({
  serverNow: z.number(),
  code: z.string(),
  phase: z.enum(["lobby", "listen", "perform", "scoring", "results", "finished"]),
  round: z.number(),
  totalRounds: z.number(),
  clipId: z.string().nullable(),
  pack: z.enum(PACKS),
  theme: z.enum(THEMES),
  level: z.enum(LEVELS),
  multiplier: z.number(),
  phaseStartedAt: z.number(),
  phaseEndsAt: z.number().nullable(),
  hostPlayerId: z.number().nullable(),
  meId: z.number(),
  // Stage turn state: who performs now, in which sub-stage, who is next.
  turnIndex: z.number(),
  turnOrder: z.array(z.number()),
  turnStage: z.enum(["walk-in", "record", "analyzing", "reveal", "walk-back"]),
  performerId: z.number().nullable(),
  weights: weightsSchema,
  players: z.array(z.object({
    id: z.number(), name: z.string(), color: z.number(), isBot: z.boolean(),
    score: z.number(), present: z.boolean(), submitted: z.boolean(),
    // Published only once that performer's reveal has happened (or in
    // scoring/results) — never while their analysis is still pending.
    roundScore: z.number().nullable(),
    roundScores: z.array(z.object({
      round: z.number(), score: z.number(),
      earned: z.number().optional(), bonus: z.number().optional(),
      multiplier: z.number().optional(),
    })),
    ready: z.boolean(), vibes: z.number(), playerLevel: z.number(),
    spectator: z.boolean(), activeFromRound: z.number(),
  })),
  entries: z.array(z.object({
    id: z.number(), playerId: z.number(), audioUrl: z.string(), isMine: z.boolean(),
    playerName: z.string(), playerColor: z.number(),
    scoreTotal: z.number().nullable(),
    components: z.object({
      content: z.number().nullable(), pronunciation: z.number().nullable(),
      timing: z.number().nullable(), pitch: z.number().nullable(),
      delivery: z.number().nullable(), similarity: z.number().nullable(),
    }).nullable(),
    weightsUsed: weightsSchema.nullable(),
    confidence: z.enum(["high", "medium", "low"]).nullable(),
    notes: z.array(z.string()),
    heardTranscript: z.string(),
    earned: z.number().nullable(), bonus: z.number().nullable(),
    multiplier: z.number().nullable(), cumulative: z.number(),
  })),
  winners: z.array(z.number()),
  clip: z.object({
    id: z.string(), title: z.string(), description: z.string(), category: z.string(),
    language: z.string(), difficulty: z.string(), durationMs: z.number(),
    audioUrl: z.string(), transcript: z.string(), translation: z.string(),
    translationHi: z.string(), romanization: z.string(),
    sourceType: z.string(), licenseStatus: z.string(),
  }).nullable(),
  reactions: z.array(z.object({
    id: z.number(),
    kind: z.enum(["laugh", "fire", "clap", "wow", "vibes", "tomato", "micdrop", "banana"]),
    targetPlayerId: z.number().nullable(),
    playerName: z.string(), playerColor: z.number(), createdAt: z.number(),
  })),
});

type StateOut = z.infer<typeof stateResponse>;

type StoredScore = {
  components: StateOut["entries"][number]["components"];
  weightsUsed: ScoreWeights | null;
  notes: string[];
};

function parseStoredScore(raw: string | null): StoredScore {
  if (!raw) return { components: null, weightsUsed: null, notes: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<StoredScore>;
    return {
      components: parsed.components ?? null,
      weightsUsed: parsed.weightsUsed ?? null,
      notes: Array.isArray(parsed.notes) ? parsed.notes.filter((n) => typeof n === "string") : [],
    };
  } catch { return { components: null, weightsUsed: null, notes: [] }; }
}

async function buildState(ctx: Ctx, roomIn: Room, me: Player): Promise<StateOut> {
  const db = ctx.db<typeof schema>();
  let room = await maybeAdvance(ctx, roomIn);
  // Heartbeat (throttled) + host transfer if the host vanished.
  let players = await loadPlayers(ctx, room.id);
  const meRow = players.find((p) => p.id === me.id) ?? me;
  if (now() - meRow.lastSeenAt > 4000) {
    await db.update(schema.players).set({ lastSeenAt: now() }).where(eq(schema.players.id, me.id));
    players = players.map((p) => (p.id === me.id ? { ...p, lastSeenAt: now() } : p));
  }
  const host = players.find((p) => p.id === room.hostPlayerId);
  if (host && host.isBot === 0 && now() - host.lastSeenAt > AWAY_MS) {
    const next = players.find((p) => p.isBot === 0 && p.activeFromRound <= Math.max(1, room.round) && now() - p.lastSeenAt < AWAY_MS) ?? players.find((p) => p.isBot === 0 && now() - p.lastSeenAt < AWAY_MS);
    if (next && next.id !== host.id) {
      await db.update(schema.rooms).set({ hostPlayerId: next.id }).where(eq(schema.rooms.id, room.id));
      room = { ...room, hostPlayerId: next.id };
      ctx.invalidateQueries();
    }
  }

  const recs = room.round > 0
    ? await db.select().from(schema.recordings)
        .where(and(eq(schema.recordings.roomId, room.id), eq(schema.recordings.round, room.round)))
        .orderBy(asc(schema.recordings.id))
    : [];
  const scored = recs.filter((r) => r.scoreTotal !== null);
  const maxScore = scored.length ? Math.max(...scored.map((r) => r.scoreTotal ?? 0)) : 0;
  // Round winners: highest automatic score; ties share the win fairly.
  const winners = room.phase === "results" && scored.length
    ? scored.filter((r) => (r.scoreTotal ?? 0) === maxScore).map((r) => r.playerId)
    : [];

  // Entries (score breakdown + replay audio) publish per performance:
  // during the reveal the whole room sees the current performer's
  // result; scoring/results show everyone. Before reveal, nothing
  // about a pending score leaks to any client.
  const revealPerformerId = room.phase === "perform" && room.turnStage === "reveal"
    ? currentPerformerId(room) : null;
  const visibleRecs = room.phase === "scoring" || room.phase === "results"
    ? recs
    : revealPerformerId !== null
      ? recs.filter((r) => r.playerId === revealPerformerId)
      : [];
  const entries = visibleRecs.length
    ? await Promise.all(visibleRecs.map(async (r) => {
        const owner = players.find((p) => p.id === r.playerId);
        const stored = parseStoredScore(r.scoreJson);
        return {
          id: r.id,
          playerId: r.playerId,
          audioUrl: await ctx.blobs.getUrl(r.blobKey).catch(() => ""),
          isMine: r.playerId === me.id,
          playerName: owner?.name ?? "Someone",
          playerColor: owner?.color ?? 0,
          scoreTotal: r.scoreTotal,
          components: stored.components,
          weightsUsed: stored.weightsUsed,
          confidence: r.confidence,
          notes: stored.notes,
          heardTranscript: r.heardTranscript,
          earned: parseRoundScores(owner?.roundScores ?? "[]")
            .find((h) => h.round === room.round)?.earned ?? null,
          bonus: parseRoundScores(owner?.roundScores ?? "[]")
            .find((h) => h.round === room.round)?.bonus ?? null,
          multiplier: parseRoundScores(owner?.roundScores ?? "[]")
            .find((h) => h.round === room.round)?.multiplier ?? null,
          cumulative: owner?.score ?? 0,
        };
      }))
    : [];

  let clipOut: StateOut["clip"] = null;
  if (room.clipId?.startsWith("custom:")) {
    const key = room.clipId.slice("custom:".length);
    const [row] = await db.select().from(schema.audioClips).where(eq(schema.audioClips.clipKey, key));
    if (row) {
      clipOut = {
        id: room.clipId, title: row.title, description: row.description, category: row.category,
        language: row.language, difficulty: row.difficulty, durationMs: row.durationMs,
        audioUrl: await ctx.blobs.getUrl(row.blobKey).catch(() => ""),
        transcript: row.transcript, translation: row.translation,
        translationHi: row.translationHi, romanization: row.romanization,
        sourceType: row.sourceType, licenseStatus: row.licenseStatus,
      };
    }
  }
  const reactionRows = await db.select().from(schema.reactions)
    .where(and(eq(schema.reactions.roomId, room.id), gt(schema.reactions.createdAt, now() - 7000)))
    .orderBy(desc(schema.reactions.id)).limit(14);

  return {
    serverNow: now(),
    code: room.code,
    phase: room.phase,
    round: room.round,
    totalRounds: totalRoundsOf(room),
    theme: (THEMES as readonly string[]).includes(room.theme) ? room.theme : "all",
    level: (LEVELS as readonly string[]).includes(room.level) ? room.level : "party",
    multiplier: roundMultiplier(Math.max(1, room.round)),
    clipId: room.clipId,
    pack: normalizePack(room.pack),
    phaseStartedAt: room.phaseStartedAt,
    phaseEndsAt: room.phaseEndsAt,
    hostPlayerId: room.hostPlayerId,
    meId: me.id,
    turnIndex: room.turnIndex,
    turnOrder: parseTurnOrder(room.turnOrder),
    turnStage: room.turnStage,
    performerId: room.phase === "perform" ? currentPerformerId(room) : null,
    weights: parseWeights(room.weights),
    players: players.map((p) => {
      // A score becomes public only at that performer's reveal (and
      // stays public afterwards); while analysis is pending it is
      // withheld from every client, including the performer.
      const turnAt = parseTurnOrder(room.turnOrder).indexOf(p.id);
      const published = room.phase === "scoring" || room.phase === "results"
        || (room.phase === "perform" && turnAt >= 0 && (
          turnAt < room.turnIndex
          || (turnAt === room.turnIndex
            && (room.turnStage === "reveal" || room.turnStage === "walk-back"))));
      return {
        id: p.id, name: p.name, color: p.color, isBot: p.isBot === 1,
        score: p.score,
        present: p.isBot === 1 || now() - p.lastSeenAt < AWAY_MS,
        submitted: recs.some((r) => r.playerId === p.id),
        roundScore: published
          ? recs.find((r) => r.playerId === p.id)?.scoreTotal ?? null
          : null,
        roundScores: parseRoundScores(p.roundScores),
        ready: p.isBot === 1 || p.ready === 1,
        vibes: p.vibes,
        playerLevel: 1 + Math.floor(Math.max(0, p.score) / 250),
        spectator: room.phase !== "lobby" && room.phase !== "finished" && p.activeFromRound > room.round,
        activeFromRound: p.activeFromRound,
      };
    }),
    entries,
    winners,
    clip: clipOut,
    reactions: reactionRows.reverse().map((r) => {
      const owner = players.find((p) => p.id === r.playerId);
      return { id: r.id, kind: r.kind, targetPlayerId: r.targetPlayerId, playerName: owner?.name ?? "Someone", playerColor: owner?.color ?? 0, createdAt: r.createdAt };
    }),
  };
}

const okResponse = z.object({ ok: z.literal(true) });
const nameField = z.string().trim().min(1, "Enter a name first.").max(16);
const codeField = z.string().trim().min(4).max(8);
const tokenField = z.string().min(8).max(64);

/* ---------------- Audio Library Manager ----------------
   Manifest rows live in audio_clips; audio bytes live as owned blobs.
   Only enabled + license-verified clips can enter a game. Editing is
   owner-only (verified viewer); anyone can view the manifest/preview. */

function requireOwner(ctx: Ctx): void {
  if (!ctx.viewer?.isOwner) {
    throw new Error("Audio Library editing is for the space owner. Open Mimic Party in your Muse app to manage clips.");
  }
}

const clipMetaFields = {
  title: z.string().trim().min(1, "Give the clip a title.").max(80),
  description: z.string().trim().max(300).default(""),
  category: z.string().trim().min(1).max(60),
  language: z.string().trim().min(2).max(12),
  difficulty: z.enum(["Easy", "Medium", "Hard", "Expert"]).default("Medium"),
  transcript: z.string().trim().max(500).default(""),
  translation: z.string().trim().max(500).default(""),
  translationHi: z.string().trim().max(500).default(""),
  romanization: z.string().trim().max(500).default(""),
  sourceType: z.enum(["original", "licensed"]).default("original"),
  licenseStatus: z.enum(["verified", "unverified"]).default("unverified"),
  licenseNotes: z.string().trim().max(500).default(""),
  enabled: z.boolean().default(false),
};

const clipOut = z.object({
  id: z.number(), clipKey: z.string(), title: z.string(), description: z.string(),
  category: z.string(), language: z.string(), difficulty: z.string(),
  durationMs: z.number(), audioPath: z.string(), mime: z.string(),
  transcript: z.string(), translation: z.string(), translationHi: z.string(),
  romanization: z.string(), sourceType: z.string(), licenseStatus: z.string(),
  licenseNotes: z.string(), enabled: z.boolean(),
  createdAt: z.number(), updatedAt: z.number(),
});
type ClipOut = z.infer<typeof clipOut>;
type ClipRow = typeof schema.audioClips.$inferSelect;

async function toClipOut(ctx: Ctx, row: ClipRow): Promise<ClipOut> {
  return {
    id: row.id, clipKey: row.clipKey, title: row.title, description: row.description,
    category: row.category, language: row.language, difficulty: row.difficulty,
    durationMs: row.durationMs,
    audioPath: await ctx.blobs.getUrl(row.blobKey).catch(() => ""),
    mime: row.mime, transcript: row.transcript, translation: row.translation,
    translationHi: row.translationHi, romanization: row.romanization,
    sourceType: row.sourceType, licenseStatus: row.licenseStatus,
    licenseNotes: row.licenseNotes, enabled: row.enabled === 1,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

function decodeAudio(audioBase64: string, mime: string): { bytes: Uint8Array; ext: string } {
  if (!mime.startsWith("audio/")) throw new Error("That file is not audio. Upload an mp3, m4a, wav, ogg or webm clip.");
  const binary = atob(audioBase64);
  if (binary.length < 1000) throw new Error("That audio file looks empty or too short.");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const ext = mime.includes("mp4") || mime.includes("m4a") ? "m4a"
    : mime.includes("mpeg") || mime.includes("mp3") ? "mp3"
    : mime.includes("wav") ? "wav" : mime.includes("ogg") ? "ogg" : "webm";
  return { bytes, ext };
}

/**
 * Derive the official score on the server from the performance audio
 * itself, against reference features of the original clip (Pop Culture
 * ElevenLabs or library clips with stored features).
 * Client-submitted numbers are never accepted; unanalyzable takes stay
 * unscored rather than trusting a client breakdown.
 */
async function serverScore(
  ctx: Ctx, room: Room, wavBytes: Uint8Array,
): Promise<ScoreBreakdown | null> {
  if (!room.clipId) return null;
  let ref: ReferenceFeatures | undefined = REFERENCE_FEATURES[room.clipId];
  let hasDialogue = !!REFERENCE_TRANSCRIPTS[room.clipId]?.transcript;
  if (!ref && room.clipId.startsWith("custom:")) {
    const key = room.clipId.slice("custom:".length);
    const [row] = await ctx.db<typeof schema>().select().from(schema.audioClips)
      .where(eq(schema.audioClips.clipKey, key));
    if (row?.referenceFeatures) {
      try { ref = JSON.parse(row.referenceFeatures) as ReferenceFeatures; } catch { ref = undefined; }
      hasDialogue = !!row.transcript;
    }
  }
  if (!ref) return null;
  const samples = parseWav16k(wavBytes);
  if (!samples || samples.length < 4000) return null;
  // Every category — words, pronunciation, timing, pitch, delivery,
  // similarity — is measured here on the server from the performance
  // audio against the original clip's reference features. No browser
  // transcript or client-computed number is accepted.
  return analyzeFeatures({
    rec: featuresFromSamples(samples),
    ref: { ...ref, durationSec: ref.voicedEndSec, pitchedFrames: 99 },
    hasDialogue,
    weights: parseWeights(room.weights),
  });
}

function scoreColumns(score: ScoreBreakdown) {
  return {
    scoreTotal: Math.round(score.total),
    scoreJson: JSON.stringify({
      components: score.components, weightsUsed: score.weightsUsed, notes: score.notes,
    }),
    confidence: score.confidence,
    heardTranscript: score.heardTranscript,
  };
}

export const Actions = {
  createRoom: defineAction({
    description: "Creates a private Mimic Party room with a join code; optionally fills seats with bots for solo testing.",
    request: z.object({
      name: nameField, soloTest: z.boolean().default(false),
      pack: z.enum(PACKS).default("pop-culture"),
      totalRounds: z.union([z.literal(5), z.literal(7)]).default(5),
      theme: z.enum(THEMES).default("all"),
      level: z.enum(LEVELS).default("party"),
    }),
    response: joinResponse,
    async handler(ctx, args): Promise<z.infer<typeof joinResponse>> {
      const db = ctx.db<typeof schema>();
      await cleanupOldRooms(ctx).catch(() => undefined);
      let code = makeCode();
      for (let i = 0; i < 8; i++) {
        const [clash] = await db.select().from(schema.rooms).where(eq(schema.rooms.code, code));
        if (!clash) break;
        code = makeCode();
      }
      const [room] = await db.insert(schema.rooms).values({
        code, phase: "lobby", pack: args.pack, totalRounds: args.totalRounds,
        theme: args.theme, level: args.level, weights: JSON.stringify(DEFAULT_WEIGHTS),
        phaseStartedAt: now(), createdAt: now(), updatedAt: now(),
      }).returning();
      if (!room) throw new Error("Could not create the room. Try again.");
      const token = makeToken();
      const [me] = await db.insert(schema.players).values({
        roomId: room.id, name: args.name, token, color: 0, isBot: 0,
        lastSeenAt: now(), joinedAt: now(),
      }).returning();
      if (!me) throw new Error("Could not create the room. Try again.");
      await db.update(schema.rooms).set({ hostPlayerId: me.id }).where(eq(schema.rooms.id, room.id));
      if (args.soloTest) {
        for (let i = 0; i < MIN_PLAYERS - 1; i++) {
          await db.insert(schema.players).values({
            roomId: room.id, name: `${BOT_NAMES[i]} (bot)`, token: makeToken(),
            color: i + 1, isBot: 1, ready: 1, lastSeenAt: now(), joinedAt: now(),
          });
        }
      }
      ctx.invalidateQueries();
      return { code, token, playerId: me.id, spectator: false, activeFromRound: 1 };
    },
  }),

  joinRoom: defineAction({
    description: "Joins a room by code; reconnects the same player with their private token/reconnect code, and mid-game joiners spectate until the next round.",
    request: z.object({ code: codeField, name: nameField, token: tokenField.optional() }),
    response: joinResponse,
    async handler(ctx, args): Promise<z.infer<typeof joinResponse>> {
      const db = ctx.db<typeof schema>();
      const room = await loadRoom(ctx, args.code);
      const players = await loadPlayers(ctx, room.id);
      // Reconnect with the saved token (same device / restored session).
      if (args.token) {
        const existing = players.find((p) => p.token === args.token && p.isBot === 0);
        if (existing) {
          await db.update(schema.players).set({ lastSeenAt: now() }).where(eq(schema.players.id, existing.id));
          ctx.invalidateQueries();
          return { code: room.code, token: existing.token, playerId: existing.id,
            spectator: room.phase !== "lobby" && room.phase !== "finished" && existing.activeFromRound > room.round,
            activeFromRound: existing.activeFromRound };
        }
      }
      // A display name is public inside the room, so it is never enough to
      // reclaim a seat: reconnect requires the private per-player token
      // (saved on the device, or copied as a reconnect code from the lobby).
      const sameName = players.find((p) => p.isBot === 0 && p.name.toLowerCase() === args.name.toLowerCase());
      if (sameName) {
        throw new Error("That name is already in the room. Reconnect from the device that joined first, paste your reconnect code, or pick another name.");
      }
      if (players.length >= MAX_PLAYERS) throw new Error("That room is full (8 players).");
      const token = makeToken();
      const usedColors = new Set(players.map((p) => p.color));
      const color = [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !usedColors.has(c)) ?? players.length % 8;
      // Mid-game joiners spectate the current round and play from the next.
      const activeFromRound = room.phase === "lobby" || room.phase === "finished" ? 1 : room.round + 1;
      const [me] = await db.insert(schema.players).values({
        roomId: room.id, name: args.name, token, color, isBot: 0,
        lastSeenAt: now(), joinedAt: now(), activeFromRound,
      }).returning();
      if (!me) throw new Error("Could not join. Try again.");
      ctx.invalidateQueries();
      return { code: room.code, token, playerId: me.id,
        spectator: activeFromRound > room.round && room.phase !== "lobby" && room.phase !== "finished",
        activeFromRound };
    },
  }),

  getState: defineAction({
    description: "Returns the full synchronized game state for a room, advancing timed phases server-side.",
    request: z.object({ code: codeField, token: tokenField }),
    response: stateResponse,
    async handler(ctx, args): Promise<StateOut> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      return buildState(ctx, room, me);
    },
  }),

  addBot: defineAction({
    description: "Host adds a bot player to fill a seat (labelled as a bot).",
    request: z.object({ code: codeField, token: tokenField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      if (room.hostPlayerId !== me.id) throw new Error("Only the host can add bots.");
      if (room.phase !== "lobby") throw new Error("Bots can only join in the lobby.");
      const players = await loadPlayers(ctx, room.id);
      if (players.length >= MAX_PLAYERS) throw new Error("Room is full (8 players).");
      const botCount = players.filter((p) => p.isBot === 1).length;
      const usedColors = new Set(players.map((p) => p.color));
      const color = [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !usedColors.has(c)) ?? players.length % 8;
      await ctx.db<typeof schema>().insert(schema.players).values({
        roomId: room.id, name: `${BOT_NAMES[botCount % BOT_NAMES.length]} (bot)`,
        token: makeToken(), color, isBot: 1, ready: 1, lastSeenAt: now(), joinedAt: now(),
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  removeBot: defineAction({
    description: "Host removes a bot player from the lobby.",
    request: z.object({ code: codeField, token: tokenField, playerId: z.number().int() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      if (room.hostPlayerId !== me.id) throw new Error("Only the host can remove bots.");
      if (room.phase !== "lobby") throw new Error("Bots can only be removed in the lobby.");
      const db = ctx.db<typeof schema>();
      await db.delete(schema.players).where(and(
        eq(schema.players.id, args.playerId), eq(schema.players.roomId, room.id), eq(schema.players.isBot, 1),
      ));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setPack: defineAction({
    description: "Host chooses the audio pack for the game: Pop Culture Voice Challenges, Mixed Party, or My Audio Library.",
    request: z.object({
      code: codeField, token: tokenField,
      pack: z.enum(PACKS),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      if (room.hostPlayerId !== me.id) throw new Error("Only the host can choose the audio pack.");
      if (room.phase !== "lobby") throw new Error("The pack can only change in the lobby.");
      await ctx.db<typeof schema>().update(schema.rooms)
        .set({ pack: args.pack, updatedAt: now() }).where(eq(schema.rooms.id, room.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setReady: defineAction({
    description: "Player taps Ready / Not ready in the lobby; the host can only start when every present human is ready (bots are always ready).",
    request: z.object({ code: codeField, token: tokenField, ready: z.boolean() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      if (room.phase !== "lobby") throw new Error("Ready checks happen in the lobby.");
      await ctx.db<typeof schema>().update(schema.players)
        .set({ ready: args.ready ? 1 : 0, lastSeenAt: now() })
        .where(eq(schema.players.id, me.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setGameSettings: defineAction({
    description: "Host sets match length (5 or 7 rounds), theme (all/anime/mouse/telugu/reels/movie/comedy/custom pack) and level (casual/party/expert difficulty) in the lobby.",
    request: z.object({
      code: codeField, token: tokenField,
      totalRounds: z.union([z.literal(5), z.literal(7)]),
      theme: z.enum(THEMES), level: z.enum(LEVELS),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      if (room.hostPlayerId !== me.id) throw new Error("Only the host can change match settings.");
      if (room.phase !== "lobby") throw new Error("Match settings can only change in the lobby.");
      await ctx.db<typeof schema>().update(schema.rooms)
        .set({ totalRounds: args.totalRounds, theme: args.theme, level: args.level, updatedAt: now() })
        .where(eq(schema.rooms.id, room.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  startGame: defineAction({
    description: "Host starts the 5- or 7-round game once 4–8 players are in the room and every present human has tapped Ready.",
    request: z.object({ code: codeField, token: tokenField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      if (room.hostPlayerId !== me.id) throw new Error("Only the host can start the game.");
      if (room.phase !== "lobby") throw new Error("The game already started.");
      const players = await loadPlayers(ctx, room.id);
      if (players.length < MIN_PLAYERS) {
        throw new Error(`Need at least ${MIN_PLAYERS} players — invite friends or add bots.`);
      }
      const notReady = players.filter((p) => p.isBot === 0 && p.ready !== 1
        && now() - p.lastSeenAt < AWAY_MS);
      if (notReady.length) {
        throw new Error(`Waiting for ${notReady.map((p) => p.name).join(", ")} to tap Ready.`);
      }
      if ((room.pack === "custom" || room.theme === "custom") && (await eligibleCustomClipIds(ctx)).length === 0) {
        throw new Error("No enabled, license-verified clips in your Audio Library yet. Add one in the Library Manager or choose another pack.");
      }
      const db = ctx.db<typeof schema>();
      for (const p of players) {
        await db.update(schema.players).set({ score: 0, vibes: 0, roundScores: "[]", activeFromRound: 1 }).where(eq(schema.players.id, p.id));
      }
      await deleteRoomRecordings(ctx, room.id);
      await startRound(ctx, { ...room, usedClips: "[]" }, 1);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  hostAdvance: defineAction({
    description: "Host skips ahead: listen to performances, skip a stuck performer's turn (during reveal it just ends the celebration), scoring to results, or results to the next round.",
    request: z.object({ code: codeField, token: tokenField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room: roomIn, me } = await authPlayer(ctx, args.code, args.token);
      if (roomIn.hostPlayerId !== me.id) throw new Error("Only the host can skip ahead.");
      const room = await maybeAdvance(ctx, roomIn);
      if (room.phase === "listen") await enterPerform(ctx, room);
      else if (room.phase === "perform" && room.turnStage === "reveal") {
        // The result is already published; just start the walk-back.
        await setPhase(ctx, room, "perform", { turnStage: "walk-back" }, TURN_MS["walk-back"]);
      } else if (room.phase === "perform" && room.turnStage === "analyzing") {
        // Stuck analysis: publish the honest error/no-take reveal
        // instead of silently skipping the result.
        const performerId = currentPerformerId(room);
        const rec = performerId ? await recordingFor(ctx, room, performerId) : null;
        await enterReveal(ctx, room, rec !== null && rec.scoreTotal !== null);
      } else if (room.phase === "perform") await enterTurn(ctx, room, room.turnIndex + 1);
      else if (room.phase === "scoring") await enterResults(ctx, room);
      else if (room.phase === "results") {
        if (room.round >= totalRoundsOf(room)) await enterFinished(ctx, room);
        else await startRound(ctx, room, room.round + 1);
      } else {
        throw new Error("Nothing to skip right now.");
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setWeights: defineAction({
    description: "Host configures the automatic voice-match scoring weights (content, pronunciation, timing, pitch, delivery, similarity) in the lobby; they must total exactly 100 points.",
    request: z.object({
      code: codeField, token: tokenField,
      weights: z.object({
        content: z.number().int().min(0).max(100), pronunciation: z.number().int().min(0).max(100),
        timing: z.number().int().min(0).max(100), pitch: z.number().int().min(0).max(100),
        delivery: z.number().int().min(0).max(100), similarity: z.number().int().min(0).max(100),
      }),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      if (room.hostPlayerId !== me.id) throw new Error("Only the host can change scoring weights.");
      if (room.phase !== "lobby") throw new Error("Scoring weights can only change in the lobby.");
      if (Object.values(args.weights).reduce((a, b) => a + b, 0) !== 100) {
        throw new Error("Scoring weights must total exactly 100 points.");
      }
      await ctx.db<typeof schema>().update(schema.rooms)
        .set({ weights: JSON.stringify(args.weights), updatedAt: now() })
        .where(eq(schema.rooms.id, room.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  submitRecording: defineAction({
    description: "Current performer submits their one 8-second imitation recording; the server analyzes it against the original audio and immediately publishes the voice-match reveal before the walk-back (temporary recording, deleted after the game). An unscored take may be resubmitted as an analysis retry.",
    request: z.object({
      code: codeField, token: tokenField,
      audioBase64: z.string().min(100).max(MAX_AUDIO_B64),
      mime: z.string().max(60),
    }),
    response: z.object({ ok: z.literal(true), scored: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: true; scored: boolean }> {
      const { room: roomIn, me } = await authPlayer(ctx, args.code, args.token);
      const room = await maybeAdvance(ctx, roomIn);
      const isCurrent = room.phase === "perform" && currentPerformerId(room) === me.id;
      // Analysis/upload may finish just after the next walk-in starts;
      // accept it as long as their turn has already happened (never before).
      const myTurnAt = parseTurnOrder(room.turnOrder).indexOf(me.id);
      const lateInScoring = myTurnAt >= 0
        && (room.phase === "scoring" || (room.phase === "perform" && myTurnAt < room.turnIndex));
      if (!isCurrent && !lateInScoring) {
        throw new Error("It's not your turn at the microphone.");
      }
      if (me.activeFromRound > room.round) throw new Error("You're spectating this round — you play from the next round.");
      if (!args.mime.startsWith("audio/")) throw new Error("That file is not audio.");
      const db = ctx.db<typeof schema>();
      const existing = await recordingFor(ctx, room, me.id);
      if (existing && existing.scoreTotal !== null) {
        throw new Error("You already used your one attempt this round.");
      }
      // The official score is derived here, on the server, from the
      // uploaded audio against the stored original — the response (and
      // the reveal) only happens once this analysis has actually run.
      const derived = await serverScore(ctx, room,
        Uint8Array.from(atob(args.audioBase64), (c) => c.charCodeAt(0)));
      const binary = atob(args.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const ext = args.mime.includes("mp4") ? "m4a" : args.mime.includes("wav") ? "wav" : "webm";
      const key = `echo/${room.code}/${room.round}/${makeToken()}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mime });
      if (existing) {
        // Analysis retry of the same one attempt: replace the stored
        // take with the resubmitted audio and its fresh server score.
        await ctx.blobs.delete(existing.blobKey).catch(() => undefined);
        await db.update(schema.recordings).set({
          blobKey: key, mime: args.mime,
          ...(derived ? scoreColumns(derived) : {
            scoreTotal: null, scoreJson: null, confidence: null, heardTranscript: "",
          }),
        }).where(eq(schema.recordings.id, existing.id));
      } else {
        await db.insert(schema.recordings).values({
          roomId: room.id, round: room.round, playerId: me.id,
          blobKey: key, mime: args.mime, shuffleOrder: rand(100000), createdAt: now(),
          ...(derived ? scoreColumns(derived) : {}),
        });
      }
      if (isCurrent && derived) {
        // Result ready: publish the reveal at the mic right now —
        // before the walk-back and before the next performer. A scored
        // retry landing during an error reveal restarts the reveal
        // with the real result.
        if (room.turnStage === "record" || room.turnStage === "analyzing"
          || room.turnStage === "reveal") {
          await enterReveal(ctx, room, true);
        }
      } else if (isCurrent && !derived && room.turnStage === "record") {
        // Could not analyze yet: hold the stage in "analyzing" so the
        // performer can retry; nobody walks back or starts next.
        await setPhase(ctx, room, "perform", { turnStage: "analyzing" },
          TURN_MS["analyzing"]);
      }
      if (lateInScoring) await checkEarlyAdvance(ctx, room);
      ctx.invalidateQueries();
      return { ok: true, scored: derived !== null };
    },
  }),

  continueAfterReveal: defineAction({
    description: "Performer or host ends the score reveal early; the performer walks back and only then does the next turn begin.",
    request: z.object({ code: codeField, token: tokenField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room: roomIn, me } = await authPlayer(ctx, args.code, args.token);
      const room = await maybeAdvance(ctx, roomIn);
      if (room.phase !== "perform" || room.turnStage !== "reveal") {
        throw new Error("There is no score reveal to continue from right now.");
      }
      if (currentPerformerId(room) !== me.id && room.hostPlayerId !== me.id) {
        throw new Error("Only the performer or the host can continue.");
      }
      await setPhase(ctx, room, "perform", { turnStage: "walk-back" }, TURN_MS["walk-back"]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  submitScore: defineAction({
    description: "Attaches an automatic voice-match score to an unscored recording (bot performances and fallback analysis during the scoring phase). First score wins.",
    request: z.object({
      code: codeField, token: tokenField,
      recordingId: z.number().int(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room: roomIn, me } = await authPlayer(ctx, args.code, args.token);
      const room = await maybeAdvance(ctx, roomIn);
      if (room.phase !== "scoring" && room.phase !== "perform") {
        throw new Error("Scoring is not open right now.");
      }
      const db = ctx.db<typeof schema>();
      const [rec] = await db.select().from(schema.recordings).where(and(
        eq(schema.recordings.id, args.recordingId),
        eq(schema.recordings.roomId, room.id),
        eq(schema.recordings.round, room.round),
      ));
      if (!rec) throw new Error("That recording is not in this round.");
      if (rec.scoreTotal !== null) return { ok: true }; // first score wins
      const players = await loadPlayers(ctx, room.id);
      const owner = players.find((p) => p.id === rec.playerId);
      // The owner scores their own take; a present player may analyze a
      // bot's take. One player's client can never score another human.
      if (rec.playerId !== me.id && owner?.isBot !== 1) {
        throw new Error("Only the performer can score that take.");
      }
      const derived = owner?.isBot === 1
        ? await serverScore(ctx, room, botWav(owner.id * 31 + room.round * 7))
        : null;
      if (!derived) {
        throw new Error("This performance could not be analyzed server-side, so it stays unscored rather than trusting a client number.");
      }
      await db.update(schema.recordings)
        .set(scoreColumns(derived))
        .where(eq(schema.recordings.id, rec.id));
      // A bot score landing while its reveal is still pending publishes
      // the reveal immediately, like a human submission does.
      if (room.phase === "perform" && currentPerformerId(room) === rec.playerId
        && (room.turnStage === "analyzing" || room.turnStage === "record")) {
        await enterReveal(ctx, room, true);
      }
      await checkEarlyAdvance(ctx, room);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  playAgain: defineAction({
    description: "Host sends everyone back to the lobby for another game, deleting temporary recordings.",
    request: z.object({ code: codeField, token: tokenField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      if (room.hostPlayerId !== me.id) throw new Error("Only the host can restart the room.");
      await deleteRoomRecordings(ctx, room.id);
      const db = ctx.db<typeof schema>();
      const players = await loadPlayers(ctx, room.id);
      for (const p of players) {
        await db.update(schema.players).set({
          score: 0, vibes: 0, ready: p.isBot === 1 ? 1 : 0,
          roundScores: "[]", activeFromRound: 1,
        }).where(eq(schema.players.id, p.id));
      }
      await setPhase(ctx, room, "lobby", { round: 0, clipId: null, usedClips: "[]", turnIndex: 0, turnOrder: "[]", turnStage: "walk-in" });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  leaveRoom: defineAction({
    description: "Leaves the room; in the lobby the seat is freed, mid-game the player is marked away.",
    request: z.object({ code: codeField, token: tokenField }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      const db = ctx.db<typeof schema>();
      if (room.phase === "lobby" || room.phase === "finished") {
        await db.delete(schema.players).where(eq(schema.players.id, me.id));
        const players = await loadPlayers(ctx, room.id);
        if (players.length === 0) {
          await deleteRoomRecordings(ctx, room.id);
          await db.delete(schema.rooms).where(eq(schema.rooms.id, room.id));
        } else if (room.hostPlayerId === me.id) {
          const next = players.find((p) => p.isBot === 0) ?? players[0];
          if (next) await db.update(schema.rooms).set({ hostPlayerId: next.id }).where(eq(schema.rooms.id, room.id));
        }
      } else {
        await db.update(schema.players).set({ lastSeenAt: 0 }).where(eq(schema.players.id, me.id));
        const players = await loadPlayers(ctx, room.id);
        const anyonePresent = players.some((p) => p.isBot === 0 && p.id !== me.id && now() - p.lastSeenAt < AWAY_MS);
        if (!anyonePresent) {
          // Everyone left: clean the room and its temporary recordings now.
          await deleteRoomRecordings(ctx, room.id);
          await db.delete(schema.players).where(eq(schema.players.roomId, room.id));
          await db.delete(schema.rooms).where(eq(schema.rooms.id, room.id));
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listClips: defineAction({
    description: "Lists the Audio Library manifest with preview URLs, categories, languages and licensing status.",
    request: z.object({}),
    response: z.object({ clips: z.array(clipOut), canEdit: z.boolean() }),
    async handler(ctx): Promise<{ clips: ClipOut[]; canEdit: boolean }> {
      const isOwner = !!ctx.viewer?.isOwner;
      const rows = await ctx.db<typeof schema>().select().from(schema.audioClips)
        .orderBy(desc(schema.audioClips.updatedAt));
      // Non-owners only ever see enabled + license-verified clips, without
      // private license notes. Disabled/unverified clips stay owner-only.
      const visible = isOwner ? rows : rows.filter((r) => r.enabled === 1 && r.licenseStatus === "verified");
      const clips = await Promise.all(visible.map(async (r) => {
        const out = await toClipOut(ctx, r);
        return isOwner ? out : { ...out, licenseNotes: "" };
      }));
      return { clips, canEdit: isOwner };
    },
  }),

  uploadClip: defineAction({
    description: "Owner uploads an original or licensed challenge clip with manifest metadata; unverified clips stay disabled.",
    request: z.object({
      ...clipMetaFields,
      audioBase64: z.string().min(1000).max(MAX_CLIP_B64),
      mime: z.string().max(60),
      durationMs: z.number().int().min(0).max(30000).default(0),
      referenceFeatures: z.string().max(200_000).optional(),
    }),
    response: z.object({ clip: clipOut }),
    async handler(ctx, args): Promise<{ clip: ClipOut }> {
      requireOwner(ctx);
      if (args.durationMs > 20000) throw new Error("Challenge clips must be 20 seconds or shorter.");
      const { bytes, ext } = decodeAudio(args.audioBase64, args.mime);
      const clipKey = `clip-${makeToken().slice(0, 12)}`;
      const blobKey = `library/${clipKey}.${ext}`;
      await ctx.blobs.put(blobKey, bytes, { contentType: args.mime });
      const enabled = args.enabled && args.licenseStatus === "verified" ? 1 : 0;
      const [row] = await ctx.db<typeof schema>().insert(schema.audioClips).values({
        clipKey, title: args.title, description: args.description, category: args.category,
        language: args.language, difficulty: args.difficulty, durationMs: args.durationMs,
        blobKey, mime: args.mime, transcript: args.transcript, translation: args.translation,
        translationHi: args.translationHi, romanization: args.romanization,
        sourceType: args.sourceType, licenseStatus: args.licenseStatus,
        licenseNotes: args.licenseNotes, enabled, referenceFeatures: args.referenceFeatures ?? null, createdAt: now(), updatedAt: now(),
      }).returning();
      if (!row) throw new Error("Could not save the clip. Try again.");
      ctx.invalidateQueries();
      return { clip: await toClipOut(ctx, row) };
    },
  }),

  updateClip: defineAction({
    description: "Owner edits a clip's manifest metadata, licensing and enabled state; unverified clips cannot be enabled.",
    request: z.object({ id: z.number().int(), ...clipMetaFields }),
    response: z.object({ clip: clipOut }),
    async handler(ctx, args): Promise<{ clip: ClipOut }> {
      requireOwner(ctx);
      if (args.enabled && args.licenseStatus !== "verified") {
        throw new Error("Unverified clips must stay disabled. Mark the license verified (original performance or documented permission) before enabling.");
      }
      const [row] = await ctx.db<typeof schema>().update(schema.audioClips).set({
        title: args.title, description: args.description, category: args.category,
        language: args.language, difficulty: args.difficulty, transcript: args.transcript,
        translation: args.translation, translationHi: args.translationHi,
        romanization: args.romanization, sourceType: args.sourceType,
        licenseStatus: args.licenseStatus, licenseNotes: args.licenseNotes,
        enabled: args.enabled ? 1 : 0, updatedAt: now(),
      }).where(eq(schema.audioClips.id, args.id)).returning();
      if (!row) throw new Error("That clip no longer exists.");
      ctx.invalidateQueries();
      return { clip: await toClipOut(ctx, row) };
    },
  }),

  replaceClipAudio: defineAction({
    description: "Owner replaces a library clip's audio file, keeping its manifest metadata.",
    request: z.object({
      id: z.number().int(),
      audioBase64: z.string().min(1000).max(MAX_CLIP_B64),
      mime: z.string().max(60),
      durationMs: z.number().int().min(0).max(30000).default(0),
      referenceFeatures: z.string().max(200_000).optional(),
    }),
    response: z.object({ clip: clipOut }),
    async handler(ctx, args): Promise<{ clip: ClipOut }> {
      requireOwner(ctx);
      if (args.durationMs > 20000) throw new Error("Challenge clips must be 20 seconds or shorter.");
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.audioClips).where(eq(schema.audioClips.id, args.id));
      if (!existing) throw new Error("That clip no longer exists.");
      const { bytes, ext } = decodeAudio(args.audioBase64, args.mime);
      const blobKey = `library/${existing.clipKey}-${makeToken().slice(0, 6)}.${ext}`;
      await ctx.blobs.put(blobKey, bytes, { contentType: args.mime });
      const [row] = await db.update(schema.audioClips)
        .set({ blobKey, mime: args.mime, durationMs: args.durationMs, referenceFeatures: args.referenceFeatures ?? null, updatedAt: now() })
        .where(eq(schema.audioClips.id, args.id)).returning();
      await ctx.blobs.delete(existing.blobKey).catch(() => undefined);
      if (!row) throw new Error("Could not replace the audio.");
      ctx.invalidateQueries();
      return { clip: await toClipOut(ctx, row) };
    },
  }),

  deleteClip: defineAction({
    description: "Owner removes a library clip and its audio file permanently.",
    request: z.object({ id: z.number().int() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [existing] = await db.select().from(schema.audioClips).where(eq(schema.audioClips.id, args.id));
      if (!existing) throw new Error("That clip no longer exists.");
      await ctx.blobs.delete(existing.blobKey).catch(() => undefined);
      await db.delete(schema.audioClips).where(eq(schema.audioClips.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  sendReaction: defineAction({
    description: "Sends a floating funny crowd reaction, or good vibes to a player (vibes add bonus points at round results, max 5 per sender per player per round).",
    request: z.object({
      code: codeField, token: tokenField,
      kind: z.enum(["laugh", "fire", "clap", "wow", "vibes", "tomato", "micdrop", "banana"]),
      targetPlayerId: z.number().int().optional(),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const { room, me } = await authPlayer(ctx, args.code, args.token);
      const db = ctx.db<typeof schema>();
      const targetId = args.kind === "vibes" ? (args.targetPlayerId ?? null) : null;
      if (args.kind === "vibes") {
        if (!targetId || targetId === me.id) {
          throw new Error("Send good vibes to another player.");
        }
        const players = await loadPlayers(ctx, room.id);
        if (!players.some((p) => p.id === targetId)) throw new Error("That player is not in this room.");
        const mine = await db.select().from(schema.reactions).where(and(
          eq(schema.reactions.roomId, room.id), eq(schema.reactions.round, room.round),
          eq(schema.reactions.kind, "vibes"), eq(schema.reactions.playerId, me.id),
          eq(schema.reactions.targetPlayerId, targetId),
        ));
        if (mine.length >= 5) throw new Error("Vibes maxed for this player this round — spread the love!");
        await db.update(schema.players)
          .set({ vibes: (players.find((p) => p.id === targetId)?.vibes ?? 0) + 1 })
          .where(eq(schema.players.id, targetId));
      }
      await db.insert(schema.reactions).values({
        roomId: room.id, playerId: me.id, kind: args.kind,
        targetPlayerId: targetId, round: room.round, createdAt: now(),
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
