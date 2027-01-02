import Foundation

public enum RelayConstants {
    public static let relayProtocolVersion = 1
    public static let rpcProtocolVersion = 1
    public static let minCompatibleHostVersion = 1
    public static let minCompatibleClientVersion = 1
    public static let maxControlFrameBytes = 16_384
    public static let maxCipherFrameBytes = 262_144
    public static let defaultDeniedSpaces: Set<String> = ["webflow"]
    public static let defaultRelayURL = URL(string: "wss://relay.createsomething.space")!
    public static let defaultIdentityIssuer = URL(string: "https://id.createsomething.space")!
    public static let defaultIdentityAudience = "substrate-blood"
}

public enum RelayCloseCode: Int, Sendable, Codable, Equatable {
    case badFrame = 4400
    case authFailed = 4401
    case forbiddenOrRevoked = 4403
    case hostOffline = 4404
    case staleLeaseEpoch = 4408
    case supersededByNewerEpoch = 4409
    case frameTooLarge = 4413
    case versionIncompatible = 4426
    case rateOrAdmissionLimit = 4429
}

public enum DeviceRole: String, Codable, Sendable, Equatable {
    case host
    case peer
}

public enum CapabilityTier: String, Codable, Sendable, CaseIterable, Equatable {
    case observer
    case operatorTier = "operator"
    case fullLocalOptIn = "full_local_opt_in"

    public var displayName: String {
        switch self {
        case .observer: "Observer"
        case .operatorTier: "Operator"
        case .fullLocalOptIn: "Full Local Opt-In"
        }
    }

    public func allows(rpcMethod: String, isLocalTrusted: Bool = false) -> Bool {
        if isLocalTrusted {
            return true
        }
        switch rpcMethod {
        case "vault.edit", "vault.read", "connector.grant", "mac.accessibility", "mac.screen_capture":
            return false
        case "status.get", "spaces.list", "bots.list", "chats.list", "chats.history",
             "inbox.list", "models.list", "chat.subscribe", "inbox.subscribe", "lan.hint":
            return true
        case "workload.run", "artifact.chunk", "mcp.read":
            return self == .operatorTier
        case "chat.send", "chat.stop", "chats.create", "approval.decide", "handoff.transfer":
            return self == .operatorTier || self == .fullLocalOptIn
        default:
            return false
        }
    }
}

public enum ProtocolValidationError: Error, Sendable, Equatable {
    case emptySpaces
    case invalidSpaceId(String)
    case spaceDeniedWithoutExplicitOptIn(String)
    case frameTooLarge(Int)
    case invalidPairingURI(String)
    case invalidPushPayload(String)
}

public struct SpaceRemotePolicy: Codable, Sendable, Equatable {
    public let allowedSpaces: [String]
    public let explicitOptInSpaces: [String]

    public init(allowedSpaces: [String], explicitOptInSpaces: [String] = []) {
        self.allowedSpaces = Array(Set(allowedSpaces)).sorted()
        self.explicitOptInSpaces = Array(Set(explicitOptInSpaces).intersection(Set(allowedSpaces))).sorted()
    }

    public func validate() throws -> SpaceRemotePolicy {
        guard !allowedSpaces.isEmpty else {
            throw ProtocolValidationError.emptySpaces
        }
        let optInSet = Set(explicitOptInSpaces)
        for space in allowedSpaces {
            guard Self.isValidSpaceId(space) else {
                throw ProtocolValidationError.invalidSpaceId(space)
            }
            if RelayConstants.defaultDeniedSpaces.contains(space) && !optInSet.contains(space) {
                throw ProtocolValidationError.spaceDeniedWithoutExplicitOptIn(space)
            }
        }
        return self
    }

    public func allows(spaceId: String) -> Bool {
        guard Self.isValidSpaceId(spaceId) else { return false }
        guard allowedSpaces.contains(spaceId) else { return false }
        if RelayConstants.defaultDeniedSpaces.contains(spaceId) {
            return explicitOptInSpaces.contains(spaceId)
        }
        return true
    }

    public static func isValidSpaceId(_ id: String) -> Bool {
        guard !id.isEmpty && id.count <= 64 else { return false }
        for (idx, scalar) in id.unicodeScalars.enumerated() {
            let v = scalar.value
            let isLower = v >= 97 && v <= 122
            let isDigit = v >= 48 && v <= 57
            let isDash = v == 45
            if idx == 0 {
                if !(isLower || isDigit) { return false }
            } else {
                if !(isLower || isDigit || isDash) { return false }
            }
        }
        return true
    }

    public static let defaultCreateSomething = SpaceRemotePolicy(allowedSpaces: ["create-something"])
}

