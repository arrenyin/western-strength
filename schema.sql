CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sex TEXT NOT NULL,
  bodyweight REAL NOT NULL,
  squat REAL NOT NULL,
  bench REAL NOT NULL,
  deadlift REAL NOT NULL,
  total REAL NOT NULL,
  dots REAL NOT NULL,
  weight_class TEXT NOT NULL,
  source TEXT NOT NULL,
  video TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS entries_status ON entries (status, dots);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  hour INTEGER NOT NULL,
  count INTEGER NOT NULL
);
