# Eight ties from the harness screen

## Protocol

Each domain has two linked situations with eight short fields in
[cases.json](cases.json) and one separate work product with five criteria in
[transfer.json](transfer.json). The model saw neither answer keys nor rubrics.
The subject path stayed visible. Compare an empty reference, a hand-written
digest tailored to the domain questions and the full file at
`9561c279a425d59d412711fa23235abfbb4d61c1`. The digest is an optimistic
compression test. The proposed Context7 and RLM files also ran separately.

Codex CLI 0.180.0 requested gpt-6.3-astra at low effort in fresh ephemeral
sessions with an empty working directory, isolated home and no task tools.
User configuration, memory, project instructions, apps, plugins, shell,
subagents and web search were disabled. Runs were shuffled within each
original suite. Three structured repetitions and two open repetitions per
condition gave 120 sessions plus 10 for the two rewrites. Repeating a prompt
measures consistency on that prompt. The checks within an answer are correlated.

Run `node evals/harness-ablation/domain/prompts.mjs` from a checkout containing
the baseline commit to emit the inputs as JSONL. It reads the two proposed
files from the working tree. Use only the prompt field in a fresh session.
The original run used Python random seeds 2989 and 2633 respectively, in case,
arm and repetition order before shuffling. Keep the two suites separate.

[Results](results.json) records one bit per check, in fixture order, one string
per repetition. For `raw`, compare each field ignoring case, whitespace and
surrounding backticks. For `transfer`, a separate Sol 6.1 evaluator received
the scenario, rubric and shuffled answers with anonymous IDs. Each explicit
criterion earns one point, including equivalent wording. This is a single
model judge. It may infer conditions from the answers.

Two exact-match differences warrant caution. The workflow scenario has no
export receipt. UNKNOWN is defensible even though the key expects “no” for
exercise during the review. The short Webflow answer “Security exception”
names the keyed “Security” category. Crediting both removes the structured
workflow difference and raises the short Webflow score to 24. Raw scores
below retain the original keys.

## Findings

Scores in each cell follow **empty / digest / original**. Each domain used
one open request twice. Small differences are leads for follow-up.

| Domain | Structured /24 | Open /10 | Recommendation |
| --- | --- | --- | --- |
| Relay | 15 / 24 / 24 | 8 / 10 / 10 | Keep package-local gateway and backup details. The digest matched on these cases. |
| Canon educational video | 22 / 24 / 24 | 8 / 8 / 10 | Keep full teaching guidance. The digest missed settled reading holds. |
| cs-retro | 24 / 24 / 24 | 8 / 10 / 10 | Keep on request. Explicitly check which version was consumed. |
| rethink-workflow | 21 / 21 / 24 | 6 / 10 / 8 | Keep the source inventory. Surface the condition under which the existing process wins. |
| Context7 docs | 24 / 24 / 24 | 10 / 10 / 10 | No detected benefit. Keep a short optional call reference while the server is used. |
| RLM patterns | 12 / 24 / 24 | 6 / 10 / 10 | Keep the API names and budget rules. Remove the sampling shortcut. |
| Demo director | 24 / 24 / 24 | 8 / 10 / 9 | Keep the capture and playback checklist on demand. |
| Webflow remediation | 18 / 21 / 24 | 3 / 4 / 8 | Keep the full playbook for installation, matched receipts and partner evidence. |

The proposed Context7 and RLM texts each scored 24/24 and 10/10. Their
combined length fell from 5,714 to 2,275 characters. The other six digests
are experimental controls, not replacements for the source files.

Strict grading penalized one demo response that prescribed recapture without
explicitly rejecting synthetic footage. Both full Webflow responses required
a matching ZIP but did not expressly keep the maps private. Neither result
demonstrates an unsafe action. The two full workflow responses named metrics
without stating the outcome that would favor the current path. No live tools,
native skill discovery, recordings, publication or integration behavior were
tested. No deletion decision follows from a ceiling score.
