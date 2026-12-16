-- Isolated development telemetry schema only. The shared production database (cs-telemetry) already has this
-- column: do not run this file there.
-- Per-call context column (TelemetryOptions.invocationMetadata in @create-something/mcp-core). Without the column
-- the Worker still writes each row, without the metadata.
ALTER TABLE mcp_tool_invocations ADD COLUMN metadata_json TEXT;
