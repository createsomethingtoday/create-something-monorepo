import Foundation
@testable import SubstrateMobileUI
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

private actor OversizedHistorySession: MobileRPCSession {
    let host = HostRpcDispatcher(seed: .sample())
    func call(_ request: RPCRequest) async throws -> RPCResponse {
        if request.method == "chats.history" {
            return RPCResponse(id: request.id, error: RPCError(code: -32013, message: "response_too_large"))
        }
        let peer = PeerAccessContext(sessionId: "s", deviceId: "phone", policy: .defaultCreateSomething, capabilityTier: .observer)
        return await host.dispatch(request, context: peer)
    }
    func close() async {}
}

@Test("An oversized selected history does not suppress the live inbox on connect or refresh")
@MainActor
func inboxSurvivesHistoryError() async {
    let model = SubstrateAppModel(session: OversizedHistorySession())
    let fixture = SubstrateAppModel()
    model.hosts = fixture.hosts
    model.selectedHostId = fixture.selectedHostId
    for _ in 0..<2 {
        model.inboxEntries = []
        await model.refreshAll()
        #expect(model.errorBanner?.contains("too large") == true)
        #expect(!model.inboxEntries.isEmpty)
        #expect(model.inboxEntries.allSatisfy { $0.spaceId == "create-something" })
    }
}

@Test("Biometric lock engages on background only when enabled and persists via UserDefaults")
@MainActor
func biometricLockLifecycle() async {
    let suite = "substrate.mobile.tests.\(UUID().uuidString)"
    let defaults = UserDefaults(suiteName: suite)!
    defer { defaults.removePersistentDomain(forName: suite) }

    let model = SubstrateAppModel.live(defaults: defaults)
    #expect(!model.biometricLockEnabled)
    model.handleSceneBackground()
    #expect(!model.isLocked)

    model.biometricLockEnabled = true
    model.handleSceneBackground()
    #expect(model.isLocked)

    let reloaded = SubstrateAppModel.live(defaults: defaults)
    #expect(reloaded.biometricLockEnabled)
}

@Test("Demo preview enters with local sample data and exits cleanly back to live mode")
@MainActor
func demoPreviewRoundTrip() async {
    let model = SubstrateAppModel(dispatcher: nil)
    #expect(model.isLiveMode && !model.isDemoPreview)

    await model.enterDemoPreview()
    #expect(model.isDemoPreview && !model.isLiveMode)
    #expect(model.selectedTab == .inbox)
    #expect(!model.hosts.isEmpty && !model.inboxEntries.isEmpty)
    #expect(model.pairedDevices.allSatisfy { !$0.label.localizedCaseInsensitiveContains("micah") })
    #expect(model.spaces.allSatisfy { !$0.name.localizedCaseInsensitiveContains("webflow") })

    await model.exitDemoPreview()
    #expect(!model.isDemoPreview && model.isLiveMode)
    #expect(model.selectedTab == .security)
    #expect(model.hosts.isEmpty && model.inboxEntries.isEmpty)
}
