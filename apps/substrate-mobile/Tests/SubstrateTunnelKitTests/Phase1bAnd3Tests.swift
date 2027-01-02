import CryptoKit
import Foundation
import SubstrateTunnelKit
import Testing

@Test("RosterSnapshotLoader validates checksum, decodes v1/v2 archives, and keeps webflow local-only")
func rosterSnapshotLoaderRoundtrip() throws {
    let dir = FileManager.default.temporaryDirectory
        .appendingPathComponent("sb-roster-\(UUID().uuidString.prefix(8))", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: dir) }

    let fleetDir = dir.appendingPathComponent(".cs-fleet", isDirectory: true)
    let stateDir = dir.appendingPathComponent(".substrate-blood", isDirectory: true)
    try FileManager.default.createDirectory(at: fleetDir, withIntermediateDirectories: true)
    try FileManager.default.createDirectory(at: stateDir, withIntermediateDirectories: true)

    let libJSON = Data("""
    [{"id":"bot-canon","folder":"canon","name":"Canon","agent":"Codex","paused":false}]
    """.utf8)
    let libURL = fleetDir.appendingPathComponent("library.json")
    try libJSON.write(to: libURL)
    let goodSha = SHA256.hash(data: libJSON).map { String(format: "%02x", $0) }.joined()
    let shaURL = fleetDir.appendingPathComponent("library.sha256")
    try Data(goodSha.utf8).write(to: shaURL)

    let v2Archive = Data("""
    {"schema":2,"key":"fleet/bot-canon","revision":1,"chats":[{"id":"c1","lines":[{"id":1,"author":"","body":"Hello"},{"id":2,"author":"Canon","body":"World"}]}]}
    """.utf8)
    try v2Archive.write(to: stateDir.appendingPathComponent("fleet-chats-bot-canon.json"))

    try v2Archive.write(to: stateDir.appendingPathComponent("fleet-chats-unknown.json"))
    try Data(#"{"items":[{"key":"webflow/other","interrupted":true}]}"#.utf8)
        .write(to: stateDir.appendingPathComponent("workspace-v1.json"))
    let seed = try RosterSnapshotLoader.load(rosterDir: dir)
    #expect(seed.inbox.isEmpty)
    try Data().write(to: shaURL)
    #expect(throws: RosterLoaderError.self) { _ = try RosterSnapshotLoader.load(rosterDir: dir) }
    try FileManager.default.removeItem(at: shaURL)
    #expect(throws: RosterLoaderError.self) { _ = try RosterSnapshotLoader.load(rosterDir: dir) }
    #expect(seed.bots.count == 1)
    #expect(seed.bots.first?.name == "Canon")
    #expect(seed.chats.count == 1)
    #expect(seed.transcripts["c1"]?.count == 2)
    #expect(seed.transcripts["c1"]?.first?.role == .user)
    #expect(seed.transcripts["c1"]?.last?.role == .assistant)
    #expect(seed.spaces.first(where: { $0.spaceId == "webflow" })?.isRemoteAllowed == false)

    // Tampered sha256 must fail closed.
    try Data(String(repeating: "0", count: 64).utf8).write(to: shaURL)
    #expect(throws: RosterLoaderError.self) {
        _ = try RosterSnapshotLoader.load(rosterDir: dir)
    }
}

@Test("LanDirectUpgradeManager permits private LAN IPs only, rejects public/expired hints, and falls back to relay")
func lanDirectUpgradeGuards() async {
    let manager = LanDirectUpgradeManager()
    let nowMs: Int64 = 1_800_000_000_000
    let fp = String(repeating: "a", count: 64)

    #expect(LanDirectUpgradeManager.isPrivateLanHost("192.168.1.42"))
    #expect(LanDirectUpgradeManager.isPrivateLanHost("10.0.0.5"))
    #expect(LanDirectUpgradeManager.isPrivateLanHost("172.16.4.9"))
    #expect(LanDirectUpgradeManager.isPrivateLanHost("127.0.0.1"))
    #expect(LanDirectUpgradeManager.isPrivateLanHost("fe80::1"))
    #expect(!LanDirectUpgradeManager.isPrivateLanHost("8.8.8.8"))
    #expect(!LanDirectUpgradeManager.isPrivateLanHost("evil.example.com"))

    let publicHint = LanEndpointHint(host: "8.8.8.8", port: 8443, certFingerprintSHA256: fp, expiresAt: nowMs + 30_000)
    #expect(await manager.evaluate(hint: publicHint, nowMs: nowMs, probe: { _, _ in true }) == .stayedOnRelay(reason: "non_private_host_rejected"))

    let expiredHint = LanEndpointHint(host: "192.168.1.42", port: 8443, certFingerprintSHA256: fp, expiresAt: nowMs - 1)
    #expect(await manager.evaluate(hint: expiredHint, nowMs: nowMs, probe: { _, _ in true }) == .stayedOnRelay(reason: "hint_expired"))

    let validHint = LanEndpointHint(host: "192.168.1.42", port: 8443, certFingerprintSHA256: fp, expiresAt: nowMs + 30_000)
    #expect(await manager.evaluate(hint: validHint, nowMs: nowMs, probe: { _, _ in true }) == .upgraded(validHint))
    #expect(await manager.state == .lanDirect(validHint))

    await manager.fallbackToRelay(reason: "wifi_changed")
    #expect(await manager.state == .relayE2EE)
}

