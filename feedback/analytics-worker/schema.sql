-- Read model for the analytics database, separate from the Feedback database.
-- Only aggregate counts by UTC date. An absent day means coverage is unknown.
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
