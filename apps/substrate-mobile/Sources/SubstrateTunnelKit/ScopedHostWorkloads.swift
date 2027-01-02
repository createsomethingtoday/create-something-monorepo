import Foundation

public struct ScopedHostPolicy: Codable, Sendable {
    public struct Grant: Codable, Sendable {
        public let deviceId: String
        public let spaceId: String
        public let clientId: String
        public let workloads: [String]
        public let readCapabilities: [String]
        public init(deviceId: String, spaceId: String, clientId: String, workloads: [String] = [], readCapabilities: [String] = []) {
            self.deviceId = deviceId; self.spaceId = spaceId; self.clientId = clientId
            self.workloads = workloads; self.readCapabilities = readCapabilities
        }
    }
    public let grants: [Grant]
    public init(grants: [Grant]) { self.grants = grants }
    public func validate() throws {
        guard !grants.isEmpty, grants.count <= 64 else { throw ScopedHostError.invalidPolicy }
        var seen = Set<String>()
        for g in grants {
            guard [g.deviceId, g.spaceId, g.clientId].allSatisfy({ $0.range(of: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$", options: .regularExpression) != nil }),
                  seen.insert([g.deviceId, g.spaceId, g.clientId].joined(separator: "/")).inserted,
                  g.workloads.count <= 1, g.readCapabilities.count <= 1,
                  g.workloads.allSatisfy({ $0 == "host.diagnostics" }),
                  g.readCapabilities.allSatisfy({ $0 == "host.runtime" }) else { throw ScopedHostError.invalidPolicy }
        }
    }
}
public enum ScopedHostError: Error { case invalidPolicy }

/// Fixed native host operations: no commands, paths, tool arguments or endpoints
/// are accepted. Grants originate exclusively in the local operator's policy.
public actor ScopedHostWorkloads {
    public static let methods: Set<String> = ["workload.run", "artifact.chunk", "mcp.read"]
    private struct Artifact {
        let device: String; let space: String; let client: String
        let bytes: Data; let expires: Date
    }
    private let policy: ScopedHostPolicy
    private var artifacts: [String: Artifact] = [:]
    public init(policy: ScopedHostPolicy) throws { try policy.validate(); self.policy = policy }
    public func dispatch(_ request: RPCRequest, context: PeerAccessContext) -> RPCResponse {
        func fail(_ message: String, _ code: Int = -32003) -> RPCResponse {
            RPCResponse(id: request.id, error: RPCError(code: code, message: message))
        }
        guard context.capabilityTier == .operatorTier, !context.isLocalTrusted,
              let space = request.params["spaceId"]?.stringValue,
              let client = request.params["clientId"]?.stringValue,
              context.policy.allows(spaceId: space),
              let grant = policy.grants.first(where: { $0.deviceId == context.deviceId && $0.spaceId == space && $0.clientId == client }) else { return fail("scoped_access_denied") }
        guard !Task.isCancelled else { return fail("cancelled", -32800) }
        let keys: Set<String>
        switch request.method {
        case "workload.run": keys = ["spaceId", "clientId", "workloadId"]
        case "artifact.chunk": keys = ["spaceId", "clientId", "artifactId", "offset", "length"]
        case "mcp.read": keys = ["spaceId", "clientId", "capabilityId"]
        default: return fail("method_not_found", -32601)
        }
        guard Set(request.params.keys) == keys else { return fail("invalid_params", -32602) }
        artifacts = artifacts.filter { $0.value.expires > Date() }
        switch request.method {
        case "workload.run":
            guard let workloadId = request.params["workloadId"]?.stringValue, grant.workloads.contains(workloadId) else { return fail("workload_denied") }
            guard artifacts.count < 32 else { return fail("artifact_capacity", -32013) }
            guard let bytes = try? JSONEncoder().encode(runtime()), bytes.count <= 16_384 else { return fail("response_too_large", -32013) }
            let id = UUID().uuidString
            artifacts[id] = Artifact(device: context.deviceId, space: space, client: client, bytes: bytes, expires: Date().addingTimeInterval(300))
            return RPCResponse(id: request.id, result: .object(["artifactId": .string(id), "byteCount": .int(bytes.count), "expiresInSeconds": .int(300)]))
        case "artifact.chunk":
            guard let id = request.params["artifactId"]?.stringValue, id.utf8.count <= 128,
                  let a = artifacts[id], a.device == context.deviceId, a.space == space, a.client == client,
                  !grant.workloads.isEmpty else { return fail("artifact_denied") }
            guard case .int(let offset) = request.params["offset"], case .int(let length) = request.params["length"],
                  offset >= 0, offset <= a.bytes.count, length > 0, length <= 16_384 else { return fail("invalid_range", -32602) }
            let end = offset + min(length, a.bytes.count - offset)
            return RPCResponse(id: request.id, result: .object(["artifactId": .string(id), "offset": .int(offset), "nextOffset": .int(end), "byteCount": .int(a.bytes.count), "eof": .bool(end == a.bytes.count), "base64": .string(a.bytes.subdata(in: offset..<end).base64EncodedString())]))
        default:
            guard let id = request.params["capabilityId"]?.stringValue, grant.readCapabilities.contains(id) else { return fail("read_capability_denied") }
            return RPCResponse(id: request.id, result: runtime())
        }
    }
    private func runtime() -> JSONValue {
        let p = ProcessInfo.processInfo
        return .object(["systemUptimeSeconds": .int(Int(p.systemUptime)), "processorCount": .int(p.processorCount), "activeProcessorCount": .int(p.activeProcessorCount), "physicalMemoryBytes": .string(String(p.physicalMemory))])
    }
}
