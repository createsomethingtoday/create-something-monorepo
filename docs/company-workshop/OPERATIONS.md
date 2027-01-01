# Inside the workshop

CREATE SOMETHING builds the connections between tools and AI, then makes the work inspectable. A useful handoff says what changed, where the evidence lives, and who can approve the next step.

This tour uses six departments as reading routes, not a claim about headcount. Start with one workflow. Follow its **Database** record, **Automation** path, and **Judgment** boundary. The [company operating wiki](../COMPANY_OPERATING_WIKI.md) explains the method; the [Three-Tier Framework](../THREE_TIER_FRAMEWORK.md) gives it a shared vocabulary.

Source baseline: `107043619b8bb9ba5d46147d6a2b6980c8586f12`. The Acme example is a new private patch alongside this guide. Commands below run from the repository root unless stated otherwise. Read source without credentials; install dependencies only when you choose to run an entry that needs them. Nothing here authorizes a deployment, client write, message, or publication.

## Why did an agent speak up?

The [foreground watcher](../../examples/substrate-acme/acme) dispatches two notification jobs in a separate Substrate Blood store. A third job, **Prepare the reply**, runs when you click **Run now**. All three use script-only mode. It checks the existing file at startup. Every second it compares the bytes of orders.json. Every five seconds it also looks for a matching handoff. These are [editable intervals](../../examples/substrate-acme/config/watch.json). The schedules in the [native manifest](../../examples/substrate-acme/config/automations.json) remain disabled. Quitting the watcher stops the loop.

| Responsibility | Evidence | Decision |
| --- | --- | --- |
| Research watches the export | [Order rows](../../examples/substrate-acme/orders.json) grouped by ID | Flag repetitions. Ask a person if amounts disagree. |
| You run the correction | [Prepare](../../examples/substrate-acme/jobs/prepare) checks the result and saves a receipt with the draft | Stop on conflict. Keep prior evidence intact. |
| Operations looks around | [A current checked run](../../examples/substrate-acme/jobs/common), matching source and unsent draft | Surface the reply for review. Leave sending to a person. |

Substrate Blood runs [the notice script](../../examples/substrate-acme/jobs/notice) and records each result. A useful finding becomes an unread run. A clean input returns `NO_REPLY`. The **Activity inbox** displays the result. Use **Mark read** there. The launcher also keeps a terminal copy. `./acme inbox` filters to the current evidence. Dismissing that local notice leaves the Substrate run ledger intact.

The [roster builder](../../examples/substrate-acme/jobs/fleet) reads the two role files and their skills, copies portraits from the installed app and builds a local fleet in .acme. The native window and automation CLI share .acme/.substrate-blood. The watcher calls the native manual-run interface. A change or timer decides when to invoke it. The run ledger records manual dispatch. No remote webhook, AI model or background service is involved. The [profile archives](../../examples/substrate-acme/config/bots/README.md) are optional instructions for a person to review separately.

**Adapt it.** Pick one file you check by hand. Define which change deserves an interruption, what counts as evidence, how long the finding stays relevant and who decides what happens next. Test a repeat, a correction and a missing source.

## Engineering — make the change reviewable

A passing test answers one question about a change. Shipping it raises more: did someone inspect the product, does the review cover this revision, and was the release authorized?

**Try it:** `node --test scripts/change-evidence/cli.test.mjs`. The [tests](../../scripts/change-evidence/cli.test.mjs) exercise the actual [change-evidence CLI](../../scripts/change-evidence/cli.mjs), including missing release receipts, failed product gates, a builder reviewing their own work, and a review bound to the wrong revision. The [CI workflow](../../.github/workflows/change-evidence.yml) runs this contract on matching changes.

**Borrow:** give a change explicit acceptance criteria and separate functional, product, and release evidence. Keep the evaluated revision beside the review. The validator checks structure and consistency; a reviewer still has to open the receipts and inspect the output. A valid record does not authenticate its author or prove a production release.

**Dependencies and boundary:** this test entry needs Node and uses synthetic fixtures and temporary files. Actual delivery needs the owning checkout, independent review, destination access, and the [delivery workflow](../guides/GIT_LIGHT_AGENT_DELIVERY_WORKFLOW.md). Local tests do not exercise a deployed service.

## Operations — give the exception a next step

Friday's export has four rows: `A-16, A-17, A-17, A-18`. Acme has three distinct orders. The duplicate should remain visible in the handoff so the next person can check why it occurred.

**Try it.** Follow the [Acme example](../../examples/substrate-acme/README.md). Compare the input with the checked export. Read the draft, then inspect the receipt. A row appearing twice tells us nothing about whether anyone paid twice.

**Borrow the check.** The [Blood implementation](../../examples/substrate-acme/native/main.blood) preserves first occurrence order and stops on conflicting amounts. Build it locally to cross-check the [default rule](../../examples/substrate-acme/jobs/orders.jq). The launcher opens an isolated local roster. No model or account is activated.

## Knowledge — keep the route back to the source

A good answer tells the next reader where to check it. Our knowledge reader returns bounded passages with source paths, snapshot age, and an explicit authority limit.

**Try it:** `node packages/database-layer/scripts/atlas-context.mjs search 'approval boundary' --limit 1 --refresh off --no-cache`. This read-only mode serves tracked wiki content without refreshing a projection or writing a cache. Inspect the [reader implementation](../../packages/database-layer/scripts/atlas-context.mjs), then open the returned source. The [wiki index](../../packages/database-layer/docs/agent-wiki/README.md) names the underlying artifacts and snapshot dates.

