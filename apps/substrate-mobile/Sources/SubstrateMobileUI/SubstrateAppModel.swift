import Foundation
import Observation
import SubstrateTunnelKit

#if canImport(LocalAuthentication)
import LocalAuthentication
#endif

public enum HostConnectionMode: String, Sendable, Equatable {
    case offline = "Offline"
    case connecting = "Connecting"
    case relayE2EE = "E2EE Relay"
    case lanDirect = "LAN Direct"
}

public struct PairedHostItem: Identifiable, Sendable, Equatable {
    public let id: String
    public let label: String
    public let deviceId: String
    public let leaseEpoch: Int
    public let connectionMode: HostConnectionMode
    public let policy: SpaceRemotePolicy
    public let capabilityTier: CapabilityTier
    public let platformLabel: String

    public init(
        id: String,
        label: String,
        deviceId: String,
        leaseEpoch: Int,
        connectionMode: HostConnectionMode,
        policy: SpaceRemotePolicy,
        capabilityTier: CapabilityTier,
        platformLabel: String
    ) {
        self.id = id
        self.label = label
        self.deviceId = deviceId
        self.leaseEpoch = leaseEpoch
        self.connectionMode = connectionMode
        self.policy = policy
        self.capabilityTier = capabilityTier
        self.platformLabel = platformLabel
    }
}

@MainActor
@Observable
public final class SubstrateAppModel {
    public var hosts: [PairedHostItem] = []
    public var selectedHostId: String = ""
    public var selectedSpaceId: String = "create-something"
    public var spaces: [SpaceSummary] = []
    public var bots: [BotSummary] = []
    public var chats: [ChatSummary] = []
    public var conversationBot: BotSummary?
    public func conversations(for bot: BotSummary) -> [ChatSummary] {
        chats.filter { $0.botId == bot.botId && $0.spaceId == bot.spaceId }
    }

    public var activeChatId: String = "chat_canon_1"
    public var transcript: [ChatTurn] = []
    public var inboxEntries: [InboxEntry] = []
    public var approvals: [ApprovalTicket] = []
    public var pendingRemoteRequests: [PendingRemoteRequestSummary] = []
    public var pairedDevices: [RegisteredDeviceInfo] = []
    public var composerDraft: String = ""
    public var isSending: Bool = false
    public private(set) var isLoadingHistory = false
    public private(set) var modelsCatalog: HostModelsCatalog?
    private var modelsCatalogUnsupported = false
    public private(set) var chatModelOverrides: [String: ModelPreference] = [:]
    private var sendRevision = UUID()
    private var savedDrafts: [String: String] = [:]
    public var statusBanner: String?
    public var errorBanner: String?
    public var isLocked: Bool = false
    public var biometricLockEnabled: Bool = false {
        didSet {
            biometricDefaults?.set(biometricLockEnabled, forKey: Self.biometricLockDefaultsKey)
        }
    }
    public var selectedTab: AppTab = .inbox
    public var searchQuery: String = ""

    private static let biometricLockDefaultsKey = "substrate.biometricLockEnabled"
    @ObservationIgnored private let biometricDefaults: UserDefaults?
    private var dispatcher: HostRpcDispatcher?
    public private(set) var isDemoPreview = false
    private let identity = IdentityAuthClient()
    private let controlPlane = RelayControlPlaneClient()
    private let keyStore = AppleKeychainKeyStore()
    private var identitySession: IdentityLoginResponse?
    private var peerDevice: RegisteredDeviceInfo?
    private var registeredPeers: [RegisteredDeviceInfo] = []
    private var composerBotId: String?
    private var liveRPC: (any MobileRPCSession)?

    convenience init(session: any MobileRPCSession) {
        self.init(dispatcher: nil)
        liveRPC = session
    }
    private var connectionRevision = UUID()
    public private(set) var isRefreshing = false
    public private(set) var isConnecting = false
    public private(set) var signedInEmail: String?
    public var isLiveMode: Bool { dispatcher == nil }
    public var isSignedIn: Bool { identitySession != nil }

    /// The shipping app explicitly opts into live mode; the default initializer
    /// remains the fixture used by previews and existing offline tests.
    public static func live(defaults: UserDefaults = .standard) -> SubstrateAppModel {
        SubstrateAppModel(dispatcher: nil, biometricDefaults: defaults)
    }

    public enum AppTab: Hashable, Sendable {
        case hosts
        case bots
        case inbox
        case chat
        case security
    }

    public var selectedHost: PairedHostItem? {
        hosts.first(where: { $0.id == selectedHostId })
    }

    public var unreadBadgeCount: Int {
        inboxEntries.filter(\.unread).count + approvals.count
    }

    public var visibleSpaces: [SpaceSummary] {
        guard let policy = selectedHost?.policy else { return [] }
        return spaces.filter { policy.allows(spaceId: $0.spaceId) }
    }

