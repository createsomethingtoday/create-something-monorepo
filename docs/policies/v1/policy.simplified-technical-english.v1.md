# policy.simplified-technical-english.v1

- Status: `draft`
- Owner: `CREATE SOMETHING editorial systems`
- Standard reference: `ASD-STE100 Simplified Technical English, Issue 9`
- Public implementation claim: `STE-aligned`

## Purpose

Make Simplified Technical English a first-class clarity profile for CREATE SOMETHING content. STE rules govern procedures, runbooks, approval gates, commercial terms, pricing, ownership, legal boundaries, and factual proof limits. Active `.agency` conversion routes also keep description sentences to 25 words or fewer.

On 2026-12-30, the operator approved a **job split** superseding the earlier blanket "no marketing exemption" and "no contractions anywhere" clauses. Brand, editorial, marketing, headlines, intros, newsletters, social, and UI microcopy use CREATE SOMETHING's whimsical, dryly sarcastic, self-aware, helpful voice. Contractions and concrete dry imagery are allowed there. Procedures, runbooks, approval gates, commercial terms, pricing, ownership, legal copy, and factual proof limits keep strict STE clarity without contractions or figurative language.

This policy uses public guidance from the ASD Simplified Technical English Maintenance Group. It does not claim ASD certification, ASD endorsement, or complete ASD-STE100 compliance. A full compliance claim requires the official current standard, its complete dictionary and rules, qualified review, and independent evidence for the claim.

## Policy Statements

1. Public instructions MUST name the action and the actor when the actor is known.
2. A procedure sentence MUST contain no more than 20 words.
3. A description sentence MUST contain no more than 25 words.
4. A procedure sentence MUST contain one instruction.
5. A required condition MUST appear before the action that depends on it.
6. A paragraph SHOULD contain one topic.
7. A complex series SHOULD use a vertical list when the layout supports one.
8. One stable term MUST represent one meaning inside the same artifact.
9. Subject-specific technical nouns and verbs MAY remain when the artifact defines or demonstrates their meaning.
10. Brand headings, exact names, code, quotations, proof identifiers, and legally controlled text MAY use a narrower profile. The exception MUST NOT conceal explanatory copy or public claims.
11. Changed-file enforcement MUST block only introduced deterministic profile violations.
12. The full active-route audit MUST report backlog without blocking unrelated work.
13. Redirected and archived routes MUST NOT count as active public migration failures.
14. Consequential publication MUST receive a final human read and rendered-surface verification.
15. Public copy MUST use `STE-aligned` unless complete Issue 9 compliance has been established independently.
16. Under the 2026-12-30 job split, brand, editorial, marketing, headlines, intros, newsletters, social, and UI microcopy MAY use contractions and dry imagery. That copy uses CREATE SOMETHING's whimsical, dryly sarcastic, self-aware, helpful voice. Dry sarcasm MUST NOT target readers, clients, or beginners. Wit MUST NOT delay, hide, or weaken a CTA, price, boundary, owner, or next step. Active `.agency` description sentences MUST still contain 25 words or fewer. Procedures, runbooks, approval gates, commercial terms, pricing, ownership, legal text, and factual proof limits MUST retain strict STE clarity without contractions or figurative language.

## Content Profiles

### Procedure

Use for instructions, runbooks, approval gates, form guidance, errors, recovery steps, and operator actions. Use active voice, one instruction per sentence, a 20-word limit, and conditions before dependent actions. Omit contractions and figurative language.

### Description

Use for services, technical explanations, field reports, FAQs, and supporting marketing copy. Use active voice when the actor is known, one topic per paragraph, and a 25-word limit. Under the 2026-12-30 job split, brand and editorial descriptions may use contractions and concrete dry imagery from the voice guide. Commercial terms, pricing, ownership, legal boundaries, and factual proof limits retain strict STE clarity without contractions or figurative language.

### Brand heading

Use for campaign titles, product names, and short display headings. Keep each heading clear in its rendered context while carrying CREATE SOMETHING's dry, whimsical, self-aware voice. Do not use this profile for explanatory body copy.

### Exact content

Use for code, quotations, product and vendor names, proof identifiers, and legally controlled text. Preserve the exact meaning and keep the exception narrow.

## Agency Scope

The first active route set is:

- `/`
- `/services`
- `/stack`
- `/map`
- `/control`
- `/book`

The `.agency` technical-term registry is stored in the machine-readable artifact. It defines terms such as `workflow`, `agent`, `MCP`, `Substrate`, `Map`, `Build`, `Control`, `Signal`, `Decision`, `Proof`, `receipt`, and `audit trail`.

Retired `/dify` sources and redirected `/notion` sources are outside the active migration count. Their source can remain as historical or rollback evidence.

## Enforcement

The root prose interface owns profile enforcement. Changed-file checks block introduced deterministic violations. The active-route audit reports the current backlog and exits successfully so existing debt cannot block unrelated work.

Sentence length is necessary but not sufficient. Automated checks do not prove comprehension, correct vocabulary meaning, correct grammar, or full ASD-STE100 compliance. Human review remains authoritative for meaning, claims, evidence, voice, and rendered reading order.

## Evidence

- The machine-readable contract is `docs/policies/v1/policy.simplified-technical-english.v1.json`.
- Runtime behavior is covered by `scripts/test/prose-quality.test.mjs`.
- The `.agency` active-route boundary comes from public route ownership and redirect state.
- Production acceptance requires the desktop and mobile browser matrix defined in `.codex/agency-ste-rollout/goal.md`.

## Source Anchors

- Official overview: `https://asd-ste100.org/about_STE.html`
- Official FAQ: `https://asd-ste100.org/STE_faq.html`
- Official Issue 9 request page: `https://asd-ste100.org/STE_downloads.html`
- Existing prose policy: `docs/policies/v1/policy.prose-quality.v1.md`
- Shared voice guide and job split: `packages/dotfiles/codex/skills/writing-for-humans/references/create-something-voice.md`
- Agency public-copy contract: `packages/agency/README.md`
- Agency route and redirect ownership: `packages/agency/src/lib/data/marketingPages.ts`, `packages/agency/src/lib/data/deprecatedRoutes.ts`

## Rollback

Remove the STE profile from the promotion gate while preserving the policy, audit output, and existing prose checks. Do not delete findings or weaken the `.agency` public-copy contract to make a rollback pass.
