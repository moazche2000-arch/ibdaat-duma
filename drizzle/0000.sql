CREATE TABLE users (name TEXT PRIMARY KEY COLLATE NOCASE, verifier TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
--> statement-breakpoint
CREATE TABLE sessions (token TEXT PRIMARY KEY, name TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until_ms INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE pricing (id INTEGER PRIMARY KEY, version INTEGER NOT NULL, rates TEXT NOT NULL, specials TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE records (id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX records_owner ON records(owner,kind,created);
