# Security review waiver: Webflow Marketplace review builds

Date: `2026-12-01`
Status: `Recorded. Verbal agreement. Written confirmation from Security is not on file.`
Recorded by: Micah Johnson, System Architect for the Marketplace review builds
Agreed with: Webflow Security

## Decision

A separate Webflow Security review is not necessary before a change ships to the four builds in the scope table.

Micah Johnson is accountable for the security of these builds.

## Scope

| Build | What it is | Code |
|---|---|---|
| App Review Preflight | The check a developer runs on an app before submission | Separate repository |
| Validator | The Designer extension, the CLI, and the validation worker for templates | `packages/webflow-template-validation`, `packages/gsap-validation-worker` |
| App submission form | The form a developer uses to submit an app | Separate repository |
| Template submission form | The form a creator uses to submit a template | Separate repository |

## Basis

Micah and the team's contact in Webflow Security discussed the waiver. This record gives Micah's account of the agreement:

- Micah is the System Architect for these builds.
- Micah does the engineering and the review work for these builds with agents.
- That support lets the team complete the security work itself, without a separate Security review.

No conditions are on record.

## Evidence

- **Source of this record:** Micah's statement on 2026-12-01.
- **Security's words:** not on record.
- **Name of the Security contact:** in the team's private notes, not in this public repository.
- **Search on 2026-12-01:** no written waiver was found in the session notes, in Slack, or in Confluence.

## What this record does not address

- A review by a team other than Security. An example is the review of AI model use.
- Third-party Marketplace app submissions. Those follow the exception loop in `packages/webflow-app-review-mcp/docs/exception-transparency-loop.md`.
- A build that is not in the scope table.

## Confirmation

| Person | Role | Confirmed in writing | Date |
|---|---|---|---|
| Micah Johnson | System Architect | Yes, this record | 2026-12-01 |
| Security contact | Webflow Security | Not on file | |

## When to look at this record again

The basis is one person's role. Look at this record again if the owner of these builds changes, or if Security asks for a review.
