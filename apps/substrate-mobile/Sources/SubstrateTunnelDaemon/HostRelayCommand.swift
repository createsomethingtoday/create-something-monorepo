import Foundation
import CryptoKit
import SubstrateTunnelKit

#if os(macOS)
import Darwin

enum HostRelayCommandError: Error, CustomStringConvertible {
    case invalidArguments
    case unverifiedRoster
    case invalidIdentityInput
    case historyUnavailable
    case connectionEnded

    var description: String {
        switch self {
        case .invalidArguments: "invalid_arguments: require --host-id, --roster-dir, and exactly one of --device-id or --pair-stdin"
        case .unverifiedRoster: "roster_requires_matching_nonempty_library_sha256"
        case .invalidIdentityInput: "expected_one_identity_jwt_line_on_stdin"
        case .historyUnavailable: "history_unavailable: check permissions, host key, existing writer and encrypted records"
        case .connectionEnded: "relay_disconnected; restart explicitly to reconnect"
        }
    }
}

struct HostRelayOptions {
    let hostId: String
    let rosterDirectory: URL
    let spacesDirectory: URL?
    let extraAllowedSpaces: [String]
    let hostLabel: String
    let deviceId: String?
    let pairFromStdin: Bool
    let liveBots: Bool
    let scopedPolicyURL: URL?

    var allowedSpaces: [String] {
        Array(Set(["create-something"] + extraAllowedSpaces)).sorted()
    }

