import Foundation
import SubstrateTunnelKit
import Testing

private let liveOperator = PeerAccessContext(sessionId: "operator", deviceId: "phone",
    policy: SpaceRemotePolicy(allowedSpaces: ["create-something"]), capabilityTier: .operatorTier)

@Test("Sending to a bot without a chat makes the default chat discoverable")
func sentDefaultChatIsListed() async throws {
    let dispatcher = HostRpcDispatcher()
    let response = await dispatcher.dispatch(RPCRequest(id: "send", method: "chat.send", params: [
        "spaceId": .string("create-something"), "botId": .string("loupe"), "text": .string("hello")
    ]), context: liveOperator)
    #expect(response.error == nil)
    let listed = await dispatcher.dispatch(RPCRequest(id: "list", method: "chats.list"), context: liveOperator)
    let chats = try #require(listed.result).decode([ChatSummary].self)
    #expect(chats.contains { $0.chatId == "chat_loupe_1" && $0.botId == "loupe" })
}

private actor RecordingLiveExecutor: LiveBotExecutor {
    private(set) var calls: [(String, [ChatTurn])] = []
    func reply(botId: String, turns: [ChatTurn]) async throws -> String {
        calls.append((botId, turns))
        return "actual executor response"
    }
}

private actor WaitingLiveExecutor: LiveBotExecutor {
    private(set) var starts = 0
    private(set) var cancellations = 0
    func reply(botId: String, turns: [ChatTurn]) async throws -> String {
        starts += 1
        do {
            try await Task.sleep(for: .seconds(30))
            return "unexpected late reply"
        } catch {
            cancellations += 1
            throw error
        }
    }
}

private func liveSend(_ bot: String = "loupe", chat: String? = nil, id: String = "send") -> RPCRequest {
    var params: [String: JSONValue] = ["spaceId": .string("create-something"),
        "botId": .string(bot), "text": .string("live question")]
    if let chat { params["chatId"] = .string(chat) }
    return RPCRequest(id: id, method: "chat.send", params: params)
}

private func waitUntil(_ condition: @Sendable () async -> Bool) async throws {
    for _ in 0..<200 {
        if await condition() { return }
        try await Task.sleep(for: .milliseconds(5))
    }
    throw RelayTransportError.timeout
}

@Test("Live dispatch uses executor history, lists default chat, and returns a ChatTurn")
func liveExecutorReplyAndListing() async throws {
    let executor = RecordingLiveExecutor()
    let dispatcher = HostRpcDispatcher(executor: executor)
    let response = await dispatcher.dispatch(liveSend(), context: liveOperator)
    let turn = try #require(response.result).decode(ChatTurn.self)
    #expect(turn.role == .assistant && turn.markdown == "actual executor response")
    let calls = await executor.calls
    #expect(calls.count == 1 && calls.first?.0 == "loupe")
    #expect(calls.first?.1.last?.role == .user)
    let listed = await dispatcher.dispatch(RPCRequest(method: "chats.list"), context: liveOperator)
    let chats = try #require(listed.result).decode([ChatSummary].self)
    #expect(chats.contains { $0.chatId == "chat_loupe_1" && $0.turnCount == 2 && $0.status == .replied })
    let history = await dispatcher.dispatch(RPCRequest(method: "chats.history", params: [
        "chatId": .string("chat_loupe_1")]), context: liveOperator)
    #expect(try history.result?.decode([ChatTurn].self).last == turn)
}

