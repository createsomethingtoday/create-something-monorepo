# Substrate Blood: Device-to-Device Tunnels & Native iOS Mobile Architecture

Status: **Phase 0 contract & relay scaffold** (2026-12-26).

This document defines the unified architecture connecting multiple Substrate Blood hosts (Mac-to-Mac, Mac-to-Linux) and the native SwiftUI iOS companion app through a first-party, zero-knowledge relay at `relay.createsomething.space`.

---

## 1. Context & Grounding

### Historical Decisions (CTX)
- **Lean runtime & lightweight clients** (CTX event `0a1f3756`, `2026-12-20`, session `a805398f`): Durable, scoped history must survive independent of UI process lifetime. Background automation should stay minimal and profile-scoped rather than installing global hook sprawl across agent tools. Desktop and mobile clients should remain lightweight.
- **Strict Space isolation** (CTX events `d68292e4`, `08f19e74`, `2026-12-19`, session `09c06e24`): The `webflow` Space must not transit third-party accounts or relays. Any remote tunnel must enforce explicit **per-Space opt-in**, denying `webflow` by default.
- **Relay takeover & reconnection lesson** (CTX event `d384d780`, `2026-12-12`, session `0ab48d4b`): Orca's mobile relay hit `"already online"` lockups when a host restarted before the prior socket expired. Host connections must use **monotonic lease epochs** so a newer epoch cleanly supersedes a stale session.
- **Device onboarding & `cloudflared` precedent** (CTX event `37518127`, `2026-12-04`, session `c7dcec75`): T3 Connect uses `/opt/homebrew/bin/cloudflared` (`http2`, 4 live connections) and supports `t3 connect --for <email>` so a trusted signed-in device approves joining a new machine without handing the new machine account credentials, plus activity publishing for APNs push and iOS Live Activities.

### Verified Current State (2026-12-26)
- **Window-bound runtime**: Substrate Blood's active AppKit loop in `experiments/substrate-blood-fleet-chat/main.blood` (Build 68 installed, Build 69 review running independently) ties live sessions to the macOS window. Phase 1 must extract a headless `substrate-daemon` owning sessions, archives, and sockets independently of the GUI.
- **Cryptographic boundary warning**: Blood `0.0.19` (`blood guide packages`) explicitly warns that `std.crypto`, `std.hash` BLAKE3, `tls`, and `jwt` are **pre-alpha and unaudited** (*"Don't use them in production"*). Production E2EE and TLS must use audited platform primitives (Apple CryptoKit, `libsodium`, OS TLS/`/usr/bin/curl`, Cloudflare TLS).
- **Existing first-party assets**:
  - CREATE SOMETHING Identity (`https://id.createsomething.space`) already advertises the `substrate-blood` ES256 audience (`packages/auth-platform/src/index.ts`, `docs/guides/FIRST_PARTY_AUTH_PLATFORM.md`).
  - Blood `cloudflared` named-tunnel ingress and zone firewall patterns already exist in `experiments/substrate-blood-auth/` (`tunnel.blood`, `ingress.blood`, `edge.blood`).
  - Reference patterns from Orca's E2EE relay (`cloud/README.md`) and mobile transport (`mobile/README.md`) inform direct LAN upgrade and zero-knowledge splicing.

---

## 2. Three-Tier Mapping & Unified Topology

| Tier | Component | Responsibility |
| --- | --- | --- |
| **Database** | `substrate-daemon` local archives + `DeviceRegistryDO` + `PairingInboxDO` + `HostRelayDO` | Local transcripts, drafts, and Space data stay on the host. Relay Durable Objects store only device public keys, Space/capability policies, single-use pairing nonces, pending remote request hashes, monotonic `lastLeaseEpoch`, and aggregate counters — never transcript plaintext. |
| **Automation** | `substrate-daemon` (`host.sock`) + `packages/substrate-relay` + future APNs Push Gateway | Outbound WSS relay splicing opaque AEAD ciphertext frames between paired hosts and clients, Ed25519 challenge-response auth, monotonic host takeover, and metadata-only push dispatch. |
| **Judgment** | Identity allow policy + per-Space `remote_access` + device capability tiers + Human Expert approvals | `webflow` denied remotely by default. `operator` tier permits chat, streaming, stop, Inbox, and explicit approvals, while blocking silent connector grants, Keychain vault edits, and macOS Accessibility / screen capture. |

