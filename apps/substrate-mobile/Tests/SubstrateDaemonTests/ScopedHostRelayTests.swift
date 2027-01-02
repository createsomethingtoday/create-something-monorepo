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
}
