import Foundation

#if os(macOS)
import Darwin
#endif

public struct HostBackendSeed: Sendable {
    public let hostId: String
    public let hostLabel: String
    public let daemonBuild: String
    public let spaces: [SpaceSummary]
    public let bots: [BotSummary]
    public let chats: [ChatSummary]
    public let transcripts: [String: [ChatTurn]]
    public let inbox: [InboxEntry]
    public let approvals: [ApprovalTicket]
    public let modelsCatalog: HostModelsCatalog

    public init(
        hostId: String,
        hostLabel: String,
        daemonBuild: String = "0.1.0-phase1a",
        spaces: [SpaceSummary],
        bots: [BotSummary],
        chats: [ChatSummary],
        transcripts: [String: [ChatTurn]],
        inbox: [InboxEntry],
        approvals: [ApprovalTicket],
        modelsCatalog: HostModelsCatalog = .defaultCatalog
    ) {
        self.hostId = hostId
        self.hostLabel = hostLabel
        self.daemonBuild = daemonBuild
        self.spaces = spaces
        self.bots = bots
        self.chats = chats
        self.transcripts = transcripts
        self.inbox = inbox
        self.approvals = approvals
        self.modelsCatalog = modelsCatalog
    }

    public static func sample(hostId: String = "host_mac_studio", hostLabel: String = "Mac Studio") -> HostBackendSeed {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        return HostBackendSeed(
            hostId: hostId,
            hostLabel: hostLabel,
            spaces: [
                SpaceSummary(spaceId: "create-something", name: "CREATE SOMETHING", isRemoteAllowed: true, defaultDenied: false, botCount: 3),
                SpaceSummary(spaceId: "webflow", name: "Restricted Workspace", isRemoteAllowed: false, defaultDenied: true, botCount: 2)
            ],
            bots: [
                BotSummary(spaceId: "create-something", botId: "canon", name: "Canon", roleTitle: "Principal Architect", modelLabel: "Host Agent", status: .needsApproval, unreadCount: 1),
                BotSummary(spaceId: "create-something", botId: "flick", name: "Flick", roleTitle: "Motion Director", modelLabel: "Host Agent", status: .replied, unreadCount: 1),
                BotSummary(spaceId: "create-something", botId: "loupe", name: "Loupe", roleTitle: "Design Critic", modelLabel: "Host Agent", status: .idle, unreadCount: 0),
                BotSummary(spaceId: "webflow", botId: "wf-triage", name: "Workspace Triage", roleTitle: "Local Support", modelLabel: "Host Agent", status: .idle, unreadCount: 0),
                BotSummary(spaceId: "webflow", botId: "wf-qa", name: "Local Auditor", roleTitle: "Submission QA", modelLabel: "Host Agent", status: .idle, unreadCount: 0)
            ],
            chats: [
                ChatSummary(chatId: "chat_canon_1", spaceId: "create-something", botId: "canon", title: "Substrate Tunnel Rollout", turnCount: 2, updatedAt: now - 60_000, contextUsageRatio: 0.34, status: .needsApproval),
                ChatSummary(chatId: "chat_flick_1", spaceId: "create-something", botId: "flick", title: "Hero Film Loop Check", turnCount: 2, updatedAt: now - 180_000, contextUsageRatio: 0.21, status: .replied),
                ChatSummary(chatId: "chat_wf_1", spaceId: "webflow", botId: "wf-triage", title: "Local Review Draft", turnCount: 1, updatedAt: now - 600_000, contextUsageRatio: 0.12, status: .idle)
            ],
            transcripts: [
                "chat_canon_1": [
                    ChatTurn(id: "t1", role: .user, markdown: "Prepare the **Phase 1** tunnel daemon cutover checklist.", createdAt: now - 120_000),
                    ChatTurn(id: "t2", role: .assistant, markdown: "Ready for review:\n\n- Bind `host.sock` inside a `0700` directory\n- Keep restricted Spaces **local-only** unless explicitly opted in\n- Verify `CryptoKit` ↔ Web Crypto interop before live traffic", createdAt: now - 60_000)
                ],
                "chat_flick_1": [
                    ChatTurn(id: "t3", role: .user, markdown: "Check whether the Canon loop timing stays seamless.", createdAt: now - 240_000),
                    ChatTurn(id: "t4", role: .assistant, markdown: "Seamless loop confirmed at `30 fps`. Ready for your next shot.", createdAt: now - 180_000)
                ],
                "chat_wf_1": [
                    ChatTurn(id: "t5", role: .user, markdown: "Local-only workspace draft — never exposed remotely by default.", createdAt: now - 600_000)
                ]
            ],
            inbox: [
                InboxEntry(id: "inb_1", spaceId: "create-something", botId: "canon", botName: "Canon", chatId: "chat_canon_1", state: .needsApproval, updatedAt: now - 60_000, unread: true, summary: "Approval needed · Phase 1 tunnel check"),
                InboxEntry(id: "inb_2", spaceId: "create-something", botId: "flick", botName: "Flick", chatId: "chat_flick_1", state: .replied, updatedAt: now - 180_000, unread: true, summary: "Replied · Hero Film Loop Check")
            ],
            approvals: [
                ApprovalTicket(
                    ticketId: "apr_phase1_1",
                    revisionDigest: "sha256:8f4d9c2a1b7e6035",
                    spaceId: "create-something",
                    botId: "canon",
                    botName: "Canon",
                    chatId: "chat_canon_1",
                    actionKind: "dispatch_team_plan",
                    summary: "Authorize read-only interop check against local host.sock before enabling relay",
                    createdAt: now - 55_000
                )
            ]
        )
    }
}

