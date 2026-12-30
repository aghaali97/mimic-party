CREATE TABLE rooms (
  code TEXT PRIMARY KEY,
  rev INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  body TEXT NOT NULL,
  t0 BLOB, t1 BLOB, t2 BLOB, t3 BLOB, t4 BLOB
);
--> statement-breakpoint
CREATE INDEX rooms_expiry ON rooms(expires);
