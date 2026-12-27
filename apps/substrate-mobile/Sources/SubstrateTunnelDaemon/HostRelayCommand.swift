import Foundation
import CryptoKit
import SubstrateTunnelKit

#if os(macOS)
enum HostRelayCommandError: Error, CustomStringConvertible {
    case invalidArguments
    case unverifiedRoster
    case invalidIdentityInput
    case connectionEnded

    var description: String {
        switch self {
        case .invalidArguments: "invalid_arguments: require --host-id, --roster-dir, and exactly one of --device-id or --pair-stdin"
        case .unverifiedRoster: "roster_requires_matching_nonempty_library_sha256"
        case .invalidIdentityInput: "expected_one_identity_jwt_line_on_stdin"
        case .connectionEnded: "relay_disconnected; restart explicitly to reconnect"
        }
    }
}

struct HostRelayOptions {
    let hostId: String
    let rosterDirectory: URL
    let hostLabel: String
    let deviceId: String?
    let pairFromStdin: Bool

    init(arguments: [String]) throws {
        var values: [String: String] = [:]
        var pair = false
        var index = 0
        let valueOptions: Set<String> = ["--host-id", "--roster-dir", "--host-label", "--device-id"]
        while index < arguments.count {
            let option = arguments[index]
            if option == "--pair-stdin", !pair {
                pair = true
                index += 1
            } else if valueOptions.contains(option), values[option] == nil,
                      index + 1 < arguments.count, !arguments[index + 1].hasPrefix("--"),
                      !arguments[index + 1].isEmpty {
                values[option] = arguments[index + 1]
                index += 2
            } else {
                throw HostRelayCommandError.invalidArguments
            }
        }
        guard let hostId = values["--host-id"], Self.validIdentifier(hostId),
              let directory = values["--roster-dir"],
              pair != (values["--device-id"] != nil) else {
            throw HostRelayCommandError.invalidArguments
        }
        if let deviceId = values["--device-id"], !Self.validIdentifier(deviceId) {
            throw HostRelayCommandError.invalidArguments
        }
        let label = values["--host-label"] ?? Host.current().localizedName ?? hostId
        guard !label.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              label.utf8.count <= 120, !label.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains) else {
            throw HostRelayCommandError.invalidArguments
        }
        self.hostId = hostId
        self.rosterDirectory = URL(fileURLWithPath: directory, isDirectory: true)
        self.hostLabel = label
        self.deviceId = values["--device-id"]
        self.pairFromStdin = pair
    }

    private static func validIdentifier(_ value: String) -> Bool {
        value.range(of: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$", options: .regularExpression) != nil
    }
}

/// Restrict the SDK's snapshot dispatcher to reads, including for previously paired
/// Operator devices. The SDK still owns authentication, encryption and RPC policy.
/// Never pass an Operator context to its demonstration chat/approval handlers.
actor ReadOnlyHostConnection: WebSocketConnection {
    private let upstream: any WebSocketConnection

    init(upstream: any WebSocketConnection) { self.upstream = upstream }

    func send(text: String) async throws { try await upstream.send(text: text) }

    func receive() async throws -> String {
        let text = try await upstream.receive()
        guard var frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else {
            throw RelayTransportError.protocolError("invalid_control_frame")
        }
        switch frame["type"] as? String {
        case "auth_ok":
            if let peers = frame["connectedPeers"] as? [[String: Any]] {
                frame["connectedPeers"] = peers.map(Self.observer)
            }
        case "peer_joined":
            frame = Self.observer(frame)
        default:
            return text // Ciphertext passes through untouched.
        }
        return String(decoding: try JSONSerialization.data(withJSONObject: frame), as: UTF8.self)
    }

    private static func observer(_ peer: [String: Any]) -> [String: Any] {
        var result = peer
        result["capabilityTier"] = CapabilityTier.observer.rawValue
        // This command opts in only CREATE SOMETHING, never Webflow.
        result["allowedSpaces"] = ((peer["allowedSpaces"] as? [String]) ?? []).filter { $0 == "create-something" }
        result["explicitOptInSpaces"] = [String]()
        return result
    }

    func close(code: Int, reason: String) async { await upstream.close(code: code, reason: reason) }
}

