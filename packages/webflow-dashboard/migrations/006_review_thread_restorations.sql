-- Bounded support restoration of already-released review conversations.
-- A changed Airtable status timestamp invalidates the row without a write here.
CREATE TABLE IF NOT EXISTS review_thread_restorations (
  asset_id TEXT NOT NULL,
  version_id TEXT NOT NULL,
  status_modified_at TEXT NOT NULL,
  released_through TEXT NOT NULL,
  PRIMARY KEY (asset_id, version_id)
);
