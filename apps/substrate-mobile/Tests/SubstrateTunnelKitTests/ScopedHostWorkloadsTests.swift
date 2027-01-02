import XCTest
@testable import SubstrateTunnelKit

final class ScopedHostWorkloadsTests: XCTestCase, @unchecked Sendable {
    private func context(_ device: String = "approved", tier: CapabilityTier = .operatorTier, space: String = "create-something") -> PeerAccessContext {
        PeerAccessContext(sessionId: "session", deviceId: device, policy: SpaceRemotePolicy(allowedSpaces: [space]), capabilityTier: tier)
    }
    private func service() throws -> ScopedHostWorkloads {
        try ScopedHostWorkloads(policy: ScopedHostPolicy(grants: [
            .init(deviceId: "approved", spaceId: "create-something", clientId: "client", workloads: ["host.diagnostics"], readCapabilities: ["host.runtime"]),
            .init(deviceId: "other", spaceId: "create-something", clientId: "client", workloads: ["host.diagnostics"])
        ]))
    }
    private var params: [String: JSONValue] { ["spaceId": .string("create-something"), "clientId": .string("client"), "workloadId": .string("host.diagnostics")] }
    func testDefaultOffAndAuthorization() async throws {
        let dispatcher = HostRpcDispatcher()
        let request = RPCRequest(method: "workload.run", params: params)
        let disabled = await dispatcher.dispatch(request, context: context())
        XCTAssertEqual(disabled.error?.message, "scoped_workloads_disabled")
        let service = try service()
        for peer in [context("unknown"), context(tier: .observer), context(tier: .fullLocalOptIn), context(space: "other"), .localTrusted] {
            let response = await service.dispatch(request, context: peer)
            XCTAssertEqual(response.error?.message, "scoped_access_denied")
        }
        var cross = params; cross["clientId"] = .string("other")
        let denied = await service.dispatch(RPCRequest(method: "workload.run", params: cross), context: context())
        XCTAssertNotNil(denied.error)
    }
    func testActualRuntimeArtifactAndBounds() async throws {
        let service = try service()
        let dispatcher = HostRpcDispatcher()
        await dispatcher.configureScopedWorkloads(service)
        for method in ["chat.send", "chat.stop", "approval.decide", "handoff.transfer"] {
            let denied = await dispatcher.dispatch(RPCRequest(method: method), context: context())
            XCTAssertEqual(denied.error?.message, "live_write_denied")
        }
        let response = await dispatcher.dispatch(RPCRequest(method: "workload.run", params: params), context: context())
        let id = try XCTUnwrap(response.result?.objectValue?["artifactId"]?.stringValue)
        var chunk: [String: JSONValue] = ["spaceId": .string("create-something"), "clientId": .string("client"), "artifactId": .string(id), "offset": .int(0), "length": .int(16_384)]
        let retrieved = await dispatcher.dispatch(RPCRequest(method: "artifact.chunk", params: chunk), context: context())
        let base64 = try XCTUnwrap(retrieved.result?.objectValue?["base64"]?.stringValue)
        let data = try XCTUnwrap(Data(base64Encoded: base64))
        let runtime = try JSONDecoder().decode(JSONValue.self, from: data)
        XCTAssertEqual(runtime.objectValue?["processorCount"], .int(ProcessInfo.processInfo.processorCount))
        let crossPeer = await service.dispatch(RPCRequest(method: "artifact.chunk", params: chunk), context: context("other"))
        XCTAssertEqual(crossPeer.error?.message, "artifact_denied")
        for invalid in [Int.max, -1, 16_385] {
            chunk["length"] = .int(invalid)
            let result = await service.dispatch(RPCRequest(method: "artifact.chunk", params: chunk), context: context())
            XCTAssertEqual(result.error?.message, "invalid_range")
        }
        chunk["length"] = .int(1); chunk["offset"] = .int(Int.max)
        let invalid = await service.dispatch(RPCRequest(method: "artifact.chunk", params: chunk), context: context())
        XCTAssertNotNil(invalid.error)
        for _ in 0..<31 { _ = await service.dispatch(RPCRequest(method: "workload.run", params: params), context: context()) }
        let full = await service.dispatch(RPCRequest(method: "workload.run", params: params), context: context())
        XCTAssertEqual(full.error?.message, "artifact_capacity")
    }
    func testExactAllowlistAndReadOnlyCapability() async throws {
        let service = try service()
        var injected = params; injected["command"] = .string("anything")
        let injection = await service.dispatch(RPCRequest(method: "workload.run", params: injected), context: context())
        XCTAssertEqual(injection.error?.message, "invalid_params")
        injected = params; injected["workloadId"] = .string("shell")
        let shell = await service.dispatch(RPCRequest(method: "workload.run", params: injected), context: context())
        XCTAssertEqual(shell.error?.message, "workload_denied")
        let read: [String: JSONValue] = ["spaceId": .string("create-something"), "clientId": .string("client"), "capabilityId": .string("host.runtime")]
        let result = await service.dispatch(RPCRequest(method: "mcp.read", params: read), context: context())
        XCTAssertNotNil(result.result?.objectValue?["systemUptimeSeconds"])
        XCTAssertThrowsError(try ScopedHostWorkloads(policy: .init(grants: [.init(deviceId: "approved", spaceId: "create-something", clientId: "client", workloads: ["shell"])])))
    }
}