func serveRelay(arguments: [String]) async throws {
    let options = try HostRelayOptions(arguments: arguments)
    let fleetDirectory = options.rosterDirectory.appendingPathComponent(".cs-fleet", isDirectory: true)
    let expected = try String(contentsOf: fleetDirectory.appendingPathComponent("library.sha256"), encoding: .utf8)
        .trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    let library = try Data(contentsOf: fleetDirectory.appendingPathComponent("library.json"))
    let actual = SHA256.hash(data: library).map { String(format: "%02x", $0) }.joined()
    guard expected.count == 64, expected == actual else { throw HostRelayCommandError.unverifiedRoster }
    let seed = try RosterSnapshotLoader.load(
        rosterDir: options.rosterDirectory, hostId: options.hostId, hostLabel: options.hostLabel
    )
    // Detect a library change across the loader's separate read before exposing it.
    guard try Data(contentsOf: fleetDirectory.appendingPathComponent("library.json")) == library else {
        throw HostRelayCommandError.unverifiedRoster
    }
    let keyStore = AppleKeychainKeyStore()
    let keys = try await keyStore.loadOrCreate(account: "host:\(options.hostId)")
    let deviceId: String
    if options.pairFromStdin {
        // Bounded single-line input; never accept JWTs, passwords or keys in argv.
        var input = Data()
        while let byte = try FileHandle.standardInput.read(upToCount: 1), !byte.isEmpty, byte[0] != 10 {
            guard input.count < 16_384 else { throw HostRelayCommandError.invalidIdentityInput }
            input.append(byte)
        }
        guard let token = String(data: input, encoding: .utf8), !token.isEmpty,
              token.split(separator: ".", omittingEmptySubsequences: false).count == 3,
              !token.unicodeScalars.contains(where: CharacterSet.whitespacesAndNewlines.contains) else {
            throw HostRelayCommandError.invalidIdentityInput
        }
        let pairing = try await RelayControlPlaneClient().startQRPairing(
            identityJWT: token, hostId: options.hostId, hostLabel: options.hostLabel,
            keys: keys, policy: .defaultCreateSomething, capabilityTier: .observer
        )
        deviceId = pairing.hostDeviceId
        // The pairing URI is intentionally shown to the local operator for scanning.
        let output = try JSONSerialization.data(withJSONObject: [
            "pairingUri": pairing.qrUri, "expiresAt": pairing.expiresAt,
            "hostId": options.hostId, "deviceId": deviceId
        ], options: [.sortedKeys])
        FileHandle.standardOutput.write(output + Data([10]))
    } else {
        guard let registeredId = options.deviceId else { throw HostRelayCommandError.invalidArguments }
        deviceId = registeredId
    }
    let epoch = try await keyStore.incrementLeaseEpoch(hostId: options.hostId)
    var url = URLComponents(url: RelayConstants.defaultRelayURL, resolvingAgainstBaseURL: false)!
    url.path = "/v1/hosts/\(options.hostId)/ws"
    url.queryItems = [URLQueryItem(name: "role", value: "host")]
    guard let endpoint = url.url else { throw HostRelayCommandError.invalidArguments }
    let connection = ReadOnlyHostConnection(upstream: URLSessionWebSocketConnection(url: endpoint))
    let bridge = RelayHostBridge(
        connection: connection, hostId: options.hostId, deviceId: deviceId, keys: keys,
        leaseEpoch: epoch, dispatcher: HostRpcDispatcher(seed: seed, initialLeaseEpoch: epoch)
    )
    do {
        try await bridge.authenticate()
        FileHandle.standardError.write(Data("Relay authenticated; read-only roster snapshot. Live send, stop, approvals and handoff are unavailable. Restart to refresh snapshot.\n".utf8))
        let heartbeat = Task {
            while !Task.isCancelled {
                do {
                    try await Task.sleep(for: .seconds(20))
                    try await connection.send(text: "{\"type\":\"ping\"}")
                } catch {
                    await connection.close(code: 1001, reason: "heartbeat_stopped")
                    break
                }
            }
        }
        await bridge.runLoop()
        heartbeat.cancel()
        await bridge.close()
        throw HostRelayCommandError.connectionEnded
    } catch {
        await bridge.close()
        throw error
    }
}
#endif
