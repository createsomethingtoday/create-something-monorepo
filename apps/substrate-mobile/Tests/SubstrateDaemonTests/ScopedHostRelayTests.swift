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
    }
}