    public var filteredBots: [BotSummary] {
        let base = bots.filter { $0.spaceId == selectedSpaceId && (selectedHost?.policy.allows(spaceId: $0.spaceId) ?? false) }
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return base }
        return base.filter {
            $0.name.lowercased().contains(q) || $0.roleTitle.lowercased().contains(q)
        }
    }

    public var canCompose: Bool {
        guard let host = selectedHost,
              host.connectionMode == .relayE2EE || host.connectionMode == .lanDirect,
              host.capabilityTier == .operatorTier,
              host.policy.allows(spaceId: selectedSpaceId),
              !isConnecting, !isLoadingHistory else { return false }
        if isLiveMode {
            return liveRPC != nil &&
                !selectedSpaceId.isEmpty &&
                !RelayConstants.defaultDeniedSpaces.contains(selectedSpaceId) &&
                (activeChatSummary?.botId ?? composerBotId) != nil
        }
        return true
    }

    public var composerUnavailableReason: String {
        if selectedHost?.capabilityTier == .observer { return "Observer access · read-only" }
        if selectedHost?.connectionMode == .offline || selectedHost == nil { return "Connect to a host to send messages." }
        if isLoadingHistory { return "Loading conversation…" }
        if isLiveMode && (selectedSpaceId.isEmpty || RelayConstants.defaultDeniedSpaces.contains(selectedSpaceId)) {
            return "Remote chat is not enabled for this Space."
        }
        return "Choose a bot to start a conversation."
    }

    private var draftKey: String { "\(selectedHostId)|\(selectedSpaceId)|\(activeChatId)" }

    private func saveDraft() { savedDrafts[draftKey] = composerDraft }

    public var activeChatSummary: ChatSummary? {
        chats.first(where: { $0.chatId == activeChatId })
    }

    public var activeBot: BotSummary? {
        let targetId = activeChatSummary?.botId ?? composerBotId
        guard let targetId else { return nil }
        return bots.first(where: { $0.botId == targetId && $0.spaceId == selectedSpaceId })
            ?? bots.first(where: { $0.botId == targetId })
    }

    public func defaultModel(forSpaceId spaceId: String? = nil, botId: String? = nil) -> ModelPreference? {
        guard let catalog = modelsCatalog else { return nil }
        let sId = spaceId ?? selectedSpaceId
        let bId = botId ?? activeBot?.botId ?? ""
        return catalog.preference(spaceId: sId, botId: bId)
    }

    public func effectiveModel(forChatId chatId: String? = nil, botId: String? = nil) -> ModelPreference? {
        let cId = chatId ?? activeChatId
        if !cId.isEmpty, let override = chatModelOverrides[cId] {
            return override
        }
        return defaultModel(botId: botId)
    }

    public func isChatModelOverridden(_ chatId: String? = nil) -> Bool {
        let cId = chatId ?? activeChatId
        guard !cId.isEmpty, let override = chatModelOverrides[cId] else { return false }
        if let base = defaultModel() {
            return override != base
        }
        return true
    }

    public func setChatModelOverride(_ preference: ModelPreference?, forChatId chatId: String? = nil) {
        let cId = chatId ?? activeChatId
        guard !cId.isEmpty else { return }
        guard let preference else {
            chatModelOverrides.removeValue(forKey: cId)
            return
        }
        guard preference.isValid() else { return }
        if let base = defaultModel(), preference == base {
            chatModelOverrides.removeValue(forKey: cId)
        } else {
            chatModelOverrides[cId] = preference
        }
    }

    public var activeApprovalsForChat: [ApprovalTicket] {
        approvals.filter { $0.chatId == activeChatId }
    }

    public var liveActivitySnapshot: SubstrateActivitySnapshot {
        let activeCount = inboxEntries.filter { $0.state == .working }.count
        let approvalCount = approvals.count
        let connected = selectedHost?.connectionMode == .relayE2EE || selectedHost?.connectionMode == .lanDirect
        let status: String = isLiveMode && !connected ? "offline" : (approvalCount > 0 ? "needs_approval" : (activeCount > 0 ? "working" : "idle"))
        return SubstrateActivitySnapshot(
            status: status,
            hostLabel: selectedHost?.label ?? "No Host",
            spaceId: selectedSpaceId,
            botName: activeChatSummary.flatMap { c in bots.first(where: { $0.botId == c.botId })?.name } ?? (isLiveMode ? "No bot selected" : "Canon"),
            activeTurnCount: activeCount,
            needsApprovalCount: approvalCount
        )
    }

    public init(dispatcher: HostRpcDispatcher? = HostRpcDispatcher(seed: .sample()), biometricDefaults: UserDefaults? = nil) {
        self.biometricDefaults = biometricDefaults
        self.dispatcher = dispatcher
        if let biometricDefaults {
            let enabled = biometricDefaults.bool(forKey: Self.biometricLockDefaultsKey)
            self.biometricLockEnabled = enabled
            self.isLocked = enabled
        }
        if dispatcher == nil {
            selectedSpaceId = ""
            activeChatId = ""
            selectedTab = .security
            return
        }
        loadSampleFixture()
    }

    private func loadSampleFixture() {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        self.hosts = [
            PairedHostItem(
                id: "host_mac_studio",
                label: "Mac Studio",
                deviceId: "dev_host_mac_studio",
                leaseEpoch: 14,
                connectionMode: .relayE2EE,
                policy: .defaultCreateSomething,
                capabilityTier: .operatorTier,
                platformLabel: "macOS · Build 69"
            ),
            PairedHostItem(
                id: "host_macbook_pro",
                label: "MacBook Pro",
                deviceId: "dev_host_mbp",
                leaseEpoch: 4,
                connectionMode: .lanDirect,
                policy: .defaultCreateSomething,
                capabilityTier: .operatorTier,
                platformLabel: "macOS · Peer"
            )
        ]
        self.selectedHostId = "host_mac_studio"
        self.selectedSpaceId = "create-something"
        self.activeChatId = "chat_canon_1"
        self.pendingRemoteRequests = [
            PendingRemoteRequestSummary(
                requestId: "req_demo_linux",
                verificationCode: "K7M4P9",
                role: .host,
                hostId: "host_linux_vps",
                label: "Austin Dev Server",
                ed25519PublicKey: "demo-ed25519-pub",
                x25519PublicKey: "demo-x25519-pub",
                createdAt: now - 45_000,
                expiresAt: now + 555_000
            )
        ]
        self.pairedDevices = [
            RegisteredDeviceInfo(
                deviceId: "dev_host_mac_studio",
                ownerSub: "usr_owner",
                role: .host,
                hostId: "host_mac_studio",
                label: "Mac Studio",
                ed25519PublicKey: "pub_studio",
                x25519PublicKey: "x_studio",
                allowedSpaces: ["create-something"],
                capabilityTier: .operatorTier,
                createdAt: now - 86_400_000
            ),
            RegisteredDeviceInfo(
                deviceId: "dev_iphone_primary",
                ownerSub: "usr_owner",
                role: .peer,
                label: "Operator iPhone",
                ed25519PublicKey: "pub_ios",
                x25519PublicKey: "x_ios",
                allowedSpaces: ["create-something"],
                capabilityTier: .operatorTier,
                createdAt: now - 43_200_000
            )
        ]
        self.spaces = [
            SpaceSummary(spaceId: "create-something", name: "CREATE SOMETHING", isRemoteAllowed: true, defaultDenied: false, botCount: 3),
            SpaceSummary(spaceId: "webflow", name: "Restricted Workspace", isRemoteAllowed: false, defaultDenied: true, botCount: 2)
        ]
    }

    public func enterDemoPreview() async {
        guard !isConnecting else { return }
        let oldRPC = liveRPC
        liveRPC = nil
        await oldRPC?.close()
        dispatcher = HostRpcDispatcher(seed: .sample())
        isDemoPreview = true
        errorBanner = nil
        loadSampleFixture()
        await refreshAll()
        statusBanner = nil
        selectedTab = .inbox
    }

    public func exitDemoPreview() async {
        guard isDemoPreview, !isConnecting else { return }
        dispatcher = nil
        isDemoPreview = false
        hosts = []
        pairedDevices = []
        pendingRemoteRequests = []
        selectedHostId = ""
        selectedSpaceId = ""
        activeChatId = ""
        clearRemoteContent()
        statusBanner = nil
        errorBanner = nil
        if isSignedIn {
            try? await refreshRegistration()
        }
        selectedTab = .security
    }

    public func signIn(email: String, password: String) async {
        guard isLiveMode, !isSignedIn, !isConnecting else { return }
        isConnecting = true
        errorBanner = nil
        defer { isConnecting = false }
        do {
            let session = try await identity.login(email: email, password: password)
            identitySession = session
            signedInEmail = session.userEmail
            try await refreshRegistration()
            statusBanner = registeredPeers.isEmpty ? "Signed in. Claim a host pairing URI to register this phone." : "Signed in. Choose a host to connect."
        } catch {
            identitySession = nil
            signedInEmail = nil
            errorBanner = "Sign-in or device lookup failed. Please retry."
        }
    }

    public var notificationDeviceID: String? { peerDevice?.deviceId }

    public func updatePushToken(_ token: Data?, deviceID: String) async {
        guard let session = identitySession, notificationDeviceID == deviceID else { return }
        do {
            try await controlPlane.setPushToken(identityJWT: session.accessToken, deviceId: deviceID, token: token)
            guard notificationDeviceID == deviceID else { return }
            statusBanner = token == nil ? "Notifications removed." : "Phone registered for notifications."
        } catch {
            errorBanner = "Could not update notifications. Sign in again and retry."
        }
    }

    public func signOut() async {
        guard !isConnecting else { return }
        connectionRevision = UUID()
        let oldRPC = liveRPC
        liveRPC = nil
        await oldRPC?.close()
        if isDemoPreview {
            dispatcher = nil
            isDemoPreview = false
        }
        identitySession = nil
        signedInEmail = nil
        peerDevice = nil
        registeredPeers = []
        hosts = []
        pairedDevices = []
        pendingRemoteRequests = []
        selectedHostId = ""
        clearRemoteContent()
        savedDrafts.removeAll()
        statusBanner = nil
        errorBanner = nil
        selectedTab = .security
    }

    public func claimPairing(_ rawURI: String) async {
        guard isLiveMode, let session = identitySession, !isConnecting else { return }
        isConnecting = true
        errorBanner = nil
        defer { isConnecting = false }
        do {
            let qr = try PairingQRURI.parse(rawURI)
            guard qr.relayURL.host == RelayConstants.defaultRelayURL.host,
                  qr.relayURL.port == nil, qr.relayURL.user == nil, qr.relayURL.password == nil,
                  qr.relayURL.path.isEmpty || qr.relayURL.path == "/" else {
                throw ProtocolValidationError.invalidPairingURI("unsupported_relay")
            }
            let keys = try await keyStore.loadOrCreate(account: "peer:\(session.userSub)")
            let claim = try await controlPlane.claimQRPairing(identityJWT: session.accessToken, qr: qr, label: "Substrate iPhone", keys: keys)
            guard claim.hostId == qr.hostId, claim.device.ownerSub == session.userSub,
                  claim.device.role == .peer, claim.device.revokedAt == nil,
                  claim.device.ed25519PublicKey == keys.ed25519PublicKeyB64,
                  claim.device.x25519PublicKey == keys.x25519PublicKeyB64 else {
                throw RelayTransportError.authRejected("pairing_device_mismatch")
            }
            try await refreshRegistration()
            statusBanner = "Phone registered. Choose a host to connect."
            selectedTab = .hosts
        } catch {
            errorBanner = "Pairing failed. Refresh devices before retrying; the URI may have been consumed."
        }
    }

    public func refreshDevices() async {
        guard isLiveMode, isSignedIn, !isConnecting else { return }
        isConnecting = true
        errorBanner = nil
        defer { isConnecting = false }
        do { try await refreshRegistration() }
        catch { errorBanner = "Could not refresh registered devices. Sign in again if your session expired." }
    }

    private func refreshRegistration() async throws {
        guard let session = identitySession else { throw RelayTransportError.authRejected("sign_in_required") }
        // Registry refresh invalidates any prior authorization and cached host data.
        connectionRevision = UUID()
        let oldRPC = liveRPC
        liveRPC = nil
        await oldRPC?.close()
        clearRemoteContent()
        updateConnectionMode(.offline)
        let keys = try await keyStore.loadOrCreate(account: "peer:\(session.userSub)")
        let devices = try await controlPlane.listDevices(identityJWT: session.accessToken)
        let pending = try await controlPlane.listPendingRemoteRequests(identityJWT: session.accessToken)
        let peers = devices.filter {
            $0.ownerSub == session.userSub && $0.role == .peer && $0.revokedAt == nil &&
            $0.ed25519PublicKey == keys.ed25519PublicKeyB64 && $0.x25519PublicKey == keys.x25519PublicKeyB64
        }
        peerDevice = nil
        registeredPeers = peers
        pairedDevices = devices
        pendingRemoteRequests = pending
        hosts = devices.compactMap { device in
            guard device.ownerSub == session.userSub, device.role == .host,
                  device.revokedAt == nil, let hostId = device.hostId else { return nil }
            let peer = peers.first { $0.hostId == hostId } ?? peers.first { $0.hostId == nil }
            let allowed = device.allowedSpaces.filter { peer?.allowedSpaces.contains($0) == true }
            let optIn = device.explicitOptInSpaces.filter { peer?.explicitOptInSpaces.contains($0) == true }
            return PairedHostItem(id: hostId, label: device.label, deviceId: device.deviceId, leaseEpoch: 0,
                                  connectionMode: .offline,
                                  policy: SpaceRemotePolicy(allowedSpaces: allowed, explicitOptInSpaces: optIn),
                                  capabilityTier: peer?.capabilityTier ?? .observer, platformLabel: "Registered host")
        }
        selectedHostId = ""
    }

    // Only unexpected transport failures are eligible for automatic reconnect.
    private var disconnectedRevision: UUID?
    private var checkingForeground = false

    public func verifyForegroundConnection() async {
        guard isLiveMode, !checkingForeground, !isLocked, selectedHost != nil else { return }
        checkingForeground = true
        defer { checkingForeground = false }
        let revision = connectionRevision
        // A suspended RPC may only report its lost socket after iOS resumes.
        // Wait for that operation's own deadline. Never repeat the operation.
        let deadline = ContinuousClock.now + .seconds(155)
        while isRefreshing || isSending || isConnecting || isLoadingHistory {
            guard revision == connectionRevision, ContinuousClock.now < deadline else { return }
            do { try await Task.sleep(for: .milliseconds(150)) } catch { return }
        }
        guard revision == connectionRevision, !isLocked, !Task.isCancelled else { return }
        if liveRPC != nil && selectedHost?.connectionMode == .relayE2EE {
            isRefreshing = true
            _ = await dispatch(RPCRequest(method: "status.get"), context: currentPeerContext())
            isRefreshing = false
        }
        guard revision == connectionRevision, disconnectedRevision == revision,
              !isLocked, !Task.isCancelled, isSignedIn else { return }
        await connectHost(selectedHostId)
    }

    private func connectHost(_ hostId: String) async {
        guard !isConnecting, !isRefreshing, let session = identitySession,
              let peer = registeredPeers.first(where: { $0.hostId == hostId }) ?? registeredPeers.first(where: { $0.hostId == nil }),
              let host = hosts.first(where: { $0.id == hostId }) else {
            errorBanner = "Sign in and register this phone before connecting."
            return
        }
        isConnecting = true
        errorBanner = nil
        statusBanner = nil
        defer { isConnecting = false }
        connectionRevision = UUID()
        let resumeChat = selectedHostId == hostId && selectedSpaceId == "create-something"
        let oldRPC = liveRPC
        liveRPC = nil
        saveDraft()
        await oldRPC?.close()
        clearRemoteContent(preservingConversation: resumeChat)
        selectedHostId = hostId
        peerDevice = peer
        updateConnectionMode(.connecting)
        do {
            let keys = try await keyStore.loadOrCreate(account: "peer:\(session.userSub)")
            var url = URLComponents(string: "https://relay.createsomething.space")!
            url.scheme = "wss"
            url.path = "/v1/hosts/\(hostId)/ws"
            url.queryItems = [URLQueryItem(name: "role", value: "peer")]
            guard let endpoint = url.url else { throw ControlPlaneError.invalidURL }
            let client = RelayPeerClient(connection: URLSessionWebSocketConnection(url: endpoint), hostId: hostId,
                                         deviceId: peer.deviceId, sessionId: UUID().uuidString, keys: keys)
            let rpc = MobileRelayRPC(client: client)
            liveRPC = rpc
            try await rpc.authenticate()
            let response = try await rpc.call(RPCRequest(method: "status.get"))
            guard response.error == nil, let result = response.result else { throw RelayTransportError.protocolError("host_status_failed") }
            let status = try result.decode(HostStatusSummary.self)
            guard status.hostId == hostId else { throw RelayTransportError.protocolError("host_id_mismatch") }
            hosts = hosts.map { item in
                guard item.id == hostId else { return item }
                return PairedHostItem(id: hostId, label: host.label, deviceId: host.deviceId,
                                      leaseEpoch: status.leaseEpoch, connectionMode: .relayE2EE,
                                      policy: SpaceRemotePolicy(allowedSpaces: host.policy.allowedSpaces.filter { status.allowedSpaces.contains($0) }, explicitOptInSpaces: host.policy.explicitOptInSpaces),
                                      capabilityTier: status.capabilityTier, platformLabel: status.daemonBuild)
            }
            if resumeChat && selectedHost?.policy.allows(spaceId: selectedSpaceId) != true {
                clearRemoteContent()
            }
            selectedSpaceId = selectedHost?.policy.allowedSpaces.first ?? ""
            await refreshAll()
            composerDraft = savedDrafts[draftKey] ?? ""
            if errorBanner == nil { statusBanner = "Connected to \(host.label) over E2EE relay." }
        } catch {
            let failedRPC = liveRPC
            liveRPC = nil
            await failedRPC?.close()
            updateConnectionMode(.offline)
            clearRemoteContent(preservingConversation: resumeChat)
            errorBanner = "Connection failed or host is offline. Choose the host to retry."
        }
    }

    private func clearRemoteContent(preservingConversation: Bool = false) {
        if preservingConversation {
            conversationBot = nil
            spaces = []; bots = []; chats = []; transcript = []; inboxEntries = []; approvals = []
            modelsCatalog = nil
            modelsCatalogUnsupported = false
            return
        }
        saveDraft()
        conversationBot = nil
        spaces = []; bots = []; chats = []; transcript = []; inboxEntries = []; approvals = []
        modelsCatalog = nil
        modelsCatalogUnsupported = false
        chatModelOverrides.removeAll()
        activeChatId = ""; selectedSpaceId = ""; composerDraft = ""; composerBotId = nil
    }

    private func updateConnectionMode(_ mode: HostConnectionMode) {
        hosts = hosts.map { host in
            PairedHostItem(id: host.id, label: host.label, deviceId: host.deviceId, leaseEpoch: host.leaseEpoch,
                           connectionMode: host.id == selectedHostId ? mode : .offline,
                           policy: host.policy, capabilityTier: host.capabilityTier, platformLabel: host.platformLabel)
        }
    }

    private func dispatch(_ request: RPCRequest, context: PeerAccessContext) async -> RPCResponse {
        if let dispatcher { return await dispatcher.dispatch(request, context: context) }
        guard let rpc = liveRPC else {
            let message = "Connect to a registered host first."
            errorBanner = message
            return RPCResponse(id: request.id, error: RPCError(code: -32000, message: message))
        }
        let revision = connectionRevision
        do {
            let response = try await rpc.call(request)
            guard revision == connectionRevision else { throw CancellationError() }
            if let error = response.error {
                let optionalModelsUnsupported = request.method == "models.list" && (
                    error.code == -32601 ||
                    (error.code == -32003 && error.message == "capability_denied:models.list")
                )
                if optionalModelsUnsupported {
                    modelsCatalogUnsupported = true
                } else {
                    errorBanner = error.message == "response_too_large"
                        ? "This response is too large for the tunnel. Open it on the host."
                        : error.message
                }
            } else if response.result == nil {
                throw RelayTransportError.protocolError("missing_rpc_result")
            } else if let result = response.result {
                switch request.method {
                case "spaces.list": _ = try result.decode([SpaceSummary].self)
                case "bots.list": _ = try result.decode([BotSummary].self)
                case "chats.list": _ = try result.decode([ChatSummary].self)
                case "chats.create": _ = try result.decode(ChatSummary.self)
                case "models.list": _ = try result.decode(HostModelsCatalog.self)
                case "chats.history": _ = try result.decode([ChatTurn].self)
                case "chat.send": _ = try result.decode(ChatTurn.self)
                case "inbox.list": _ = try result.decode(InboxListResult.self)
                case "chat.stop":
                    guard case .object(let acknowledgment) = result,
                          acknowledgment["stopped"] == .bool(true),
                          acknowledgment["chatId"] == request.params["chatId"] else {
                        throw RelayTransportError.protocolError("invalid_stop_acknowledgment")
                    }
                case "approval.decide":
                    guard case .object(let acknowledgment) = result,
                          acknowledgment["ticketId"] == request.params["ticketId"],
                          acknowledgment["revisionDigest"] == request.params["revisionDigest"],
                          acknowledgment["approved"] == request.params["approved"] else {
                        throw RelayTransportError.protocolError("invalid_approval_acknowledgment")
                    }
                default: break
                }
            }
            return response
        } catch {
            if revision == connectionRevision {
                liveRPC = nil
                disconnectedRevision = revision
                statusBanner = nil
                updateConnectionMode(.offline)
                clearRemoteContent(preservingConversation: true)
                errorBanner = request.method == "chat.send"
                    ? "Connection lost. Reconnect and check the conversation before sending again."
                    : "Connection lost. Reconnect to refresh this conversation."
                await rpc.close()
            }
            return RPCResponse(id: request.id, error: RPCError(code: -32000, message: errorBanner ?? "Connection lost. Reconnect to continue."))
        }
    }

    private func decideLiveRemoteRequest(id: String, approve: Bool, capabilityTier: CapabilityTier, explicitOptInWebflow: Bool) async {
        guard !isConnecting, let session = identitySession,
              let request = pendingRemoteRequests.first(where: { $0.requestId == id }) else { return }
        isConnecting = true
        errorBanner = nil
        defer { isConnecting = false }
        do {
            let policy = SpaceRemotePolicy(allowedSpaces: explicitOptInWebflow ? ["create-something", "webflow"] : ["create-something"],
                                           explicitOptInSpaces: explicitOptInWebflow ? ["webflow"] : [])
            try await controlPlane.decideRemoteRequest(identityJWT: session.accessToken, requestId: id, approve: approve,
                                                       verificationCode: request.verificationCode, policy: policy, capabilityTier: capabilityTier)
            try await refreshRegistration()
            statusBanner = approve ? "Device request approved." : "Device request denied."
        } catch { errorBanner = "Could not confirm device decision. Refresh devices before retrying." }
    }

    private func revokeLiveDevice(id: String) async {
        guard !isConnecting, let session = identitySession else { return }
        isConnecting = true
        errorBanner = nil
        defer { isConnecting = false }
        do {
            connectionRevision = UUID()
            let oldRPC = liveRPC
            liveRPC = nil
            await oldRPC?.close()
            updateConnectionMode(.offline)
            clearRemoteContent()
            try await controlPlane.revokeDevice(identityJWT: session.accessToken, deviceId: id)
            try await refreshRegistration()
            statusBanner = "Device revoked."
        } catch { errorBanner = "Could not confirm revocation. Refresh devices before retrying." }
    }

    private func currentPeerContext() -> PeerAccessContext {
        let host = selectedHost
        return PeerAccessContext(
            sessionId: "ios-ui-session",
            deviceId: peerDevice?.deviceId ?? (isLiveMode ? "" : "dev_iphone_primary"),
            policy: host?.policy ?? (isLiveMode ? SpaceRemotePolicy(allowedSpaces: []) : .defaultCreateSomething),
            capabilityTier: host?.capabilityTier ?? .observer,
            isLocalTrusted: false
        )
    }

    public func refreshAll() async {
        if isLiveMode && (liveRPC == nil || isRefreshing || isSending) { return }
        isRefreshing = true
        defer { isRefreshing = false }
        errorBanner = nil
        let ctx = currentPeerContext()
        let spaceRes = await dispatch(RPCRequest(method: "spaces.list"), context: ctx)
        if let result = spaceRes.result, let decoded = try? result.decode([SpaceSummary].self) {
            // Preserve awareness of default-denied local-only spaces purely as a locked indicator.
            var merged = decoded
            if !isLiveMode && !merged.contains(where: { $0.spaceId == "webflow" }) {
                merged.append(SpaceSummary(spaceId: "webflow", name: "Restricted Workspace", isRemoteAllowed: false, defaultDenied: true, botCount: 2))
            }
            spaces = merged
        }
        if isLiveMode, errorBanner != nil { return }
        if !(ctx.policy.allows(spaceId: selectedSpaceId)) {
            selectedSpaceId = ctx.policy.allowedSpaces.first ?? (isLiveMode ? "" : "create-something")
        }
        if isLiveMode && selectedSpaceId.isEmpty {
            bots = []; chats = []; transcript = []; inboxEntries = []; approvals = []
            return
        }

        let botRes = await dispatch(
            RPCRequest(method: "bots.list", params: ["spaceId": .string(selectedSpaceId)]),
            context: ctx
        )
        if let result = botRes.result, let decoded = try? result.decode([BotSummary].self) {
            bots = decoded
        }

        if isLiveMode, errorBanner != nil { return }
        let chatRes = await dispatch(
            RPCRequest(method: "chats.list", params: ["spaceId": .string(selectedSpaceId)]),
            context: ctx
        )
        if let result = chatRes.result, let decoded = try? result.decode([ChatSummary].self) {
            chats = decoded
            let newChat = composerBotId.map { id in
                activeChatId == "chat_\(id)_1" && bots.contains { $0.botId == id }
            } ?? false
            if !chats.contains(where: { $0.chatId == activeChatId }) && !newChat {
                saveDraft()
                composerBotId = nil
                activeChatId = chats.first?.chatId ?? ""
                composerDraft = savedDrafts[draftKey] ?? ""
                transcript = []
            }
        }

        if isLiveMode, errorBanner != nil { return }
        if modelsCatalog == nil && !modelsCatalogUnsupported {
            let modelsRes = await dispatch(RPCRequest(method: "models.list"), context: ctx)
            if let result = modelsRes.result, let decoded = try? result.decode(HostModelsCatalog.self) {
                modelsCatalog = decoded
            }
        }

        if isLiveMode, errorBanner != nil { return }
        let inboxRes = await dispatch(RPCRequest(method: "inbox.list"), context: ctx)
        if let result = inboxRes.result, let decoded = try? result.decode(InboxListResult.self) {
            inboxEntries = decoded.entries
            approvals = decoded.approvals
        }

        // A recoverable RPC error belongs to its own resource. Only a lost
        // transport should stop the independent history request.
        if isLiveMode && liveRPC == nil { return }
        if chats.contains(where: { $0.chatId == activeChatId }) {
            let requestedChat = activeChatId
            let histRes = await dispatch(
                RPCRequest(method: "chats.history", params: ["chatId": .string(activeChatId)]),
                context: ctx
            )
            if requestedChat == activeChatId, let result = histRes.result, let decoded = try? result.decode([ChatTurn].self) {
                transcript = decoded
            }
        }
    }

    public func selectHost(_ hostId: String) async {
        guard !isSending else { return }
        saveDraft()
        if isLiveMode {
            await connectHost(hostId)
            return
        }
        selectedHostId = hostId
        modelsCatalog = nil
        modelsCatalogUnsupported = false
        composerDraft = savedDrafts[draftKey] ?? ""
        statusBanner = selectedHost.map { "Switched to \($0.label) (\($0.connectionMode.rawValue))" }
        await refreshAll()
    }

    public func selectSpace(_ spaceId: String) async {
        guard !isSending else { return }
        guard selectedHost?.policy.allows(spaceId: spaceId) == true else {
            let displayName = spaces.first(where: { $0.spaceId == spaceId })?.name ?? spaceId
            errorBanner = "\(displayName) is local-only and denied remotely by default."
            return
        }
        if isLiveMode && (isRefreshing || isConnecting) { return }
        saveDraft()
        selectedSpaceId = spaceId
        composerDraft = savedDrafts[draftKey] ?? ""
        errorBanner = nil
        await refreshAll()
    }

    public func openBot(botId: String) async {
        guard !isSending else { return }
        guard let bot = bots.first(where: { $0.botId == botId }),
              selectedHost?.policy.allows(spaceId: bot.spaceId) == true else { return }
        let saved = conversations(for: bot)
        if saved.count > 1 {
            conversationBot = bot
        } else if let chat = saved.first {
            await openChat(chatId: chat.chatId)
        } else if isLiveMode {
            saveDraft()
            composerBotId = botId
            activeChatId = "chat_\(botId)_1"
            composerDraft = savedDrafts[draftKey] ?? ""
            transcript = []
            selectedTab = .chat
        } else {
            await openChat(chatId: "chat_\(botId)_1")
        }
    }

    public func startNewChat(botId: String? = nil) async {
        guard !isSending, !isLoadingHistory, !isRefreshing else { return }
        let resolvedBotId = botId ?? activeChatSummary?.botId ?? composerBotId ?? filteredBots.first?.botId
        guard let targetBotId = resolvedBotId,
              let bot = bots.first(where: { $0.botId == targetBotId && $0.spaceId == selectedSpaceId }),
              let host = selectedHost,
              host.capabilityTier == .operatorTier,
              host.policy.allows(spaceId: bot.spaceId) else {
            errorBanner = composerUnavailableReason
            return
        }
        if isLiveMode && RelayConstants.defaultDeniedSpaces.contains(bot.spaceId) {
            errorBanner = composerUnavailableReason
            return
        }
        saveDraft()
        let revision = connectionRevision
        errorBanner = nil
        let res = await dispatch(
            RPCRequest(method: "chats.create", params: [
                "spaceId": .string(bot.spaceId),
                "botId": .string(bot.botId)
            ]),
            context: currentPeerContext()
        )
        guard !isLiveMode || revision == connectionRevision else { return }
        if let err = res.error {
            errorBanner = err.message
            return
        }
        guard let result = res.result, let created = try? result.decode(ChatSummary.self) else {
            errorBanner = "Could not start a new conversation."
            return
        }
        conversationBot = nil
        if !chats.contains(where: { $0.chatId == created.chatId }) {
            chats.insert(created, at: 0)
        }
        activeChatId = created.chatId
        composerBotId = created.botId
        transcript = []
        composerDraft = ""
        selectedTab = .chat
    }

    public func openChat(chatId: String) async {
        guard !isSending, !isLoadingHistory else { return }
        saveDraft()
        isLoadingHistory = true
        defer { isLoadingHistory = false }
        let revision = connectionRevision
        conversationBot = nil
        transcript = []
        errorBanner = nil
        activeChatId = chatId
        composerDraft = savedDrafts[draftKey] ?? ""
        composerBotId = chats.first(where: { $0.chatId == chatId })?.botId
        inboxEntries = inboxEntries.map { entry in
            entry.chatId == chatId
                ? InboxEntry(id: entry.id, spaceId: entry.spaceId, botId: entry.botId, botName: entry.botName, chatId: entry.chatId, state: entry.state, updatedAt: entry.updatedAt, unread: false, summary: entry.summary)
                : entry
        }
        let res = await dispatch(
            RPCRequest(method: "chats.history", params: ["chatId": .string(chatId)]),
            context: currentPeerContext()
        )
        guard revision == connectionRevision, activeChatId == chatId else { return }
        if let result = res.result, let decoded = try? result.decode([ChatTurn].self) {
            transcript = decoded
        } else if let err = res.error, errorBanner == nil {
            errorBanner = err.message
        }
        selectedTab = .chat
    }

    public func sendMessage() async {
        let draft = composerDraft
        let trimmed = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !isSending else { return }
        guard !isLiveMode || trimmed.utf8.count <= 32 * 1024 else {
            errorBanner = "Shorten your message to 32 KB or less. Your draft is saved."
            return
        }
        guard canCompose, !isRefreshing else {
            errorBanner = composerUnavailableReason
            return
        }
        let botId = activeChatSummary?.botId ?? composerBotId ?? "canon"
        if activeChatId.isEmpty { activeChatId = "chat_\(botId)_1" }
        let chatId = activeChatId
        let revision = connectionRevision
        let turnRevision = UUID()
        sendRevision = turnRevision
        isSending = true
        errorBanner = nil
        statusBanner = nil
        var params: [String: JSONValue] = [
            "spaceId": .string(selectedSpaceId),
            "botId": .string(botId),
            "text": .string(trimmed),
            "chatId": .string(chatId)
        ]
        if let override = chatModelOverrides[chatId],
           override.isValid(),
           let encodedOverride = try? JSONValue.fromEncodable(override) {
            params["modelOverride"] = encodedOverride
        }
        let res = await dispatch(
            RPCRequest(method: "chat.send", params: params),
            context: currentPeerContext()
        )
        guard sendRevision == turnRevision else { return }
        isSending = false
        guard revision == connectionRevision else { return }
        if let err = res.error {
            errorBanner = err.message
            return
        }
        guard let result = res.result, let reply = try? result.decode(ChatTurn.self), reply.role == .assistant else {
            errorBanner = "The host returned an invalid reply. Refresh history before retrying."
            return
        }
        if composerDraft == draft { composerDraft = ""; saveDraft() }
        // The RPC returns the final assistant turn, not a stream. Show it while
        // the canonical user + assistant history is fetched from the host.
        transcript.append(reply)
        await refreshAll()
    }

    public func stopActiveTurn() async {
        guard isSending else { return }
        if isLiveMode {
            // RPC exchanges are serialized. A chat.stop request would queue
            // behind chat.send; closing the peer interrupts its host session.
            sendRevision = UUID()
            connectionRevision = UUID()
            let rpc = liveRPC
            liveRPC = nil
            isSending = false
            updateConnectionMode(.offline)
            await rpc?.close()
            statusBanner = "Disconnected to cancel the turn. Reconnect and refresh history to confirm the host outcome. Your draft is saved."
            return
        }
        let res = await dispatch(
            RPCRequest(method: "chat.stop", params: ["chatId": .string(activeChatId)]),
            context: currentPeerContext()
        )
        if let err = res.error { errorBanner = err.message }
        else { statusBanner = "Stop signal sent." }
    }

    public func decideApproval(ticket: ApprovalTicket, approved: Bool) async {
        guard selectedHost?.capabilityTier == .operatorTier, !isSending else { return }
        let revision = connectionRevision
        let res = await dispatch(
            RPCRequest(
                method: "approval.decide",
                params: [
                    "ticketId": .string(ticket.ticketId),
                    "revisionDigest": .string(ticket.revisionDigest),
                    "approved": .bool(approved)
                ]
            ),
            context: currentPeerContext()
        )
        guard !isLiveMode || revision == connectionRevision else { return }
        if let err = res.error {
            errorBanner = err.message
            return
        }
        statusBanner = approved ? "Approved \(ticket.actionKind) (\(ticket.revisionDigest.prefix(12)))" : "Declined \(ticket.actionKind)"
        await refreshAll()
    }

    public func parseAndQueueQRPairing(_ rawURI: String) -> Result<PairingQRURI, ProtocolValidationError> {
        do {
            let parsed = try PairingQRURI.parse(rawURI)
            statusBanner = "Validated QR pairing for \(parsed.hostId)"
            errorBanner = nil
            return .success(parsed)
        } catch let err as ProtocolValidationError {
            errorBanner = "Invalid pairing URI"
            return .failure(err)
        } catch {
            errorBanner = "Invalid pairing URI"
            return .failure(.invalidPairingURI("unknown"))
        }
    }

    public func decideRemoteRequest(
        id: String,
        approve: Bool,
        capabilityTier: CapabilityTier = .operatorTier,
        explicitOptInWebflow: Bool = false
    ) {
        if isLiveMode {
            Task { await decideLiveRemoteRequest(id: id, approve: approve, capabilityTier: capabilityTier, explicitOptInWebflow: explicitOptInWebflow) }
            return
        }
        guard let idx = pendingRemoteRequests.firstIndex(where: { $0.requestId == id }) else { return }
        let req = pendingRemoteRequests.remove(at: idx)
        if !approve {
            statusBanner = "Denied \(req.label)"
            return
        }
        let spacesAllowed = explicitOptInWebflow ? ["create-something", "webflow"] : ["create-something"]
        let optIn = explicitOptInWebflow ? ["webflow"] : []
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        pairedDevices.append(
            RegisteredDeviceInfo(
                deviceId: "dev_\(req.requestId)",
                ownerSub: "usr_owner",
                role: req.role,
                hostId: req.hostId,
                label: req.label,
                ed25519PublicKey: req.ed25519PublicKey,
                x25519PublicKey: req.x25519PublicKey,
                allowedSpaces: spacesAllowed,
                explicitOptInSpaces: optIn,
                capabilityTier: capabilityTier,
                createdAt: now
            )
        )
        statusBanner = "Approved \(req.label) (\(capabilityTier.displayName))"
    }

    public func revokeDevice(id: String) {
        if isLiveMode {
            Task { await revokeLiveDevice(id: id) }
            return
        }
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        pairedDevices = pairedDevices.map { dev in
            dev.deviceId == id
                ? RegisteredDeviceInfo(
                    deviceId: dev.deviceId,
                    ownerSub: dev.ownerSub,
                    role: dev.role,
                    hostId: dev.hostId,
                    label: dev.label,
                    ed25519PublicKey: dev.ed25519PublicKey,
                    x25519PublicKey: dev.x25519PublicKey,
                    allowedSpaces: dev.allowedSpaces,
                    explicitOptInSpaces: dev.explicitOptInSpaces,
                    capabilityTier: dev.capabilityTier,
                    createdAt: dev.createdAt,
                    revokedAt: now
                )
                : dev
        }
        hosts = hosts.map { host in
            host.deviceId == id
                ? PairedHostItem(
                    id: host.id,
                    label: host.label,
                    deviceId: host.deviceId,
                    leaseEpoch: host.leaseEpoch,
                    connectionMode: .offline,
                    policy: host.policy,
                    capabilityTier: host.capabilityTier,
                    platformLabel: "Revoked"
                )
                : host
        }
        statusBanner = "Revoked device \(id)"
    }

    public func handleSceneBackground() {
        if biometricLockEnabled {
            isLocked = true
        }
    }

    public func unlockWithBiometrics() async {
        #if canImport(LocalAuthentication)
        let context = LAContext()
        var error: NSError?
        if context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) {
            do {
                let ok = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock Substrate")
                if ok {
                    isLocked = false
                    await verifyForegroundConnection()
                }
            } catch {
                errorBanner = "Authentication cancelled"
            }
            return
        }
        #endif
        isLocked = false
        await verifyForegroundConnection()
    }
}
