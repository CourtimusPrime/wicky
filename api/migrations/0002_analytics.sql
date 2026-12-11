ALTER TABLE plays ADD COLUMN ms INTEGER NOT NULL DEFAULT 0;

CREATE TABLE starts (
  day INTEGER NOT NULL,
  device TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (day, device)
);