**Borrow:** return freshness and authority with the answer. At this baseline, the wiki snapshot is dated December 18, 2026; on January 1 it is older than the default seven-day threshold. A source can be useful for orientation while remaining insufficient for a current operational decision.

**Dependencies and boundary:** the reader uses Node and local files. Default search can refresh ignored projections; the command above disables that behavior. The [Agent Wiki CI workflow](../../.github/workflows/agent-wiki.yml) checks generation and contracts. Neither a generated map nor a passing check verifies private services or permits a mutation.

## Creative — preserve the evidence inside the image

A product screenshot carries a claim. We keep its pixels separate from the headline and framing, then retain a manifest identifying what was used.

**Inspect:** the [screenshot compositor](../../scripts/marketing-screenshot-image.mjs) declares redaction regions, produces a redacted source and a 1080×1350 composition, and records file hashes and review metadata. Its [tests](../../scripts/test/marketing-screenshot-image.test.mjs) check refusal without a redaction declaration, preserved pixels outside a redaction, output dimensions, and provenance. The [workflow guide](../guides/MARKETING_SCREENSHOT_IMAGE_WORKFLOW.md) gives the full command.

**Borrow:** keep the source image, redaction coordinates, exact copy, and manifest together. Review both the redacted source at full resolution and the final export at feed size. A hash identifies a file; it does not establish visual quality or permission to use it.

**Dependencies and boundary:** running the compositor needs installed `sharp` dependencies and a rights-cleared local image. A `review-status` value is supplied metadata, not an approval service. For illustration, consult the [current Canon identity contract](../guides/CANON_CHARACTER_MIGRATION.md) and current property design before selecting assets; older motion and brand sources remain historical examples. This tour creates no artwork.

## Marketing — start with a claim someone can check

One verified build can support a field note, a newsletter, and a conversation. Each surface needs its own reader, destination, and approval.

**Inspect:** compare the [template-review field report source](../../packages/agency/src/routes/field-reports/template-review/+page.svelte) with the [distribution playbook](../guides/NEWSLETTER_DISTRIBUTION_PLAYBOOK.md). The report's 49-of-50 evidence-packet result describes the selected evaluation; it does not measure reviewer time saved. The [Acme storyboard](STORYBOARD.md) pairs the demonstration with its source captures.

**Borrow:** write a source card before channel copy: reader question, checked revision, supported claim, limit, approved public details, and one next action. A weekly editorial rhythm does not require weekly audience emails; the playbook keeps ordinary newsletter sends to two validated sends per month.

**Dependencies and boundary:** publication needs the intended account, exact copy, link, timing, and explicit approval. Email also needs the approved audience and subscription/unsubscribe handling. Client names, screenshots, correspondence, and results need separate public-use clearance. Read back an authorized post or provider receipt before calling it published or sent.

## Leadership — make the thesis answerable to evidence

We keep strategic claims beside their burden of proof, evidence, open questions, and observations that would weaken them. That gives a future decision somewhere to start.

**Inspect:** read one claim in [the source claim registry](../thesis/claims.yaml), follow its evidence, and compare the [generated evidence report](../CREATE_SOMETHING_SYSTEMS_THESIS_EVIDENCE.generated.md). The [checker](../../scripts/thesis-evidence.mjs) validates references and generated-report consistency. With repository dependencies installed, `node scripts/thesis-evidence.mjs check` checks those artifacts without rewriting them.

**Borrow:** give a strategic claim an alternative explanation and a small next test. “Proof is the product” is marked partial in this registry; that status identifies unfinished operating proof. Source status is a dated assessment, not a guarantee that every linked system still behaves as described.

**Dependencies and boundary:** the checker needs the installed `yaml` dependency. The January 1, 2027 check caught a stale headline. The corrected reference matches “Rehearse the workflow with the cord unplugged.” in the Practice page source. The checker does not run every evidence command, interview customers, or approve investment. The [future-casting guidance](../COMPANY_OPERATING_WIKI.md) keeps hypotheses, decision ownership, and revisit conditions explicit. Private commercial judgments stay private until cleared for their intended audience.

## What automation is actually evidenced here?

| Surface | Inspectable evidence | Limit |
| --- | --- | --- |
| Change-evidence contract | [CI triggers and test commands](../../.github/workflows/change-evidence.yml) | Checked-in CI wiring; no current hosted run receipt collected for this tour. |
| Knowledge projection checks | [Agent Wiki workflow](../../.github/workflows/agent-wiki.yml) on pull requests and main pushes | Tests local contracts; source snapshots can still be stale. |
| Governance monitor | [Hourly schedule and monitor command](../../.github/workflows/agency-governance-slack-monitor.yml) | Depends on a private credential and service configuration. We did not trigger it or inspect Slack delivery. |
| Social agent | [Cron configuration](../../packages/social-agent/wrangler.toml) and [worker handlers](../../packages/social-agent/src/worker.ts) | The checked-in D1/KV binding IDs are empty. Schedules and code do not establish an active deployment or a published post. |
| Acme Friday handoff | [Local scripted example](../../examples/substrate-acme/README.md) | Synthetic data, local execution, draft only. No production connection. |

The reusable part is the operating method: find the record, inspect the operation, check the policy, and leave a next step. Private accounts, credentials, client data, and approval history are dependencies to arrange with their owners, never implied by source access.
