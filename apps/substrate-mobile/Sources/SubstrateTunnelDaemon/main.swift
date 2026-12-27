import Foundation
import SubstrateTunnelKit

private struct InteropCommand: Decodable {
    let op: String
    let ed25519PrivateKeyB64: String?
    let x25519PrivateKeyB64: String?
    let localX25519PrivateKeyB64: String?
    let remoteX25519PublicKeyB64: String?
    let publicKeyB64: String?
    let message: String?
    let signatureB64: String?
    let hostId: String?
    let deviceId: String?
    let sessionId: String?
    let leaseEpoch: Int?
    let nonce: String?
    let protocolVersion: Int?
    let category: PushCategory?
    let spaceId: String?
    let targetDeviceIds: [String]?
    let badgeCount: Int?
    let timestamp: Int64?
    let pushNonce: String?
    let seq: Int?
    let payload: JSONValue?
    let frame: OpaqueCipherFrame?
}

private func printJSON(_ obj: [String: Any]) throws {
    let data = try JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys])
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([0x0A]))
}

private func printEncodable<T: Encodable>(_ value: T) throws {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    let data = try encoder.encode(value)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data([0x0A]))
}

private func runInteropSelfTest() throws {
    let input = FileHandle.standardInput.readDataToEndOfFile()
    let cmd = try JSONDecoder().decode(InteropCommand.self, from: input)

    switch cmd.op {
    case "keygen":
        let keys = DeviceKeyPair()
        try printJSON([
            "ed25519PrivateKeyB64": Base64URL.encode(keys.ed25519RawPrivateKeyData),
            "ed25519PublicKeyB64": keys.ed25519PublicKeyB64,
            "x25519PrivateKeyB64": Base64URL.encode(keys.x25519RawPrivateKeyData),
            "x25519PublicKeyB64": keys.x25519PublicKeyB64
        ])

    case "sign_transcripts":
        let edRaw = try Base64URL.decode(cmd.ed25519PrivateKeyB64 ?? "")
        let xRaw = try Base64URL.decode(cmd.x25519PrivateKeyB64 ?? "")
        let keys = try DeviceKeyPair(ed25519RawPrivateKey: edRaw, x25519RawPrivateKey: xRaw)
        let hostSig = try keys.signEd25519(
            Transcripts.hostAuth(
                hostId: cmd.hostId ?? "",
                deviceId: cmd.deviceId ?? "",
                leaseEpoch: cmd.leaseEpoch ?? 1,
                nonce: cmd.nonce ?? "",
                protocolVersion: cmd.protocolVersion ?? 1
            )
        )
        let peerSig = try keys.signEd25519(
            Transcripts.peerAuth(
                hostId: cmd.hostId ?? "",
                deviceId: cmd.deviceId ?? "",
                sessionId: cmd.sessionId ?? "",
                nonce: cmd.nonce ?? "",
                protocolVersion: cmd.protocolVersion ?? 1
            )
        )
        let pushSig = try keys.signEd25519(
            Transcripts.pushNotify(
                hostId: cmd.hostId ?? "",
                deviceId: cmd.deviceId ?? "",
                category: cmd.category ?? .turnCompleted,
                spaceId: cmd.spaceId ?? "create-something",
                targetDeviceIds: cmd.targetDeviceIds ?? [],
                badgeCount: cmd.badgeCount,
                timestamp: cmd.timestamp ?? 0,
                nonce: cmd.pushNonce ?? ""
            )
        )
        try printJSON([
            "hostAuthSignature": hostSig,
            "peerAuthSignature": peerSig,
            "pushNotifySignature": pushSig
        ])

    case "verify_ed25519":
        let valid = DeviceKeyPair.verifyEd25519(
            publicKeyB64: cmd.publicKeyB64 ?? "",
            message: cmd.message ?? "",
            signatureB64: cmd.signatureB64 ?? ""
        )
        try printJSON(["valid": valid])

    case "seal_cipher":
        let localX = try Base64URL.decode(cmd.localX25519PrivateKeyB64 ?? "")
        let dummyEd = DeviceKeyPair().ed25519RawPrivateKeyData
        let localKeys = try DeviceKeyPair(ed25519RawPrivateKey: dummyEd, x25519RawPrivateKey: localX)
        let sessionId = cmd.sessionId ?? "interop-session"
        let cipher = try E2EESessionCipher.derive(
            localX25519PrivateKey: localKeys.x25519PrivateKey,
            remoteX25519PublicKeyB64: cmd.remoteX25519PublicKeyB64 ?? "",
            sessionId: sessionId
        )
        let frame = try cipher.seal(cmd.payload ?? .null, sessionId: sessionId, seq: cmd.seq ?? 1)
        try printEncodable(frame)

    case "open_cipher":
        guard let frame = cmd.frame else {
            throw ProtocolValidationError.invalidPairingURI("missing_frame")
        }
        let localX = try Base64URL.decode(cmd.localX25519PrivateKeyB64 ?? "")
        let dummyEd = DeviceKeyPair().ed25519RawPrivateKeyData
        let localKeys = try DeviceKeyPair(ed25519RawPrivateKey: dummyEd, x25519RawPrivateKey: localX)
        let cipher = try E2EESessionCipher.derive(
            localX25519PrivateKey: localKeys.x25519PrivateKey,
            remoteX25519PublicKeyB64: cmd.remoteX25519PublicKeyB64 ?? "",
            sessionId: frame.sessionId
        )
        let payload = try cipher.open(JSONValue.self, frame: frame)
        struct Wrapper: Encodable { let payload: JSONValue }
        try printEncodable(Wrapper(payload: payload))

    default:
        FileHandle.standardError.write(Data("Unknown interop op: \(cmd.op)\n".utf8))
        exit(2)
    }
}