@Test("Live host rejects unrelated writes, invalid bot/chat pairs, observers, and other Spaces")
func liveWriteBoundary() async throws {
    let executor = RecordingLiveExecutor()
    let dispatcher = HostRpcDispatcher(executor: executor)
    let observer = PeerAccessContext(sessionId: "observer", deviceId: "read-only",
        policy: liveOperator.policy, capabilityTier: .observer)
    let write = await dispatcher.dispatch(liveSend(), context: observer)
    #expect(write.error?.message == "capability_denied:chat.send")
    let stop = await dispatcher.dispatch(RPCRequest(method: "chat.stop", params: [
        "chatId": .string("chat_canon_1")]), context: observer)
    #expect(stop.error?.message == "capability_denied:chat.stop")
    for request in [liveSend("missing"), liveSend("loupe", chat: "chat_canon_1"),
                    liveSend("loupe", chat: "arbitrary"),
                    RPCRequest(method: "approval.decide"), RPCRequest(method: "handoff.transfer")] {
        #expect(await dispatcher.dispatch(request, context: liveOperator).error != nil)
    }
    let external = RPCRequest(method: "chat.send", params: ["spaceId": .string("webflow"),
        "botId": .string("wf-triage"), "text": .string("denied")])
    let optedInOperator = PeerAccessContext(sessionId: "opted-in", deviceId: "phone",
        policy: SpaceRemotePolicy(allowedSpaces: ["create-something", "webflow"], explicitOptInSpaces: ["webflow"]),
        capabilityTier: .operatorTier)
    #expect(await dispatcher.dispatch(external, context: optedInOperator).error?.message == "live_bot_denied")
    #expect(await dispatcher.dispatch(liveSend(), context: .localTrusted).error?.message == "capability_denied:chat.send")
    #expect(await executor.calls.isEmpty)
}

@Test("chat.stop cancels live execution, keeps the user turn, and never synthesizes a reply")
func liveStopCancelsExecutor() async throws {
    let executor = WaitingLiveExecutor()
    let dispatcher = HostRpcDispatcher(executor: executor)
    let send = Task { await dispatcher.dispatch(liveSend(), context: liveOperator) }
    try await waitUntil { await executor.starts == 1 }
    let busy = await dispatcher.dispatch(liveSend(), context: liveOperator)
    #expect(busy.error?.message == "chat_busy")
    let stop = await dispatcher.dispatch(RPCRequest(method: "chat.stop", params: [
        "chatId": .string("chat_loupe_1")]), context: liveOperator)
    #expect(stop.error == nil)
    #expect(await send.value.error?.message == "cancelled")
    #expect(await executor.cancellations == 1)
    let history = await dispatcher.dispatch(RPCRequest(method: "chats.history", params: [
        "chatId": .string("chat_loupe_1")]), context: liveOperator)
    #expect(try history.result?.decode([ChatTurn].self).map(\.role) == [.user])
}

private struct LiveBridgeFixture {
    let hostKeys = DeviceKeyPair()
    let relay: InMemoryWebSocketPipe
    let bridge: RelayHostBridge
    let dispatcher: HostRpcDispatcher

    init(executor: any LiveBotExecutor) {
        let (socket, relay) = InMemoryWebSocketPipe.makePair()
        self.relay = relay
        self.dispatcher = HostRpcDispatcher(executor: executor)
        self.bridge = RelayHostBridge(connection: socket, hostId: "studio", deviceId: "host",
            keys: hostKeys, leaseEpoch: 1, dispatcher: dispatcher)
    }

