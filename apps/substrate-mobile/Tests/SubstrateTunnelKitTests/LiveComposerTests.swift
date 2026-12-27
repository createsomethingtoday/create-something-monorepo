import Foundation
@testable import SubstrateMobileUI
import SubstrateTunnelKit
import Testing

private actor ComposerSession: MobileRPCSession {
    let host = HostRpcDispatcher(seed: .sample())
    enum Outcome: Sendable { case success, rejected, disconnected, suspended, invalidReply }
    let outcome: Outcome
    var sent: [RPCRequest] = []
    var closed = false
    var pending: CheckedContinuation<RPCResponse, any Error>?
    var sendWaiter: CheckedContinuation<Void, Never>?
    init(_ outcome: Outcome = .success) { self.outcome = outcome }
    func call(_ request: RPCRequest) async throws -> RPCResponse {
        sent.append(request)
        if closed { throw RelayTransportError.closed(code: 1001, reason: "offline") }
        if request.method == "chat.send" {
            sendWaiter?.resume(); sendWaiter = nil
            switch outcome {
            case .success: break
            case .rejected: return RPCResponse(id: request.id, error: RPCError(code: -32001, message: "host_busy"))
            case .disconnected: throw RelayTransportError.closed(code: 1000, reason: "offline")
            case .invalidReply: return RPCResponse(id: request.id, result: .string("invalid"))
            case .suspended:
                return try await withCheckedThrowingContinuation { pending = $0 }
            }
        }
        let peer = PeerAccessContext(sessionId: "s", deviceId: "phone", policy: .defaultCreateSomething, capabilityTier: .operatorTier)
        return await host.dispatch(request, context: peer)
    }
    func close() async {
        closed = true
        pending?.resume(throwing: RelayTransportError.closed(code: 1000, reason: "cancelled"))
        pending = nil
    }
    func waitForSend() async {
        if sent.contains(where: { $0.method == "chat.send" }) { return }
        await withCheckedContinuation { sendWaiter = $0 }
    }
    func didClose() -> Bool { closed }
    func requests() -> [RPCRequest] { sent }
    func sendCount() -> Int { sent.filter { $0.method == "chat.send" }.count }
}

@Test("Observer composer cannot submit a live mutation and retains its draft")
@MainActor
func observerComposerDenied() async {
    let session = ComposerSession()
    let model = SubstrateAppModel(session: session)
    let host = SubstrateAppModel().hosts[0]
    model.hosts = [PairedHostItem(id: host.id, label: host.label, deviceId: host.deviceId,
        leaseEpoch: host.leaseEpoch, connectionMode: .relayE2EE, policy: host.policy,
        capabilityTier: .observer, platformLabel: host.platformLabel)]
    model.selectedHostId = host.id
    model.selectedSpaceId = "create-something"
    await model.refreshAll()
    model.composerDraft = "Keep this draft"
    await model.sendMessage()
    #expect(await session.sendCount() == 0)
    #expect(model.composerDraft == "Keep this draft")
}

@MainActor
private func connectedComposer(_ session: ComposerSession) async -> SubstrateAppModel {
    let model = SubstrateAppModel(session: session)
    let fixture = SubstrateAppModel()
    model.hosts = fixture.hosts
    model.selectedHostId = fixture.selectedHostId
    model.selectedSpaceId = "create-something"
    await model.refreshAll()
    return model
}

@Test("Live operator send consumes a final reply and refreshes canonical history")
@MainActor
func operatorComposerSends() async throws {
    let session = ComposerSession()
    let model = await connectedComposer(session)
    let bot = try #require(model.bots.first)
    await model.openBot(botId: bot.botId)
    #expect(model.canCompose)
    model.composerDraft = "A live operator message"
    await model.sendMessage()
    #expect(await session.sendCount() == 1)
    #expect(model.composerDraft.isEmpty && !model.isSending)
    #expect(model.transcript.contains { $0.role == .user && $0.markdown == "A live operator message" })
    #expect(model.transcript.last?.role == .assistant)
    let requests = await session.requests()
    let sendIndex = try #require(requests.firstIndex { $0.method == "chat.send" })
    #expect(requests.dropFirst(sendIndex + 1).contains { $0.method == "chats.history" })
}

@Test("A bot with no saved chat sends to its default ID and fetches real history")
@MainActor
func newConversationID() async throws {
    let session = ComposerSession()
    let model = await connectedComposer(session)
    model.bots.append(BotSummary(spaceId: "create-something", botId: "newbot", name: "New Bot", roleTitle: "Test", modelLabel: "Test", status: .idle, unreadCount: 0))
    await model.openBot(botId: "newbot")
    #expect(model.activeChatId == "chat_newbot_1" && model.transcript.isEmpty)
    model.composerDraft = "First real message"
    await model.sendMessage()
    #expect(model.activeChatId == "chat_newbot_1")
    #expect(model.transcript.count == 2)
    #expect(model.transcript.first?.markdown == "First real message")
    #expect(model.transcript.last?.role == .assistant)
}