```text
  [Mac A: Substrate Blood UI] ──unix 0700 host.sock──▶ [Mac A: substrate-daemon]
                                                               │
                                         outbound WSS (E2EE)   │
                                                               ▼
                              ┌──────────────────────────────────────────────┐
                              │  relay.createsomething.space                 │
                              │  Cloudflare Worker + Durable Objects         │
                              │  • DeviceRegistryDO  (per ownerSub)          │
                              │  • PairingInboxDO    (per sha256(email))     │
                              │  • HostRelayDO       (per hostId, zero-know) │
                              │    - monotonic leaseEpoch lock (4408/4409)   │
                              │    - opaque ciphertext splice (<= 256 KiB)   │
                              └──────────────────────────────────────────────┘
                                   ▲                    ▲                ▲
             outbound WSS (E2EE)   │   outbound WSS     │   APNs / LA    │
                                   │     (E2EE)         │  (metadata)    │
                [Mac B / Linux Host]            [Substrate iOS App] ─────┘
             (peer UI or headless daemon)       (SwiftUI + CryptoKit +
                                                 Secure Enclave + Face ID)

        On same Wi-Fi: optional direct LAN TLS/Noise upgrade via E2EE-encrypted `lan.hint`.
```

---

## 3. `substrate-rpc/v1` Wire & RPC Contract

All application RPC messages travel **exclusively inside E2EE `OpaqueCipherFrame` payloads** once the relay WebSocket authenticates. The relay cannot inspect method names, arguments, prompts, or responses.

### Version Negotiation
- `RELAY_PROTOCOL_VERSION = 1`
- `RPC_PROTOCOL_VERSION = 1`
- `MIN_COMPATIBLE_HOST_VERSION = 1`
- `MIN_COMPATIBLE_CLIENT_VERSION = 1`
- Both sides exchange protocol versions during relay auth and inside `status.get`. Incompatible peers fail closed with WebSocket close code `4426 VERSION_INCOMPATIBLE`.

### Methods & Subscriptions (Encrypted Inside E2EE)

| Method / Stream | Direction | Tier Minimum | Notes |
| --- | --- | --- | --- |
| `status.get` | Client → Host | `observer` | Returns daemon build, RPC version, active Spaces (filtered by policy), and capabilities. |
| `spaces.list` | Client → Host | `observer` | Lists Spaces permitted for this device; `webflow` omitted unless explicitly opted in. |
| `bots.list` | Client → Host | `observer` | Lists bots in an allowed Space with availability and portrait digest. |
| `chats.list` | Client → Host | `observer` | Lists open tabs and saved chat summaries (respects Space policy). |
| `chats.history` | Client → Host | `observer` | Paginated saved transcript read for an allowed Space/bot. |
| `chat.send` | Client → Host | `operator` | Submits a user message with idempotency key; never silently auto-retries ambiguous sends. |
| `chat.stop` | Client → Host | `operator` | Cancels an active turn on the host daemon. |
| `chat.subscribe` | Stream (Host → Client) | `observer` | Streams turn deltas, status changes, token usage, and terminal events. |
| `inbox.list` | Client → Host | `observer` | Lists active, unread, failed, and `needs_approval` conversations. |
| `inbox.subscribe` | Stream (Host → Client) | `observer` | Real-time Activity Inbox updates for UI badges and local reconciliation. |
| `approval.decide` | Client → Host | `operator` | Submits an explicit approve/decline decision bound to exact ticket/revision digest. |
| `handoff.transfer` | Host ↔ Host | `operator` | Transfers an explicitly selected conversation history snapshot and draft across paired hosts. |
| `lan.hint` | Host ↔ Client | `observer` | Advertises ephemeral LAN IP/port + pinned cert/key fingerprint for optional direct-path upgrade. Encrypted inside E2EE only — never exposed to the relay. |

---

## 4. Cryptographic & Tunnel Design

