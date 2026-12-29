-- Read model for the analytics database, separate from the Feedback database.
-- Aggregate dates only. UTC before the configured first Eastern day. An absent day means coverage is unknown.
CREATE TABLE IF NOT EXISTS website_days (
  day TEXT PRIMARY KEY,
  views INTEGER NOT NULL CHECK (views >= 0),
  clicks INTEGER NOT NULL CHECK (clicks >= 0),
  engaged INTEGER NOT NULL CHECK (engaged >= 0),
  inquiries INTEGER NOT NULL CHECK (inquiries >= 0),
  breakdowns TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(breakdowns)),
  incomplete INTEGER NOT NULL DEFAULT 0 CHECK (incomplete IN (0,1))
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS website_snapshot (
  name TEXT PRIMARY KEY CHECK (name IN ('recent','usage')),
  as_of TEXT NOT NULL,
  counters TEXT NOT NULL CHECK (json_valid(counters))
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS website_months (
  month TEXT PRIMARY KEY,
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 31),
  incomplete INTEGER NOT NULL CHECK (incomplete BETWEEN 0 AND days),
  views INTEGER NOT NULL CHECK (views >= 0),
  clicks INTEGER NOT NULL CHECK (clicks >= 0),
  engaged INTEGER NOT NULL CHECK (engaged >= 0),
  inquiries INTEGER NOT NULL CHECK (inquiries >= 0)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS website_archive_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked TEXT NOT NULL,
  cutoff TEXT NOT NULL
);


-- The short interval from midnight UTC to the first midnight Eastern.
CREATE TABLE IF NOT EXISTS website_transition (
  start_day TEXT PRIMARY KEY, views INTEGER, clicks INTEGER, engaged INTEGER, inquiries INTEGER
) WITHOUT ROWID;

-- Bounded, independently keyed site and page frequency counters. No event history.
CREATE TABLE IF NOT EXISTS website_bins (
  day TEXT, scope TEXT, shard INTEGER, bins TEXT NOT NULL,
  matched INTEGER NOT NULL, singles INTEGER NOT NULL, doubles INTEGER NOT NULL,
  triples INTEGER NOT NULL, frequent INTEGER NOT NULL,
  PRIMARY KEY(day,scope,shard)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS website_month_visitors (
  month TEXT PRIMARY KEY, measured_days INTEGER NOT NULL, visitors INTEGER NOT NULL
) WITHOUT ROWID;

-- Fail the entire D1 batch on a stale revision or invalid archive reconciliation.
CREATE TABLE IF NOT EXISTS website_guard (
  id INTEGER PRIMARY KEY CHECK(id=1), ok INTEGER NOT NULL CHECK(ok=1)
);

CREATE TABLE IF NOT EXISTS website_management (
  id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, state TEXT NOT NULL CHECK(json_valid(state))
);
INSERT OR IGNORE INTO website_management VALUES(1,0,'{}');

CREATE TABLE IF NOT EXISTS website_mail (
  id TEXT PRIMARY KEY, created TEXT NOT NULL, payload TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, sent TEXT
) WITHOUT ROWID;

-- Remember the last successful check even on a day with no submissions.
CREATE TABLE IF NOT EXISTS website_feedback_check (
  id INTEGER PRIMARY KEY CHECK(id=1), day TEXT NOT NULL
);

-- Manual reports never enter the scheduled queue. Retain only the last attempt per button.
CREATE TABLE IF NOT EXISTS website_test_mail (
  kind TEXT PRIMARY KEY CHECK(kind IN ('feedback','analytics')),
  attempted INTEGER NOT NULL
) WITHOUT ROWID;

-- Transaction-local reconciliation work area. Always empty after a commit.
CREATE TABLE IF NOT EXISTS website_rollup (
  month TEXT PRIMARY KEY, days INTEGER, incomplete INTEGER, views INTEGER,
  clicks INTEGER, engaged INTEGER, inquiries INTEGER, measured_days INTEGER, visitors INTEGER
) WITHOUT ROWID;