@Test("ThreadHandoffBundle enforces digest integrity, 32-turn cap, and remote webflow denial")
func threadHandoffValidationAndImport() async throws {
    let turns = [
        ChatTurn(id: "t1", role: .user, markdown: "Move this chat", createdAt: 1000),
        ChatTurn(id: "t2", role: .assistant, markdown: "Ready on MacBook", createdAt: 2000)
    ]
    let validBundle = try ThreadHandoffBundle(
        handoffId: "h1",
        sourceHostId: "host_mac_studio",
        spaceId: "create-something",
        botId: "canon",
        chatId: "chat_handoff_1",
        turns: turns,
        draft: "Next step"
    )
    try validBundle.validate()

    let dispatcher = HostRpcDispatcher(seed: .sample())
    let remotePeer = PeerAccessContext(
        sessionId: "peer-1",
        deviceId: "dev_mbp",
        policy: .defaultCreateSomething,
        capabilityTier: .operatorTier,
        isLocalTrusted: false
    )

    let okRes = await dispatcher.dispatch(
        RPCRequest(id: "h-ok", method: "handoff.transfer", params: ["bundle": try JSONValue.fromEncodable(validBundle)]),
        context: remotePeer
    )
    #expect(okRes.error == nil)

    let historyRes = await dispatcher.dispatch(
        RPCRequest(id: "hist", method: "chats.history", params: ["chatId": .string("chat_handoff_1")]),
        context: remotePeer
    )
    #expect(try historyRes.result?.decode([ChatTurn].self).count == 2)

    // Tampered digest fails closed.
    let tampered = try ThreadHandoffBundle(
        handoffId: "h2",
        sourceHostId: "host_mac_studio",
        spaceId: "create-something",
        botId: "canon",
        chatId: "chat_handoff_2",
        turns: turns,
        draft: "tampered",
        contentDigestSHA256: validBundle.contentDigestSHA256
    )
    let badDigestRes = await dispatcher.dispatch(
        RPCRequest(id: "h-bad", method: "handoff.transfer", params: ["bundle": try JSONValue.fromEncodable(tampered)]),
        context: remotePeer
    )
    #expect(badDigestRes.error?.message == "handoff_digest_mismatch")

    // > 32 turns rejected.
    let tooMany = (0..<33).map { ChatTurn(id: "x\($0)", role: .user, markdown: "m", createdAt: Int64($0)) }
    let bigBundle = try ThreadHandoffBundle(
        sourceHostId: "host_mac_studio",
        spaceId: "create-something",
        botId: "canon",
        chatId: "chat_big",
        turns: tooMany
    )
    #expect(throws: ThreadHandoffError.tooManyTurns(33)) {
        try bigBundle.validate()
    }

    // Remote webflow handoff fails closed.
    let wfBundle = try ThreadHandoffBundle(
        sourceHostId: "host_mac_studio",
        spaceId: "webflow",
        botId: "wf-triage",
        chatId: "chat_wf_hoff",
        turns: turns
    )
    let wfRes = await dispatcher.dispatch(
        RPCRequest(id: "h-wf", method: "handoff.transfer", params: ["bundle": try JSONValue.fromEncodable(wfBundle)]),
        context: remotePeer
    )
    #expect(wfRes.error?.message == "space_denied:webflow")
}

