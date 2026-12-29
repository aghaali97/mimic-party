DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  phase TEXT NOT NULL DEFAULT 'lobby',
  round INTEGER NOT NULL DEFAULT 0,
  clip_id TEXT,
  used_clips TEXT NOT NULL DEFAULT '[]',
  phase_started_at INTEGER NOT NULL,
  phase_ends_at INTEGER,
  host_player_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  token TEXT NOT NULL,
  color INTEGER NOT NULL DEFAULT 0,
  is_bot INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER NOT NULL,
  joined_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE recordings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL,
  round INTEGER NOT NULL,
  player_id INTEGER NOT NULL,
  blob_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  shuffle_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id INTEGER NOT NULL,
  round INTEGER NOT NULL,
  voter_id INTEGER NOT NULL,
  recording_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
