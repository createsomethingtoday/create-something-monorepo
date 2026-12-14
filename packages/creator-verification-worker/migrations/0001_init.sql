-- Creator verification. No ID data and no names are stored.

-- One row per Stripe verification session.
CREATE TABLE sessions (
  session_id  TEXT PRIMARY KEY,
  email       TEXT NOT NULL,
  status      TEXT NOT NULL,   -- pending | processing | requires_input | canceled | verified
  verified_at TEXT,
  reason      TEXT,            -- plain reason code (see src/reason.ts), only for requires_input | canceled
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX sessions_email ON sessions (email);

-- Session attempts for each email and UTC day. The primary key makes the count atomic.
CREATE TABLE attempts (
  email      TEXT NOT NULL,
  day        TEXT NOT NULL,    -- YYYY-MM-DD (UTC)
  attempt    INTEGER NOT NULL, -- 1, 2, 3
  session_id TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (email, day, attempt)
);

-- One pass makes one profile.
CREATE TABLE consumptions (
  email       TEXT PRIMARY KEY,
  profile_ref TEXT NOT NULL,
  method      TEXT NOT NULL DEFAULT 'stripe', -- stripe | manual: the pass that was used
  consumed_at TEXT NOT NULL
);

-- Written by the owner with `wrangler d1 execute` (see RUNBOOK.md).
CREATE TABLE manual_approvals (
  email       TEXT PRIMARY KEY,
  approver    TEXT NOT NULL,
  reason      TEXT NOT NULL,
  approved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Stripe event ids already handled.
CREATE TABLE stripe_events (
  event_id    TEXT PRIMARY KEY,
  received_at TEXT NOT NULL
);
