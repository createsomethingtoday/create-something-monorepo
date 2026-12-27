import Foundation
import SubstrateMobileUI
import SubstrateTunnelKit
import Testing

@Test("SubstrateAppModel filters webflow by default, handles approval tickets, and revokes devices")
@MainActor
func appModelCoreFlows() async {
    let model = SubstrateAppModel()
    await model.refreshAll()

    #expect(model.selectedHost?.id == "host_mac_studio")
    #expect(model.visibleSpaces.map(\.spaceId) == ["create-something"])

    // Switching to default-denied webflow must fail closed.
    await model.selectSpace("webflow")
    #expect(model.selectedSpaceId == "create-something")
    #expect(model.errorBanner?.contains("local-only") == true)

    // QR pairing URI validation.
    let goodURI = "substrate://pair/v1?pairingId=qr_1&nonce=0123456789abcdef0123&host=host_mac_studio"
    if case .success(let parsed) = model.parseAndQueueQRPairing(goodURI) {
        #expect(parsed.hostId == "host_mac_studio")
    } else {
        Issue.record("Expected valid QR URI parse")
    }

    // Remote join approval defaults to excluding webflow.
    let reqId = model.pendingRemoteRequests.first!.requestId
    model.decideRemoteRequest(id: reqId, approve: true, capabilityTier: .observer, explicitOptInWebflow: false)
    let added = model.pairedDevices.first(where: { $0.deviceId == "dev_\(reqId)" })
    #expect(added?.allowedSpaces == ["create-something"])
    #expect(added?.capabilityTier == .observer)

    // Explicit approval clears the pending ticket.
    let ticket = model.approvals.first!
    await model.decideApproval(ticket: ticket, approved: true)
    #expect(model.approvals.isEmpty)

    // Live Activity snapshot contains metadata only.
    let snapshot = model.liveActivitySnapshot
    let encoded = try! String(data: JSONEncoder().encode(snapshot), encoding: .utf8)!
    #expect(!encoded.contains("Phase 1 tunnel daemon cutover checklist"))
    #expect(encoded.contains("create-something"))

    // Revoking active host marks it offline.
    model.revokeDevice(id: "dev_host_mac_studio")
    #expect(model.selectedHost?.connectionMode == .offline)
}

@Test("Live launch starts disconnected without sample content or a registered phone")
@MainActor
func liveLaunch() async {
    let model = SubstrateAppModel.live()
    await model.refreshAll()
    #expect(model.isLiveMode && !model.isSignedIn)
    #expect(model.hosts.isEmpty && model.pairedDevices.isEmpty && model.notificationDeviceID == nil)
    #expect(model.transcript.isEmpty && model.inboxEntries.isEmpty && model.bots.isEmpty)
    #expect(model.selectedTab == .security)
}

@Test("Bot selection offers every saved chat and failed history clears previous messages")
@MainActor
func conversationSelection() async throws {
    let model = SubstrateAppModel()
    await model.refreshAll()
    let first = try #require(model.chats.first)
    let other = ChatSummary(chatId: "missing", spaceId: first.spaceId, botId: first.botId,
        title: "Second", turnCount: 1, updatedAt: 1, contextUsageRatio: 0, status: .idle)
    model.chats.append(other)
    await model.openBot(botId: first.botId)
    let bot = try #require(model.conversationBot)
    #expect(model.conversations(for: bot) == [first, other])
    await model.openChat(chatId: first.chatId)
    #expect(!model.transcript.isEmpty && model.conversationBot == nil)
    await model.openChat(chatId: other.chatId)
    #expect(model.activeChatId == other.chatId && model.transcript.isEmpty)
    #expect(model.errorBanner == "chat_not_found")
}
