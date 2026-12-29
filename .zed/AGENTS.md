# Zed Agent Instructions - CREATE SOMETHING

## Tools Available

Use CLI or MCP - both work:

| Need | CLI (terminal) | MCP (context server) |
|------|----------------|----------------------|
| Task coordination | `pnpm linear:ready`, `pnpm linear:create -- --title "..." --description "..."` | Linear tools |
| Code verification | `ground analyze`, `ground find-duplicates` | `ground_*` tools |

## Ground - Code Verification

**Always use Ground before claiming code is dead, duplicated, or orphaned.**

| Task | CLI Command | MCP Tool |
|------|-------------|----------|
| Find duplicates | `ground find-duplicates --directory src/` | `ground_find_duplicate_functions` |
| Check if symbol used | `ground count-uses --symbol MyFunc` | `ground_count_uses` |
| Find dead exports | `ground find-dead-exports --module src/lib.ts` | `ground_find_dead_exports` |
| Find orphaned modules | `ground find-orphans --directory src/` | `ground_find_orphans` |
| Full analysis | `ground analyze --directory src/` | `ground_analyze` |
| Compare files | `ground compare file1.ts file2.ts` | `ground_compare` |

**Before claiming dead code**: Run `ground_count_uses` first
**Before claiming orphan**: Run `ground_check_connections` first
**Before claiming duplicate**: Run `ground_compare` first

## Linear - Task Coordination

Linear is the source of truth for tracked work, ownership, status, and evidence.
Preserve legacy IDs in existing issue descriptions for traceability only.

| Task | CLI Command |
|------|-------------|
| See ready tasks | `pnpm linear:ready` |
| Create tracked work | `pnpm linear:create -- --title "..." --description "..."` |
| Claim work | `pnpm linear:claim -- --issue CRE-123` |
| Complete tracked work | `pnpm linear:done -- --issue CRE-123 --evidence "Validation: ...; Worktree disposition: ..."` |

## Before Making Changes

1. **Verify symbols exist** before importing: `pnpm exports <package> <symbol>`
2. **Check duplicates** before creating: `ground find-duplicates --directory src/`
3. **Run quality gates** after changes: `pnpm check && pnpm lint && pnpm test`

## Workflow

1. Find or create tracked work in Linear, then claim the issue
2. Make changes in small, verifiable steps
3. Run relevant checks after each change
4. Attach validation evidence and worktree disposition to the Linear issue
5. Follow the owning release workflow and the user's authorization before promotion

## Project Structure

- `packages/` - Monorepo packages (agency, io, canon, etc.)
- `.ground/` - Ground verification data

## Quality Standards

- TypeScript strict mode
- Prettier formatting
- ESLint with project rules
- Vitest for testing
