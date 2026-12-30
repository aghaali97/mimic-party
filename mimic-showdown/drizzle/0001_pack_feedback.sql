CREATE TABLE IF NOT EXISTS pack_feedback (
  room_code TEXT NOT NULL,
  match_id INTEGER NOT NULL,
  voter TEXT NOT NULL,
  pack TEXT NOT NULL,
  rating TEXT NOT NULL CHECK(rating IN ('like','report')),
  created INTEGER NOT NULL,
  PRIMARY KEY(room_code,match_id,voter,pack)
);
