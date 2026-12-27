enum LiveHistoryError: Error { case conflictingChat }

/// Only turns created on the live host. Roster archives remain read-only.
public struct LiveConversation: Codable, Sendable, Equatable {
    public let chat: ChatSummary
    public let turns: [ChatTurn]

    public init(chat: ChatSummary, turns: [ChatTurn]) {
        self.chat = chat
        self.turns = turns
    }
}

/// The dispatcher serializes updates. A failed save must leave the old record intact.
public protocol LiveHistoryStore: Sendable {
    func load() throws -> [LiveConversation]
    func save(_ conversation: LiveConversation) throws
}
