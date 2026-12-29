import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const rooms = sqliteTable("rooms", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  phase: text("phase", {
    enum: ["lobby", "listen", "perform", "scoring", "results", "finished"],
  })
    .notNull()
    .default("lobby"),
  round: integer("round").notNull().default(0),
  pack: text("pack", { enum: ["pop-culture", "mixed", "custom"] })
    .notNull()
    .default("pop-culture"),
  totalRounds: integer("total_rounds").notNull().default(5),
  theme: text("theme", {
    enum: ["all", "anime", "mouse", "telugu", "reels", "movie", "comedy", "custom"],
  }).notNull().default("all"),
  level: text("level", { enum: ["casual", "party", "expert"] })
    .notNull().default("party"),
  clipId: text("clip_id"),
  usedClips: text("used_clips").notNull().default("[]"),
  phaseStartedAt: integer("phase_started_at").notNull(),
  phaseEndsAt: integer("phase_ends_at"),
  // Sequential stage turns: turnOrder is a JSON array of player ids,
  // turnIndex points at the current performer, turnStage is the
  // walk-in / record / analyzing / reveal / walk-back sub-state everyone
  // animates from. The score is published in "reveal", immediately after
  // that performance's server analysis — never before, and the next
  // performer cannot start until reveal + walk-back finish.
  turnIndex: integer("turn_index").notNull().default(0),
  turnOrder: text("turn_order").notNull().default("[]"),
  turnStage: text("turn_stage", {
    enum: ["walk-in", "record", "analyzing", "reveal", "walk-back"],
  })
    .notNull()
    .default("walk-in"),
  // Configurable voice-match scoring weights (JSON, totals exactly 100).
  weights: text("weights").notNull()
    .default('{"content":25,"pronunciation":25,"timing":15,"pitch":15,"delivery":10,"similarity":10}'),
  hostPlayerId: integer("host_player_id"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const players = sqliteTable("players", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: integer("room_id").notNull(),
  name: text("name").notNull(),
  token: text("token").notNull(),
  color: integer("color").notNull().default(0),
  isBot: integer("is_bot").notNull().default(0),
  score: integer("score").notNull().default(0),
  ready: integer("ready").notNull().default(0),
  vibes: integer("vibes").notNull().default(0),
  // JSON array of {round, score} — each round's published voice-match
  // score, kept for the final leaderboard after recordings are deleted.
  roundScores: text("round_scores").notNull().default("[]"),
  lastSeenAt: integer("last_seen_at").notNull(),
  activeFromRound: integer("active_from_round").notNull().default(1),
  joinedAt: integer("joined_at").notNull(),
});

export const recordings = sqliteTable("recordings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: integer("room_id").notNull(),
  round: integer("round").notNull(),
  playerId: integer("player_id").notNull(),
  blobKey: text("blob_key").notNull(),
  mime: text("mime").notNull(),
  shuffleOrder: integer("shuffle_order").notNull().default(0),
  // Automatic voice-match score (0–100) + component breakdown JSON.
  // Null until the performer's client (or a fallback analyzer) scores it.
  scoreTotal: integer("score_total"),
  scoreJson: text("score_json"),
  confidence: text("confidence", { enum: ["high", "medium", "low"] }),
  heardTranscript: text("heard_transcript").notNull().default(""),
  createdAt: integer("created_at").notNull(),
});

export const votes = sqliteTable("votes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: integer("room_id").notNull(),
  round: integer("round").notNull(),
  voterId: integer("voter_id").notNull(),
  recordingId: integer("recording_id").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const audioClips = sqliteTable("audio_clips", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clipKey: text("clip_key").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  category: text("category").notNull(),
  language: text("language").notNull(),
  difficulty: text("difficulty", { enum: ["Easy", "Medium", "Hard", "Expert"] }).notNull().default("Medium"),
  durationMs: integer("duration_ms").notNull().default(0),
  blobKey: text("blob_key").notNull(),
  mime: text("mime").notNull(),
  transcript: text("transcript").notNull().default(""),
  translation: text("translation").notNull().default(""),
  translationHi: text("translation_hi").notNull().default(""),
  romanization: text("romanization").notNull().default(""),
  sourceType: text("source_type", { enum: ["original", "licensed"] }).notNull().default("original"),
  licenseStatus: text("license_status", { enum: ["verified", "unverified"] }).notNull().default("unverified"),
  licenseNotes: text("license_notes").notNull().default(""),
  enabled: integer("enabled").notNull().default(0),
  // Reference voice features extracted at upload so the server can
  // derive official scores for library-clip rounds itself.
  referenceFeatures: text("reference_features"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const reactions = sqliteTable("reactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: integer("room_id").notNull(),
  playerId: integer("player_id").notNull(),
  kind: text("kind", {
    enum: ["laugh", "fire", "clap", "wow", "vibes", "tomato", "micdrop", "banana"],
  }).notNull(),
  targetPlayerId: integer("target_player_id"),
  round: integer("round").notNull().default(0),
  createdAt: integer("created_at").notNull(),
});
