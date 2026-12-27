import CryptoKit
import Foundation

public enum ThreadHandoffError: Error, Sendable, Equatable {
    case tooManyTurns(Int)
    case payloadTooLarge(Int)
    case invalidSpaceId(String)
    case digestMismatch(expected: String, actual: String)
}

/// Deterministic, bounded cross-device conversation handoff bundle.
/// Mirrors Substrate Blood's continuation limits (32 turns, 81,920 serialized bytes).
public struct ThreadHandoffBundle: Codable, Sendable, Equatable {
    public static let maxTurns = 32
    public static let maxSerializedBytes = 81_920

    public let handoffId: String
    public let sourceHostId: String
    public let spaceId: String
    public let botId: String
    public let chatId: String
    public let turns: [ChatTurn]
    public let draft: String
    public let contentDigestSHA256: String

    private struct DigestMaterial: Encodable {
        let sourceHostId: String
        let spaceId: String
        let botId: String
        let chatId: String
        let turns: [ChatTurn]
        let draft: String
    }

    public init(
        handoffId: String = "hoff_\(E2EESessionCipher.randomBase64URL(byteCount: 8))",
        sourceHostId: String,
        spaceId: String,
        botId: String,
        chatId: String,
        turns: [ChatTurn],
        draft: String = "",
        contentDigestSHA256: String? = nil
    ) throws {
        self.handoffId = handoffId
        self.sourceHostId = sourceHostId
        self.spaceId = spaceId
        self.botId = botId
        self.chatId = chatId
        self.turns = turns
        self.draft = draft
        self.contentDigestSHA256 = try contentDigestSHA256 ?? Self.computeDigest(
            sourceHostId: sourceHostId,
            spaceId: spaceId,
            botId: botId,
            chatId: chatId,
            turns: turns,
            draft: draft
        )
    }

    public static func computeDigest(
        sourceHostId: String,
        spaceId: String,
        botId: String,
        chatId: String,
        turns: [ChatTurn],
        draft: String
    ) throws -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let canonical = try encoder.encode(
            DigestMaterial(
                sourceHostId: sourceHostId,
                spaceId: spaceId,
                botId: botId,
                chatId: chatId,
                turns: turns,
                draft: draft
            )
        )
        return SHA256.hash(data: canonical).map { String(format: "%02x", $0) }.joined()
    }

    public func validate() throws {
        guard SpaceRemotePolicy.isValidSpaceId(spaceId) else {
            throw ThreadHandoffError.invalidSpaceId(spaceId)
        }
        guard turns.count <= Self.maxTurns else {
            throw ThreadHandoffError.tooManyTurns(turns.count)
        }
        let encoded = try JSONEncoder().encode(self)
        guard encoded.count <= Self.maxSerializedBytes else {
            throw ThreadHandoffError.payloadTooLarge(encoded.count)
        }
        let computed = try Self.computeDigest(
            sourceHostId: sourceHostId,
            spaceId: spaceId,
            botId: botId,
            chatId: chatId,
            turns: turns,
            draft: draft
        )
        guard computed == contentDigestSHA256.lowercased() else {
            throw ThreadHandoffError.digestMismatch(expected: contentDigestSHA256.lowercased(), actual: computed)
        }
    }
}
