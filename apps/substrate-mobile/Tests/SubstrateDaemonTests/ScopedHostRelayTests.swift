import CryptoKit
import Foundation
import SubstrateTunnelKit
import XCTest
@testable import SubstrateTunnelDaemon

final class ScopedHostRelayTests: XCTestCase {
    func testPolicyRequiresExplicitOptionAndStrictArguments() throws {
        let base = ["--host-id", "host", "--roster-dir", "/tmp/fixture", "--device-id", "device"]
        XCTAssertNil(try HostRelayOptions(arguments: base).scopedPolicyURL)
        let enabled = try HostRelayOptions(arguments: base + ["--scoped-policy", "/tmp/policy.json"])
        XCTAssertEqual(enabled.scopedPolicyURL?.path, "/tmp/policy.json")
        XCTAssertFalse(enabled.liveBots)
        XCTAssertThrowsError(try HostRelayOptions(arguments: base + ["--scoped-policy"]))
        XCTAssertThrowsError(try HostRelayOptions(arguments: base + ["--scoped-policy", "a", "--scoped-policy", "b"]))

        let multiSpace = try HostRelayOptions(arguments: base + ["--spaces-dir", "/tmp/spaces", "--allow-space", "workway-construction", "--allow-space", "half-dozen"])
        XCTAssertEqual(multiSpace.spacesDirectory?.path, "/tmp/spaces")
        XCTAssertEqual(multiSpace.allowedSpaces, ["create-something", "half-dozen", "workway-construction"])
        XCTAssertThrowsError(try HostRelayOptions(arguments: base + ["--allow-space", "webflow"]))
        XCTAssertThrowsError(try HostRelayOptions(arguments: base + ["--allow-space", "Bad Space"]))
    }

    func testCodexBotExecutorScopesResolutionBySpaceAndVerifiesSpaceSnapshots() async throws {
        let fm = FileManager.default
        let root = fm.temporaryDirectory.appendingPathComponent("sb-exec-\(UUID().uuidString.prefix(8))", isDirectory: true)
        defer { try? fm.removeItem(at: root) }
        let spacesDir = root.appendingPathComponent("spaces", isDirectory: true)
        let workwayDir = spacesDir.appendingPathComponent("workway-construction", isDirectory: true)
        let tamperedDir = spacesDir.appendingPathComponent("tampered-space", isDirectory: true)
        try fm.createDirectory(at: workwayDir, withIntermediateDirectories: true)
        try fm.createDirectory(at: tamperedDir, withIntermediateDirectories: true)

        let fleetLibrary = Data("""
        [{"id":"canon","name":"Canon Fleet","agent":"codex","paused":false,"soul":"Fleet Canon soul"}]
        """.utf8)
        let workwaySpace = Data("""
        {"id":"workway-construction","name":"Workway · Construction","members":[
          {"id":"procore-pm","name":"Foreman · Construction PM","role":"Construction PM instructions","model":"gpt-6.3-astra"},
          {"id":"canon","name":"Workway Canon","role":"Workway-scoped Canon instructions","model":"gpt-6.3-astra"},
          {"id":"claude-only","name":"Claude Only","role":"Claude instructions","model":"claude-opus-5-6"}
        ]}
        """.utf8)
        try workwaySpace.write(to: workwayDir.appendingPathComponent("space.json"))
        let digest = SHA256.hash(data: workwaySpace).map { String(format: "%02x", $0) }.joined()
        try Data(digest.utf8).write(to: workwayDir.appendingPathComponent("space.sha256"))

        try Data(#"{"id":"tampered-space","name":"Bad","members":[{"id":"x","name":"X","role":"Bad","model":"gpt-6.3-astra"}]}"#.utf8)
            .write(to: tamperedDir.appendingPathComponent("space.json"))
        try Data(String(repeating: "0", count: 64).utf8).write(to: tamperedDir.appendingPathComponent("space.sha256"))

        let snapshots = verifiedSpaceSnapshots(
            spacesDir: spacesDir,
            allowedSpaces: ["create-something", "workway-construction", "tampered-space", "webflow"]
        )
        XCTAssertEqual(Array(snapshots.keys), ["workway-construction"])

        let executor = try CodexBotExecutor(library: fleetLibrary, spaceSnapshots: snapshots)
        let fleetCanon = await executor.resolveBot(spaceId: "create-something", botId: "canon")
        XCTAssertEqual(fleetCanon?.name, "Canon Fleet")
        XCTAssertEqual(fleetCanon?.soul, "Fleet Canon soul")

        let workwayPM = await executor.resolveBot(spaceId: "workway-construction", botId: "procore-pm")
        XCTAssertEqual(workwayPM?.name, "Foreman · Construction PM")
        XCTAssertEqual(workwayPM?.soul, "Construction PM instructions")

        // Same botId in a Business Space must resolve its own scoped soul, never the fleet bot.
        let workwayCanon = await executor.resolveBot(spaceId: "workway-construction", botId: "canon")
        XCTAssertEqual(workwayCanon?.name, "Workway Canon")
        XCTAssertEqual(workwayCanon?.soul, "Workway-scoped Canon instructions")

        // Unloaded Spaces never fall back to create-something fleet bots.
        let unmapped = await executor.resolveBot(spaceId: "half-dozen", botId: "canon")
        XCTAssertNil(unmapped)
        let deniedWebflow = await executor.resolveBot(spaceId: "webflow", botId: "canon")
        XCTAssertNil(deniedWebflow)
        // Non-Codex Business Space member is not executable by CodexBotExecutor.
        let claudeOnly = await executor.resolveBot(spaceId: "workway-construction", botId: "claude-only")
        XCTAssertNil(claudeOnly)
    }
}
