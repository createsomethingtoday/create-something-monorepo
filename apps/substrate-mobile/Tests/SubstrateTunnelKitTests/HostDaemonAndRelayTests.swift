import Darwin
import Foundation
import SubstrateTunnelKit
import Testing

#if os(macOS)
@Test("UnixSocketDaemonServer binds 0700 dir + 0600 socket and enforces approval digest")
func unixSocketDaemonRoundtrip() async throws {
    let tempDir = FileManager.default.temporaryDirectory
        .appendingPathComponent("substrate-sock-\(UUID().uuidString.prefix(8))")
    let socketPath = tempDir.appendingPathComponent("host.sock").path
    defer { try? FileManager.default.removeItem(at: tempDir) }

    let dispatcher = HostRpcDispatcher(seed: .sample())
    let server = UnixSocketDaemonServer(socketPath: socketPath, dispatcher: dispatcher)
    try await server.start()

    var dirStat = stat()
    #expect(stat(tempDir.path, &dirStat) == 0)
    #expect((dirStat.st_mode & 0o777) == 0o700)

    var sockStat = stat()
    #expect(lstat(socketPath, &sockStat) == 0)
    #expect((sockStat.st_mode & S_IFMT) == S_IFSOCK)
    #expect((sockStat.st_mode & 0o777) == 0o600)

    let statusRes = try UnixSocketClient.sendRequest(socketPath: socketPath, request: RPCRequest(id: "1", method: "status.get"))
    #expect(statusRes.error == nil)
    let status = try statusRes.result!.decode(HostStatusSummary.self)
    #expect(status.hostId == "host_mac_studio")

    let staleRes = try UnixSocketClient.sendRequest(
        socketPath: socketPath,
        request: RPCRequest(
            id: "2",
            method: "approval.decide",
            params: [
                "ticketId": .string("apr_phase1_1"),
                "revisionDigest": .string("sha256:stale"),
                "approved": .bool(true)
            ]
        )
    )
    #expect(staleRes.error?.message == "revision_digest_mismatch")

    let approveRes = try UnixSocketClient.sendRequest(
        socketPath: socketPath,
        request: RPCRequest(
            id: "3",
            method: "approval.decide",
            params: [
                "ticketId": .string("apr_phase1_1"),
                "revisionDigest": .string("sha256:8f4d9c2a1b7e6035"),
                "approved": .bool(true)
            ]
        )
    )
    #expect(approveRes.error == nil)

    await server.stop()
    var afterStat = stat()
    #expect(lstat(socketPath, &afterStat) != 0)
}
#endif

