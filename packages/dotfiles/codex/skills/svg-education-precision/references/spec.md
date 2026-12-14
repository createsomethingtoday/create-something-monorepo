# SVG Education Specification

The JSON spec is the editable Database-tier artifact. SVG is a deterministic
Automation-tier derivative. Publication quality remains a Judgment-tier
decision.

## Minimal document

```json
{
  "version": 1,
  "canvas": {
    "width": 1200,
    "height": 720,
    "background": "#f9f9f9"
  },
  "metadata": {
    "title": "Allowed, ask, blocked",
    "description": "A policy-gate education diagram."
  },
  "elements": []
}
```

`canvas.width` and `canvas.height` are positive pixel values. The compiler emits
matching `width`, `height`, and `viewBox` attributes plus accessible title and
description nodes.

## Rectangles

```json
{
  "id": "decision-card",
  "type": "rect",
  "x": 80,
  "y": 160,
  "width": 280,
  "height": 180,
  "radius": 8,
  "fill": "#ffffff",
  "stroke": "#e1e1e1",
  "contains": ["decision-label"]
}
```

Use `contains` for elements intentionally placed inside a card. The named
element still receives independent canvas and text-fit validation.

## Text

```json
{
  "id": "decision-label",
  "type": "text",
  "x": 104,
  "y": 196,
  "width": 232,
  "height": 60,
  "lines": ["Policy chooses", "the permitted route."],
  "fontSize": 18,
  "lineHeight": 26,
  "fontWeight": 600,
  "fontFamily": "Inter, Arial, sans-serif",
  "fill": "#0a0e19"
}
```

Text does not wrap implicitly. Supply reviewed lines and a real layout box. The
CLI estimates line widths and checks that the final baseline fits within the declared height.
Inspect rendered glyphs and font-engine differences in the browser. If pixel-identical rendering is required, use an
embedded approved font or convert final labels to reviewed paths outside this
skill's default workflow.

## Connectors

```json
{
  "id": "signal-to-decision",
  "type": "connector",
  "x1": 360,
  "y1": 250,
  "x2": 480,
  "y2": 250,
  "stroke": "#636363",
  "strokeWidth": 2,
  "markerEnd": true
}
```

Connector endpoints must remain within the canvas. Connectors are excluded from
area-collision checks because touching node boundaries is expected; verify
their routing and arrowheads in the browser review.

## Intentional overlap

```json
{
  "id": "status-badge",
  "type": "rect",
  "x": 320,
  "y": 144,
  "width": 72,
  "height": 32,
  "allowOverlapWith": ["decision-card"]
}
```

Use `allowOverlapWith` only for a named pair. The relationship does not suppress
collisions with any other element. Every referenced ID must exist.

## Supported element types

- `rect`
- `text`
- `connector`

Add another type only with a failing public-interface fixture, deterministic
bounds, SVG serialization, and browser evidence.

## Review artifact

The included representative fixture is:

```text
packages/dotfiles/codex/skills/svg-education-precision/fixtures/workflow-valid.json
```

Build it with:

```bash
pnpm agent:svg-education check \
  packages/dotfiles/codex/skills/svg-education-precision/fixtures/workflow-valid.json \
  /tmp/svg-education-workflow.svg
```

## Geometry handoff

Run `pnpm agent:svg-education handoff <spec.json>` to get a JSON receipt with the input path, exact-byte SHA-256 and length, validator path and SHA-256, diagnostics and visual-review scope. The command validates fresh source. Its local receipt is usable while both identities match. For missing, stale or untrusted evidence, run it again on the source. With the standalone skill, invoke `node scripts/svg-education.mjs` from the skill directory using the same arguments and an absolute input path.

Use `handoff-prompt` to emit bounded model-facing text with a path to full diagnostics. Use `handoff-codex <spec.json> [--model <model>]` from a trusted project to send that prompt directly to a read-only Codex subprocess. It uses the caller's existing Codex setup. A valid geometry result or a geometry hold can both produce a designer handoff. Invalid inputs stop before Codex launches. These commands produce no artwork.

A successful handoff exits 0 for geometry ready for visual review, 1 for geometry held for repair, or 2 for an input, validator or host error. Use the diagnostics to distinguish a repairable geometry issue from an execution failure. Visual judgment, human approval and permission to publish remain separate.
