import CryptoKit
import Foundation

public enum RosterLoaderError: Error, Sendable, Equatable {
    case missingLibrary
    case checksumMismatch(expected: String, actual: String)
    case malformedLibrary
}

private struct RawLibraryBot: Decodable {
    let id: String
    let folder: String?
    let name: String
    let agent: String?
    let paused: Bool?
}

private struct RawFleetArchiveLine: Decodable {
    let id: Int
    let author: String
    let body: String
}

private struct RawFleetArchiveChat: Decodable {
    let id: String
    let lines: [RawFleetArchiveLine]
}

private struct RawFleetArchive: Decodable {
    let schema: Int
    let key: String?
    let revision: Int?
    let chats: [RawFleetArchiveChat]
}

private struct RawWorkspaceItem: Decodable {
    let key: String
    let id: String?
    let draft: String?
    let interrupted: Bool?
    let missing_thread: Bool?
}

private struct RawWorkspaceFile: Decodable {
    let revision: Int?
    let items: [RawWorkspaceItem]?
}

public enum RosterSnapshotLoader {
    /// Strictly read-only loader for Substrate Blood's `.cs-fleet/` and `.substrate-blood/` directories.
    /// Keeps `webflow` Space strictly local-only and denied remotely by default.
    public static func load(
        rosterDir: URL,
        hostId: String = "host_mac_studio",
        hostLabel: String = "Mac Studio"
    ) throws -> HostBackendSeed {
        let fm = FileManager.default
        let fleetDir = rosterDir.appendingPathComponent(".cs-fleet", isDirectory: true)
        let libraryURL = fleetDir.appendingPathComponent("library.json")
        guard fm.fileExists(atPath: libraryURL.path) else {
            throw RosterLoaderError.missingLibrary
        }

        let libraryData = try Data(contentsOf: libraryURL)

        let shaURL = fleetDir.appendingPathComponent("library.sha256")
        guard let expected = try? String(contentsOf: shaURL, encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines).lowercased(), expected.count == 64 else {
            throw RosterLoaderError.malformedLibrary
        }
        let actual = SHA256.hash(data: libraryData).map { String(format: "%02x", $0) }.joined()
        guard actual == expected else {
            throw RosterLoaderError.checksumMismatch(expected: expected, actual: actual)
        }

        guard let rawBots = try? JSONDecoder().decode([RawLibraryBot].self, from: libraryData), !rawBots.isEmpty else {
            throw RosterLoaderError.malformedLibrary
        }

        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        var bots: [BotSummary] = []
        var botNameById: [String: String] = [:]
        for raw in rawBots {
            botNameById[raw.id] = raw.name
            bots.append(
                BotSummary(
                    spaceId: "create-something",
                    botId: raw.id,
                    name: raw.name,
                    roleTitle: (raw.paused == true) ? "Paused" : "Specialist",
                    modelLabel: raw.agent ?? "Codex",
                    status: .idle,
                    unreadCount: 0
                )
            )
        }

        var chats: [ChatSummary] = []
        var transcripts: [String: [ChatTurn]] = [:]
        var inbox: [InboxEntry] = []

        let stateDir = rosterDir.appendingPathComponent(".substrate-blood", isDirectory: true)
        if let files = try? fm.contentsOfDirectory(at: stateDir, includingPropertiesForKeys: nil) {
            for file in files.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
                let name = file.lastPathComponent
                guard name.hasPrefix("fleet-chats-"), name.hasSuffix(".json"), name.count > 17 else { continue }
                let botId = String(name.dropFirst("fleet-chats-".count).dropLast(".json".count))
                guard botNameById[botId] != nil,
                      (try? file.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false,
                      let data = try? Data(contentsOf: file),
                      let archive = try? JSONDecoder().decode(RawFleetArchive.self, from: data),
                      archive.key == "fleet/\(botId)", archive.schema == 1 || archive.schema == 2 else {
                    continue
                }
                for rawChat in archive.chats {
                    var turns: [ChatTurn] = []
                    for (idx, line) in rawChat.lines.enumerated() {
                        let role: ChatRole = (idx % 2 == 0 && line.author.isEmpty) ? .user : .assistant
                        turns.append(
                            ChatTurn(
                                id: "\(rawChat.id)_\(line.id)",
                                role: role,
                                markdown: line.body,
                                createdAt: nowMs - Int64((rawChat.lines.count - idx) * 1000)
                            )
                        )
                    }
                    let title = turns.first?.markdown
                        .replacingOccurrences(of: "\n", with: " ")
                        .prefix(64)
                        .description ?? "Saved chat"
                    let chatSummary = ChatSummary(
                        chatId: rawChat.id,
                        spaceId: "create-something",
                        botId: botId,
                        title: title,
                        turnCount: turns.count,
                        updatedAt: nowMs,
                        contextUsageRatio: min(0.95, Double(turns.count) / 64.0),
                        status: .replied
                    )
                    chats.append(chatSummary)
                    transcripts[rawChat.id] = turns
                }
            }

            let workspaceURL = stateDir.appendingPathComponent("workspace-v1.json")
            if let wsData = try? Data(contentsOf: workspaceURL),
               let ws = try? JSONDecoder().decode(RawWorkspaceFile.self, from: wsData),
               let items = ws.items {
                for item in items where item.interrupted == true {
                    guard item.key.hasPrefix("fleet/") else { continue }
                    let botId = String(item.key.dropFirst("fleet/".count))
                    guard let botName = botNameById[botId] else { continue }
                    let chatId = (item.id?.isEmpty == false ? item.id : nil) ?? "chat_\(botId)"
                    inbox.append(
                        InboxEntry(
                            id: "ws_\(botId)",
                            spaceId: "create-something",
                            botId: botId,
                            botName: botName,
                            chatId: chatId,
                            state: .failed,
                            updatedAt: nowMs,
                            unread: true,
                            summary: "Interrupted draft recovered from local workspace"
                        )
                    )
                }
            }
        }

        let spaces = [
            SpaceSummary(
                spaceId: "create-something",
                name: "CREATE SOMETHING",
                isRemoteAllowed: true,
                defaultDenied: false,
                botCount: bots.count
            ),
            SpaceSummary(
                spaceId: "webflow",
                name: "Webflow Marketplace",
                isRemoteAllowed: false,
                defaultDenied: true,
                botCount: 0
            )
        ]

        return HostBackendSeed(
            hostId: hostId,
            hostLabel: hostLabel,
            daemonBuild: "0.1.0-phase1b-readonly-roster",
            spaces: spaces,
            bots: bots,
            chats: chats,
            transcripts: transcripts,
            inbox: inbox,
            approvals: []
        )
    }
}