### Audited Crypto Boundary
- **Prohibited in production**: Blood `0.0.19` `std.crypto`, `std.hash` BLAKE3, `tls`, and `jwt`.
- **iOS / macOS**: Apple `CryptoKit` (`Curve25519.Signing` for Ed25519, `Curve25519.KeyAgreement` for X25519, `HKDF<SHA256>`, `ChaChaPoly` or `AES.GCM`). SwiftUI iOS stores signing keys in Keychain / Secure Enclave gated by Face ID; macOS daemon links a thin Swift/C-ABI helper or audited `libsodium`.
- **Relay Worker (`packages/substrate-relay`)**: Uses Web Standard `crypto.subtle` only (Ed25519 verification, ES256 P-256 JWKS verification, SHA-256, CSPRNG). The relay **never** holds X25519 private keys and **never** decrypts application payloads.

### Zero-Knowledge Relay Splicing
1. Each paired device has a long-lived **Ed25519 identity keypair** (relay authentication and push-event signing) and an **X25519 key-agreement keypair** (E2EE session establishment).
2. On WebSocket connect to `/v1/hosts/:hostId/ws?role=host|peer`, `HostRelayDO` immediately emits a `challenge` frame containing a fresh 32-byte base64url nonce (valid for 60 seconds).
3. Client or host signs the canonical domain-separated transcript (`hostAuthTranscript` or `peerAuthTranscript`) with Ed25519. `HostRelayDO` verifies protocol compatibility, queries `DeviceRegistryDO` for non-revoked status and `ownerSub` ownership, and verifies the Ed25519 signature.
4. Once both peers are online, they derive per-session symmetric keys directly via **X25519 ECDH + HKDF-SHA256** and exchange AEAD-encrypted `OpaqueCipherFrame` messages:
   ```json
   {
     "type": "cipher",
     "sessionId": "<peer-session-id>",
     "seq": 1,
     "nonce": "<base64url-nonce>",
     "ciphertext": "<base64url-aead-ciphertext+tag>"
   }
   ```
5. The relay strictly rejects oversized frames (`> 262,144` bytes → `4413`), unknown keys, and forbidden plaintext-like keys (`text`, `prompt`, `message`, `body`, `transcript`, `token`, `secret` → `4400`), preventing accidental plaintext leakage.

### Monotonic Lease Epochs (Fixing Orca's `"already online"` Lockup)
- Each host maintains a strictly increasing integer `leaseEpoch` persisted locally and tracked in `HostRelayDO` (`lastLeaseEpoch`).
- When a host authenticates with `leaseEpoch > lastLeaseEpoch`, `HostRelayDO`:
  1. Persists the new `lastLeaseEpoch`.
  2. Immediately closes any prior host WebSocket with `4409 SUPERSEDED_BY_NEWER_EPOCH`.
  3. Promotes the new socket and emits `host_online` to connected peers.
- Any reconnect presenting `leaseEpoch <= lastLeaseEpoch` is rejected with `4408 STALE_LEASE_EPOCH`.
- A host that crashes or switches Wi-Fi simply increments `leaseEpoch` and cleanly takes over its own session without waiting for zombie socket timeouts.

### Relay WebSocket Close Codes

| Code | Name | Meaning |
| --- | --- | --- |
| `4400` | `BAD_FRAME` | Malformed JSON, unknown field, forbidden plaintext key, or invalid auth frame |
| `4401` | `AUTH_FAILED` | Missing/expired challenge, invalid Ed25519 signature, or auth timeout |
| `4403` | `FORBIDDEN_OR_REVOKED` | Device revoked, `ownerSub` mismatch, or mismatched `sessionId` binding |
| `4404` | `HOST_OFFLINE` | Peer targeted a host that is currently offline (control error frame / close) |
| `4408` | `STALE_LEASE_EPOCH` | Host supplied `leaseEpoch <= lastLeaseEpoch` |
| `4409` | `SUPERSEDED_BY_NEWER_EPOCH` | Existing host socket closed because a newer `leaseEpoch` took over |
| `4413` | `FRAME_TOO_LARGE` | Control frame `> 16 KiB` or cipher frame `> 256 KiB` |
| `4426` | `VERSION_INCOMPATIBLE` | Protocol version outside supported compatibility window |
| `4429` | `RATE_OR_ADMISSION_LIMIT` | Exceeded concurrent peer limit (`16` per host) |

---

## 5. Dual Pairing & Instant Revocation