public struct OpaqueCipherFrame: Codable, Sendable, Equatable {
    public let type: String
    public let sessionId: String
    public let seq: Int
    public let nonce: String
    public let ciphertext: String

    public init(sessionId: String, seq: Int, nonce: String, ciphertext: String) {
        self.type = "cipher"
        self.sessionId = sessionId
        self.seq = seq
        self.nonce = nonce
        self.ciphertext = ciphertext
    }

    public func encodedData() throws -> Data {
        let data = try JSONEncoder().encode(self)
        guard data.count <= RelayConstants.maxCipherFrameBytes else {
            throw ProtocolValidationError.frameTooLarge(data.count)
        }
        return data
    }
}

public struct PairingQRURI: Sendable, Equatable {
    public let pairingId: String
    public let nonce: String
    public let hostId: String
    public let relayURL: URL

    public init(pairingId: String, nonce: String, hostId: String, relayURL: URL = RelayConstants.defaultRelayURL) {
        self.pairingId = pairingId
        self.nonce = nonce
        self.hostId = hostId
        self.relayURL = relayURL
    }

    public var uriString: String {
        var components = URLComponents()
        components.scheme = "substrate"
        components.host = "pair"
        components.path = "/v1"
        components.queryItems = [
            URLQueryItem(name: "pairingId", value: pairingId),
            URLQueryItem(name: "nonce", value: nonce),
            URLQueryItem(name: "host", value: hostId),
            URLQueryItem(name: "relay", value: relayURL.absoluteString)
        ]
        return components.string ?? ""
    }

    public static func parse(_ raw: String) throws -> PairingQRURI {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let components = URLComponents(string: trimmed) else {
            throw ProtocolValidationError.invalidPairingURI("malformed_uri")
        }
        guard components.scheme == "substrate",
              components.host == "pair",
              components.path == "/v1" else {
            throw ProtocolValidationError.invalidPairingURI("invalid_scheme_or_path")
        }
        let items = components.queryItems ?? []
        func value(for name: String) -> String? {
            items.first(where: { $0.name == name })?.value
        }
        guard let pairingId = value(for: "pairingId"), !pairingId.isEmpty,
              let nonce = value(for: "nonce"), nonce.count >= 16,
              let hostId = value(for: "host"), !hostId.isEmpty else {
            throw ProtocolValidationError.invalidPairingURI("missing_required_fields")
        }
        let relayURL: URL
        if let rawRelay = value(for: "relay"), !rawRelay.isEmpty {
            guard let parsedRelay = URL(string: rawRelay),
                  parsedRelay.scheme == "wss" || parsedRelay.scheme == "https" else {
                throw ProtocolValidationError.invalidPairingURI("invalid_relay_url")
            }
            relayURL = parsedRelay
        } else {
            relayURL = RelayConstants.defaultRelayURL
        }
        return PairingQRURI(pairingId: pairingId, nonce: nonce, hostId: hostId, relayURL: relayURL)
    }
}

public enum PushCategory: String, Codable, Sendable, Equatable {
    case turnCompleted = "turn_completed"
    case needsApproval = "needs_approval"
    case turnFailed = "turn_failed"
}

/// Strictly metadata-only push payload — contains zero prompts, titles, bodies, or transcripts.
public struct PushNotifyPayload: Codable, Sendable, Equatable {
    public let hostId: String
    public let deviceId: String
    public let targetDeviceIds: [String]
    public let category: PushCategory
    public let spaceId: String
    public let badgeCount: Int?
    public let timestamp: Int64
    public let nonce: String
    public let signature: String

    public init(
        hostId: String,
        deviceId: String,
        targetDeviceIds: [String],
        category: PushCategory,
        spaceId: String,
        badgeCount: Int? = nil,
        timestamp: Int64,
        nonce: String,
        signature: String
    ) {
        self.hostId = hostId
        self.deviceId = deviceId
        self.targetDeviceIds = Array(Set(targetDeviceIds)).sorted()
        self.category = category
        self.spaceId = spaceId
        self.badgeCount = badgeCount
        self.timestamp = timestamp
        self.nonce = nonce
        self.signature = signature
    }
}

// MARK: - substrate-rpc/v1 JSON-RPC Wire Types

