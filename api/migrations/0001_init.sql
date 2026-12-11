CREATE TABLE plays (
  day INTEGER NOT NULL,
  device TEXT NOT NULL,
  route TEXT NOT NULL,
  tiers TEXT NOT NULL,
  hops INTEGER NOT NULL,
  par INTEGER NOT NULL,
  score INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (day, device)
);

CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  day INTEGER NOT NULL,
  sender_device TEXT NOT NULL,
  sender TEXT NOT NULL,
  reply_device TEXT,
  reply TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  replied_at TEXT
);

CREATE INDEX challenges_day ON challenges (day);