public struct PeerAccessContext: Sendable {
    public let sessionId: String
    public let deviceId: String
    public let policy: SpaceRemotePolicy
    public let capabilityTier: CapabilityTier
    public let isLocalTrusted: Bool

    public init(
        sessionId: String,
        deviceId: String,
        policy: SpaceRemotePolicy,
        capabilityTier: CapabilityTier,
        isLocalTrusted: Bool = false
    ) {
        self.sessionId = sessionId
        self.deviceId = deviceId
        self.policy = policy
        self.capabilityTier = capabilityTier
        self.isLocalTrusted = isLocalTrusted
    }

    public static let localTrusted = PeerAccessContext(
        sessionId: "local-unix-socket",
        deviceId: "local-host",
        policy: SpaceRemotePolicy(allowedSpaces: ["create-something", "webflow"], explicitOptInSpaces: ["webflow"]),
        capabilityTier: .fullLocalOptIn,
        isLocalTrusted: true
    )
}

/// Executors must cooperate with task cancellation and must never substitute demo replies.
public protocol LiveBotExecutor: Sendable {
    func reply(botId: String, turns: [ChatTurn]) async throws -> String
    func reply(spaceId: String, botId: String, turns: [ChatTurn], modelOverride: ModelPreference?) async throws -> String
}

public extension LiveBotExecutor {
    func reply(spaceId: String, botId: String, turns: [ChatTurn], modelOverride: ModelPreference?) async throws -> String {
        try await reply(botId: botId, turns: turns)
    }
}

