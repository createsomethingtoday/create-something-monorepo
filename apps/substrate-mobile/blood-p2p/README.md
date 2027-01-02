# Substrate native Blood P2P sidecar

A native macOS executable, `substrate-blood-p2p`, links the pinned Blood P2P C ABI library. Blood implements ICE, DTLS/SCTP, authenticated carrier framing and peer identity pinning. Swift handles newline JSON and UDP. It does not inspect application payloads. This is a direct IPv4 adapter; it has no relay, STUN service, DNS lookup or public-network mode.

## Build and local test

Requires macOS, Xcode command line tools (Swift with CryptoKit), installed Blood **0.0.28**, and a local checkout of `anomalyco/blood-p2p` at **86eaf73502f3d351ded9b5ffea060f25c247b1b5**. The source's `package.lock` pins Blood dependencies. Build dependency resolution may fetch those pinned packages; endpoint runtime has no dependency downloads.

```sh
BLOOD_P2P_SOURCE=/path/to/blood-p2p ./build.sh
python3 test-local.py
```

In the assigned workspace, `./build.sh` finds the sibling `upstream` checkout automatically. `BLOOD` can select the installed 0.0.28 compiler. The script rejects another source revision or compiler version, archives committed source into its own ignored `.build/source`, generates the C header and dylib, and builds `.build/substrate-blood-p2p`. The executable and `libblood_p2p.dylib` must remain adjacent. `.build/build-receipt.txt` records versions and artifact hashes. This is a reproducible source/build procedure, not a claim of bit-identical output across Swift/Xcode versions. No downloaded prebuilt P2P library is used.

`test-local.py` launches separate native processes, exchanges SDP locally over pipes, and exercises real loopback UDP. All identities and payloads are synthetic. It validates both peer pins, binary/empty/large frames in both directions, invalid input, policy rejection and closure. It needs Python only as the test driver; the sidecar does not.

## NDJSON protocol

Launch `.build/substrate-blood-p2p`. Each stdin command and stdout event is one JSON object followed by newline. Stdout contains protocol events only. Keep the pipe open for the lifetime of the endpoint. EOF frees Blood state and closes the socket. One process owns one connection. Input is bounded to 256 KiB; a carrier frame is at most 65,497 decoded bytes. `sent` means Blood accepted a frame, not remote application acknowledgement. Applications must retry negative send/backpressure errors according to their own bounded policy. Consumers must continually drain stdout; a blocked pipe pauses transport progress.

Keys use **64 hexadecimal characters**: `seedHex` is a raw 32-byte Ed25519 identity seed, `peerKey` is the exact expected 32-byte Ed25519 public key. The adapter passes Blood the 64-byte `ed25519_seed || fresh_OS_random` ABI form, preserving that identity and generating fresh session randomness. Do not use the deterministic fixture seeds outside tests. Identity enrollment, storage, rotation and authorization belong to the caller. No seed is echoed, put in arguments, logged or written to disk by the sidecar. Swift JSON/string copies mean this adapter does not promise comprehensive memory zeroization.

Before init, `{"op":"identity","seedHex":"<64 hex>"}` emits `{"event":"identity","peerKey":"<64 hex>"}`. This derives a public identity without opening a socket.

Initialize each endpoint with its own seed and the other's verified public key:

```json
{"op":"init","seedHex":"<64 hex>","peerKey":"<64 hex>","initiator":true}
```

The other endpoint sets `initiator:false`. Default bind and allowed remote IP are both `127.0.0.1`, with an ephemeral port. `ready` reports local `peerKey`, port, ABI version, and scope.

1. Initiator sends `{"op":"offer"}` and receives `{"event":"offer","sdp":"..."}`.
2. Deliver that SDP via the caller's authorized signaling channel to responder as `{"op":"accept","sdp":"..."}`.
3. Deliver responder's `{"event":"answer","sdp":"..."}` to initiator as `{"op":"answer","sdp":"..."}`.
4. Both emit `{"event":"connected","peerKey":"<verified pin>","path":"direct"}` after native authentication.
5. Send `{"op":"send","data":"<standard base64>","id":"optional caller correlation"}`. Sender emits `sent` with byte count and optional id; receiver emits `{"event":"receive","data":"<standard base64>"}`. Empty frames are valid. Stream 0 preserves message boundaries.
6. `{"op":"close"}` begins graceful close. Close both endpoints to complete bilateral draining. `halfClosed` and `closed` events reflect native lifecycle. EOF also releases resources.

`tick` is optional: UDP and Blood timers run autonomously with a 10 ms polling interval. `signal` events expose native signaling actions (`kind`, `value`); the initial offer/answer signal duplicates the explicit offer/answer response and must not be applied twice. A native candidate signal may be delivered as `{"op":"candidate","candidate":"..."}`. ICE restart and reconnection are not implemented; start a new process/session after network changes or closure. Protocol errors emit `{"event":"error","message":"..."}`; transport/policy errors stop the reactor. Native close reasons use upstream numeric codes (7 = IdentityMismatch).

## Explicit private LAN opt-in

For a directly reachable private IPv4 peer, init may additionally contain:

```json
{"allowPrivateLan":true,"bindIp":"192.168.1.10","allowRemoteIp":"192.168.1.11"}
```

Provide these fields on both endpoints with addresses reversed, alongside the required identity fields. Both addresses must be canonical RFC1918 IPv4 (`10/8`, `172.16/12`, `192.168/16`). The bind IP must exist on the host or OS bind fails. No wildcard bind, hostname, public address or general arbitrary destination is accepted. Every outgoing Blood UDP action is checked against the exact configured remote IP before sending, and other source IPs are ignored. Ports are negotiated via SDP; the IP restriction does not authenticate a peer, so the mandatory cryptographic identity pin remains in force. The caller must deliver SDP and verified peer identities over its authorized channel. Firewalls must allow the selected UDP ports. No NAT traversal service is contacted.

## Validation and release limits

Local acceptance: native build, real two-process loopback exchange, mutual key pinning, six bidirectional frames including 51,200-byte frames, invalid base64/oversize rejection, explicit network policy checks and graceful closure. See `VALIDATION.md` for the observed receipt.

Private LAN across two physical hosts, iOS embedding, app integration, packaging/signing/notarization, launch supervision, performance and production service behavior have **not** been validated here. The library is native Blood; the sidecar is Swift, not a pure-Blood executable. Blood P2P is pre-1.0 custom cryptographic software and upstream states it has not received an external independent audit. This change does not establish production security or release readiness. No deployment or real data/credential use is part of this work.
