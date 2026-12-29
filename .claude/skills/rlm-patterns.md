---
name: rlm-patterns
description: When and how to use RLM (Recursive Language Model) for long-context tasks
---

# Recursive analysis

Use grep or deterministic code for literal matches and counts. Use a regular
summary when the evidence fits. Consider recursion when semantic work exceeds
the context window and the extra calls are authorized.

Keep the corpus in the REPL's `context` variable. Filter in code, preserve
record IDs and partition the survivors into batches. Before querying, compare
the batches needed with the remaining `RLMConfig.max_sub_calls` budget.
`max_iterations` separately limits planning turns.

Use `llm_query` for semantic judgments. Check errors and reconcile covered IDs
against the input. If a limit prevents full coverage, report a partial result
with missing IDs or counts and the extra calls required. Never extrapolate
from a sample as if it covered the corpus. Return structured data with
`FINAL_VAR(results)` on its own final line.

See [the session implementation](../../packages/agent-sdk/src/create_something_agents/rlm/session.py)
for config, return values and stopping behavior. Hosted execution through
[Modal](../../packages/agent-sdk/modal_rlm.py) requires separate authority.
