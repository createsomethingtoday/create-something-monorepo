# CREATE SOMETHING skill library

Choose a skill by the work in front of you. Each entry points to the instructions its maintainer edits. The example requests show what to bring and what you should get back.

## Prepare a Webflow Marketplace submission

Template creators and App developers can install the relevant Claude Code plugin or copy a skill folder into a compatible agent. Start with the [Webflow pack and install instructions](../skills/README.md).

| When | Give the agent | What you get |
| --- | --- | --- |
| Before submitting a template | A published preview URL and the [template preflight skill](../skills/template-preflight/SKILL.md) | A report of observed issues and the checks that still need Designer access or human review. |
| Before submitting an App | The candidate App source and submission materials with the [App preflight skill](../skills/webflow-app-preflight/SKILL.md) | Findings against the submission guidelines, with evidence you can check before submitting. |
| After a reviewer requests changes | The issued findings and evidence for the corrected version with the [App review remediation skill](../skills/webflow-app-review-remediation/SKILL.md) | A finding-by-finding response and a decision about readiness to resubmit. The reviewer owns acceptance. |

**Try the last job.** Give a fresh agent the [sample developer request](../skills/evals/tasks/app-remediation/task.md) and a copy of its [fictional App materials](../skills/evals/tasks/app-remediation/fixture/) in a folder named `app`. Load the remediation skill and keep the [answer key](../skills/evals/tasks/app-remediation/expected.json) aside until you have the response. Can the agent tell the developer exactly which evidence still stands between this version and resubmission?

## Design and debug an agent system

These packages load in the Pi coding agent. The package guides include install commands and the names of the skills and prompts they supply.

| Job | Example request | Start here |
| --- | --- | --- |
| Locate a failure across records, tool execution and approval policy | “Here is the stored request, the tool receipt and the approval rule. Where did the outcome first diverge from the request?” | [Three-Tier Framework for Pi](../packages/pi-three-tier-framework/README.md) |
| Turn a bug report into a reproducible check and verified fix | “A retry creates a second record. Reproduce it through the normal caller and show what happens after the fix.” | [Policy OS for Pi](../packages/pi-policy-os/README.md), which includes the debug feedback loop and test-first vertical slices. |

## Decide whether to create an Orca bot

Ask the coordinator, “Who should own this work as it recurs?” The [Orca bot design skill](../packages/dotfiles/codex/skills/orca-bot-design/SKILL.md) compares the job with the current roster and recommends an owner, a skill, a temporary worker or a new standing bot. A new bot proposal goes through Orca’s native creation card. To install it for an Orca coordinator, copy the entire `orca-bot-design` folder into that bot’s `.agents/skills/` directory. In its SOUL, direct requests for new or overlapping roles and on-demand assignment retrospectives to this skill. For example, “Review the last 30 days of our internal bot-design sessions. Which recurring requests justify a skill or a bot?” The evaluator uses Node.js and the local Orca CLI. The retrospective also uses the local CTX index.

## Work inside the CREATE SOMETHING repository

Use these skills in a checkout with access to the work under review. Each produces a different kind of evidence.

| Job | Example request | Start here |
| --- | --- | --- |
| Find where a skill could save rework | “Review recent sessions where a task had to be reopened. Which decision should we replay before changing a skill?” | [Review sessions for skill improvements](../.agents/skills/cs-retro/SKILL.md) |
| Hand approved work to a named Paperclip agent | “Share this cleared brief with the editor and show me what reached their queue.” Requires access to the intended instance. | [Paperclip instance operations](../.agents/skills/paperclip-instance-operations/SKILL.md) · [Try three handoff cases](../.agents/skills/paperclip-instance-operations/evals/handoff.md) |
| Recover the reason behind a decision | “Find the earlier decision in CTX, then show me where the current checkout implements it.” Requires a searchable CTX history for the historical part. | [Recover project context](../.agents/skills/cs-context/SKILL.md) |
| Inspect a task someone struggles to complete | “Try correcting and reopening this form using the keyboard. Show me where the interaction breaks.” Provide a working surface and test data. | [Critique an interaction](../.agents/skills/interaction-critique/SKILL.md) |
| Choose between two ways of organizing a task | “Compare both prototypes using the same task and one recovery case. Which one should we keep, and why?” | [Test design directions](../.agents/skills/design-direction-test/SKILL.md) |
| Decide whether a workflow change is worth trying | “What can we infer about review time from this field report, and what observation would change that conclusion?” | [Rethink a workflow](../.agents/skills/rethink-workflow/SKILL.md) · [Try a behavioral replay](../.agents/skills/rethink-workflow/evals/replays.md) |

## Add a job to the library

Link the maintained skill or package. Name the person who would reach for it, one realistic input, the result they can inspect, and any access the job depends on. Link a sample and its checks when available. Keep measured outcomes with the task, version and environment that produced them.
