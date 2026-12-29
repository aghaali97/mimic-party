ALTER TABLE rooms ADD COLUMN turn_index INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN turn_order TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN turn_stage TEXT NOT NULL DEFAULT 'walk-in';
--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN weights TEXT NOT NULL DEFAULT '{"content":30,"pronunciation":20,"timing":15,"pitch":15,"delivery":10,"similarity":10}';
--> statement-breakpoint
ALTER TABLE recordings ADD COLUMN score_total INTEGER;
--> statement-breakpoint
ALTER TABLE recordings ADD COLUMN score_json TEXT;
--> statement-breakpoint
ALTER TABLE recordings ADD COLUMN confidence TEXT;
--> statement-breakpoint
ALTER TABLE recordings ADD COLUMN heard_transcript TEXT NOT NULL DEFAULT '';
