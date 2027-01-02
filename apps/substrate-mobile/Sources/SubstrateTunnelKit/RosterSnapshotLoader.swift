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

private struct RawSpaceProfile: Decodable {
    let id: String
    let name: String
    let role: String?
    let model: String?
}

private struct RawSpaceOverview: Decodable {
    let id: String
    let name: String
    let members: [RawSpaceProfile]
}

private struct RawModelAssignment: Decodable {
    let provider: String?
    let model: String?
    let effort: String?
}

private struct RawBotModelOverride: Decodable {
    let bot_id: String
    let assignment: RawModelAssignment
}

private struct RawBotModelsFile: Decodable {
    let default_assignment: RawModelAssignment?
    let overrides: [RawBotModelOverride]?
}

public enum RosterSnapshotLoader {
    /// Strictly read-only loader for Substrate Blood's `.cs-fleet/`, `.substrate-blood/`,
    /// and optional verified Business Spaces (`~/Library/Application Support/Substrate Blood Spaces/`).
    /// Keeps `webflow` Space strictly local-only and denied remotely by default.
    public static func load(
        rosterDir: URL,
        spacesDir: URL? = nil,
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
        var defaultModelPreference = ModelPreference(provider: .codex, model: "", effort: .defaultLevel)
        var botModelDefaults: [String: ModelPreference] = [:]

        let stateDir = rosterDir.appendingPathComponent(".substrate-blood", isDirectory: true)
        if let parsedModels = loadBotModelsFile(from: stateDir.appendingPathComponent("bot-models-v1.json")) {
            if let def = parsedModels.defaultPreference { defaultModelPreference = def }
            for (botId, pref) in parsedModels.overrides {
                botModelDefaults[botId] = pref
                botModelDefaults["create-something:\(botId)"] = pref
            }
        }

        for raw in rawBots {
            botNameById[raw.id] = raw.name
            let effectiveModel = botModelDefaults["create-something:\(raw.id)"]?.modelDisplayName
                ?? raw.agent
                ?? defaultModelPreference.modelDisplayName
            bots.append(
                BotSummary(
                    spaceId: "create-something",
                    botId: raw.id,
                    name: raw.name,
                    roleTitle: (raw.paused == true) ? "Paused" : "Specialist",
                    modelLabel: effectiveModel,
                    status: .idle,
                    unreadCount: 0
                )
            )
        }

        var chats: [ChatSummary] = []
        var transcripts: [String: [ChatTurn]] = [:]
        var inbox: [InboxEntry] = []

        loadArchives(
            stateDir: stateDir,
            spaceId: "create-something",
            validBotIds: Set(botNameById.keys),
            nowMs: nowMs,
            chats: &chats,
            transcripts: &transcripts
        )

        if let files = try? fm.contentsOfDirectory(at: stateDir, includingPropertiesForKeys: nil), !files.isEmpty {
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

        var spaces = [
            SpaceSummary(
                spaceId: "create-something",
                name: "CREATE SOMETHING",
                isRemoteAllowed: true,
                defaultDenied: false,
                botCount: bots.count
            )
        ]

        // Load SHA-256 verified Business Spaces (e.g., workway-construction, half-dozen, shivworks-game)
        // using the exact verification contract from Substrate Blood's `migrate_space.blood`.
        if let spacesDir,
           (try? spacesDir.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) != true,
           let entries = try? fm.contentsOfDirectory(at: spacesDir, includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey]) {
            for entry in entries.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
                let id = entry.lastPathComponent
                guard SpaceRemotePolicy.isValidSpaceId(id),
                      id != "create-something",
                      !RelayConstants.defaultDeniedSpaces.contains(id),
                      let values = try? entry.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey]),
                      values.isDirectory == true,
                      values.isSymbolicLink != true else { continue }