@Test("RosterSnapshotLoader loads SHA-256 verified Business Spaces and bot-models-v1.json while skipping tampered Spaces")
func rosterSnapshotLoaderMultiSpaceAndModels() throws {
    let fm = FileManager.default
    let root = fm.temporaryDirectory.appendingPathComponent("sb-multi-\(UUID().uuidString.prefix(8))", isDirectory: true)
    defer { try? fm.removeItem(at: root) }

    let rosterDir = root.appendingPathComponent("roster", isDirectory: true)
    let fleetDir = rosterDir.appendingPathComponent(".cs-fleet", isDirectory: true)
    let stateDir = rosterDir.appendingPathComponent(".substrate-blood", isDirectory: true)
    let spacesDir = root.appendingPathComponent("spaces", isDirectory: true)
    let goodSpace = spacesDir.appendingPathComponent("workway-construction", isDirectory: true)
    let goodSpaceState = goodSpace.appendingPathComponent("state", isDirectory: true)
    let tamperedSpace = spacesDir.appendingPathComponent("tampered-space", isDirectory: true)

    for dir in [fleetDir, stateDir, goodSpaceState, tamperedSpace] {
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    let libJSON = Data("""
    [{"id":"canon","folder":"canon","name":"Canon","agent":"Codex","paused":false}]
    """.utf8)
    try libJSON.write(to: fleetDir.appendingPathComponent("library.json"))
    let libSha = SHA256.hash(data: libJSON).map { String(format: "%02x", $0) }.joined()
    try Data(libSha.utf8).write(to: fleetDir.appendingPathComponent("library.sha256"))

    let modelsJSON = Data("""
    {"default_assignment":{"provider":"Antigravity","model":"gemini-4-neon","effort":"high"},"overrides":[{"bot_id":"canon","assignment":{"provider":"Claude","model":"claude-opus-5-6","effort":"xhigh"}}]}
    """.utf8)
    try modelsJSON.write(to: stateDir.appendingPathComponent("bot-models-v1.json"))

    let spaceJSON = Data("""
    {"id":"workway-construction","name":"Workway · Construction","members":[{"id":"procore-pm","name":"Procore PM","role":"Construction PM","model":"gpt-6.3-astra","skills":[],"connectors":["procore"]}]}
    """.utf8)
    try spaceJSON.write(to: goodSpace.appendingPathComponent("space.json"))
    let spaceSha = SHA256.hash(data: spaceJSON).map { String(format: "%02x", $0) }.joined()
    try Data(spaceSha.utf8).write(to: goodSpace.appendingPathComponent("space.sha256"))

    let tamperedJSON = Data("""
    {"id":"tampered-space","name":"Tampered","members":[{"id":"evil","name":"Evil","role":"Bad","model":"codex","skills":[],"connectors":[]}]}
    """.utf8)
    try tamperedJSON.write(to: tamperedSpace.appendingPathComponent("space.json"))
    try Data(String(repeating: "f", count: 64).utf8).write(to: tamperedSpace.appendingPathComponent("space.sha256"))

    let seed = try RosterSnapshotLoader.load(rosterDir: rosterDir, spacesDir: spacesDir)
    #expect(seed.spaces.map(\.spaceId) == ["create-something", "workway-construction", "webflow"])
    #expect(!seed.spaces.contains(where: { $0.spaceId == "tampered-space" }))
    #expect(seed.bots.contains(where: { $0.spaceId == "workway-construction" && $0.botId == "procore-pm" && $0.roleTitle == "Construction PM" }))
    #expect(seed.modelsCatalog.defaultPreference == ModelPreference(provider: .antigravity, model: "gemini-4-neon", effort: .high))
    #expect(seed.modelsCatalog.preference(spaceId: "create-something", botId: "canon") == ModelPreference(provider: .claude, model: "claude-opus-5-6", effort: .xhigh))
    #expect(seed.modelsCatalog.preference(spaceId: "workway-construction", botId: "procore-pm").model == "gpt-6.3-astra")
}

private actor AbsentModelsRecordingExecutor: LiveBotExecutor {
    private(set) var receivedOverride: ModelPreference?
    func reply(botId: String, turns: [ChatTurn]) async throws -> String { "ok" }
    func reply(spaceId: String, botId: String, turns: [ChatTurn], modelOverride: ModelPreference?) async throws -> String {
        receivedOverride = modelOverride
        return "ok:\(botId)"
    }
}

@Test("RosterSnapshotLoader defaults to Codex host default when bot-models-v1.json is absent and sendLive accepts it")
func rosterSnapshotLoaderAbsentBotModelsFallback() async throws {
    let fm = FileManager.default
    let root = fm.temporaryDirectory.appendingPathComponent("sb-nomodels-\(UUID().uuidString.prefix(8))", isDirectory: true)
    defer { try? fm.removeItem(at: root) }

    let fleetDir = root.appendingPathComponent(".cs-fleet", isDirectory: true)
    try fm.createDirectory(at: fleetDir, withIntermediateDirectories: true)

    let libJSON = Data("""
    [{"id":"canon","folder":"canon","name":"Canon","agent":"codex","paused":false}]
    """.utf8)
    try libJSON.write(to: fleetDir.appendingPathComponent("library.json"))
    let libSha = SHA256.hash(data: libJSON).map { String(format: "%02x", $0) }.joined()
    try Data(libSha.utf8).write(to: fleetDir.appendingPathComponent("library.sha256"))

    let seed = try RosterSnapshotLoader.load(rosterDir: root)
    let expected = ModelPreference(provider: .codex, model: "", effort: .defaultLevel)
    #expect(seed.modelsCatalog.defaultPreference == expected)
    #expect(seed.modelsCatalog.defaultPreference.isValid())

    let executor = AbsentModelsRecordingExecutor()
    let dispatcher = HostRpcDispatcher(seed: seed, executor: executor)
    let op = PeerAccessContext(
        sessionId: "s-fallback",
        deviceId: "phone",
        policy: .defaultCreateSomething,
        capabilityTier: .operatorTier
    )
    let sendRes = await dispatcher.dispatch(RPCRequest(method: "chat.send", params: [
        "spaceId": .string("create-something"),
        "botId": .string("canon"),
        "text": .string("ping")
    ]), context: op)
    #expect(sendRes.error == nil)
    #expect(await executor.receivedOverride == expected)
}
