# Opt-in host relay (CRE-2884)

For an installed daemon, register the host and offer an Observer pairing URI:

```sh
substrate-tunnel-daemon --serve-relay --host-id host_my_mac --roster-dir /path/to/roster --pair-stdin < /secure/path/identity-jwt.txt
```

The input file contains one current CREATE SOMETHING Identity access-token line
for the `substrate-blood` audience. Obtain it through the existing Identity flow;
never put it in arguments. Standard output includes the short-lived pairing URI,
expiry and registered device ID; treat the URI as a pairing secret and scan it
only on the intended device. Pairing changes the remote registry only when this
command is explicitly invoked with `--pair-stdin`.

Reconnect using the returned device ID and the same macOS user / Keychain:

```sh
substrate-tunnel-daemon --serve-relay --host-id host_my_mac --roster-dir /path/to/roster --device-id dev_host_my_mac
```

Keys persist in the SDK's Apple Keychain service under `host:<host-id>`; lease
epochs persist there too. No Identity token is needed for a registered host's
WebSocket challenge-response. The command uses the SDK production relay base,
`wss://relay.createsomething.space/v1/hosts/<host-id>/ws?role=host`, and the SDK
`POST /v1/pairing/qr/start` control-plane call when pairing.

The roster directory must contain `.cs-fleet/library.json` and a nonempty matching
`.cs-fleet/library.sha256`. This verifies the roster checksum, not its publisher.
Pass `--spaces-dir "$HOME/Library/Application Support/Substrate Blood Spaces"`
together with one or more `--allow-space <space-id>` flags to opt in additional
SHA-256 verified Business Spaces (for example `workway-construction` or
`half-dozen`); `webflow` remains excluded. Saved archives, `bot-models-v1.json`,
and workspace state are loaded by the existing snapshot loader; they are a
startup snapshot, with loader-derived timestamps and status fields, not live
agent telemetry. Restart to refresh them.

## Live Codex chat (opt-in)

Add `--live-bots` to the pairing command to request Operator access for the
new device. Include the flag again on each reconnect to enable chat. Existing
Observers remain read-only. Restart without the flag to disable execution for
all peers. Both modes exclude Webflow, approval decisions and handoff.
The separate local socket dispatcher is for fixtures and uses simulated replies.

Live mode requires an Apple Silicon Mac, a signed Codex release installed via
`~/.local/bin/codex` and an existing ChatGPT file login. Only unpaused Codex
bots with roster instructions can reply. One turn runs at a time under
`sandbox-exec` with a temporary profile, no workspace or shell tools and a
90-second execution limit. The host sends the selected bot’s instructions
and up to 24 recent turns (64 KiB of text) to Codex using the host account.
Tunnel encryption ends at the host. Only enable this for trusted Operators
and conversations approved for that provider. Messages are limited to 32 KiB.

Stop disconnects the mobile peer. Reconnect and refresh to verify the outcome.
An accepted user message remains after cancellation or failure. The host
never resends interrupted requests. A reply is acknowledged only after saving.

### Conversation history

Live mode stores new turns on the Mac under
`~/Library/Application Support/Substrate Mobile/History/`. Each conversation
has its own atomically replaced AES-GCM record. Host and registered device IDs
scope the files. The encryption key derives from the host’s Keychain X25519 key.
Keep both the files and original Keychain identity. Deleting the identity can
make saved history unrecoverable. There is no automatic expiry or cloud sync.

Restart with the same macOS account, host ID, device ID and `--live-bots`.
The host merges live turns with the current read-only roster archives and
hides conversations for absent bots. The phone receives the newest messages
that fit the relay frame, with a notice when earlier messages remain on the Mac.
The provider context limit above still applies. Read-only mode omits live turns.

Only one writer may use a scope. On `history_unavailable`, check for a running
writer, the original Keychain identity, file permissions, conflicting chat IDs
and damaged records. Preserve the directory before recovery. Roll back with
the prior daemon after stopping the new one. Older daemons ignore saved turns
and cannot export their in-memory messages, so finish those chats before upgrading.

To verify with one real request, run from the Swift package directory:

```sh
SUBSTRATE_LIVE_ROSTER=/path/to/roster swift test --filter liveCodexRoundTrip
```

This uses Canon with empty history, a random challenge and an in-memory
encrypted transport. It does not register a device or exercise the public relay.

The process sends heartbeats and exits with failure on disconnection. It does not
install a service, auto-reconnect, deploy the Worker, configure the domain, or
recover a Keychain lease epoch that is behind the server. Running concurrent
daemons for one host can supersede each other; keep one owner per host. Actual
runtime, pairing and Keychain checks require a separately authorized invocation
against an available relay.