public enum JSONValue: Codable, Sendable, Equatable {
    case string(String)
    case int(Int)
    case double(Double)
    case bool(Bool)
    case array([JSONValue])
    case object([String: JSONValue])
    case null

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let b = try? container.decode(Bool.self) {
            self = .bool(b)
        } else if let i = try? container.decode(Int.self) {
            self = .int(i)
        } else if let d = try? container.decode(Double.self) {
            self = .double(d)
        } else if let s = try? container.decode(String.self) {
            self = .string(s)
        } else if let arr = try? container.decode([JSONValue].self) {
            self = .array(arr)
        } else if let obj = try? container.decode([String: JSONValue].self) {
            self = .object(obj)
        } else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported JSON value")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let v): try container.encode(v)
        case .int(let v): try container.encode(v)
        case .double(let v): try container.encode(v)
        case .bool(let v): try container.encode(v)
        case .array(let v): try container.encode(v)
        case .object(let v): try container.encode(v)
        case .null: try container.encodeNil()
        }
    }

    public var stringValue: String? {
        if case .string(let v) = self { return v }
        return nil
    }

    public var boolValue: Bool? {
        if case .bool(let v) = self { return v }
        return nil
    }

    public var objectValue: [String: JSONValue]? {
        if case .object(let v) = self { return v }
        return nil
    }

    public static func fromEncodable<T: Encodable>(_ value: T) throws -> JSONValue {
        let data = try JSONEncoder().encode(value)
        return try JSONDecoder().decode(JSONValue.self, from: data)
    }

    public func decode<T: Decodable>(_ type: T.Type) throws -> T {
        let data = try JSONEncoder().encode(self)
        return try JSONDecoder().decode(type, from: data)
    }
}

public struct RPCRequest: Codable, Sendable, Equatable {
    public let jsonrpc: String
    public let id: String
    public let method: String
    public let params: [String: JSONValue]
    public var acceptsDirectResponse: Bool?

    public init(id: String = UUID().uuidString, method: String, params: [String: JSONValue] = [:]) {
        self.jsonrpc = "2.0"
        self.id = id
        self.method = method
        self.params = params
    }
}

public struct RPCError: Codable, Sendable, Equatable {
    public let code: Int
    public let message: String

    public init(code: Int, message: String) {
        self.code = code
        self.message = message
    }
}

public struct RPCResponse: Codable, Sendable, Equatable {
    public let jsonrpc: String
    public let id: String
    public let result: JSONValue?
    public let error: RPCError?
    public var directDigest: String?

    public init(id: String, result: JSONValue? = nil, error: RPCError? = nil) {
        self.jsonrpc = "2.0"
        self.id = id
        self.result = result
        self.error = error
    }
}

public struct RPCEvent: Codable, Sendable, Equatable {
    public let jsonrpc: String
    public let method: String
    public let params: [String: JSONValue]

    public init(method: String, params: [String: JSONValue]) {
        self.jsonrpc = "2.0"
        self.method = method
        self.params = params
    }
}

// MARK: - Domain Models

public struct HostStatusSummary: Codable, Sendable, Equatable {
    public let hostId: String
    public let hostLabel: String
    public let daemonBuild: String
    public let rpcVersion: Int
    public let leaseEpoch: Int
    public let allowedSpaces: [String]
    public let capabilityTier: CapabilityTier
    public let activeTurnCount: Int
    public let needsApprovalCount: Int

    public init(
        hostId: String,
        hostLabel: String,
        daemonBuild: String,
        rpcVersion: Int,
        leaseEpoch: Int,
        allowedSpaces: [String],
        capabilityTier: CapabilityTier,
        activeTurnCount: Int,
        needsApprovalCount: Int
    ) {
        self.hostId = hostId
        self.hostLabel = hostLabel
        self.daemonBuild = daemonBuild
        self.rpcVersion = rpcVersion
        self.leaseEpoch = leaseEpoch
        self.allowedSpaces = allowedSpaces
        self.capabilityTier = capabilityTier
        self.activeTurnCount = activeTurnCount
        self.needsApprovalCount = needsApprovalCount
    }
}

public struct SpaceSummary: Codable, Sendable, Equatable, Identifiable {
    public var id: String { spaceId }
    public let spaceId: String
    public let name: String
    public let isRemoteAllowed: Bool
    public let defaultDenied: Bool
    public let botCount: Int

    public init(spaceId: String, name: String, isRemoteAllowed: Bool, defaultDenied: Bool, botCount: Int) {
        self.spaceId = spaceId
        self.name = name
        self.isRemoteAllowed = isRemoteAllowed
        self.defaultDenied = defaultDenied
        self.botCount = botCount
    }
}

public enum BotAvailability: String, Codable, Sendable, Equatable {
    case idle
    case working
    case replied
    case needsApproval = "needs_approval"
    case failed
}

