---
name: context7-docs
description: Use Context7 MCP to pull up-to-date external library/API docs into context before generating code
category: quality-assurance
triggers:
  - "API docs"
  - "external library"
  - "SDK"
  - "setup"
  - "configuration"
  - "hallucinated API"
related:
  - ground-claims
  - subtractive-review
composable: true
priority: P1
tools: resolve-library-id, query-docs
---

# Context7 Docs

Verify local imports in the owning source or `pnpm exports`. For an external
API, read the installed version and identify the specific behavior first.

1. If the library ID is unknown, call `resolve-library-id` with `libraryName`
   and a task-specific `query`. Reuse a verified ID when available.
2. Call `query-docs` with `libraryId` and a `query` that includes the version,
   task and constraints. Check that examples apply to the installed major.
3. Verify the implementation locally. Review authorization, threat model and
   edge cases separately. If sources conflict, report the unresolved behavior
   before depending on it.
