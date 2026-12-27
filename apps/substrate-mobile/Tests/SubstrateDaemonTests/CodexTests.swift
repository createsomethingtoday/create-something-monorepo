#if os(macOS)
import Foundation
import Testing
import SubstrateTunnelKit
@testable import SubstrateTunnelDaemon

@Test func onlyCompletedTextIsAccepted() throws {
    let message = #"{"type":"item.completed","item":{"type":"agent_message","text":"hello"}}"#
    let done = #"{"type":"turn.completed"}"#
    #expect(try CodexBotExecutor.parse(Data([message, done].joined(separator: "\n").utf8)) == "hello")
    for lines in [[message], [done], [message, done, message], ["{}", message, done],
                  [message.replacingOccurrences(of: "agent_message", with: "command_execution"), done]] {
        #expect(throws: (any Error).self) { try CodexBotExecutor.parse(Data(lines.joined(separator: "\n").utf8)) }
    }
}

@Test(.enabled(if: ProcessInfo.processInfo.environment["SUBSTRATE_LIVE_ROSTER"] != nil))
func liveCodexRoundTrip() async throws {
    let directory = URL(fileURLWithPath: try #require(ProcessInfo.processInfo.environment["SUBSTRATE_LIVE_ROSTER"]))
    let library = try verifiedLibrary(directory)
    let roster = try RosterSnapshotLoader.load(rosterDir: directory)
    let bot = try #require(roster.bots.first { $0.name == "Canon" })
    let seed = HostBackendSeed(hostId: "test", hostLabel: "Test", spaces: roster.spaces,
                               bots: [bot], chats: [], transcripts: [:], inbox: [], approvals: [])
    let dispatcher = HostRpcDispatcher(seed: seed, executor: try CodexBotExecutor(library: library))
    let host = DeviceKeyPair()
    let peer = DeviceKeyPair()
    let (socket, relay) = InMemoryWebSocketPipe.makePair()
    let bridge = RelayHostBridge(connection: ScopedHostConnection(upstream: socket, liveBots: true),
                                 hostId: "test", deviceId: "host", keys: host, leaseEpoch: 1, dispatcher: dispatcher)
    let loop = Task { await bridge.runLoop() }
    let timeout = Task {
        do { try await Task.sleep(for: .seconds(110)) } catch { return }
        await bridge.close()
    }
    defer { timeout.cancel(); loop.cancel() }
    try await relay.send(text: #"{"type":"peer_joined","sessionId":"test","deviceId":"peer","x25519PublicKey":"\#(peer.x25519PublicKeyB64)","allowedSpaces":["create-something"],"capabilityTier":"operator"}"#)
    let cipher = try E2EESessionCipher.derive(localX25519PrivateKey: peer.x25519PrivateKey,
        remoteX25519PublicKeyB64: host.x25519PublicKeyB64, sessionId: "test")
    let nonce = UUID().uuidString.lowercased()
    let request = RPCRequest(id: "send", method: "chat.send", params: [
        "spaceId": .string("create-something"), "botId": .string(bot.botId),
        "text": .string("Reply with only the uppercase version of this string: " + nonce)
    ])
    let frame = try cipher.seal(request, sessionId: "test", seq: 1)
    try await relay.send(text: String(decoding: frame.encodedData(), as: UTF8.self))
    let returned = try JSONDecoder().decode(OpaqueCipherFrame.self, from: Data(try await relay.receive().utf8))
    let response = try cipher.open(RPCResponse.self, frame: returned)
    await bridge.close()
    await loop.value
    try #require(response.error == nil)
    let reply = try #require(response.result).decode(ChatTurn.self)
    #expect(reply.role == .assistant)
    #expect(reply.markdown == nonce.uppercased())
}

@Test func hostPermissionCeiling() async throws {
    let args = ["--roster-dir", "/tmp", "--host-id", "studio", "--pair-stdin"]
    #expect(try !HostRelayOptions(arguments: args).liveBots)
    #expect(try HostRelayOptions(arguments: args + ["--live-bots"]).liveBots)
    for live in [false, true] {
        let (socket, relay) = InMemoryWebSocketPipe.makePair()
        let connection = ScopedHostConnection(upstream: socket, liveBots: live)
        for tier in ["operator", "observer", "full_local_opt_in", "unknown"] {
            let peer = #"{"type":"peer_joined","allowedSpaces":["create-something","webflow"],"explicitOptInSpaces":["webflow"],"capabilityTier":"\#(tier)"}"#
            for frame in [peer, #"{"type":"auth_ok","connectedPeers":[\#(peer)]}"#] {
                try await relay.send(text: frame)
                let data = Data(try await connection.receive().utf8)
                let object = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])
                let result = (object["connectedPeers"] as? [[String: Any]])?.first ?? object
                #expect(result["capabilityTier"] as? String == (live && tier == "operator" ? "operator" : "observer"))
                #expect(result["allowedSpaces"] as? [String] == ["create-something"])
                #expect(result["explicitOptInSpaces"] as? [String] == [])
            }
        }
    }
}
#endif
