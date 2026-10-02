# PCN ChatGPT interface preview

The widget is the exact self-contained HTML resource exported as `PCN_WIDGET_HTML` from `src/lib/chatgpt/widget.ts`. It uses the standard MCP Apps bridge; existing `hls.js` is bundled inline, with no CDN, browser-cookie request or credential embedded in the resource. The server registers sidebar and conversation entrypoints. The interface declares inline/fullscreen support and feature-detects fullscreen. It does not advertise PiP: the current extension protocol says ChatGPT does not support that display mode, despite the UI guide describing its intended use.

## Local synthetic preview

Run `pnpm --filter @create-something/private-pcn dev --host 127.0.0.1 --port 5193`, then open `/chatgpt/preview` on the printed Vite URL. This route exists only in dev mode; production returns 404. The parent fixture host supplies synthetic lessons, paths, progress and creator drafts in browser memory. No real member access, course content, provider call or durable save occurs. Reload resets fixtures. This is layout and bridge evidence, not actual ChatGPT or protected-video acceptance.

Test desktop and a 390px mobile viewport (`/chatgpt/preview?width=390` constrains the actual iframe viewport): open a lesson, expand the transcript, ask a question, mark watched/start practice, open an ordered path, prepare an owner path or lesson draft, inspect the proposed payload, then cancel or explicitly approve. The protected-video action deliberately returns a fixture error; real signed playback must be tested separately. A member and revoked/expired session require actual authorized non-production test identities.

## Source and playback behavior

Selection sends only permitted reviewed lesson material, lesson identifiers and playback seconds through `ui/update-model-context`. Signed delivery URLs and draft approval tokens remain UI-only `_meta`. The plain-text transcript has no verified timestamp alignment; the interface states this limitation. Questions re-read the lesson through PCN before attaching context and sending a conversation message. Host context removal stops automatic timestamp updates until the user attaches the lesson again.

Progress writes are durable PCN tools: position every 15 seconds, on pause/end or explicit save; watched and practice-started remain activity labels. Protected playback rechecks access for signed grants every 45 seconds and handles native HLS plus bundled HLS playback. Expired or denied access clears selected material and model context. Recoverable save failures preserve the selected lesson so Save position can retry. Saved end positions restart playback from the beginning.

Owner material/path changes create server-side immutable drafts with a base revision and request ID. The UI previews the proposal before exposing Approve and save or Cancel draft. Approval tokens never enter model context. Revision, role, tenant and membership checks belong to the server; UI visibility is not an access control.

References: [OpenAI extensions](https://developers.openai.com/plugins/build/extensions), [MCP Apps UI](https://developers.openai.com/plugins/build/chatgpt-ui), [extension protocol](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md).