@Test("RPC rejection and transport loss preserve the exact draft")
@MainActor
func failedSendPreservesDraft() async {
    for outcome in [ComposerSession.Outcome.rejected, .disconnected, .invalidReply] {
        let model = await connectedComposer(ComposerSession(outcome))
        model.composerDraft = "  Preserve whitespace too  "
        await model.sendMessage()
        #expect(model.composerDraft == "  Preserve whitespace too  ")
        #expect(model.errorBanner != nil && !model.isSending)
    }
}

@Test("Stop closes an in-flight peer exchange, keeps the draft, and ignores its late failure")
@MainActor
func stopDisconnectsComposer() async {
    let session = ComposerSession(.suspended)
    let model = await connectedComposer(session)
    model.composerDraft = "Keep after stop"
    let sending = Task { await model.sendMessage() }
    await session.waitForSend()
    #expect(model.isSending)
    await model.sendMessage()
    #expect(await session.sendCount() == 1)
    await model.stopActiveTurn()
    await sending.value
    #expect(await session.didClose())
    #expect(!model.isSending && !model.canCompose)
    #expect(model.composerDraft == "Keep after stop")
    #expect(model.selectedHost?.connectionMode == .offline)
    #expect(model.statusBanner?.contains("Reconnect") == true)
    #expect(model.errorBanner == nil)
    #expect(await session.requests().allSatisfy { $0.method != "chat.stop" })
}

@Test("Disconnected operators and spaces outside CREATE SOMETHING cannot submit")
@MainActor
func composerAccessBoundaries() async {
    let session = ComposerSession()
    let model = await connectedComposer(session)
    model.selectedSpaceId = "webflow"
    model.composerDraft = "Keep"
    await model.sendMessage()
    #expect(!model.canCompose && model.composerDraft == "Keep")
    model.selectedHostId = "missing"
    await model.sendMessage()
    #expect(await session.sendCount() == 0)
}

@Test("Drafts remain scoped to the selected conversation")
@MainActor
func conversationDrafts() async throws {
    let model = await connectedComposer(ComposerSession())
    let first = try #require(model.chats.first)
    await model.openChat(chatId: first.chatId)
    model.composerDraft = "First chat draft"
    await model.openChat(chatId: "other")
    #expect(model.composerDraft.isEmpty)
    model.composerDraft = "Other chat draft"
    await model.openChat(chatId: first.chatId)
    #expect(model.composerDraft == "First chat draft")
}

@Test("Final chat replies have a 150 second deadline while control calls remain bounded")
func composerDeadline() {
    #expect(MobileRelayRPC.deadlineSeconds(for: "chat.send") == 150)
    #expect(MobileRelayRPC.deadlineSeconds(for: "chats.history") == 20)
}

@Test("A lost history request clears the connected banner and keeps the selected chat")
@MainActor
func lostHistoryClearsConnectedStatus() async throws {
    let session = ComposerSession()
    let model = await connectedComposer(session)
    let chat = try #require(model.chats.first)
    model.statusBanner = "Connected"
    await session.close()
    await model.openChat(chatId: chat.chatId)
    #expect(model.statusBanner == nil)
    #expect(model.selectedHost?.connectionMode == .offline)
    #expect(model.activeChatId == chat.chatId)
    #expect(model.errorBanner?.contains("Reconnect") == true)
    #expect(await session.sendCount() == 0)
}

@Test("Foreground checks are read-only and never repeat a disconnected send")
@MainActor
func foregroundProbesOnce() async {
    let session = ComposerSession(.disconnected)
    let model = await connectedComposer(session)
    await model.verifyForegroundConnection()
    #expect(await session.requests().last?.method == "status.get")
    model.composerDraft = "unconfirmed"
    await model.sendMessage()
    await model.verifyForegroundConnection()
    #expect(await session.sendCount() == 1)
    #expect(await session.requests().last?.method == "chat.send")
    #expect(model.composerDraft == "unconfirmed")
    #expect(model.errorBanner?.contains("before sending again") == true)
}

@Test("A foreground check waits for an in-flight operation to finish")
@MainActor
func foregroundWhileBusy() async throws {
    let session = ComposerSession()
    let model = await connectedComposer(session)
    model.isSending = true
    let checking = Task { await model.verifyForegroundConnection() }
    try await Task.sleep(for: .milliseconds(50))
    #expect(await session.requests().last?.method != "status.get")
    model.isSending = false
    await checking.value
    #expect(await session.requests().last?.method == "status.get")
}
