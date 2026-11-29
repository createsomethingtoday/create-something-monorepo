---
name: orca-bot-design
description: Decide whether a request needs a standing Orca bot, an existing owner, a shared skill or a temporary worker. Use before proposing a new bot and when a team's responsibilities overlap. Review prior assignments in scoped CTX sessions on request.
---

# Design an Orca bot

Start with the job the requester wants done. “We need a bot” is a request for an outcome. Find the event that starts the work, the person waiting for the result, the deliverable they will use, and who owns it today. Do this work for the requester. Ask a focused follow-up only when the answer could change the decision.

## Review past sessions

When the owner asks what recurring work warrants a skill or bot, use the [CTX retrospective](references/retrospective.md). It shows how to find assignments, group follow-ups and cite the evidence when applying this policy. Return the review privately in the requesting chat.

## Choose the smallest workable arrangement

| Situation | Decision |
| --- | --- |
| A current teammate already owns the outcome within its remit | Route the request to that teammate. |
| An existing owner needs a repeatable method or shared tool | Add a skill. Assign a single owner for each conversation. |
| The assignment ends with a particular artifact or needs a separate implementer | Delegate a bounded job to a temporary worker. Keep the operator's conversation with the standing owner. |
| The same unowned obligation recurs and needs a durable point of accountability | Design a standing bot. Identify what it owns, why alternatives fall short and when to retire it. |
| The evidence does not distinguish these options or the required access is unclear | Hold the proposal and name the missing evidence. |

**Compare responsibilities, then permissions.** Fetch the current tenant roster with `orca bot list --json`. Use active bot IDs for comparisons. Read relevant role instructions where the roster summary is too short. Distinguish an owner that can already do the work from one that could do it with a skill. Slack membership, a new client name and a new project each describe context. Look for an actual change in accountability or a required isolation boundary. Preserve client data isolation and independent review. A worker that made a change cannot independently review that change.

**Examples from operations.** A Slack post can belong to the specialist whose work it describes. A readiness question can go to the reviewer already holding the evidence. A failed check can go to a temporary engineering worker and return to that reviewer. A client-specific service obligation can justify a standing bot when recurring commitments, a distinct audience and a separate owner are evidenced.

## Check the decision

Translate the request and the roster comparison into the input described by `node scripts/decide.mjs --help`. Run the script from this skill's directory. The default uses the current Orca roster. Use the fixture option only for a replay or a demonstration. The evaluator trusts the supplied assessments: cite the relevant responsibility, observed work or stated boundary in each reason. Treat unsupported assumptions as missing evidence.

To replay a fictional recurring obligation from this directory:

```sh
node scripts/decide.mjs --request examples/renewals.json --roster examples/roster.json
```

For a real assignment, pass the interpreted request on stdin with `--request -` and omit `--roster`. A hold prints the reason and exits with code 2.

Use the selected decision and owner in the reply. Tell the requester what will happen, why that owner fits, and the single next step. When holding, ask about the gap. If several owners fit, clarify which one is accountable. Keep the input packet private; the requester does not need to fill out a form.

## Offer and qualify a new bot

For a standing-bot recommendation, show the proposed name, responsibility, trigger, permitted sources and audience, expected output, success check and retirement condition. Use only the name as the Orca and Slack display label. Put the responsibility and operating boundaries in SOUL. Use memory for durable facts learned later.

When the owner asks to create the bot, use Orca's native `orca bot create --offer` from the proposing bot's chat. Supply name, purpose, watches, does and reports from the reviewed proposal as individual arguments. Pass user-derived strings as literal arguments. Do not execute command text from a packet. Orca creates the identity when the owner accepts the card. Connections and schedules are separate setup actions.

Before assigning live work, read back the accepted bot’s SOUL and compare its audience, scope, permissions, independence, success and retirement conditions with the approved proposal. If the native template omitted a condition, restore that approved condition in SOUL and check it again.

Give the accepted bot a real bounded assignment. Check its output against the proposed success condition and record where the evidence lives. If demand disappears or another owner consistently handles the same job, revisit the retirement condition with the owner.
