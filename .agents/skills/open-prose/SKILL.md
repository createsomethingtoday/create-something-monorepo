---
name: open-prose
description: Author, inspect, and run repository OpenProse contracts using the pinned host-neutral runtime. Use for prose instructions, .prose.md contracts, or reusable multi-agent orchestration; ordinary one-shot questions do not need this skill.
---

# OpenProse repository entry

Canonical skill: `.claude/skills/open-prose/SKILL.md`

This is a discovery shim for hosts that load `.agents/skills`. Read the canonical
skill before acting. It is the same `open-prose` skill Claude discovers directly
under `.claude/skills`, pinned at `skill-v0.18.1` (`runtime_contract: 2`). Do not
register the shim and canonical entry as two skills in a host that scans both.

Resolve the repository root containing this entry first. All paths here are
relative to that repository root, never the shell's incidental working directory
or the operator's home. Read runtime resources relative to the canonical skill's
directory, `.claude/skills/open-prose/`, including `contract-markdown.md`,
`prose.md`, `forme.md`, and `state/README.md`. Do not resolve those files beside
this shim. Use `.agents/prose/` as this repository's attached OpenProse root;
authored contracts live in `.agents/prose/src/`. Do not create user-global state
as a fallback.

Read `docs/openprose/README.md` for the repository entry points and
`docs/openprose/VENDOR.md` for the pin and limits. The Markdown Playbook remains
the operating contract; its executable projection cannot change authority,
ownership, recovery, or decision gates (`docs/CREATE_SOMETHING_PLAYBOOK_SPEC.md`).

`prose ...` is an in-session instruction: do not shell out to a `prose` binary.
Map the canonical Host Primitive Adapter to tools actually available in the
active host. If a required primitive or permission is absent, stop that step and
report the limitation. Discovery does not grant execution, delegation, network,
installation, scheduling, deployment, or external-write authority. Apply the
current task's authorization and repository policy before any such action.
Offline repository checks describe source evidence; they do not prove a live
OpenProse run, enforce semantic postconditions, or replace independent review.
