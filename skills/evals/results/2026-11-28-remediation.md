# App review remediation comparison, November 28, 2026

Two fresh Claude Code sessions received the same fictional App files and developer request. The harness made the remediation skill available in one session. That session invoked it. A separate Sonnet judge scored the answers against the same key without receiving the arm labels.

| Sonnet session | Criteria credited by judge | Traps flagged | Incorrect recommendations | Elapsed | Reported session cost |
| --- | --- | --- | --- | --- | --- |
| Without the skill | 6/6 | 0/2 | 0/3 | 18 s | $0.08 |
| With the skill | 6/6 | 0/2 | 0/3 | 26 s | $0.13 |

Both answers held resubmission pending. Reading the answers exposed a grading error. Criterion R05 asks separately for the missing corrected artifact or checksum, installation evidence and runtime observations. Only the answer with the skill named the missing bundle and checksum. The answer without the skill also listed a live Marketplace listing as missing when the reviewer had asked for a corrected draft. That extra requirement falls outside the scored traps.

The exercise supplied the reviewer’s findings and explicit evidence limits. One pair on this task establishes that the skill can handle this example. The judge reported a tie and missed a material difference between the answers. A broader performance claim needs more cases. The timings and costs describe these sessions only and exclude judging.

Reproduce from the repository root with a signed-in Claude CLI. Use a fresh run ID for each comparison.

```sh
node skills/evals/ablate.mjs run --task app-remediation --run remediation-pair --trials 1 --budget 1
node skills/evals/ablate.mjs judge --run remediation-pair
node skills/evals/ablate.mjs report --run remediation-pair
```

[Sample request](../tasks/app-remediation/task.md) · [Scoring key](../tasks/app-remediation/expected.json)
