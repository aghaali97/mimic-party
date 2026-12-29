CREATE TABLE audio_clips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clip_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  language TEXT NOT NULL,
  difficulty TEXT NOT NULL DEFAULT 'Medium',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  blob_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  transcript TEXT NOT NULL DEFAULT '',
  translation TEXT NOT NULL DEFAULT '',
  translation_hi TEXT NOT NULL DEFAULT '',
  romanization TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'original',
  license_status TEXT NOT NULL DEFAULT 'unverified',
  license_notes TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE players ADD COLUMN active_from_round INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE TABLE reactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