    init(arguments: [String]) throws {
        var values: [String: String] = [:]
        var extraSpaces: [String] = []
        var pair = false
        var live = false
        var index = 0
        let valueOptions: Set<String> = ["--host-id", "--roster-dir", "--spaces-dir", "--host-label", "--device-id", "--scoped-policy"]
        while index < arguments.count {
            let option = arguments[index]
            if option == "--live-bots", !live {
                live = true
                index += 1
            } else if option == "--pair-stdin", !pair {
                pair = true
                index += 1
            } else if option == "--allow-space",
                      index + 1 < arguments.count, !arguments[index + 1].hasPrefix("--"),
                      !arguments[index + 1].isEmpty {
                let candidate = arguments[index + 1]
                guard SpaceRemotePolicy.isValidSpaceId(candidate),
                      !RelayConstants.defaultDeniedSpaces.contains(candidate),
                      candidate != "create-something",
                      !extraSpaces.contains(candidate),
                      extraSpaces.count < 16 else {
                    throw HostRelayCommandError.invalidArguments
                }
                extraSpaces.append(candidate)
                index += 2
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
        self.spacesDirectory = values["--spaces-dir"].map { URL(fileURLWithPath: $0, isDirectory: true) }
        self.extraAllowedSpaces = extraSpaces
        self.hostLabel = label
        self.deviceId = values["--device-id"]
        self.pairFromStdin = pair
        self.scopedPolicyURL = values["--scoped-policy"].map { URL(fileURLWithPath: $0) }
        self.liveBots = live
    }

    private static func validIdentifier(_ value: String) -> Bool {
        value.range(of: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$", options: .regularExpression) != nil
    }
}

/// Intersect registry permissions with the local host's explicit ceiling.
actor ScopedHostConnection: WebSocketConnection {
    private let upstream: any WebSocketConnection
    private let liveBots: Bool
    private let scopedEnabled: Bool
    private let allowedSpaceCeiling: Set<String>

    init(
        upstream: any WebSocketConnection,
        liveBots: Bool,
        scopedEnabled: Bool = false,
        allowedSpaces: Set<String> = ["create-something"]
    ) {
        self.scopedEnabled = scopedEnabled
        self.upstream = upstream
        self.liveBots = liveBots
        self.allowedSpaceCeiling = allowedSpaces.subtracting(RelayConstants.defaultDeniedSpaces)
    }

    func send(text: String) async throws { try await upstream.send(text: text) }

    func receive() async throws -> String {
        let text = try await upstream.receive()
        guard var frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else {
            throw RelayTransportError.protocolError("invalid_control_frame")
        }
        switch frame["type"] as? String {
        case "auth_ok":
            if let peers = frame["connectedPeers"] as? [[String: Any]] {
                frame["connectedPeers"] = peers.map { scoped($0) }
            }
        case "peer_joined":
            frame = scoped(frame)
        default:
            return text // Ciphertext passes through untouched.
        }
        return String(decoding: try JSONSerialization.data(withJSONObject: frame), as: UTF8.self)
    }

    private func scoped(_ peer: [String: Any]) -> [String: Any] {
        var result = peer
        let granted = peer["capabilityTier"] as? String
        let canSend = (liveBots || scopedEnabled) && granted == CapabilityTier.operatorTier.rawValue
        result["capabilityTier"] = (canSend ? CapabilityTier.operatorTier : .observer).rawValue
        // Intersect with the host's explicit Space ceiling, always excluding default-denied Spaces.
        result["allowedSpaces"] = ((peer["allowedSpaces"] as? [String]) ?? []).filter { allowedSpaceCeiling.contains($0) }
        result["explicitOptInSpaces"] = [String]()
        return result
    }

    func close(code: Int, reason: String) async { await upstream.close(code: code, reason: reason) }
}

func verifiedLibrary(_ directory: URL) throws -> Data {
    let fleetDirectory = directory.appendingPathComponent(".cs-fleet", isDirectory: true)
    let expected = try String(contentsOf: fleetDirectory.appendingPathComponent("library.sha256"), encoding: .utf8)
        .trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    let library = try Data(contentsOf: fleetDirectory.appendingPathComponent("library.json"))
    let actual = SHA256.hash(data: library).map { String(format: "%02x", $0) }.joined()
    guard expected.count == 64, expected == actual else { throw HostRelayCommandError.unverifiedRoster }
    return library
}

func verifiedSpaceSnapshots(spacesDir: URL?, allowedSpaces: Set<String>) -> [String: Data] {
    guard let spacesDir,
          (try? spacesDir.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) != true else {
        return [:]
    }
    var snapshots: [String: Data] = [:]
    for spaceId in allowedSpaces.sorted() {
        guard SpaceRemotePolicy.isValidSpaceId(spaceId),
              spaceId != "create-something",
              !RelayConstants.defaultDeniedSpaces.contains(spaceId) else { continue }
        let dir = spacesDir.appendingPathComponent(spaceId, isDirectory: true)
        guard let dirValues = try? dir.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey]),
              dirValues.isDirectory == true, dirValues.isSymbolicLink != true else { continue }
        let spaceJSON = dir.appendingPathComponent("space.json")
        let spaceSHA = dir.appendingPathComponent("space.sha256")
        guard (try? spaceJSON.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false,
              (try? spaceSHA.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink) == false,
              let raw = try? Data(contentsOf: spaceJSON),
              raw.count <= 16 * 1024 * 1024,
              let expected = try? String(contentsOf: spaceSHA, encoding: .utf8)
                .trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
              expected.count == 64 else { continue }
        let actual = SHA256.hash(data: raw).map { String(format: "%02x", $0) }.joined()
        guard actual == expected else { continue }
        snapshots[spaceId] = raw
    }
    return snapshots
}

func serveRelay(arguments: [String]) async throws {
    let options = try HostRelayOptions(arguments: arguments)
    let scoped: ScopedHostWorkloads?
    if let url = options.scopedPolicyURL {
        let fd = open(url.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        guard fd >= 0 else { throw ScopedHostError.invalidPolicy }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close() }
        var metadata = stat()
        guard fstat(fd, &metadata) == 0, (metadata.st_mode & S_IFMT) == S_IFREG,
              metadata.st_uid == getuid(), (metadata.st_mode & 0o022) == 0,
              metadata.st_size <= 65_536 else { throw ScopedHostError.invalidPolicy }
        let bytes = try handle.read(upToCount: 65_537) ?? Data()
        guard bytes.count <= 65_536 else { throw ScopedHostError.invalidPolicy }
        scoped = try ScopedHostWorkloads(policy: JSONDecoder().decode(ScopedHostPolicy.self, from: bytes))
    } else { scoped = nil }
    let library = try verifiedLibrary(options.rosterDirectory)
    let spaceSnapshots = verifiedSpaceSnapshots(
        spacesDir: options.spacesDirectory,
        allowedSpaces: Set(options.allowedSpaces)
    )
    let executor = options.liveBots ? try CodexBotExecutor(library: library, spaceSnapshots: spaceSnapshots) : nil
    let seed = try RosterSnapshotLoader.load(
        rosterDir: options.rosterDirectory,
        spacesDir: options.spacesDirectory,
        hostId: options.hostId,
        hostLabel: options.hostLabel
    )
    // Detect a library or verified Space change across the loader's separate read before exposing it.
    guard try verifiedLibrary(options.rosterDirectory) == library,
          verifiedSpaceSnapshots(spacesDir: options.spacesDirectory, allowedSpaces: Set(options.allowedSpaces)) == spaceSnapshots else {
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
        let pairingPolicy = try SpaceRemotePolicy(allowedSpaces: options.allowedSpaces).validate()
        let pairing = try await RelayControlPlaneClient().startQRPairing(
            identityJWT: token, hostId: options.hostId, hostLabel: options.hostLabel,
            keys: keys, policy: pairingPolicy, capabilityTier: (options.liveBots || scoped != nil) ? .operatorTier : .observer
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
    // Load before advancing the lease. A locked or unreadable store must not
    // replace the active host or silently start a new, empty conversation.
    let dispatcher: HostRpcDispatcher
    if let executor {
        do {
            let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                      appropriateFor: nil, create: true)
            let history = try EncryptedHistory(directory: support.appending(path: "Substrate Mobile/History"),
                                               hostId: options.hostId, deviceId: deviceId, keys: keys)
            dispatcher = try HostRpcDispatcher(seed: seed, executor: executor, history: history)
        } catch {
            throw HostRelayCommandError.historyUnavailable
        }
    } else {
        dispatcher = HostRpcDispatcher(seed: seed)
    }
    if let scoped { await dispatcher.configureScopedWorkloads(scoped) }
    let epoch = try await keyStore.incrementLeaseEpoch(hostId: options.hostId)
    await dispatcher.updateLeaseEpoch(epoch)
    var url = URLComponents(url: RelayConstants.defaultRelayURL, resolvingAgainstBaseURL: false)!
    url.path = "/v1/hosts/\(options.hostId)/ws"
    url.queryItems = [URLQueryItem(name: "role", value: "host")]
    guard let endpoint = url.url else { throw HostRelayCommandError.invalidArguments }
    let connection = ScopedHostConnection(
        upstream: URLSessionWebSocketConnection(url: endpoint),
        liveBots: options.liveBots,
        scopedEnabled: scoped != nil,
        allowedSpaces: Set(options.allowedSpaces)
    )
    let bridge = RelayHostBridge(
        connection: connection, hostId: options.hostId, deviceId: deviceId, keys: keys,
        leaseEpoch: epoch, dispatcher: dispatcher
    )
    do {
        try await bridge.authenticate()
        let mode = options.liveBots ? "live Codex chat for operators, encrypted local history" : "read-only snapshot"
        let scopedMode = scoped == nil ? "scoped workloads disabled" : "scoped host diagnostics enabled by local policy"
        FileHandle.standardError.write(Data("Relay authenticated: \(mode); \(scopedMode). Approvals and handoff disabled.\n".utf8))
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
