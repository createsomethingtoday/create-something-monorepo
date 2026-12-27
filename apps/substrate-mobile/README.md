# Substrate Mobile & Tunnel Daemon (`apps/substrate-mobile`)

## Current scope

The iOS app starts disconnected. Sign in under Security, paste the single-use URI from the [macOS host](Sources/SubstrateTunnelDaemon/README.md), then choose the host. The host defaults to a read-only CREATE SOMETHING snapshot. With `--live-bots`, paired Operators can send text to the host’s signed Codex CLI. The live Mac host saves encrypted conversation history locally and restores it on restart. Restart the host to refresh its snapshot. Webflow is excluded. The local test dispatcher uses simulated replies and approvals. LAN switching, Live Activity delivery and background host supervision remain unverified or unwired.

Debug targets the Apple push sandbox. Release signing requires a matching distribution profile and production push configuration. Notification registration requires a connected peer and permission on the phone. No Apple private key belongs in the repository.

See [SUBSTRATE_TUNNEL_MOBILE_ARCHITECTURE.md](../../docs/guides/SUBSTRATE_TUNNEL_MOBILE_ARCHITECTURE.md) and [`packages/substrate-relay`](../../packages/substrate-relay/README.md).

## Build & Verify

```sh
# 1. Build macOS targets (zero network / external deps)
swift build --package-path apps/substrate-mobile

# 2. Run Swift unit, real Unix socket, E2EE relay, and @MainActor UI model tests
swift test --package-path apps/substrate-mobile

# 3. Compile SubstrateMobileUI against the iOS Simulator SDK
(cd apps/substrate-mobile && xcodebuild build -project SubstrateMobile.xcodeproj -scheme SubstrateMobile -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO)

# 4. Run live Swift CryptoKit <-> HostRelayDO <-> Node Web Crypto interop verification
./node_modules/.bin/tsx apps/substrate-mobile/scripts/verify-cross-language-interop.mjs
```

## Security Boundaries

- **Zero external dependencies**: Uses only Apple system frameworks (`CryptoKit`, `Security`, `SwiftUI`, `LocalAuthentication`, `ActivityKit`, `Foundation`, `Darwin`).
- **Space isolation**: `webflow` is denied remotely by default unless explicitly listed in `explicitOptInSpaces`.
- **Metadata-only push & Live Activities**: `PushNotifyPayload` and `SubstrateActivitySnapshot` carry zero prompt, title, body, or transcript content.
- **No `package.json`**: Intentionally excluded from `pnpm-workspace.yaml` (`apps/*`) so JS workspace tooling remains unaffected.