public actor HostRpcDispatcher {
    private struct ActiveReply {
        let token: UUID
        let sessionId: String
        let task: Task<String, Error>
    }
    private let executor: (any LiveBotExecutor)?
    private var activeReplies: [String: ActiveReply] = [:]
    private let hostId: String
    private let hostLabel: String
    private let daemonBuild: String
    private var leaseEpoch: Int
    private var spaces: [SpaceSummary]
    private var bots: [BotSummary]
    private var chats: [ChatSummary]
    private var transcripts: [String: [ChatTurn]]
    private var inbox: [InboxEntry]
    private var approvals: [ApprovalTicket]
    private let modelsCatalog: HostModelsCatalog
    private var cancelledChats: Set<String> = []

    private let history: (any LiveHistoryStore)?
    private let archiveCounts: [String: Int]
    private var scopedWorkloads: ScopedHostWorkloads?

    public func configureScopedWorkloads(_ workloads: ScopedHostWorkloads) { self.scopedWorkloads = workloads }

    public init(seed: HostBackendSeed = .sample(), initialLeaseEpoch: Int = 1, executor: (any LiveBotExecutor)? = nil) {
        self.init(seed: seed, initialLeaseEpoch: initialLeaseEpoch, executor: executor, store: nil, restored: [])
    }

    public init(seed: HostBackendSeed, initialLeaseEpoch: Int = 1, executor: any LiveBotExecutor,
                history: any LiveHistoryStore) throws {
        let restored = try history.load()
        let byID = Dictionary(grouping: seed.chats, by: \.chatId)
        // Never merge or overwrite a record if a roster now assigns its ID elsewhere.
        for record in restored {
            let chat = record.chat
            if let matches = byID[chat.chatId] {
                guard matches.count == 1, matches[0].botId == chat.botId,
                      matches[0].spaceId == chat.spaceId else { throw LiveHistoryError.conflictingChat }
            }
        }
        self.init(seed: seed, initialLeaseEpoch: initialLeaseEpoch, executor: executor,
                  store: history, restored: restored)
    }

    private init(seed: HostBackendSeed, initialLeaseEpoch: Int, executor: (any LiveBotExecutor)?,
                 store: (any LiveHistoryStore)?, restored: [LiveConversation]) {
        self.history = store
        self.archiveCounts = seed.transcripts.mapValues(\.count)
        var summaries = seed.chats
        var merged = seed.transcripts
        for record in restored.sorted(by: { $0.chat.updatedAt > $1.chat.updatedAt }) {
            let chat = record.chat
            guard !RelayConstants.defaultDeniedSpaces.contains(chat.spaceId),
                  seed.bots.contains(where: { $0.botId == chat.botId && $0.spaceId == chat.spaceId }),
                  let last = record.turns.last else { continue }
            let index = summaries.firstIndex { $0.chatId == chat.chatId }
            merged[chat.chatId, default: []].append(contentsOf: record.turns)
            // An interrupted prompt remains visible but has no executor after restart.
            let summary = ChatSummary(chatId: chat.chatId, spaceId: chat.spaceId, botId: chat.botId,
                title: index.map { summaries[$0].title } ?? chat.title,
                turnCount: merged[chat.chatId]?.count ?? 0, updatedAt: chat.updatedAt,
                contextUsageRatio: chat.contextUsageRatio, status: last.role == .assistant ? .replied : .idle)
            if let index { summaries[index] = summary } else { summaries.append(summary) }
        }
        self.executor = executor
        self.hostId = seed.hostId
        self.hostLabel = seed.hostLabel
        self.daemonBuild = seed.daemonBuild
        self.leaseEpoch = initialLeaseEpoch
        self.spaces = seed.spaces
        self.bots = seed.bots
        self.chats = summaries
        self.transcripts = merged
        self.inbox = seed.inbox
        self.approvals = seed.approvals
        self.modelsCatalog = seed.modelsCatalog
    }

    public func updateLeaseEpoch(_ epoch: Int) {
        if epoch > leaseEpoch {
            leaseEpoch = epoch
        }
    }

    public func dispatch(_ request: RPCRequest, context: PeerAccessContext) async -> RPCResponse {
        if ScopedHostWorkloads.methods.contains(request.method) {
            guard let scopedWorkloads else {
                return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "scoped_workloads_disabled"))
            }
            return await scopedWorkloads.dispatch(request, context: context)
        }
        if scopedWorkloads != nil && executor == nil && ["chat.send", "chat.stop", "chats.create", "approval.decide", "handoff.transfer"].contains(request.method) {
            return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "live_write_denied"))
        }
        guard context.capabilityTier.allows(rpcMethod: request.method, isLocalTrusted: context.isLocalTrusted) else {
            return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "capability_denied:\(request.method)"))
        }

        guard !Task.isCancelled else {
            return RPCResponse(id: request.id, error: RPCError(code: -32800, message: "cancelled"))
        }
        // A live host exposes only the narrow chat write surface, even over its local socket.
        if executor != nil {
            if ["approval.decide", "handoff.transfer"].contains(request.method) {
                return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "live_write_denied"))
            }
            if ["chat.send", "chat.stop", "chats.create"].contains(request.method),
               context.capabilityTier != .operatorTier {
                return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "capability_denied:\(request.method)"))
            }
        }

        do {
            switch request.method {
            case "status.get":
                let visibleSpaces = spaces
                    .filter { context.policy.allows(spaceId: $0.spaceId) }
                    .map(\.spaceId)
                let visibleApprovals = approvals.filter { context.policy.allows(spaceId: $0.spaceId) }
                let activeTurns = executor == nil
                    ? inbox.filter { context.policy.allows(spaceId: $0.spaceId) && $0.state == .working }.count
                    : activeReplies.keys.filter { id in
                        chats.contains { $0.chatId == id && context.policy.allows(spaceId: $0.spaceId) }
                    }.count
                let summary = HostStatusSummary(
                    hostId: hostId,
                    hostLabel: hostLabel,
                    daemonBuild: daemonBuild,
                    rpcVersion: RelayConstants.rpcProtocolVersion,
                    leaseEpoch: leaseEpoch,
                    allowedSpaces: visibleSpaces,
                    capabilityTier: context.capabilityTier,
                    activeTurnCount: activeTurns,
                    needsApprovalCount: visibleApprovals.count
                )
                return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(summary))

            case "spaces.list":
                let filtered = spaces
                    .filter { context.policy.allows(spaceId: $0.spaceId) }
                    .map { SpaceSummary(spaceId: $0.spaceId, name: $0.name, isRemoteAllowed: true, defaultDenied: $0.defaultDenied, botCount: $0.botCount) }
                return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(filtered))

            case "bots.list":
                let spaceId = request.params["spaceId"]?.stringValue ?? "create-something"
                guard context.policy.allows(spaceId: spaceId) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "space_denied:\(spaceId)"))
                }
                let filtered = bots.filter { $0.spaceId == spaceId }
                return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(filtered))

            case "chats.list":
                let spaceId = request.params["spaceId"]?.stringValue ?? "create-something"
                guard context.policy.allows(spaceId: spaceId) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "space_denied:\(spaceId)"))
                }
                let filtered = chats.filter { $0.spaceId == spaceId }
                return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(filtered))

            case "chats.create":
                guard let spaceId = request.params["spaceId"]?.stringValue,
                      let botId = request.params["botId"]?.stringValue else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "invalid_params"))
                }
                guard context.policy.allows(spaceId: spaceId) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "space_denied:\(spaceId)"))
                }
                if executor != nil, RelayConstants.defaultDeniedSpaces.contains(spaceId) {
                    return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "live_bot_denied"))
                }
                guard let bot = bots.first(where: { $0.botId == botId && $0.spaceId == spaceId }) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32004, message: "bot_not_found"))
                }
                let requestedTitle = request.params["title"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
                let title: String
                if let requestedTitle, !requestedTitle.isEmpty {
                    guard requestedTitle.utf8.count <= 120,
                          !requestedTitle.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains) else {
                        return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "invalid_title"))
                    }
                    title = requestedTitle
                } else {
                    title = "New \(bot.name) chat"
                }
                var seq = 1
                var candidate = "chat_\(botId)_\(seq)"
                while chats.contains(where: { $0.chatId == candidate }) || transcripts[candidate] != nil {
                    seq += 1
                    candidate = "chat_\(botId)_\(seq)"
                }
                let now = Int64(Date().timeIntervalSince1970 * 1000)
                let created = ChatSummary(
                    chatId: candidate,
                    spaceId: spaceId,
                    botId: botId,
                    title: title,
                    turnCount: 0,
                    updatedAt: now,
                    contextUsageRatio: 0,
                    status: .idle
                )
                chats.append(created)
                transcripts[candidate] = []
                return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(created))

            case "models.list":
                return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(modelsCatalog))

            case "chats.history":
                guard let chatId = request.params["chatId"]?.stringValue,
                      let chat = chats.first(where: { $0.chatId == chatId }) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32004, message: "chat_not_found"))
                }
                guard context.policy.allows(spaceId: chat.spaceId) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "space_denied:\(chat.spaceId)"))
                }
                let turns = transcripts[chatId] ?? []
                if history != nil && !context.isLocalTrusted {
                    // Reserve room for the JSON-RPC envelope and base64 expansion. The
                    // notice is presentation-only and never enters the bot's context.
                    var remaining = 180 * 1024
                    var start = turns.endIndex
                    let encoder = JSONEncoder()
                    for turn in turns.reversed() {
                        guard turn.markdown.utf8.count <= remaining else { break }
                        remaining -= try encoder.encode(turn).count + 1
                        guard remaining >= 0 else { break }
                        start -= 1
                    }
                    if start > 0 {
                        guard start < turns.endIndex else {
                            return RPCResponse(id: request.id, error: RPCError(code: -32013, message: "response_too_large"))
                        }
                        let notice = ChatTurn(id: "history-window-\(start)", role: .system,
                            markdown: "Showing recent messages. Earlier messages are stored on the Mac.",
                            createdAt: turns[start].createdAt)
                        return RPCResponse(id: request.id, result: try JSONValue.fromEncodable([notice] + turns[start...]))
                    }
                } else if !context.isLocalTrusted {
                    // Bound work before converting a large archive to a JSON value.
                    var remaining = 192 * 1024
                    for turn in turns {
                        remaining -= turn.markdown.utf8.count + turn.id.utf8.count + 32
                        if remaining < 0 {
                            return RPCResponse(id: request.id, error: RPCError(code: -32013, message: "response_too_large"))
                        }
                    }
                }
                return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(turns))

            case "inbox.list":
                let filtered = inbox.filter { context.policy.allows(spaceId: $0.spaceId) }
                let visibleApprovals = approvals.filter { context.policy.allows(spaceId: $0.spaceId) }
                let payload = InboxListResult(entries: filtered, approvals: visibleApprovals)
                return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(payload))

            case "chat.send":
                guard let spaceId = request.params["spaceId"]?.stringValue,
                      let botId = request.params["botId"]?.stringValue,
                      let text = request.params["text"]?.stringValue,
                      !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "invalid_params"))
                }
                guard context.policy.allows(spaceId: spaceId) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "space_denied:\(spaceId)"))
                }
                let chatId = request.params["chatId"]?.stringValue ?? "chat_\(botId)_1"
                let modelOverride: ModelPreference?
                if let rawOverride = request.params["modelOverride"] {
                    guard let decoded = try? rawOverride.decode(ModelPreference.self), decoded.isValid() else {
                        return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "invalid_model_override"))
                    }
                    modelOverride = decoded
                } else {
                    modelOverride = nil
                }
                if let executor {
                    return await sendLive(request, context: context, executor: executor,
                                          spaceId: spaceId, botId: botId, chatId: chatId,
                                          text: text, modelOverride: modelOverride)
                }
                let now = Int64(Date().timeIntervalSince1970 * 1000)
                let userTurn = ChatTurn(role: .user, markdown: text, createdAt: now)
                let modelTag = modelOverride.map { " · \($0.summaryLabel)" } ?? ""
                let replyText = "[\(hostLabel) · \(botId)\(modelTag)] Received via E2EE `substrate-rpc/v1`: \(text)"
                let assistantTurn = ChatTurn(role: .assistant, markdown: replyText, createdAt: now + 50)
                var history = transcripts[chatId] ?? []
                history.append(userTurn)
                history.append(assistantTurn)
                transcripts[chatId] = history
                if let idx = chats.firstIndex(where: { $0.chatId == chatId }) {
                    let old = chats[idx]
                    let updatedTitle = old.turnCount == 0 ? String(text.prefix(64)) : old.title
                    chats[idx] = ChatSummary(
                        chatId: old.chatId,
                        spaceId: old.spaceId,
                        botId: old.botId,
                        title: updatedTitle,
                        turnCount: history.count,
                        updatedAt: now + 50,
                        contextUsageRatio: min(0.95, old.contextUsageRatio + 0.03),
                        status: .replied
                    )
                }
                if !chats.contains(where: { $0.chatId == chatId }) {
                    chats.append(ChatSummary(chatId: chatId, spaceId: spaceId, botId: botId,
                        title: String(text.prefix(64)), turnCount: history.count, updatedAt: now + 50,
                        contextUsageRatio: 0.03, status: .replied))
                }
                cancelledChats.remove(chatId)
                return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(assistantTurn))

            case "chat.stop":
                guard let chatId = request.params["chatId"]?.stringValue,
                      let chat = chats.first(where: { $0.chatId == chatId }) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32004, message: "chat_not_found"))
                }
                guard context.policy.allows(spaceId: chat.spaceId) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "space_denied:\(chat.spaceId)"))
                }
                if executor != nil {
                    guard !RelayConstants.defaultDeniedSpaces.contains(chat.spaceId),
                          bots.contains(where: { $0.botId == chat.botId && $0.spaceId == chat.spaceId }),
                          request.params["botId"]?.stringValue.map({ $0 == chat.botId }) ?? true,
                          request.params["spaceId"]?.stringValue.map({ $0 == chat.spaceId }) ?? true else {
                        return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "live_chat_denied"))
                    }
                    cancelReply(chatId)
                }
                cancelledChats.insert(chatId)
                return RPCResponse(id: request.id, result: .object(["stopped": .bool(true), "chatId": .string(chatId)]))

            case "approval.decide":
                guard let ticketId = request.params["ticketId"]?.stringValue,
                      let revisionDigest = request.params["revisionDigest"]?.stringValue,
                      let approved = request.params["approved"]?.boolValue else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "invalid_params"))
                }
                guard let idx = approvals.firstIndex(where: { $0.ticketId == ticketId }) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32004, message: "ticket_not_found"))
                }
                let ticket = approvals[idx]
                guard context.policy.allows(spaceId: ticket.spaceId) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "space_denied:\(ticket.spaceId)"))
                }
                guard ticket.revisionDigest == revisionDigest else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32009, message: "revision_digest_mismatch"))
                }
                approvals.remove(at: idx)
                inbox.removeAll { $0.chatId == ticket.chatId && $0.state == .needsApproval }
                return RPCResponse(
                    id: request.id,
                    result: .object([
                        "ticketId": .string(ticketId),
                        "approved": .bool(approved),
                        "revisionDigest": .string(revisionDigest)
                    ])
                )

            case "handoff.transfer":
                if let bundleVal = request.params["bundle"] {
                    let bundle = try bundleVal.decode(ThreadHandoffBundle.self)
                    guard context.policy.allows(spaceId: bundle.spaceId) else {
                        return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "space_denied:\(bundle.spaceId)"))
                    }
                    do {
                        try bundle.validate()
                    } catch let err as ThreadHandoffError {
                        switch err {
                        case .digestMismatch:
                            return RPCResponse(id: request.id, error: RPCError(code: -32009, message: "handoff_digest_mismatch"))
                        case .tooManyTurns:
                            return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "handoff_too_many_turns"))
                        case .payloadTooLarge:
                            return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "handoff_payload_too_large"))
                        case .invalidSpaceId:
                            return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "invalid_space_id"))
                        }
                    }
                    let now = Int64(Date().timeIntervalSince1970 * 1000)
                    let title = bundle.turns.first?.markdown.prefix(64).description ?? "Handed off chat"
                    let summary = ChatSummary(
                        chatId: bundle.chatId,
                        spaceId: bundle.spaceId,
                        botId: bundle.botId,
                        title: title,
                        turnCount: bundle.turns.count,
                        updatedAt: now,
                        contextUsageRatio: min(0.95, Double(bundle.turns.count) / 64.0),
                        status: .replied
                    )
                    if let idx = chats.firstIndex(where: { $0.chatId == bundle.chatId }) {
                        chats[idx] = summary
                    } else {
                        chats.append(summary)
                    }
                    transcripts[bundle.chatId] = bundle.turns
                    let botName = bots.first(where: { $0.botId == bundle.botId })?.name ?? bundle.botId
                    inbox.append(
                        InboxEntry(
                            id: "hoff_\(bundle.handoffId)",
                            spaceId: bundle.spaceId,
                            botId: bundle.botId,
                            botName: botName,
                            chatId: bundle.chatId,
                            state: .replied,
                            updatedAt: now,
                            unread: true,
                            summary: "Transferred from \(bundle.sourceHostId)"
                        )
                    )
                    return RPCResponse(
                        id: request.id,
                        result: .object([
                            "accepted": .bool(true),
                            "handoffId": .string(bundle.handoffId),
                            "spaceId": .string(bundle.spaceId),
                            "chatId": .string(bundle.chatId),
                            "turnCount": .int(bundle.turns.count),
                            "contentDigestSHA256": .string(bundle.contentDigestSHA256)
                        ])
                    )
                }
                guard let spaceId = request.params["spaceId"]?.stringValue else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "invalid_params"))
                }
                guard context.policy.allows(spaceId: spaceId) else {
                    return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "space_denied:\(spaceId)"))
                }
                return RPCResponse(id: request.id, result: .object(["accepted": .bool(true), "spaceId": .string(spaceId)]))

            case "lan.hint":
                return RPCResponse(id: request.id, result: .object(["available": .bool(false)]))

            default:
                return RPCResponse(id: request.id, error: RPCError(code: -32601, message: "method_not_found:\(request.method)"))
            }
        } catch {
            return RPCResponse(id: request.id, error: RPCError(code: -32603, message: "internal_error"))
        }
    }

    /// Called by the transport when a peer leaves or loses its policy grant.
    public func cancelSession(_ sessionId: String) {
        let chatIds = activeReplies.filter { $0.value.sessionId == sessionId }.map(\.key)
        for chatId in chatIds { cancelReply(chatId) }
    }

    private func cancelReply(_ chatId: String) {
        activeReplies.removeValue(forKey: chatId)?.task.cancel()
        updateChat(chatId, status: .idle)
    }

    private func updateChat(_ chatId: String, status: BotAvailability) {
        guard let index = chats.firstIndex(where: { $0.chatId == chatId }) else { return }
        let old = chats[index]
        chats[index] = ChatSummary(chatId: old.chatId, spaceId: old.spaceId, botId: old.botId,
            title: old.title, turnCount: transcripts[chatId]?.count ?? 0,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000),
            contextUsageRatio: old.contextUsageRatio, status: status)
    }

    private func persist(_ chatId: String) throws {
        guard let history, let chat = chats.first(where: { $0.chatId == chatId }) else { return }
        let liveTurns = (transcripts[chatId] ?? []).dropFirst(archiveCounts[chatId] ?? 0)
        try history.save(LiveConversation(chat: chat, turns: Array(liveTurns)))
    }

    private func sendLive(_ request: RPCRequest, context: PeerAccessContext,
                          executor: any LiveBotExecutor, spaceId: String, botId: String,
                          chatId: String, text: String, modelOverride: ModelPreference?) async -> RPCResponse {
        guard text.utf8.count <= 32 * 1024 else {
            return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "message_too_large"))
        }
        guard !RelayConstants.defaultDeniedSpaces.contains(spaceId),
              context.policy.allows(spaceId: spaceId),
              bots.contains(where: { $0.botId == botId && $0.spaceId == spaceId }) else {
            return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "live_bot_denied"))
        }
        if let chat = chats.first(where: { $0.chatId == chatId }) {
            guard chat.spaceId == spaceId && chat.botId == botId else {
                return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "bot_chat_mismatch"))
            }
        } else {
            guard chatId == "chat_\(botId)_1" else {
                return RPCResponse(id: request.id, error: RPCError(code: -32004, message: "chat_not_found"))
            }
        }
        guard activeReplies[chatId] == nil else {
            return RPCResponse(id: request.id, error: RPCError(code: -32010, message: "chat_busy"))
        }
        let effectiveModel = modelOverride ?? modelsCatalog.preference(spaceId: spaceId, botId: botId)
        guard effectiveModel.isValid() else {
            return RPCResponse(id: request.id, error: RPCError(code: -32602, message: "invalid_model_override"))
        }
        guard modelsCatalog.supportedLiveProviders.contains(effectiveModel.provider) else {
            return RPCResponse(id: request.id, error: RPCError(code: -32003, message: "unsupported_model_provider:\(effectiveModel.provider.rawValue)"))
        }
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let prior = chats.first { $0.chatId == chatId }
        if prior == nil {
            chats.append(ChatSummary(chatId: chatId, spaceId: spaceId, botId: botId,
                title: String(text.prefix(64)), turnCount: 0, updatedAt: now,
                contextUsageRatio: 0, status: .working))
        } else if let idx = chats.firstIndex(where: { $0.chatId == chatId }), chats[idx].turnCount == 0 {
            let old = chats[idx]
            chats[idx] = ChatSummary(chatId: old.chatId, spaceId: old.spaceId, botId: old.botId,
                title: String(text.prefix(64)), turnCount: 0, updatedAt: now,
                contextUsageRatio: 0, status: .working)
        }
        transcripts[chatId, default: []].append(ChatTurn(role: .user, markdown: text, createdAt: now))
        updateChat(chatId, status: .working)
        do {
            try persist(chatId)
        } catch {
            transcripts[chatId]?.removeLast()
            if let prior, let index = chats.firstIndex(where: { $0.chatId == chatId }) {
                chats[index] = prior
            } else {
                chats.removeAll { $0.chatId == chatId }
                transcripts.removeValue(forKey: chatId)
            }
            return RPCResponse(id: request.id, error: RPCError(code: -32014, message: "history_write_failed"))
        }
        let turns = transcripts[chatId] ?? []
        let token = UUID()
        let task = Task {
            try await executor.reply(spaceId: spaceId, botId: botId, turns: turns, modelOverride: effectiveModel)
        }
        activeReplies[chatId] = ActiveReply(token: token, sessionId: context.sessionId, task: task)
        do {
            let reply = try await withTaskCancellationHandler {
                try await task.value
            } onCancel: {
                task.cancel()
            }
            // A cancelled executor may still return. Never publish its late completion.
            guard activeReplies[chatId]?.token == token, !task.isCancelled, !Task.isCancelled else {
                throw CancellationError()
            }
            let turn = ChatTurn(role: .assistant, markdown: reply,
                                createdAt: Int64(Date().timeIntervalSince1970 * 1000))
            transcripts[chatId, default: []].append(turn)
            activeReplies.removeValue(forKey: chatId)
            updateChat(chatId, status: .replied)
            do {
                try persist(chatId)
            } catch {
                transcripts[chatId]?.removeLast()
                updateChat(chatId, status: .idle)
                return RPCResponse(id: request.id, error: RPCError(code: -32014, message: "reply_not_saved"))
            }
            return RPCResponse(id: request.id, result: try JSONValue.fromEncodable(turn))
        } catch {
            if activeReplies[chatId]?.token == token {
                activeReplies.removeValue(forKey: chatId)
                updateChat(chatId, status: .idle)
            }
            let cancelled = error is CancellationError || task.isCancelled || Task.isCancelled
            return RPCResponse(id: request.id, error: RPCError(code: cancelled ? -32800 : -32603,
                message: cancelled ? "cancelled" : "executor_failed"))
        }
    }
}