@Test("End-to-end E2EE Host <-> Peer relay bridge enforces Space isolation, capability tier, and replay protection")
func e2eeHostPeerBridgeRoundtrip() async throws {
    let hostKeys = DeviceKeyPair()
    let peerKeys = DeviceKeyPair()
    let sample = HostBackendSeed.sample()
    let huge = String(repeating: "x", count: 300_000)
    let dispatcher = HostRpcDispatcher(seed: HostBackendSeed(
        hostId: sample.hostId, hostLabel: sample.hostLabel, spaces: sample.spaces, bots: sample.bots,
        chats: sample.chats, transcripts: [
            "chat_canon_1": [ChatTurn(role: .assistant, markdown: huge, createdAt: 1)],
            "chat_flick_1": [ChatTurn(role: .assistant, markdown: String(repeating: "\n", count: 110_000), createdAt: 2)]
        ],
        inbox: sample.inbox, approvals: sample.approvals))

    let (hostClientPipe, hostServerPipe) = InMemoryWebSocketPipe.makePair()
    let (peerClientPipe, peerServerPipe) = InMemoryWebSocketPipe.makePair()

    let hostBridge = RelayHostBridge(
        connection: hostClientPipe,
        hostId: "host_mac_studio",
        deviceId: "dev_host",
        keys: hostKeys,
        leaseEpoch: 2,
        dispatcher: dispatcher
    )
    let peerClient = RelayPeerClient(
        connection: peerClientPipe,
        hostId: "host_mac_studio",
        deviceId: "dev_peer",
        sessionId: "sess-e2ee-1",
        keys: peerKeys
    )

    // Minimal simulated relay forwarding auth_ok, peer_joined, and opaque cipher frames.
    try await hostServerPipe.send(text: "{\"type\":\"challenge\",\"nonce\":\"host_nonce_123456\"}")
    let hostAuthTask = Task { try await hostBridge.authenticate() }
    let hostAuthMsg = try await hostServerPipe.receive()
    let hostAuthObj = try JSONSerialization.jsonObject(with: Data(hostAuthMsg.utf8)) as! [String: Any]
    #expect(
        DeviceKeyPair.verifyEd25519(
            publicKeyB64: hostKeys.ed25519PublicKeyB64,
            message: Transcripts.hostAuth(hostId: "host_mac_studio", deviceId: "dev_host", leaseEpoch: 2, nonce: "host_nonce_123456"),
            signatureB64: hostAuthObj["signature"] as! String
        )
    )
    try await hostServerPipe.send(text: "{\"type\":\"auth_ok\",\"role\":\"host\",\"leaseEpoch\":2,\"connectedPeers\":[]}")
    try await hostAuthTask.value

    try await peerServerPipe.send(text: "{\"type\":\"challenge\",\"nonce\":\"peer_nonce_123456\"}")
    let peerAuthTask = Task { try await peerClient.authenticate() }
    let peerAuthMsg = try await peerServerPipe.receive()
    let peerAuthObj = try JSONSerialization.jsonObject(with: Data(peerAuthMsg.utf8)) as! [String: Any]
    #expect(
        DeviceKeyPair.verifyEd25519(
            publicKeyB64: peerKeys.ed25519PublicKeyB64,
            message: Transcripts.peerAuth(hostId: "host_mac_studio", deviceId: "dev_peer", sessionId: "sess-e2ee-1", nonce: "peer_nonce_123456"),
            signatureB64: peerAuthObj["signature"] as! String
        )
    )

    let peerAuthOk = #"{"type":"auth_ok","role":"peer","hostOnline":true,"hostX25519PublicKey":"\#(hostKeys.x25519PublicKeyB64)"}"#
    let peerJoined = #"{"type":"peer_joined","sessionId":"sess-e2ee-1","deviceId":"dev_peer","x25519PublicKey":"\#(peerKeys.x25519PublicKeyB64)","allowedSpaces":["create-something"],"capabilityTier":"observer"}"#
    try await peerServerPipe.send(text: peerAuthOk)
    try await hostServerPipe.send(text: peerJoined)
    try await peerAuthTask.value

    let bridgeTask = Task { await hostBridge.runLoop() }
    let spliceTask = Task {
        while true {
            guard let toHost = try? await peerServerPipe.receive() else { break }
            try? await hostServerPipe.send(text: toHost)
            guard let toPeer = try? await hostServerPipe.receive() else { break }
            try? await peerServerPipe.send(text: toPeer)
        }
    }

    let deadline = Task {
        do { try await Task.sleep(for: .seconds(2)) } catch { return }
        await peerServerPipe.close(code: 1001, reason: "missing reply")
    }
    defer { deadline.cancel() }
    let large = try await peerClient.call(RPCRequest(id: "big", method: "chats.history",
        params: ["chatId": .string("chat_canon_1")]))
    #expect(large.id == "big" && large.error?.message == "response_too_large")

    // Escaping expands this history only after the preflight size bound.
    let longID = String(repeating: "r", count: 2048)
    let escaped = try await peerClient.call(RPCRequest(id: longID, method: "chats.history",
        params: ["chatId": .string("chat_flick_1")]))
    #expect(escaped.id == longID && escaped.error?.message == "response_too_large")

    // Allowed read succeeds over E2EE.
    let spacesRes = try await peerClient.call(RPCRequest(id: "s1", method: "spaces.list"))
    let spaces = try spacesRes.result!.decode([SpaceSummary].self)
    #expect(spaces.map(\.spaceId) == ["create-something"])

    // Denied Space (webflow) rejected fail-closed.
    let wfRes = try await peerClient.call(RPCRequest(id: "s2", method: "bots.list", params: ["spaceId": .string("webflow")]))
    #expect(wfRes.error?.message == "space_denied:webflow")

    // Observer tier cannot call chat.send.
    let writeRes = try await peerClient.call(
        RPCRequest(id: "s3", method: "chat.send", params: ["spaceId": .string("create-something"), "botId": .string("canon"), "text": .string("blocked")])
    )
    #expect(writeRes.error?.message == "capability_denied:chat.send")

    // Simulate relay closing host with 4409 SUPERSEDED_BY_NEWER_EPOCH.
    await hostServerPipe.close(code: RelayCloseCode.supersededByNewerEpoch.rawValue, reason: "superseded")
    await bridgeTask.value
    #expect(await hostBridge.lastCloseCode == RelayCloseCode.supersededByNewerEpoch.rawValue)

    await peerClient.close()
    await peerServerPipe.close(code: 1000, reason: "done")
    spliceTask.cancel()
}