### Flow A — QR Pairing (Orca-style, 5-minute single-use)
1. Signed-in desktop host calls `POST /v1/pairing/qr/start` (Identity ES256 bearer token) specifying `hostId`, `hostEd25519PublicKey`, `hostX25519PublicKey`, `allowedSpaces`, `explicitOptInSpaces`, and `capabilityTier`.
2. Desktop renders `substrate://pair/v1?pairingId=<id>&nonce=<nonce>&host=<hostId>&relay=wss://relay.createsomething.space`.
3. Mobile scans QR, generates its Ed25519 + X25519 keys, and calls `POST /v1/pairing/qr/claim` (Identity ES256 bearer token) with the pairing ID, nonce, and public keys.
4. `DeviceRegistryDO` validates expiry (`<= 5 min`), single-use status, and Space policy (`webflow` rejected unless explicitly opted in), then registers the device and marks the pairing consumed. Replay attempts fail closed.

### Flow B — `--for <email>` Remote Join Request (T3 Connect-style, 10-minute TTL)
1. Unauthenticated new machine (e.g. a Mac mini or Linux host) generates Ed25519 + X25519 keys and calls `POST /v1/pairing/remote-request` with `targetEmail`, device label/role, and public keys.
2. `PairingInboxDO` (keyed by `SHA-256(lowercase(targetEmail))`) stores at most `16` pending requests, returns a 6-character human verification code (`verificationCode`, unambiguous alphabet excluding `0/O/1/I`), `requestId`, and a high-entropy `pollToken` (only its SHA-256 hash is persisted).
3. The owner opens an already signed-in device, sees the pending request via `GET /v1/pairing/remote-requests`, compares the 6-character verification code out-of-band, and calls `POST /v1/pairing/remote-requests/:requestId/decide` with `decision: 'approve' | 'deny'`, `allowedSpaces`, `explicitOptInSpaces`, and `capabilityTier`.
4. The new machine polls `GET /v1/pairing/remote-requests/:requestId?email=<email>` with `Authorization: Bearer <pollToken>` (constant-time hash check). On approval it receives `deviceId`, `ownerSub`, `allowedSpaces`, and `capabilityTier` — **never** an Identity JWT or refresh token.

### Instant Revocation
- Owner calls `POST /v1/devices/:deviceId/revoke` (Identity ES256 bearer token).
- `DeviceRegistryDO` sets `revokedAt` and returns every host owned by `ownerSub`.
- The Worker fans out `POST /internal/revoke` to each relevant `HostRelayDO`, which immediately terminates active WebSockets for that device with `4403 FORBIDDEN_OR_REVOKED` and notifies the opposite peer (`peer_revoked` or `host_offline`).

---

## 6. Space Isolation & Capability Tiers (Judgment)

### Per-Space `remote_access` Policy
- `DEFAULT_DENIED_SPACES = ['webflow']`.
- Any pairing or policy update listing `webflow` in `allowedSpaces` is **rejected fail-closed** unless the caller also explicitly includes `'webflow'` in `explicitOptInSpaces`.
- Both the relay (admission & device policy records) and `substrate-daemon` (RPC enforcement before reading archives or dispatching turns) enforce Space policy independently (defense in depth).

### Capability Tiers
| Tier | Allowed Remotely | Blocked Remotely |
| --- | --- | --- |
| `observer` | `status.get`, `spaces.list`, `bots.list`, `chats.list`, `chats.history`, `inbox.list`, `chat.subscribe`, `inbox.subscribe`, `lan.hint` | Sending prompts, stopping turns, approvals, connector/vault changes, device actions |
| `operator` *(default)* | All `observer` methods + `chat.send`, `chat.stop`, `approval.decide`, `handoff.transfer` | Silent connector grants, Keychain vault edits, macOS Accessibility / screen capture |
| `full_local_opt_in` | Explicit host-side opt-in only for delegated desktop actions | Still requires local host policy & macOS TCC permissions |