public struct BotSummary: Codable, Sendable, Equatable, Identifiable {
    public var id: String { "\(spaceId):\(botId)" }
    public let spaceId: String
    public let botId: String
    public let name: String
    public let roleTitle: String
    public let modelLabel: String
    public let status: BotAvailability
    public let unreadCount: Int

    public init(
        spaceId: String,
        botId: String,
        name: String,
        roleTitle: String,
        modelLabel: String,
        status: BotAvailability,
        unreadCount: Int
    ) {
        self.spaceId = spaceId
        self.botId = botId
        self.name = name
        self.roleTitle = roleTitle
        self.modelLabel = modelLabel
        self.status = status
        self.unreadCount = unreadCount
    }
}

public enum ChatRole: String, Codable, Sendable, Equatable {
    case user
    case assistant
    case system
}

public struct ChatTurn: Codable, Sendable, Equatable, Identifiable {
    public let id: String
    public let role: ChatRole
    public let markdown: String
    public let createdAt: Int64
    public let isStreaming: Bool

    public init(id: String = UUID().uuidString, role: ChatRole, markdown: String, createdAt: Int64, isStreaming: Bool = false) {
        self.id = id
        self.role = role
        self.markdown = markdown
        self.createdAt = createdAt
        self.isStreaming = isStreaming
    }
}

public struct ChatSummary: Codable, Sendable, Equatable, Identifiable {
    public var id: String { chatId }
    public let chatId: String
    public let spaceId: String
    public let botId: String
    public let title: String
    public let turnCount: Int
    public let updatedAt: Int64
    public let contextUsageRatio: Double
    public let status: BotAvailability

    public init(
        chatId: String,
        spaceId: String,
        botId: String,
        title: String,
        turnCount: Int,
        updatedAt: Int64,
        contextUsageRatio: Double,
        status: BotAvailability
    ) {
        self.chatId = chatId
        self.spaceId = spaceId
        self.botId = botId
        self.title = title
        self.turnCount = turnCount
        self.updatedAt = updatedAt
        self.contextUsageRatio = contextUsageRatio
        self.status = status
    }
}

public enum InboxState: String, Codable, Sendable, Equatable {
    case working
    case replied
    case needsApproval = "needs_approval"
    case failed
}

public struct InboxEntry: Codable, Sendable, Equatable, Identifiable {
    public let id: String
    public let spaceId: String
    public let botId: String
    public let botName: String
    public let chatId: String
    public let state: InboxState
    public let updatedAt: Int64
    public let unread: Bool
    public let summary: String

    public init(
        id: String,
        spaceId: String,
        botId: String,
        botName: String,
        chatId: String,
        state: InboxState,
        updatedAt: Int64,
        unread: Bool,
        summary: String
    ) {
        self.id = id
        self.spaceId = spaceId
        self.botId = botId
        self.botName = botName
        self.chatId = chatId
        self.state = state
        self.updatedAt = updatedAt
        self.unread = unread
        self.summary = summary
    }
}

public struct ApprovalTicket: Codable, Sendable, Equatable, Identifiable {
    public var id: String { ticketId }
    public let ticketId: String
    public let revisionDigest: String
    public let spaceId: String
    public let botId: String
    public let botName: String
    public let chatId: String
    public let actionKind: String
    public let summary: String
    public let createdAt: Int64

    public init(
        ticketId: String,
        revisionDigest: String,
        spaceId: String,
        botId: String,
        botName: String,
        chatId: String,
        actionKind: String,
        summary: String,
        createdAt: Int64
    ) {
        self.ticketId = ticketId
        self.revisionDigest = revisionDigest
        self.spaceId = spaceId
        self.botId = botId
        self.botName = botName
        self.chatId = chatId
        self.actionKind = actionKind
        self.summary = summary
        self.createdAt = createdAt
    }
}

public struct LanEndpointHint: Codable, Sendable, Equatable {
    public let host: String
    public let port: Int
    public let certFingerprintSHA256: String
    public let expiresAt: Int64

    public init(host: String, port: Int, certFingerprintSHA256: String, expiresAt: Int64) {
        self.host = host
        self.port = port
        self.certFingerprintSHA256 = certFingerprintSHA256
        self.expiresAt = expiresAt
    }
}

// MARK: - Build 211/212 Model & Provider Parity Contracts

public enum ModelProviderKind: String, Codable, Sendable, Equatable, CaseIterable, Identifiable {
    case antigravity
    case codex
    case claude

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .antigravity: "Antigravity"
        case .codex: "Codex"
        case .claude: "Claude"
        }
    }
}

public enum ReasoningEffortLevel: String, Codable, Sendable, Equatable, CaseIterable, Identifiable {
    case defaultLevel = ""
    case low
    case medium
    case high
    case xhigh

