CREATE TABLE IF NOT EXISTS onboarding (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL,
  setup_mode TEXT,
  source TEXT,
  theme TEXT,
  accent TEXT,
  app_version TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
