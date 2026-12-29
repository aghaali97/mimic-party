ALTER TABLE rooms ADD COLUMN total_rounds INTEGER NOT NULL DEFAULT 5;
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN theme TEXT NOT NULL DEFAULT 'all';
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN level TEXT NOT NULL DEFAULT 'party';
--> statement-breakpoint
ALTER TABLE players ADD COLUMN ready INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE players ADD COLUMN vibes INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE reactions ADD COLUMN target_player_id INTEGER;
--> statement-breakpoint
ALTER TABLE reactions ADD COLUMN round INTEGER NOT NULL DEFAULT 0;