let args = Array(CommandLine.arguments.dropFirst())
if args.first == "--interop-selftest" {
    do {
        try runInteropSelfTest()
        exit(0)
    } catch {
        FileHandle.standardError.write(Data("interop_error: \(error)\n".utf8))
        exit(1)
    }
} else if args.first == "--serve-relay" {
    #if os(macOS)
    do {
        try await serveRelay(arguments: Array(args.dropFirst()))
        exit(1) // A disconnected relay is never reported as a healthy daemon exit.
    } catch {
        // Do not interpolate SDK/network errors: they may contain auth frames or tokens.
        let reason = (error as? HostRelayCommandError)?.description ?? "relay_start_or_connection_failed"
        FileHandle.standardError.write(Data("relay_error: \(reason)\n".utf8))
        exit(1)
    }
    #else
    FileHandle.standardError.write(Data("--serve-relay is supported on macOS only.\n".utf8))
    exit(2)
    #endif
} else if args.first == "--serve-socket", args.count == 4, args[2] == "--roster-dir" {
    #if os(macOS)
    let socketPath = args[1]
    let rosterDirPath = args[3]
    let seed: HostBackendSeed
    do {
        seed = try RosterSnapshotLoader.load(rosterDir: URL(fileURLWithPath: rosterDirPath))
    } catch {
        FileHandle.standardError.write(Data("roster_load_error: \(error)\n".utf8))
        exit(1)
    }
    let dispatcher = HostRpcDispatcher(seed: seed)
    let server = UnixSocketDaemonServer(socketPath: socketPath, dispatcher: dispatcher)
    do {
        try await server.start()
        FileHandle.standardOutput.write(Data("substrate-tunnel-daemon listening on \(socketPath)\n".utf8))
        while await server.isRunning() {
            try? await Task.sleep(for: .milliseconds(250))
        }
    } catch {
        FileHandle.standardError.write(Data("daemon_error: \(error)\n".utf8))
        exit(1)
    }
    #else
    FileHandle.standardError.write(Data("--serve-socket is supported on macOS only.\n".utf8))
    exit(2)
    #endif
} else {
    FileHandle.standardError.write(Data("Usage:\n  substrate-tunnel-daemon --serve-socket <path> --roster-dir <dir>\n  substrate-tunnel-daemon --serve-relay --host-id <id> --roster-dir <dir> (--device-id <registered-id> | --pair-stdin) [--host-label <label>] [--live-bots]\n    Relay mode is read-only unless --live-bots is supplied. --pair-stdin reads one Identity JWT line from stdin and prints a short-lived pairing URI.\n    Keys use Keychain account host:<id>. No credentials are accepted in arguments.\n  substrate-tunnel-daemon --interop-selftest\n".utf8))
    exit(2)
}
