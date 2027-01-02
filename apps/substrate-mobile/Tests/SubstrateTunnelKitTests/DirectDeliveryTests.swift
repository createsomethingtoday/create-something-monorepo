import Foundation
import Testing
import SubstrateTunnelKit

private actor TestPath: DirectResponsePath {
    var frames: [String: Data] = [:]
    var sent = 0
    var closed = false
    let drop: Bool
    init(drop: Bool) { self.drop = drop }
    func offer(_ frame: Data) async -> Bool {
        sent += 1
        if !drop { frames[DirectDigest.of(frame)] = frame }
        return true
    }
    func take(_ digest: String) async -> Data? { frames.removeValue(forKey: digest) }
    func close() async { closed = true; frames.removeAll() }
}

@Test("Paired session authorizes direct responses and recovers loss without redelivery", arguments: [false, true])
func directDelivery(drop: Bool) async throws {
    let path = TestPath(drop: drop)
    let h = DeviceKeyPair(), p = DeviceKeyPair()
    let (host, relayH) = InMemoryWebSocketPipe.makePair()
    let (peer, relayP) = InMemoryWebSocketPipe.makePair()
    let bridge = RelayHostBridge(connection: host, hostId: "mac", deviceId: "host", keys: h,
        leaseEpoch: 1, dispatcher: HostRpcDispatcher(seed: .sample()), directFactory: { device, session in
            device == "phone" && session == "sess" ? path : nil
        })
    let client = RelayPeerClient(connection: peer, hostId: "mac", deviceId: "phone",
        sessionId: "sess", keys: p, direct: path)
    let deadline = Task {
        do { try await Task.sleep(for: .seconds(4)) } catch { return }
        await relayP.close(code: 1001, reason: "timeout")
    }
    defer { deadline.cancel() }
    try await relayP.send(text: #"{"type":"challenge","nonce":"abcdefghijklmno"}"#)
    try await relayP.send(text: #"{"type":"auth_ok","hostOnline":true,"hostX25519PublicKey":"\#(h.x25519PublicKeyB64)"}"#)
    try await client.authenticate()
    _ = try await relayP.receive()
    try await relayH.send(text: #"{"type":"peer_joined","sessionId":"sess","deviceId":"phone","x25519PublicKey":"\#(p.x25519PublicKeyB64)","allowedSpaces":["create-something"],"capabilityTier":"observer"}"#)
    let runner = Task { await bridge.runLoop() }
    let splice = Task {
        while let req = try? await relayP.receive() {
            try await relayH.send(text: req)
            try await relayP.send(text: relayH.receive())
        }
    }
    let response = try await client.call(RPCRequest(id: "list", method: "spaces.list"))
    #expect(response.id == "list")
    #expect(try response.result?.decode([SpaceSummary].self).map(\.spaceId) == ["create-something"])
    #expect(await path.sent == 1)
    let denied = try await client.call(RPCRequest(method: "bots.list", params: ["spaceId": .string("webflow")]))
    #expect(denied.error != nil)
    #expect(await path.sent == 1)
    try await relayH.send(text: #"{"type":"peer_revoked","sessionId":"sess"}"#)
    await relayH.close(code: 4403, reason: "revoked")
    await runner.value
    #expect(await path.closed)
    await client.close()
    splice.cancel()
}
