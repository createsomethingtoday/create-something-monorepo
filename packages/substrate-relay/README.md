# `@create-something/substrate-relay`

Zero-knowledge Cloudflare Workers + Durable Objects relay for **Substrate Blood** device-to-device tunnels and the native SwiftUI iOS companion app.

See [SUBSTRATE_TUNNEL_MOBILE_ARCHITECTURE.md](../../docs/guides/SUBSTRATE_TUNNEL_MOBILE_ARCHITECTURE.md) for the complete architecture, `substrate-rpc/v1` contract, cryptographic boundaries, Space isolation policy, and rollout plan.

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | None | Liveness probe and aggregate status |
| `GET` | `/.well-known/substrate-relay` | None | Machine-readable relay protocol & compatibility discovery |
| `POST` | `/v1/pairing/remote-request` | None | T3-style `--for <email>` device join request (returns 6-char code + `pollToken`) |
| `GET` | `/v1/pairing/remote-requests/:requestId?email=...` | `Bearer <pollToken>` | Poll approval status (never returns Identity credentials) |
| `GET` | `/v1/pairing/remote-requests` | Identity ES256 | List pending remote join requests for the verified owner email |
| `POST` | `/v1/pairing/remote-requests/:requestId/decide` | Identity ES256 | Approve or deny a pending remote join request |
| `POST` | `/v1/pairing/qr/start` | Identity ES256 | Register host & mint a single-use 5-minute QR pairing challenge |
| `POST` | `/v1/pairing/qr/claim` | Identity ES256 | Claim a QR pairing challenge with client public keys |
| `GET` | `/v1/devices` | Identity ES256 | List owner's registered devices and policies |
| `PATCH` | `/v1/devices/:deviceId/policy` | Identity ES256 | Update `allowedSpaces` / `capabilityTier` (`webflow` requires explicit opt-in) |
| `POST` | `/v1/devices/:deviceId/revoke` | Identity ES256 | Revoke a device and disconnect active WebSockets immediately (`4403`) |
| `GET` | `/v1/hosts/:hostId/ws?role=host\|peer` | Ed25519 challenge | Zero-knowledge WebSocket splice with monotonic `leaseEpoch` takeover |
| `POST` | `/v1/push/notify` | Host Ed25519 signature | Metadata-only push event acceptance (APNs when configured) |
| `POST`, `DELETE` | `/v1/devices/:deviceId/push-token` | Identity ES256 | Register or retire a peer notification token |

## Security Invariants

- **Zero-knowledge**: Relay only forwards opaque AEAD `cipher` frames (`<= 256 KiB`). Forbidden plaintext-like keys (`text`, `prompt`, `message`, `body`, `transcript`, `token`, `secret`) are rejected with `4400`.
- **Identity verification**: ES256 JWTs must match `IDENTITY_ISSUER`, `IDENTITY_AUDIENCE` (`substrate-blood`), `kind: "identity_access_token"`, `session_version: 2`, and `email_verified: true`. JWKS fetches use `redirect: "manual"` and fail closed on any non-200 or 3xx response.
- **Fail-closed authorization**: Authenticated routes return `403 access_policy_unconfigured` unless `ALLOWED_SUBJECTS`, `ALLOWED_EMAILS`, `ALLOWED_EMAIL_DOMAINS`, or explicit `ALLOW_ANY_AUTHENTICATED="true"` is configured.
- **Space isolation**: `webflow` is denied remotely by default unless explicitly named in `explicitOptInSpaces`.
- **No credential/transcript logging**: Only aggregate byte/frame/event counters are retained.
- **No CORS on authenticated responses**: Every response sets `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.

## Local Verification

Zero external runtime dependencies — runs directly with the monorepo's `tsc` and `tsx`:

```sh
./node_modules/.bin/tsc -p packages/substrate-relay/tsconfig.json --noEmit --typeRoots packages/identity-worker/node_modules/@types
./node_modules/.bin/tsx --test packages/substrate-relay/test/*.test.ts
pnpm auth:retired-provider:check
```

## Deployment Prerequisites

The configuration targets only `relay.createsomething.space` on the Create Something account with a single verified owner email. Verify the Identity JWKS returns HTTP 200 without redirects, review the account and allowlist, and run the dry run before promotion. Workers.dev and preview URLs are disabled.

APNs requires `APNS_TEAM_ID`, `APNS_KEY_ID` and `APNS_PRIVATE_KEY_P8` as Worker secrets. The configured topic matches the app bundle. The sandbox setting is for development devices. Switch it to production only with a matching signed distribution build. A successful metadata receipt alone does not establish Apple delivery.