                let spaceJSON = entry.appendingPathComponent("space.json")
                let spaceSHA = entry.appendingPathComponent("space.sha256")
                guard (try? spaceJSON.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false,
                      (try? spaceSHA.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false,
                      let rawData = try? Data(contentsOf: spaceJSON),
                      rawData.count <= 16 * 1024 * 1024,
                      let expectedDigest = try? String(contentsOf: spaceSHA, encoding: .utf8)
                        .trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
                      expectedDigest.count == 64 else { continue }

                let actualDigest = SHA256.hash(data: rawData).map { String(format: "%02x", $0) }.joined()
                guard actualDigest == expectedDigest,
                      let overview = try? JSONDecoder().decode(RawSpaceOverview.self, from: rawData),
                      overview.id == id,
                      !overview.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                      !overview.members.isEmpty else { continue }

                let spaceStateDir = entry.appendingPathComponent("state", isDirectory: true)
                var spaceDefaultModel = defaultModelPreference
                if let spaceModels = loadBotModelsFile(from: spaceStateDir.appendingPathComponent("bot-models-v1.json")) {
                    if let def = spaceModels.defaultPreference { spaceDefaultModel = def }
                    for (botId, pref) in spaceModels.overrides {
                        botModelDefaults["\(id):\(botId)"] = pref
                    }
                }

                var spaceBotIds = Set<String>()
                var addedCount = 0
                for member in overview.members {
                    guard !member.id.isEmpty, !member.name.isEmpty, spaceBotIds.insert(member.id).inserted else { continue }
                    if botModelDefaults["\(id):\(member.id)"] == nil,
                       let memberModel = member.model, !memberModel.isEmpty {
                        botModelDefaults["\(id):\(member.id)"] = inferPreference(modelString: memberModel, fallback: spaceDefaultModel)
                    }
                    let modelPref = botModelDefaults["\(id):\(member.id)"] ?? spaceDefaultModel
                    let role = member.role?.trimmingCharacters(in: .whitespacesAndNewlines)
                    bots.append(
                        BotSummary(
                            spaceId: id,
                            botId: member.id,
                            name: member.name,
                            roleTitle: (role?.isEmpty == false ? role! : "Specialist"),
                            modelLabel: modelPref.modelDisplayName,
                            status: .idle,
                            unreadCount: 0
                        )
                    )
                    addedCount += 1
                }
                guard addedCount > 0 else { continue }

                spaces.append(
                    SpaceSummary(
                        spaceId: id,
                        name: overview.name,
                        isRemoteAllowed: true,
                        defaultDenied: false,
                        botCount: addedCount
                    )
                )

                loadArchives(
                    stateDir: spaceStateDir,
                    spaceId: id,
                    validBotIds: spaceBotIds,
                    nowMs: nowMs,
                    chats: &chats,
                    transcripts: &transcripts
                )
            }
        }

        spaces.append(
            SpaceSummary(
                spaceId: "webflow",
                name: "Webflow Marketplace",
                isRemoteAllowed: false,
                defaultDenied: true,
                botCount: 0
            )
        )

        let catalog = HostModelsCatalog(
            defaultPreference: defaultModelPreference,
            botDefaults: botModelDefaults,
            availableModels: HostModelsCatalog.standardOptions,
            supportedLiveProviders: [.codex]
        )

        return HostBackendSeed(
            hostId: hostId,
            hostLabel: hostLabel,
            daemonBuild: "0.1.0-build212-parity",
            spaces: spaces,
            bots: bots,
            chats: chats,
            transcripts: transcripts,
            inbox: inbox,
            approvals: [],
            modelsCatalog: catalog
        )
    }

    private static func loadArchives(
        stateDir: URL,
        spaceId: String,
        validBotIds: Set<String>,
        nowMs: Int64,
        chats: inout [ChatSummary],
        transcripts: inout [String: [ChatTurn]]
    ) {
        let fm = FileManager.default
        guard let files = try? fm.contentsOfDirectory(at: stateDir, includingPropertiesForKeys: nil) else { return }
        for file in files.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
            let name = file.lastPathComponent
            guard name.hasPrefix("fleet-chats-"), name.hasSuffix(".json"), name.count > 17 else { continue }
            let botId = String(name.dropFirst("fleet-chats-".count).dropLast(".json".count))
            guard validBotIds.contains(botId),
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
                    spaceId: spaceId,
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
    }

    private static func loadBotModelsFile(from url: URL) -> (defaultPreference: ModelPreference?, overrides: [String: ModelPreference])? {
        guard (try? url.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false,
              let data = try? Data(contentsOf: url),
              data.count <= 65_536,
              let raw = try? JSONDecoder().decode(RawBotModelsFile.self, from: data) else {
            return nil
        }
        let defaultPref = raw.default_assignment.flatMap(decodeAssignment)
        var overrides: [String: ModelPreference] = [:]
        for item in raw.overrides ?? [] {
            guard !item.bot_id.isEmpty, let pref = decodeAssignment(item.assignment) else { continue }
            overrides[item.bot_id] = pref
        }
        return (defaultPref, overrides)
    }

    private static func decodeAssignment(_ raw: RawModelAssignment) -> ModelPreference? {
        let providerRaw = (raw.provider ?? "").lowercased()
        let provider: ModelProviderKind
        switch providerRaw {
        case "antigravity": provider = .antigravity
        case "codex": provider = .codex
        case "claude": provider = .claude
        default: return nil
        }
        let effortRaw = (raw.effort ?? "").lowercased()
        let effort = ReasoningEffortLevel(rawValue: effortRaw) ?? .high
        let pref = ModelPreference(provider: provider, model: raw.model ?? "", effort: effort)
        return pref.isValid() ? pref : nil
    }

    private static func inferPreference(modelString: String, fallback: ModelPreference) -> ModelPreference {
        let lower = modelString.lowercased()
        let provider: ModelProviderKind = lower.contains("claude") ? .claude
            : (lower.contains("gemini") ? .antigravity : .codex)
        let pref = ModelPreference(provider: provider, model: modelString, effort: fallback.effort)
        return pref.isValid() ? pref : fallback
    }
}
