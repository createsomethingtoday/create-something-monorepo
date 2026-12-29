# CREATE SOMETHING skill library

Choose a repository skill by the work in front of you. Each entry points to the instructions its maintainer edits. The example requests show what to bring and what you should get back.

## Choose the source and host

Use the host guide to install or invoke the skill you choose.

| Surface | Ownership and use |
| --- | --- |
| [Dotfiles Codex skills](../packages/dotfiles/codex/skills/) | The [Codex host guide](../packages/dotfiles/codex/README.md) owns installation, invocation, MCP setup and validation. The installer links this checkout’s sources into the selected Codex home. |
| [Shared repository skills](../.agents/skills/) | Shared workflows such as `cs-build`, `cs-design`, `cs-release`, `cs-context`, `cs-retro` and Atlas orientation. Claude aliases for shared skills point back to this directory. |
| [Claude specialist registry](../.claude/SKILLS.md) | Claude-specific triggers, priorities, composability and legacy flat-file skills. The registry identifies its curated subset and links the full source listing, including aliases. |
| [Pi packages](../.pi/settings.json) | Package-owned skills and prompts loaded by Pi. Use the package guides below for installation and invocation. For a job shared with Codex, follow the Pi package loaded by the active host. |
| [Webflow submission pack](../skills/README.md) | Creator-facing plugins and portable skill folders, with their own installation and evaluation instructions. |

For a repository UI build, start with shared `cs-design`. It routes design research to `canon-design-review`. For a Claude prose review, `voice-validator` applies the voice guide maintained by `writing-for-humans`.

For reusable multi-agent contracts, use shared
[`open-prose`](../.agents/skills/open-prose/SKILL.md). Its Codex entry is a small
shim to the unchanged [Claude vendor pin](../.claude/skills/open-prose/SKILL.md).
Both routes load the same runtime resources, with `.agents/prose/` as this
repository's OpenProse root. Start a new host session rooted in the checkout for
native discovery; an already-running session may retain its original skill list.
Register `open-prose` once if a host scans both locations. The
[repository guide](openprose/README.md) distinguishes offline checks from runtime
execution and keeps Playbook authority and approval gates explicit.

## Plan, implement and verify a change

| Job | Maintained dotfiles skill | Input and outcome |
| --- | --- | --- |
| Prepare a fresh workspace | [bootstrap-gitpod-ona](../packages/dotfiles/codex/skills/bootstrap-gitpod-ona/SKILL.md) | A Gitpod/Ona or fresh checkout. Verify the installed skills before coding. |
| Bound an ambiguous request | [intent-mapping](../packages/dotfiles/codex/skills/intent-mapping/SKILL.md) | The request, decisions and constraints. Inspect the Intent Packet and acceptance criteria. |
| Reproduce a failure before patching | [debug-feedback-loop](../packages/dotfiles/codex/skills/debug-feedback-loop/SKILL.md) | A failing behavior. Inspect the reproduction and before/after evidence. |
| Add behavior through its caller | [tdd-vertical-slice](../packages/dotfiles/codex/skills/tdd-vertical-slice/SKILL.md) | One behavior and public interface. Inspect the failing then passing check. |
| Design a module boundary | [deep-module-design](../packages/dotfiles/codex/skills/deep-module-design/SKILL.md) | Existing callers and ownership. Inspect the proposed interface and tests. |
| Rank an ambiguous shortlist | [jev-coding-assist](../packages/dotfiles/codex/skills/jev-coding-assist/SKILL.md) | Candidate code, docs or skills. Inspect advisory ranking, then verify source. See [Jev MCP setup](../packages/dotfiles/codex/jev/README.md). |
| Route work to Claude-owned tools | [claude-agent-cli-handoff](../packages/dotfiles/codex/skills/claude-agent-cli-handoff/SKILL.md) | A bounded request and access needs. Inspect the handoff packet and execution receipt. |

## Design, explain and write

| Job | Maintained dotfiles skill | Input and outcome |
| --- | --- | --- |
| Research and review an interface | [canon-design-review](../packages/dotfiles/codex/skills/canon-design-review/SKILL.md) | The task and working UI. Inspect Mobbin evidence and Canon/rendered checks. |
| Polish a public page | [canon-public-surface](../packages/dotfiles/codex/skills/canon-public-surface/SKILL.md) | The page and intended reader action. Inspect messaging, design and rendered behavior. |
| Explain system internals visually | [anatomy-xray](../packages/dotfiles/codex/skills/anatomy-xray/SKILL.md) | Source facts and system relationships. Inspect original SVG views and accessible controls. |
| Make an exact educational diagram | [svg-education-precision](../packages/dotfiles/codex/skills/svg-education-precision/SKILL.md) | A structured diagram spec. Inspect fit, collision and rendered evidence. |
| Turn a recording into a walkthrough | [create-something-demo-director](../packages/dotfiles/codex/skills/create-something-demo-director/SKILL.md) | A recording and viewer outcome. Inspect synchronized wayfinding, video and interactive player. |
| Draft or revise clear prose | [writing-for-humans](../packages/dotfiles/codex/skills/writing-for-humans/SKILL.md) | Reader, job and source facts. Inspect usable prose against the shared voice guide. |
| Check whether a reader can act | [target-reader-review](../packages/dotfiles/codex/skills/target-reader-review/SKILL.md) | A draft and least-tenured credible reader. Inspect pass, revise or hold with evidence. |

## Operate a Webflow template review

These four skills serve the internal review workflow, distinct from the creator submission pack below. Provide the intended reviewer identity, review context and available evidence; tool access and write approval remain explicit requirements.

| Job | Maintained dotfiles skill | Result to inspect |
| --- | --- | --- |
| Pick up and resume a review | [webflow-template-review-reviewer](../packages/dotfiles/codex/skills/webflow-template-review-reviewer/SKILL.md) | Queue, self-assignment, context and safe resume/release guidance. |
| Calibrate findings | [webflow-template-review-analysis-calibration](../packages/dotfiles/codex/skills/webflow-template-review-analysis-calibration/SKILL.md) | Findings that distinguish Auto, Partial and Manual evidence. |
| Guard a review write | [webflow-template-review-write-guardrails](../packages/dotfiles/codex/skills/webflow-template-review-write-guardrails/SKILL.md) | Ownership, trace and approval checks or a manual fallback. |
| Triage a pilot exception | [webflow-template-review-pilot-triage](../packages/dotfiles/codex/skills/webflow-template-review-pilot-triage/SKILL.md) | A bounded diagnosis and recovery path for missing identity, evidence or access. |

## Find and verify public savings

Use [offer-resolution](../packages/dotfiles/codex/skills/offer-resolution/SKILL.md) with a merchant or supported category, need, budget, ZIP code, channel and deadline. Inspect public LTK-first evidence, deterministic scoring and direct offer terms. A requested bounded watch records a baseline and receipts; it does not itself search again, provide scheduling, send notifications or purchase.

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

Ask the coordinator, “Who should own this work as it recurs?” The [orca-bot-design](../packages/dotfiles/codex/skills/orca-bot-design/SKILL.md) compares the job with the current roster and recommends an owner, a skill, a temporary worker or a new standing bot. A new bot proposal goes through Orca’s native creation card. To install it for an Orca coordinator, copy the entire `orca-bot-design` folder into that bot’s `.agents/skills/` directory. In its SOUL, direct requests for new or overlapping roles and on-demand assignment retrospectives to this skill. For example, “Review the last 30 days of our internal bot-design sessions. Which recurring requests justify a skill or a bot?” The evaluator uses Node.js and the local Orca CLI. The retrospective also uses the local CTX index.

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