public struct InboxListResult: Codable, Sendable, Equatable {
    public let entries: [InboxEntry]
    public let approvals: [ApprovalTicket]

    public init(entries: [InboxEntry], approvals: [ApprovalTicket]) {
        self.entries = entries
        self.approvals = approvals
    }
}

#if os(macOS)
public enum UnixSocketError: Error, Sendable, Equatable {
    case pathTooLong
    case unsafeExistingFile
    case socketFailed(Int32)
    case bindFailed(Int32)
    case listenFailed(Int32)
    case connectFailed(Int32)
    case invalidResponse
}

public actor UnixSocketDaemonServer {
    public let socketPath: String
    private let dispatcher: HostRpcDispatcher
    private var listenFD: Int32 = -1
    private var running = false
    private var acceptTask: Task<Void, Never>?

    public init(socketPath: String, dispatcher: HostRpcDispatcher) {
        self.socketPath = socketPath
        self.dispatcher = dispatcher
    }

    public func start() throws {
        guard !running else { return }
        let url = URL(fileURLWithPath: socketPath)
        let parentDir = url.deletingLastPathComponent().path

        try FileManager.default.createDirectory(
            atPath: parentDir,
            withIntermediateDirectories: true,
            attributes: [.posixPermissions: 0o700]
        )
        _ = chmod(parentDir, 0o700)

        var st = stat()
        if lstat(socketPath, &st) == 0 {
            let mode = st.st_mode & S_IFMT
            guard mode == S_IFSOCK else {
                throw UnixSocketError.unsafeExistingFile
            }
            guard unlink(socketPath) == 0 else {
                throw UnixSocketError.unsafeExistingFile
            }
        }

        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else {
            throw UnixSocketError.socketFailed(errno)
        }

        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let pathBytes = Array(socketPath.utf8)
        let maxPathLen = MemoryLayout.size(ofValue: addr.sun_path)
        guard pathBytes.count < maxPathLen else {
            close(fd)
            throw UnixSocketError.pathTooLong
        }
        withUnsafeMutableBytes(of: &addr.sun_path) { rawBuf in
            for (index, byte) in pathBytes.enumerated() {
                rawBuf[index] = byte
            }
            rawBuf[pathBytes.count] = 0
        }

        let addrLen = socklen_t(MemoryLayout<sockaddr_un>.size)
        let bindResult = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
                bind(fd, sockPtr, addrLen)
            }
        }
        guard bindResult == 0 else {
            let err = errno
            close(fd)
            throw UnixSocketError.bindFailed(err)
        }

        _ = chmod(socketPath, 0o600)

        guard listen(fd, 16) == 0 else {
            let err = errno
            close(fd)
            _ = unlink(socketPath)
            throw UnixSocketError.listenFailed(err)
        }

        listenFD = fd
        running = true

        let capturedFD = fd
        let capturedDispatcher = dispatcher
        acceptTask = Task.detached { [weak self] in
            while true {
                var clientAddr = sockaddr_un()
                var clientLen = socklen_t(MemoryLayout<sockaddr_un>.size)
                let clientFD = withUnsafeMutablePointer(to: &clientAddr) { ptr in
                    ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
                        accept(capturedFD, sockPtr, &clientLen)
                    }
                }
                if clientFD < 0 {
                    break
                }
                let stillRunning = await self?.isRunning() ?? false
                if !stillRunning {
                    close(clientFD)
                    break
                }
                await Self.handleClient(fd: clientFD, dispatcher: capturedDispatcher)
            }
        }
    }

    public func isRunning() -> Bool {
        running
    }

    public func stop() async {
        guard running else { return }
        running = false
        let fd = listenFD
        listenFD = -1
        if fd >= 0 {
            _ = shutdown(fd, SHUT_RDWR)
            close(fd)
        }
        // Wake blocking accept() on macOS via benign self-connect if needed.
        _ = try? Self.wakeSocket(path: socketPath)
        await acceptTask?.value
        acceptTask = nil

        var st = stat()
        if lstat(socketPath, &st) == 0 && (st.st_mode & S_IFMT) == S_IFSOCK {
            _ = unlink(socketPath)
        }
    }

    private static func wakeSocket(path: String) throws {
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else { return }
        defer { close(fd) }
        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: addr.sun_path) else { return }
        withUnsafeMutableBytes(of: &addr.sun_path) { raw in
            for (i, b) in bytes.enumerated() { raw[i] = b }
            raw[bytes.count] = 0
        }
        _ = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
                connect(fd, sockPtr, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
    }

    private static func handleClient(fd: Int32, dispatcher: HostRpcDispatcher) async {
        defer { close(fd) }
        var buffer = Data()
        var chunk = [UInt8](repeating: 0, count: 4096)

        while true {
            let n = read(fd, &chunk, chunk.count)
            if n <= 0 {
                break
            }
            buffer.append(contentsOf: chunk[0..<n])
            if buffer.count > RelayConstants.maxCipherFrameBytes {
                let err = RPCResponse(id: "unknown", error: RPCError(code: -32013, message: "request_too_large"))
                writeLine(fd: fd, response: err)
                break
            }
            if let newlineIdx = buffer.firstIndex(of: 0x0A) {
                let lineData = buffer[buffer.startIndex..<newlineIdx]
                let response: RPCResponse
                if let req = try? JSONDecoder().decode(RPCRequest.self, from: Data(lineData)) {
                    response = await dispatcher.dispatch(req, context: .localTrusted)
                } else {
                    response = RPCResponse(id: "unknown", error: RPCError(code: -32700, message: "parse_error"))
                }
                writeLine(fd: fd, response: response)
                break
            }
        }
    }

    private static func writeLine(fd: Int32, response: RPCResponse) {
        guard var data = try? JSONEncoder().encode(response) else { return }
        data.append(0x0A)
        data.withUnsafeBytes { raw in
            guard let base = raw.baseAddress else { return }
            var total = 0
            while total < data.count {
                let written = write(fd, base.advanced(by: total), data.count - total)
                if written <= 0 { break }
                total += written
            }
        }
    }
}

