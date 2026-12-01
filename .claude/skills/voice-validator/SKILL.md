---
name: voice-validator
description: Validate prose for reader use, evidence, clarity, and CREATE SOMETHING property voice. Use for a content review, or before a page, paper, or document is published.
category: quality-assurance
triggers:
  - '*.md publish'
  - 'content review'
  - 'before deployment'
related:
  - writing-for-humans
  - target-reader-review
  - voice-audit-worker
composable: true
priority: P0
---

# Voice Validator

This repository compatibility skill follows the monorepo’s current writing guide. The separately versioned `createsomethingtoday/claude-plugins` marketplace release has its own manifest and release contract; changing this skill does not update that installed plugin or its public catalog.

Use this compatibility skill to apply the canonical writing system:

- `packages/dotfiles/codex/skills/writing-for-humans/SKILL.md` owns drafting and structural editing.
- `packages/dotfiles/codex/skills/target-reader-review/SKILL.md` owns independent judgment.
- `docs/policies/v1/policy.prose-quality.v1.md` owns enforcement boundaries.
- `packages/dotfiles/codex/skills/writing-for-humans/references/create-something-voice.md` owns the approved voice, property emphasis, and writing criteria. Read it before reviewing CREATE SOMETHING prose.
- `.claude/rules/voice-canon.md` routes the final clarity, honesty, humanity, and revision pass.

## Validation Sequence

1. Name the reader, artifact type, purpose, and complete review scope.
2. Find the answer, recommendation, or default path.
3. Check the information hierarchy and paragraph jobs before editing sentences.
4. For operator content, simulate orientation, default selection, starting, completion, recovery, and verification.
5. Check visible characters and actions, familiar-to-new information flow, and emphasis.
6. Check material claims against evidence, uncertainty, and limitations. Apply the approved guide’s accountability, inclusive-language, property-emphasis, and verification-status criteria.
7. Remove clutter and unexplained terminology without erasing exact labels or technical meaning.
8. Separate deterministic tool findings from editorial judgment.

## Voice authority

Apply the shared guide’s four pillars: **precise, capable, human, and accountable**. Use its criteria in context; preserve the artifact’s reader, purpose, exact labels, source truth, and uncertainty. The guide owns the reusable rules, so this compatibility skill does not maintain a separate checklist of voice principles.

These criteria do not require a number in every sentence, a master citation in every artifact, or owned vocabulary where familiar language is clearer.

## Operator Standard

An actionable artifact should make these elements discoverable:

1. outcome
2. use when
3. prerequisites
4. first action
5. expected result
6. recovery
7. completion proof

Combine elements in short artifacts when the sequence stays clear. Put one recommended path before alternatives.

## Contextual Review Signals

- unsupported marketing or relative claims
- abstract nouns before concrete actors, actions, or consequences
- buried conclusions
- repeated conclusions
- unexplained owned terms
- commands without expected results or recovery
- tables and checklists that serve machine parsing rather than the human reader

Do not treat one token as proof of poor prose. Preserve exact UI labels, quotations, legal language, code, and precise field terminology.

## Completion

Return `pass`, `revise`, or `hold` using the packet in `target-reader-review`. Finish consequential publication with a human final read. A green linter is evidence of its declared rules only; it is not proof of usable prose.