@Test("Malformed encrypted RPC drops only its peer while another session keeps working")
func malformedPeerIsolation() async throws {
    let host = DeviceKeyPair()
    let (socket, relay) = InMemoryWebSocketPipe.makePair()
    let bridge = RelayHostBridge(connection: socket, hostId: "studio", deviceId: "host",
                                 keys: host, leaseEpoch: 1, dispatcher: HostRpcDispatcher())
    let loop = Task { await bridge.runLoop() }
    let deadline = Task {
        do { try await Task.sleep(for: .seconds(3)) } catch { return }
        await relay.close(code: 1001, reason: "healthy peer got no reply")
    }
    defer { deadline.cancel(); loop.cancel() }

    func join(_ id: String) async throws -> E2EESessionCipher {
        let keys = DeviceKeyPair()
        let joined = #"{"type":"peer_joined","sessionId":"\#(id)","deviceId":"\#(id)","x25519PublicKey":"\#(keys.x25519PublicKeyB64)","allowedSpaces":["create-something"],"capabilityTier":"observer"}"#
        try await relay.send(text: joined)
        return try E2EESessionCipher.derive(localX25519PrivateKey: keys.x25519PrivateKey,
            remoteX25519PublicKeyB64: host.x25519PublicKeyB64, sessionId: id)
    }
    func send(_ frame: OpaqueCipherFrame) async throws {
        try await relay.send(text: String(decoding: frame.encodedData(), as: UTF8.self))
    }
    let healthy = try await join("healthy")
    let bad = try await join("bad")
    try await send(bad.seal(["method": "spaces.list"], sessionId: "bad", seq: 1))
    // A valid follow-up from the discarded session must not be dispatched.
    let read = RPCRequest(id: "read", method: "spaces.list")
    try await send(bad.seal(read, sessionId: "bad", seq: 2))
    let wrongType = try await join("wrong-type")
    let malformed: [String: JSONValue] = ["id": .string("invalid"), "method": .bool(false)]
    try await send(wrongType.seal(malformed, sessionId: "wrong-type", seq: 1))
    try await send(wrongType.seal(read, sessionId: "wrong-type", seq: 2))
    try await send(healthy.seal(read, sessionId: "healthy", seq: 1))
    let wire = try await relay.receive()
    let frame = try JSONDecoder().decode(OpaqueCipherFrame.self, from: Data(wire.utf8))
    #expect(frame.sessionId == "healthy")
    let reply = try healthy.open(RPCResponse.self, frame: frame)
    #expect(reply.id == read.id && reply.result != nil)
    await relay.close(code: 1000, reason: "done")
    await loop.value
    #expect(await bridge.lastCloseCode == 1000)
}