### Identity & Edge Security Invariants (`packages/substrate-relay`)
Per `docs/guides/FIRST_PARTY_AUTH_PLATFORM.md`:
- Issuer strictly pinned to `https://id.createsomething.space` (configurable HTTPS only); audience pinned to `substrate-blood` (`IDENTITY_AUDIENCE`).
- Rejects any JWT missing `alg: "ES256"`, `kind: "identity_access_token"`, `session_version: 2`, `email_verified: true`, valid `iat`/`exp`, `sub`, or `email`.
- Fetches `${issuer}/.well-known/jwks.json` with `{ redirect: 'manual' }` and fails closed on any non-200 status (including 3xx redirects).
- Denies all authenticated routes (`403 access_policy_unconfigured`) unless `ALLOWED_SUBJECTS`, `ALLOWED_EMAILS`, `ALLOWED_EMAIL_DOMAINS`, or explicit `ALLOW_ANY_AUTHENTICATED === "true"` is configured.
- Sets `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` on every response. Emits no CORS headers on authenticated endpoints.
- Logs only aggregate counters; never logs JWTs, poll tokens, nonces, signatures, or ciphertext.

---

## 7. Native SwiftUI iOS App Blueprint (Phases 2–3)

- **Why Native SwiftUI (iOS-first)**: Zero third-party crypto dependencies (Apple `CryptoKit` + Secure Enclave + Face ID), native APNs rich notifications and **ActivityKit / Live Activities**, smooth Markdown rendering, native voice dictation, haptics, and instant cold start.
- **Core screens**:
  1. **Host Switcher**: Paired Macs/Linux hosts with live relay/LAN status, lease epoch age, and explicit Space badge.
  2. **Space & Bot Roster**: Filtered strictly by device `allowedSpaces` policy (`webflow` hidden unless opted in).
  3. **Activity Inbox**: Live `Working`, `Replied`, `Needs you`, and `Failed` states reconciled via `inbox.subscribe`.
  4. **Streaming Chat**: Markdown transcript, voice/text composer, stop button, token usage indicator, and explicit approval cards tied to exact revision digests.
  5. **Settings & Pairing**: QR scanner, pending `--for <email>` approval queue with 6-character code check, Face ID lock, and one-tap device revocation.
- **Metadata-only Push Gateway (Phase 3)**:
  - Host signs `PushNotifyPayload` with Ed25519 over canonical transcript.
  - Strictly limited to `category` (`turn_completed` | `needs_approval` | `turn_failed`), `spaceId`, `targetDeviceIds`, optional `badgeCount`, `timestamp`, and `nonce`.
  - Any payload containing `title`, `body`, `message`, `prompt`, or `transcript` is rejected fail-closed at the relay.
  - The iOS app decrypts or fetches actual message previews directly over the E2EE session after waking.

---

## 8. Phased Delivery & Rollback

| Phase | Scope | Verification Gate | Rollback |
| --- | --- | --- | --- |
| **Phase 0** *(current)* | Canonical spec + `packages/substrate-relay` Worker/DO scaffold + native Web Crypto tests | `tsc --noEmit`, `tsx --test`, `pnpm auth:retired-provider:check`; isolated from Build 69 | Delete `packages/substrate-relay/` and this doc; zero runtime impact |
| **Phase 1** | Extract headless `substrate-daemon` (`0700 host.sock`) from Substrate Blood GUI + audited CryptoKit/libsodium helper + Mac-to-Mac E2EE chat | Offline daemon/GUI split tests + two-Mac E2EE roundtrip + epoch takeover test + `webflow` denial test | Revert desktop to standalone window-loop bundle; local archives remain unchanged |
| **Phase 2** | Native SwiftUI iOS MVP (pairing, host switcher, roster, Inbox, streaming chat, approvals) | Simulator & device E2EE integration tests against local/dev relay; Face ID & revocation checks | Revoke mobile device key via `/v1/devices/:id/revoke` |
| **Phase 3** | APNs Push Gateway + Live Activities + encrypted `lan.hint` direct upgrade + cross-device thread handoff | End-to-end push metadata audit, LAN-to-relay fallback test, handoff digest verification | Disable push publishing / LAN upgrade independently via feature flags |

### Deployment Prerequisites (Before Phase 1 Live Cutover)
1. Configure `ALLOWED_EMAILS` / `ALLOWED_SUBJECTS` (or explicit policy) via Wrangler secrets/vars for `substrate-relay` — the Worker refuses authenticated requests until configured.
2. Bind `relay.createsomething.space` custom domain in Cloudflare (`account_id = 9645bd52e640b8a4f40a3a55ff1dd75a`).
3. Confirm `https://id.createsomething.space/.well-known/jwks.json` returns HTTP 200 without redirect.
4. Keep `ALLOW_ANY_AUTHENTICATED = "false"` in production.
