import CryptoKit
import Foundation
import Testing
import SubstrateTunnelKit

#if os(macOS)
private func hexString(_ data: Data) -> String {
    data.map { String(format: "%02x", $0) }.joined()
}

private func bloodSidecarBinary() -> URL {
    URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent() // SubstrateTunnelKitTests
        .deletingLastPathComponent() // Tests
        .deletingLastPathComponent() // apps/substrate-mobile
        .appendingPathComponent("blood-p2p/.build/substrate-blood-p2p")
}

private actor CountingDropPath: DirectResponsePath {
    private let inner: BloodP2PDirectPath
    private var shouldDropNext = false
    public private(set) var offerCount = 0

    init(_ inner: BloodP2PDirectPath) { self.inner = inner }
    func dropNext() { shouldDropNext = true }

    func offer(_ frame: Data) async -> Bool {
        offerCount += 1
        if shouldDropNext {
            shouldDropNext = false
            return true // Simulate UDP/direct drop after host thinks it sent.
        }
        return await inner.offer(frame)
    }

    func take(_ digest: String) async -> Data? { await inner.take(digest) }
    func close() async { await inner.close() }
}

@Test(
    "Two-process native Blood P2P carries E2EE Substrate RPC, recovers loss without reexecution, preserves legacy clients, denies webflow, and revokes cleanly",
    .enabled(
        if: FileManager.default.isExecutableFile(atPath: bloodSidecarBinary().path),
        "Requires built native sidecar at apps/substrate-mobile/blood-p2p/.build/substrate-blood-p2p (run blood-p2p/build.sh)"
    )
)
func bloodP2PEndToEndIntegration() async throws {
    let binary = bloodSidecarBinary()

    let hostKeys = DeviceKeyPair()
    let peerKeys = DeviceKeyPair()
    let legacyKeys = DeviceKeyPair()

    // Launch two real native Blood P2P sidecar processes with mutually pinned Ed25519 keys.
    let hostDirectRaw = try await BloodP2PDirectPath(
        executableURL: binary,
        seedHex: hexString(hostKeys.ed25519RawPrivateKeyData),
        peerKeyHex: hexString(peerKeys.ed25519PrivateKey.publicKey.rawRepresentation),
        initiator: true,
        receiveTimeoutSeconds: 0.4
    )
    let peerDirect = try await BloodP2PDirectPath(
        executableURL: binary,
        seedHex: hexString(peerKeys.ed25519RawPrivateKeyData),
        peerKeyHex: hexString(hostKeys.ed25519PrivateKey.publicKey.rawRepresentation),
        initiator: false,
        receiveTimeoutSeconds: 0.4
    )
    let hostDirect = CountingDropPath(hostDirectRaw)

    let offer = try await hostDirectRaw.createOffer()
    let answer = try await peerDirect.acceptOffer(offer)
    try await hostDirectRaw.applyAnswer(answer)
    try await hostDirectRaw.waitConnected()
    try await peerDirect.waitConnected()

    // Configure scoped workloads + artifact chunking + native mcp.read on host dispatcher.
    let scoped = try ScopedHostWorkloads(policy: ScopedHostPolicy(grants: [
        .init(
            deviceId: "peer-blood",
            spaceId: "create-something",
            clientId: "client-alpha",
            workloads: ["host.diagnostics"],
            readCapabilities: ["host.runtime"]
        )
    ]))
    let dispatcher = HostRpcDispatcher(seed: .sample())
    await dispatcher.configureScopedWorkloads(scoped)

    let (hostWS, relayHostWS) = InMemoryWebSocketPipe.makePair()
    let (peerWS, relayPeerWS) = InMemoryWebSocketPipe.makePair()
    let (legacyWS, relayLegacyWS) = InMemoryWebSocketPipe.makePair()

    let bridge = RelayHostBridge(
        connection: hostWS,
        hostId: "mac-studio",
        deviceId: "host-mac",
        keys: hostKeys,
        leaseEpoch: 1,
        dispatcher: dispatcher,
        directFactory: { device, session in
            device == "peer-blood" && session == "sess-blood" ? hostDirect : nil
        }
    )
    let client = RelayPeerClient(
        connection: peerWS,
        hostId: "mac-studio",
        deviceId: "peer-blood",
        sessionId: "sess-blood",
        keys: peerKeys,
        direct: peerDirect
    )
    let legacyClient = RelayPeerClient(
        connection: legacyWS,
        hostId: "mac-studio",
        deviceId: "peer-legacy",
        sessionId: "sess-legacy",
        keys: legacyKeys
    )

    // Authenticate both clients.
    try await relayPeerWS.send(text: #"{"type":"challenge","nonce":"nonce-blood-00001"}"#)
    try await relayPeerWS.send(text: #"{"type":"auth_ok","hostOnline":true,"hostX25519PublicKey":"\#(hostKeys.x25519PublicKeyB64)"}"#)
    try await client.authenticate()
    _ = try await relayPeerWS.receive()

    try await relayLegacyWS.send(text: #"{"type":"challenge","nonce":"nonce-legacy-0001"}"#)
    try await relayLegacyWS.send(text: #"{"type":"auth_ok","hostOnline":true,"hostX25519PublicKey":"\#(hostKeys.x25519PublicKeyB64)"}"#)
    try await legacyClient.authenticate()
    _ = try await relayLegacyWS.receive()

    try await relayHostWS.send(text: #"{"type":"peer_joined","sessionId":"sess-blood","deviceId":"peer-blood","x25519PublicKey":"\#(peerKeys.x25519PublicKeyB64)","allowedSpaces":["create-something"],"capabilityTier":"operator"}"#)
    try await relayHostWS.send(text: #"{"type":"peer_joined","sessionId":"sess-legacy","deviceId":"peer-legacy","x25519PublicKey":"\#(legacyKeys.x25519PublicKeyB64)","allowedSpaces":["create-something"],"capabilityTier":"observer"}"#)

    let runner = Task { await bridge.runLoop() }
    // Relay splice routing by sessionId.
    let splicePeer = Task {
        while let req = try? await relayPeerWS.receive() {
            try await relayHostWS.send(text: req)
        }
    }
    let spliceLegacy = Task {
        while let req = try? await relayLegacyWS.receive() {
            try await relayHostWS.send(text: req)
        }
    }
    let spliceHostOut = Task {
        while let frame = try? await relayHostWS.receive() {
            if frame.contains("\"sess-blood\"") {
                try await relayPeerWS.send(text: frame)
            } else if frame.contains("\"sess-legacy\"") {
                try await relayLegacyWS.send(text: frame)
            }
        }
    }
    defer {
        splicePeer.cancel()
        spliceLegacy.cancel()
        spliceHostOut.cancel()
    }

    // 1. Direct Blood P2P delivery of spaces.list
    let spaces = try await client.call(RPCRequest(id: "r1", method: "spaces.list"))
    #expect(spaces.id == "r1")
    #expect(try spaces.result?.decode([SpaceSummary].self).map(\.spaceId) == ["create-something"])
    #expect(await hostDirect.offerCount == 1)

    // 2. Direct Blood P2P delivery of scoped workload.run + artifact.chunk + mcp.read
    let runResp = try await client.call(RPCRequest(id: "r2", method: "workload.run", params: [
        "spaceId": .string("create-something"),
        "clientId": .string("client-alpha"),
        "workloadId": .string("host.diagnostics")
    ]))
    let artifactId = try #require(runResp.result?.objectValue?["artifactId"]?.stringValue)
    #expect(await hostDirect.offerCount == 2)

    let chunkResp = try await client.call(RPCRequest(id: "r3", method: "artifact.chunk", params: [
        "spaceId": .string("create-something"),
        "clientId": .string("client-alpha"),
        "artifactId": .string(artifactId),
        "offset": .int(0),
        "length": .int(4096)
    ]))
    #expect(chunkResp.result?.objectValue?["eof"]?.boolValue == true)
    #expect(await hostDirect.offerCount == 3)

    let mcpResp = try await client.call(RPCRequest(id: "r4", method: "mcp.read", params: [
        "spaceId": .string("create-something"),
        "clientId": .string("client-alpha"),
        "capabilityId": .string("host.runtime")
    ]))
    #expect(mcpResp.result?.objectValue?["processorCount"] != nil)
    #expect(await hostDirect.offerCount == 4)

    // 3. Space denial (webflow) and wrong client isolation never transmit over direct
    let deniedWebflow = try await client.call(RPCRequest(id: "r5", method: "bots.list", params: [
        "spaceId": .string("webflow")
    ]))
    #expect(deniedWebflow.error != nil)
    #expect(await hostDirect.offerCount == 4)

    let deniedClient = try await client.call(RPCRequest(id: "r6", method: "mcp.read", params: [
        "spaceId": .string("create-something"),
        "clientId": .string("client-beta"),
        "capabilityId": .string("host.runtime")
    ]))
    #expect(deniedClient.error != nil)
    #expect(await hostDirect.offerCount == 4)

    // 4. Legacy relay-only client continues working without direct support
    let legacySpaces = try await legacyClient.call(RPCRequest(id: "leg1", method: "spaces.list"))
    #expect(legacySpaces.id == "leg1")
    #expect(try legacySpaces.result?.decode([SpaceSummary].self).map(\.spaceId) == ["create-something"])

    // 5. Loss fallback WITHOUT re-execution: drop direct frame for workload.run, recover via p2p.recover
    await hostDirect.dropNext()
    let recoveredRun = try await client.call(RPCRequest(id: "r7", method: "workload.run", params: [
        "spaceId": .string("create-something"),
        "clientId": .string("client-alpha"),
        "workloadId": .string("host.diagnostics")
    ]))
    #expect(recoveredRun.id == "r7")
    #expect(recoveredRun.result?.objectValue?["artifactId"]?.stringValue != nil)
    #expect(await hostDirect.offerCount == 5)
    // Subsequent call stays on relay after direct fallback without re-opening direct.
    let postFallback = try await client.call(RPCRequest(id: "r8", method: "spaces.list"))
    #expect(postFallback.id == "r8")
    #expect(await hostDirect.offerCount == 5)

    // 6. Revocation tears down peer session and closes native direct path (and terminates subprocesses)
    try await relayHostWS.send(text: #"{"type":"peer_revoked","sessionId":"sess-blood"}"#)
    await relayHostWS.close(code: 4403, reason: "revoked")
    await runner.value
    await client.close()
    await legacyClient.close()
    await hostDirect.close()
    await peerDirect.close()
    // Allow brief exit reaping and verify neither native Blood sidecar process lingers.
    try await Task.sleep(for: .milliseconds(150))
    #expect(await hostDirectRaw.isSubprocessRunning == false)
    #expect(await peerDirect.isSubprocessRunning == false)
}

@Test("Stalled sidecar pipe and cancelled direct offer fail boundedly and terminate subprocess")
func stalledSidecarPipeTimeoutAndCancellation() async throws {
    let py = URL(fileURLWithPath: "/usr/bin/python3")
    let stalledScript = """
    import json, sys, time
    print(json.dumps({"event": "ready", "peerKey": "00"*32, "port": 1, "abi": 1, "scope": "loopback"}), flush=True)
    print(json.dumps({"event": "connected", "peerKey": "11"*32, "path": "direct"}), flush=True)
    time.sleep(30)
    """
    // 1. Large 49,152-byte payload (65,572+ byte JSON command) against a sidecar that never reads stdin.
    let stalled1 = try await BloodP2PDirectPath(
        executableURL: py,
        arguments: ["-u", "-c", stalledScript],
        seedHex: String(repeating: "01", count: 32),
        peerKeyHex: String(repeating: "02", count: 32),
        initiator: true,
        sendTimeoutSeconds: 0.25
    )
    try await stalled1.waitConnected(timeoutSeconds: 2)
    let bigFrame = Data(repeating: 0x41, count: 49_152)
    let start = ContinuousClock.now
    let sent = await stalled1.offer(bigFrame)
    let elapsed = ContinuousClock.now - start
    #expect(sent == false)
    #expect(elapsed < .seconds(1))
    try await Task.sleep(for: .milliseconds(150))
    #expect(await stalled1.isSubprocessRunning == false)

    // 2. Small payload accepted into kernel pipe buffer, then task cancelled before 'sent' arrives.
    let stalled2 = try await BloodP2PDirectPath(
        executableURL: py,
        arguments: ["-u", "-c", stalledScript],
        seedHex: String(repeating: "01", count: 32),
        peerKeyHex: String(repeating: "02", count: 32),
        initiator: true,
        sendTimeoutSeconds: 5.0
    )
    try await stalled2.waitConnected(timeoutSeconds: 2)
    let cancelStart = ContinuousClock.now
    let offerTask = Task { await stalled2.offer(Data("small".utf8)) }
    try await Task.sleep(for: .milliseconds(50))
    offerTask.cancel()
    let cancelledResult = await offerTask.value
    let cancelElapsed = ContinuousClock.now - cancelStart
    #expect(cancelledResult == false)
    #expect(cancelElapsed < .seconds(1))
    try await Task.sleep(for: .milliseconds(150))
    #expect(await stalled2.isSubprocessRunning == false)
}
#endif