public enum UnixSocketClient {
    public static func sendRequest(socketPath: String, request: RPCRequest) throws -> RPCResponse {
        let fd = socket(AF_UNIX, SOCK_STREAM, 0)
        guard fd >= 0 else {
            throw UnixSocketError.socketFailed(errno)
        }
        defer { close(fd) }

        var addr = sockaddr_un()
        addr.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(socketPath.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: addr.sun_path) else {
            throw UnixSocketError.pathTooLong
        }
        withUnsafeMutableBytes(of: &addr.sun_path) { raw in
            for (i, b) in bytes.enumerated() { raw[i] = b }
            raw[bytes.count] = 0
        }

        let rc = withUnsafePointer(to: &addr) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
                connect(fd, sockPtr, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        guard rc == 0 else {
            throw UnixSocketError.connectFailed(errno)
        }

        var payload = try JSONEncoder().encode(request)
        payload.append(0x0A)
        payload.withUnsafeBytes { raw in
            guard let base = raw.baseAddress else { return }
            var total = 0
            while total < payload.count {
                let written = write(fd, base.advanced(by: total), payload.count - total)
                if written <= 0 { break }
                total += written
            }
        }

        var responseData = Data()
        var chunk = [UInt8](repeating: 0, count: 4096)
        while true {
            let n = read(fd, &chunk, chunk.count)
            if n <= 0 { break }
            responseData.append(contentsOf: chunk[0..<n])
            if let newlineIdx = responseData.firstIndex(of: 0x0A) {
                let line = Data(responseData[responseData.startIndex..<newlineIdx])
                return try JSONDecoder().decode(RPCResponse.self, from: line)
            }
        }
        throw UnixSocketError.invalidResponse
    }
}
#endif
