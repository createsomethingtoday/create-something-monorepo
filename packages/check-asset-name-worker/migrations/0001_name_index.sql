-- Name index: a copy of the asset names in Airtable, for the name checks.
-- Airtable is the record of truth. This table holds only what the checks read.
-- Names of assets that are not live are internal: the database has no public route.

CREATE TABLE IF NOT EXISTS asset_names (
  asset_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- The name in lower case: the "contains" rule of /api/checkTemplatename.
  name_lower TEXT NOT NULL,
  -- Lower case with the separators (space, hyphen, underscore, full stop) removed:
  -- the "same name" rule of the form and the near-name candidate rule.
  name_key TEXT NOT NULL,
  -- The Marketplace status and the asset type as Airtable shows them.
  status TEXT NOT NULL DEFAULT '',
  asset_type TEXT NOT NULL DEFAULT '',
  -- When this row was last written from Airtable (ISO 8601, UTC).
  synced_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_asset_names_name_key ON asset_names (name_key);
CREATE INDEX IF NOT EXISTS idx_asset_names_synced_at ON asset_names (synced_at);

CREATE TABLE IF NOT EXISTS name_index_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
