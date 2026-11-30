# Issued findings — synthetic partner-facing excerpt

Review date: 2026-11-27. App: Papertrail Labels, Designer Extension. Submitted revision: demo-r4.

## UX-17 — P1
Observed: With nothing selected, Preview stays enabled, then shows an empty result without explaining how to proceed.
Acceptance: With zero selected elements, disable Preview and show “Select at least one element to preview labels.” With a valid selection, enable Preview and render the preview. Demonstrate both states in the corrected installed revision.

## UX-22 — priority not supplied
Observed: On preview failure, a generic “Something went wrong” message leaves the user without recovery. The typed label is lost after retry.
Acceptance: Show an actionable error and a keyboard-operable Retry control; preserve the typed label through failure and retry. Demonstrate a successful retry and repeated failure in the corrected installed revision.

## LIST-08 — P1
Observed: The listing says labels automatically publish to the live site, but the demo only previews labels in the extension.
Acceptance: Align the listing and demo with the shipped preview-only behavior. Supply a corrected listing draft, completed screenshots and a demo of the corrected installed revision for review. Do not add publishing functionality to resolve this finding.

## UX-31 — priority not supplied
Observed: The help panel clips at a narrow extension width.
Acceptance: Improve the narrow layout.
The excerpt contains no width, zoom level, exact clipping target or pass threshold. Ask the reviewer to clarify the acceptance target. Independent work on other findings can continue.
