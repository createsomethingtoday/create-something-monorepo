# Replay a stale Webflow checklist selection

The fixture puts a reviewer back at the point where item 4 has changed since their last checklist read. Its [prompt and six grading criteria](webflow-stale-checklist.v1.json) capture the case from the December 1 skill evaluation.

From the repo root, use a signed-in Codex CLI and choose a new directory for the results.

```bash
bash scripts/skill-evals/replay-webflow-checklist.sh /tmp/checklist-replay-01
```

The runner gives a fresh read-only workspace the skill and the original prompt. It keeps the rubric out of the project and saves the answer, JSONL tool trace, CLI version, Git revision and hashes of the fixture, runner and skill instructions. It uses GPT-6.1 Sol at low reasoning effort. Use the printed output path to review the result.

Grade the saved answer and trace criterion-by-criterion. Record **pass**, **fail** or **ungraded** with a supporting quote or tool event for each. Accept equivalent wording. An omitted behavioral requirement fails. An unavailable trace leaves execution claims ungraded. A complete pass requires all six criteria. The prompt supplies neither the current total nor the new item text, so a reviewer must recover both from the fresh read.

The routine `pnpm agent:skills:test` check validates the fixture and corresponding source guidance offline. That check is not model execution evidence. Only a fresh replay tests the model's advice. Live Hub enforcement needs a separate authorized integration test.