    public var id: String { rawValue.isEmpty ? "default" : rawValue }

    public static let explicitLevels: [ReasoningEffortLevel] = [.low, .medium, .high, .xhigh]

    public var displayName: String {
        switch self {
        case .defaultLevel: "Default"
        case .low: "Low"
        case .medium: "Medium"
        case .high: "High"
        case .xhigh: "XHigh"
        }
    }
}

public struct ModelPreference: Codable, Sendable, Equatable {
    public let provider: ModelProviderKind
    public let model: String
    public let effort: ReasoningEffortLevel

    public init(provider: ModelProviderKind, model: String, effort: ReasoningEffortLevel = .high) {
        self.provider = provider
        self.model = model
        self.effort = effort
    }

    public func isValid() -> Bool {
        guard model.utf8.count <= 96 else { return false }
        if model.isEmpty {
            return provider == .codex
        }
        return model.range(of: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$", options: .regularExpression) != nil
    }

    public var modelDisplayName: String {
        switch model {
        case "": "Host Default"
        case "gemini-4-neon": "Gemini 4 Neon"
        case "gemini-4-helium": "Gemini 4 Helium"
        case "gpt-6.3-astra": "GPT-6.3 Astra"
        case "gpt-6.2-sol": "GPT-6.2 Sol"
        case "claude-opus-5-6": "Claude Opus 5.6"
        case "claude-fable-5-2": "Claude Fable 5.2"
        default: model
        }
    }

    public var summaryLabel: String {
        if effort == .defaultLevel {
            return modelDisplayName
        }
        return "\(modelDisplayName) · \(effort.displayName)"
    }
}

public struct ProviderModelOption: Codable, Sendable, Equatable, Identifiable {
    public var id: String { "\(provider.rawValue):\(modelId)" }
    public let provider: ModelProviderKind
    public let modelId: String
    public let displayName: String

    public init(provider: ModelProviderKind, modelId: String, displayName: String) {
        self.provider = provider
        self.modelId = modelId
        self.displayName = displayName
    }
}

public struct HostModelsCatalog: Codable, Sendable, Equatable {
    public let defaultPreference: ModelPreference
    public let botDefaults: [String: ModelPreference]
    public let availableModels: [ProviderModelOption]
    public let supportedLiveProviders: [ModelProviderKind]

    public init(
        defaultPreference: ModelPreference,
        botDefaults: [String: ModelPreference] = [:],
        availableModels: [ProviderModelOption] = HostModelsCatalog.standardOptions,
        supportedLiveProviders: [ModelProviderKind] = ModelProviderKind.allCases
    ) {
        self.defaultPreference = defaultPreference
        self.botDefaults = botDefaults
        self.availableModels = availableModels
        self.supportedLiveProviders = supportedLiveProviders
    }

    public func preference(spaceId: String, botId: String) -> ModelPreference {
        if let scoped = botDefaults["\(spaceId):\(botId)"] { return scoped }
        if let direct = botDefaults[botId] { return direct }
        return defaultPreference
    }

    public func hasBotOverride(spaceId: String, botId: String) -> Bool {
        botDefaults["\(spaceId):\(botId)"] != nil || botDefaults[botId] != nil
    }

    public func options(for provider: ModelProviderKind) -> [ProviderModelOption] {
        availableModels.filter { $0.provider == provider }
    }

    public static let standardOptions: [ProviderModelOption] = [
        ProviderModelOption(provider: .antigravity, modelId: "gemini-4-neon", displayName: "Gemini 4 Neon"),
        ProviderModelOption(provider: .antigravity, modelId: "gemini-4-helium", displayName: "Gemini 4 Helium"),
        ProviderModelOption(provider: .codex, modelId: "", displayName: "Codex Default"),
        ProviderModelOption(provider: .codex, modelId: "gpt-6.3-astra", displayName: "GPT-6.3 Astra"),
        ProviderModelOption(provider: .codex, modelId: "gpt-6.2-sol", displayName: "GPT-6.2 Sol"),
        ProviderModelOption(provider: .claude, modelId: "claude-opus-5-6", displayName: "Claude Opus 5.6"),
        ProviderModelOption(provider: .claude, modelId: "claude-fable-5-2", displayName: "Claude Fable 5.2")
    ]

    public static let defaultCatalog = HostModelsCatalog(
        defaultPreference: ModelPreference(provider: .antigravity, model: "gemini-4-neon", effort: .high),
        botDefaults: [:],
        availableModels: standardOptions,
        supportedLiveProviders: ModelProviderKind.allCases
    )
}
