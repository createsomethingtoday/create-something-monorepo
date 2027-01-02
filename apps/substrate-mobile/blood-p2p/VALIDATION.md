# Native sidecar validation

Observed UTC: 2027-01-01T23:45:54.107483+00:00

Source: Blood P2P `86eaf73502f3d351ded9b5ffea060f25c247b1b5`; Blood `0.0.28` (#43475fb3, store #b6a0044a); Apple Swift `6.4.4`; macOS arm64.

Commands: `./build.sh`, `python3 test-local.py`, `git diff --check` (release checkout). All exited 0. The build used an archived pinned source snapshot in `.build/source`.

Actual runtime receipt (two separate native endpoint processes, real loopback UDP, synthetic identities and bytes):

```json
{
  "destinationGuard": "SDP target outside configured IP refused",
  "pinning": {
    "reason": 7,
    "wrongPin": "rejected"
  },
  "policy": {
    "ambiguousIp": "rejected",
    "implicitLan": "rejected",
    "publicTarget": "rejected"
  },
  "transport": {
    "bidirectional": true,
    "frames": 6,
    "gracefulClose": true,
    "invalidBase64": "rejected",
    "largeFrameBytes": 51200,
    "oversize": "rejected"
  }
}
```

Final artifact SHA-256:

- `main.swift`: `bdc4daa1ccf6543266f634d99eb6db00b5180213aea9dd063e6ac7577e3dfe27`
- `test-local.py`: `28e771b09a86ec3862ad098a330435a7561a5d2a8ff72c3c8a63f5b2a307ff67`
- `build.sh`: `191094f1297b19eefd408998c51c2a6661cad863201aa02726560b899c4446f8`
- `.build/substrate-blood-p2p`: `b5e9b0e7a756020321e328d63d972b1e50a5ac49f559f9a063cd0499dd31339a`
- `.build/libblood_p2p.dylib`: `8452089522a78503f5cb472f445bd6760cf4f685603af42e1e333b6944f8bf26`

Quality gates:

- Functional correctness: **passed** for the bounded local acceptance criteria above. Native peer-key mismatch is rejected with reason 7. An SDP candidate rewritten to another IP is rejected before socket send. Private-LAN configuration validation passed; two-host LAN behavior remains untested.
- Perceptual/product quality: **not-applicable** to this headless transport slice. App UI, pairing UX and user acceptance were not exercised.
- Release readiness: **untested**. Built local macOS binary and adjacent native library exist; application launch integration, signing/notarization, packaging, device/LAN qualification and production destination verification remain outside this assignment. No commit or deployment was made.

Independent final re-test is pending with the parent workstream; this assignment explicitly prohibited subdelegation. This receipt is implementation evidence, not independent approval.