    func join(_ session: String, tier: String = "operator") async throws -> E2EESessionCipher {
        let keys = DeviceKeyPair()
        try await relay.send(text: #"{"type":"peer_joined","sessionId":"\#(session)","deviceId":"\#(session)","x25519PublicKey":"\#(keys.x25519PublicKeyB64)","allowedSpaces":["create-something"],"capabilityTier":"\#(tier)"}"#)
        return try E2EESessionCipher.derive(localX25519PrivateKey: keys.x25519PrivateKey,
            remoteX25519PublicKeyB64: hostKeys.x25519PublicKeyB64, sessionId: session)
    }

    func send(_ request: RPCRequest, cipher: E2EESessionCipher, session: String, seq: Int) async throws {
        let frame = try cipher.seal(request, sessionId: session, seq: seq)
        try await relay.send(text: String(decoding: frame.encodedData(), as: UTF8.self))
    }

    func receive() async throws -> OpaqueCipherFrame {
        try JSONDecoder().decode(OpaqueCipherFrame.self, from: Data(try await relay.receive().utf8))
    }
}

@Test("Pending live send does not block another peer or same-peer stop")
func liveBridgeTwoPeersAndStop() async throws {
    let executor = WaitingLiveExecutor()
    let fixture = LiveBridgeFixture(executor: executor)
    let loop = Task { await fixture.bridge.runLoop() }
    let deadline = Task {
        do { try await Task.sleep(for: .seconds(3)) } catch { return }
        await fixture.bridge.close()
    }
    defer { deadline.cancel() }
    let writer = try await fixture.join("writer")
    let reader = try await fixture.join("reader", tier: "observer")
    try await fixture.send(liveSend(), cipher: writer, session: "writer", seq: 1)
    try await waitUntil { await executor.starts == 1 }
    try await fixture.send(RPCRequest(id: "read", method: "status.get"),
                           cipher: reader, session: "reader", seq: 1)
    let readFrame = try await fixture.receive()
    #expect(readFrame.sessionId == "reader")
    let readResponse = try reader.open(RPCResponse.self, frame: readFrame)
    #expect(readResponse.id == "read" && readResponse.error == nil)
    try await fixture.send(RPCRequest(id: "stop", method: "chat.stop", params: [
        "chatId": .string("chat_loupe_1")]), cipher: writer, session: "writer", seq: 2)
    var responses: [RPCResponse] = []
    var sequences: [Int] = []
    for _ in 0..<2 {
        let frame = try await fixture.receive()
        #expect(frame.sessionId == "writer")
        sequences.append(frame.seq)
        responses.append(try writer.open(RPCResponse.self, frame: frame))
    }
    #expect(sequences == [1, 2])
    #expect(responses.contains { $0.id == "stop" && $0.error == nil })
    #expect(responses.contains { $0.id == "send" && $0.error?.message == "cancelled" })
    #expect(await executor.cancellations == 1)
    await fixture.bridge.close()
    await loop.value
}

@Test("Disconnect and revocation cancel only their peer's live work")
func liveBridgeDisconnectCancellation() async throws {
    for event in ["peer_left", "peer_revoked"] {
        let executor = WaitingLiveExecutor()
        let fixture = LiveBridgeFixture(executor: executor)
        let loop = Task { await fixture.bridge.runLoop() }
        let deadline = Task {
            do { try await Task.sleep(for: .seconds(3)) } catch { return }
            await fixture.bridge.close()
        }
        defer { deadline.cancel() }
        let writer = try await fixture.join("writer")
        let reader = try await fixture.join("reader", tier: "observer")
        try await fixture.send(liveSend(), cipher: writer, session: "writer", seq: 1)
        try await waitUntil { await executor.starts == 1 }
        try await fixture.relay.send(text: #"{"type":"\#(event)","sessionId":"writer"}"#)
        try await waitUntil { await executor.cancellations == 1 }
        try await fixture.send(RPCRequest(id: "still-readable", method: "chats.history", params: [
            "chatId": .string("chat_loupe_1")]), cipher: reader, session: "reader", seq: 1)
        let frame = try await fixture.receive()
        #expect(frame.sessionId == "reader")
        let response = try reader.open(RPCResponse.self, frame: frame)
        #expect(response.id == "still-readable")
        #expect(try response.result?.decode([ChatTurn].self).map(\.role) == [.user])
        await fixture.bridge.close()
        await loop.value
    }
}

private actor LateLiveExecutor: LiveBotExecutor {
    private var continuation: CheckedContinuation<String, Never>?
    private(set) var started = false
    func reply(botId: String, turns: [ChatTurn]) async throws -> String {
        started = true
        // Deliberately ignores cancellation to exercise the dispatcher's publication fence.
        return await withCheckedContinuation { continuation = $0 }
    }
    func finish() { continuation?.resume(returning: "late result"); continuation = nil }
}

@Test("A noncooperative executor cannot publish after stop")
func liveLateReplyIsDiscarded() async throws {
    let executor = LateLiveExecutor()
    let dispatcher = HostRpcDispatcher(executor: executor)
    let send = Task { await dispatcher.dispatch(liveSend(), context: liveOperator) }
    try await waitUntil { await executor.started }
    let stop = await dispatcher.dispatch(RPCRequest(method: "chat.stop", params: [
        "chatId": .string("chat_loupe_1")]), context: liveOperator)
    #expect(stop.error == nil)
    await executor.finish()
    #expect(await send.value.error?.message == "cancelled")
    let history = await dispatcher.dispatch(RPCRequest(method: "chats.history", params: [
        "chatId": .string("chat_loupe_1")]), context: liveOperator)
    #expect(try history.result?.decode([ChatTurn].self).map(\.role) == [.user])
}

@Test("Cancelling the bridge receive loop closes the transport and cancels live work")
func liveBridgeLoopCancellation() async throws {
    let executor = WaitingLiveExecutor()
    let fixture = LiveBridgeFixture(executor: executor)
    let loop = Task { await fixture.bridge.runLoop() }
    let writer = try await fixture.join("writer")
    try await fixture.send(liveSend(), cipher: writer, session: "writer", seq: 1)
    try await waitUntil { await executor.starts == 1 }
    loop.cancel()
    try await waitUntil { await executor.cancellations == 1 }
    await loop.value
}

@Test("Live executor receives prior transcript and never falls back when it fails")
func liveHistoryAndExecutorFailure() async throws {
    let executor = RecordingLiveExecutor()
    let dispatcher = HostRpcDispatcher(executor: executor)
    let reply = await dispatcher.dispatch(liveSend("canon"), context: liveOperator)
    #expect(reply.error == nil)
    let calls = await executor.calls
    #expect(calls.first?.1.count == 3)
    #expect(calls.first?.1.map(\.role) == [.user, .assistant, .user])

    struct FailingExecutor: LiveBotExecutor {
        func reply(botId: String, turns: [ChatTurn]) async throws -> String {
            throw RelayTransportError.hostOffline
        }
    }
    let failing = HostRpcDispatcher(executor: FailingExecutor())
    let failure = await failing.dispatch(liveSend(), context: liveOperator)
    #expect(failure.error?.message == "executor_failed" && failure.result == nil)
    let retry = await failing.dispatch(liveSend(), context: liveOperator)
    #expect(retry.error?.message == "executor_failed")
    let history = await failing.dispatch(RPCRequest(method: "chats.history", params: [
        "chatId": .string("chat_loupe_1")]), context: liveOperator)
    #expect(try history.result?.decode([ChatTurn].self).map(\.role) == [.user, .user])
}

@Test func oversizedLiveInputNeverReachesExecutor() async throws {
    let executor = RecordingLiveExecutor()
    let dispatcher = HostRpcDispatcher(executor: executor)
    let result = await dispatcher.dispatch(RPCRequest(method: "chat.send", params: [
        "spaceId": .string("create-something"), "botId": .string("loupe"),
        "text": .string(String(repeating: "a", count: 32769))
    ]), context: liveOperator)
    #expect(result.error?.message == "message_too_large")
    #expect(await executor.calls.isEmpty)
}

private final class TestHistory: LiveHistoryStore, @unchecked Sendable {
    private let lock = NSLock()
    private var records: [String: LiveConversation] = [:]
    let failAt: Int?
    init(failAt: Int? = nil) { self.failAt = failAt }
    func load() -> [LiveConversation] { lock.withLock { Array(records.values) } }
    func save(_ conversation: LiveConversation) throws {
        if conversation.turns.count == failAt { throw CocoaError(.fileWriteOutOfSpace) }
        lock.withLock { records[conversation.chat.chatId] = conversation }
    }
}

@Test("A restarted live host reopens default and archived chats and continues once")
func restartHistory() async throws {
    let store = TestHistory()
    let seed = HostBackendSeed.sample()
    let first = try HostRpcDispatcher(seed: seed, executor: RecordingLiveExecutor(), history: store)
    for bot in ["loupe", "canon"] {
        let result = await first.dispatch(liveSend(bot), context: liveOperator)
        #expect(result.error == nil)
    }
    let executor = RecordingLiveExecutor()
    let second = try HostRpcDispatcher(seed: seed, executor: executor, history: store)
    for (bot, count) in [("loupe", 2), ("canon", 4)] {
        let request = RPCRequest(method: "chats.history", params: ["chatId": .string("chat_\(bot)_1")])
        let result = await second.dispatch(request, context: liveOperator)
        let turns = try #require(result.result).decode([ChatTurn].self)
        #expect(turns.count == count)
        #expect(turns.last?.markdown == "actual executor response")
        #expect(Set(turns.map(\.id)).count == count)
    }
    #expect(await executor.calls.isEmpty)
    _ = await second.dispatch(liveSend("canon"), context: liveOperator)
    #expect(await executor.calls.first?.1.count == 5)
    #expect(store.load().first { $0.chat.botId == "canon" }?.turns.count == 4)
}

@Test("A failed write never acknowledges a lost message or replays a pending turn", arguments: [1, 2])
func failedHistoryWrite(failAt: Int) async throws {
    let store = TestHistory(failAt: failAt)
    let executor = RecordingLiveExecutor()
    let host = try HostRpcDispatcher(seed: .sample(), executor: executor, history: store)
    let send = await host.dispatch(liveSend(), context: liveOperator)
    #expect(send.error?.code == -32014)
    #expect(await executor.calls.count == failAt - 1)
    let restored = try HostRpcDispatcher(seed: .sample(), executor: executor, history: store)
    for dispatcher in [host, restored] {
        let list = await dispatcher.dispatch(RPCRequest(method: "chats.list"), context: liveOperator)
        let chat = try #require(list.result).decode([ChatSummary].self).first { $0.botId == "loupe" }
        if failAt == 1 {
            #expect(chat == nil)
        } else {
            #expect(chat?.turnCount == 1)
            #expect(chat?.status == .idle)
        }
    }
    #expect(await executor.calls.count == failAt - 1)
}

@Test("Restored turns cannot cross a changed bot mapping or bypass Space access")
func historyScope() async throws {
    let store = TestHistory()
    let seed = HostBackendSeed.sample()
    let host = try HostRpcDispatcher(seed: seed, executor: RecordingLiveExecutor(), history: store)
    _ = await host.dispatch(liveSend("canon"), context: liveOperator)
    let restored = try HostRpcDispatcher(seed: seed, executor: RecordingLiveExecutor(), history: store)
    let request = RPCRequest(method: "chats.history", params: ["chatId": .string("chat_canon_1")])
    let denied = PeerAccessContext(sessionId: "other", deviceId: "phone",
        policy: SpaceRemotePolicy(allowedSpaces: []), capabilityTier: .observer)
    #expect(await restored.dispatch(request, context: denied).error?.code == -32003)
    let changed = HostBackendSeed(hostId: seed.hostId, hostLabel: seed.hostLabel, spaces: seed.spaces,
        bots: seed.bots.filter { $0.botId != "canon" }, chats: [], transcripts: [:], inbox: [], approvals: [])
    let removed = try HostRpcDispatcher(seed: changed, executor: RecordingLiveExecutor(), history: store)
    #expect(await removed.dispatch(request, context: liveOperator).error?.code == -32004)
}

@Test("Long persisted chats expose the latest turns without truncating storage")
func longHistoryWindow() async throws {
    let store = TestHistory()
    let seed = HostBackendSeed.sample()
    let chat = try #require(seed.chats.first { $0.botId == "canon" })
    let turns = (0..<12).map { ChatTurn(role: .assistant, markdown: String(repeating: "x", count: 24000), createdAt: Int64($0)) }
    try store.save(LiveConversation(chat: chat, turns: turns))
    let restored = try HostRpcDispatcher(seed: seed, executor: RecordingLiveExecutor(), history: store)
    let request = RPCRequest(method: "chats.history", params: ["chatId": .string(chat.chatId)])
    let response = await restored.dispatch(request, context: liveOperator)
    let window = try #require(response.result).decode([ChatTurn].self)
    #expect(window.first?.role == .system)
    #expect(window.last == turns.last)
    #expect(try JSONEncoder().encode(response).count < 190 * 1024)
    #expect(store.load().first?.turns == turns)
}

@Test("An archive ID reassigned to a different bot cannot overwrite saved turns")
func reassignedArchiveFailsClosed() throws {
    let seed = HostBackendSeed.sample()
    let store = TestHistory()
    let conflicting = ChatSummary(chatId: "chat_canon_1", spaceId: "create-something", botId: "loupe",
        title: "Other bot", turnCount: 1, updatedAt: 1, contextUsageRatio: 0, status: .idle)
    let saved = LiveConversation(chat: conflicting, turns: [ChatTurn(role: .user, markdown: "private", createdAt: 1)])
    try store.save(saved)
    #expect(throws: (any Error).self) {
        try HostRpcDispatcher(seed: seed, executor: RecordingLiveExecutor(), history: store)
    }
    #expect(store.load() == [saved])
}
