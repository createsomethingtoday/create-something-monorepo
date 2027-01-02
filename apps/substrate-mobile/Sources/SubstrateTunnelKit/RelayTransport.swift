import Foundation

public enum RelayTransportError: Error, Sendable, Equatable {
    case closed(code: Int, reason: String)
    case protocolError(String)
    case replayDetected(seq: Int)
    case hostOffline
    case authRejected(String)
    case timeout
}

public protocol WebSocketConnection: Sendable {
    func send(text: String) async throws
    func receive() async throws -> String
    func close(code: Int, reason: String) async
}

public actor URLSessionWebSocketConnection: WebSocketConnection {
    private let task: URLSessionWebSocketTask
    private var isClosed = false

    public init(url: URL, session: URLSession = .shared) {
        self.task = session.webSocketTask(with: url)
        self.task.resume()
    }

    public func send(text: String) async throws {
        guard !isClosed else {
            throw RelayTransportError.closed(code: 1000, reason: "already_closed")
        }
        try await task.send(.string(text))
    }

    public func receive() async throws -> String {
        guard !isClosed else {
            throw RelayTransportError.closed(code: 1000, reason: "already_closed")
        }
        let message = try await task.receive()
        switch message {
        case .string(let text):
            return text
        case .data:
            throw RelayTransportError.protocolError("unexpected_binary_frame")
        @unknown default:
            throw RelayTransportError.protocolError("unknown_ws_frame")
        }
    }

    public func close(code: Int = 1000, reason: String = "") async {
        guard !isClosed else { return }
        isClosed = true
        let closeCode = URLSessionWebSocketTask.CloseCode(rawValue: code) ?? .normalClosure
        task.cancel(with: closeCode, reason: Data(reason.utf8))
    }
}

private actor PipeChannel {
    private var buffer: [Result<String, RelayTransportError>] = []
    private var waiters: [CheckedContinuation<String, Error>] = []
    private var closedError: RelayTransportError?

    func send(_ text: String) throws {
        if let closedError {
            throw closedError
        }
        if !waiters.isEmpty {
            let waiter = waiters.removeFirst()
            waiter.resume(returning: text)
        } else {
            buffer.append(.success(text))
        }
    }

    func fail(_ error: RelayTransportError) {
        if closedError == nil {
            closedError = error
        }
        if waiters.isEmpty {
            buffer.append(.failure(error))
        } else {
            let pending = waiters
            waiters.removeAll()
            for waiter in pending {
                waiter.resume(throwing: error)
            }
        }
    }

    func pop() async throws -> String {
        if !buffer.isEmpty {
            let item = buffer.removeFirst()
            switch item {
            case .success(let text):
                return text
            case .failure(let error):
                throw error
            }
        }
        if let closedError {
            throw closedError
        }
        return try await withCheckedThrowingContinuation { continuation in
            waiters.append(continuation)
        }
    }
}

public final class InMemoryWebSocketPipe: WebSocketConnection, Sendable {
    private let inbox: PipeChannel
    private let outbox: PipeChannel

    private init(inbox: PipeChannel, outbox: PipeChannel) {
        self.inbox = inbox
        self.outbox = outbox
    }

    public static func makePair() -> (InMemoryWebSocketPipe, InMemoryWebSocketPipe) {
        let aToB = PipeChannel()
        let bToA = PipeChannel()
        return (
            InMemoryWebSocketPipe(inbox: bToA, outbox: aToB),
            InMemoryWebSocketPipe(inbox: aToB, outbox: bToA)
        )
    }

    public func send(text: String) async throws {
        try await outbox.send(text)
    }

    public func receive() async throws -> String {
        try await inbox.pop()
    }

    public func close(code: Int = 1000, reason: String = "") async {
        let err = RelayTransportError.closed(code: code, reason: reason)
        await outbox.fail(err)
        await inbox.fail(err)
    }
}

private struct HostAuthWireFrame: Encodable {
    let type: String = "auth"
    let role: String = "host"
    let hostId: String
    let deviceId: String
    let leaseEpoch: Int
    let protocolVersion: Int
    let x25519PublicKey: String
    let signature: String
}

private struct PeerAuthWireFrame: Encodable {
    let type: String = "auth"
    let role: String = "peer"
    let hostId: String
    let deviceId: String
    let sessionId: String
    let protocolVersion: Int
    let x25519PublicKey: String
    let signature: String
}

public actor RelayPeerClient {
    private let connection: WebSocketConnection
    private let hostId: String
    private let deviceId: String
    private let sessionId: String
    private let keys: DeviceKeyPair
    private var direct: (any DirectResponsePath)?
    private var cipher: E2EESessionCipher?
    private var nextSeq = 1
    private var lastIncomingSeq = 0
    public private(set) var hostOnline = false

    public init(
        connection: WebSocketConnection,
        hostId: String,
        deviceId: String,
        sessionId: String,
        keys: DeviceKeyPair,
        direct: (any DirectResponsePath)? = nil
    ) {
        self.connection = connection
        self.hostId = hostId
        self.deviceId = deviceId
        self.sessionId = sessionId
        self.keys = keys
        self.direct = direct
    }

    public func authenticate() async throws {
        let challengeText = try await connection.receive()
        guard let challengeObj = try JSONSerialization.jsonObject(with: Data(challengeText.utf8)) as? [String: Any],
              challengeObj["type"] as? String == "challenge",
              let nonce = challengeObj["nonce"] as? String else {
            throw RelayTransportError.protocolError("expected_challenge")
        }

        let transcript = Transcripts.peerAuth(
            hostId: hostId,
            deviceId: deviceId,
            sessionId: sessionId,
            nonce: nonce,
            protocolVersion: RelayConstants.relayProtocolVersion
        )
        let signature = try keys.signEd25519(transcript)
        let authFrame = PeerAuthWireFrame(
            hostId: hostId,
            deviceId: deviceId,
            sessionId: sessionId,
            protocolVersion: RelayConstants.relayProtocolVersion,
            x25519PublicKey: keys.x25519PublicKeyB64,
            signature: signature
        )
        let authText = String(data: try JSONEncoder().encode(authFrame), encoding: .utf8)!
        try await connection.send(text: authText)

        let replyText = try await connection.receive()
        guard let replyObj = try JSONSerialization.jsonObject(with: Data(replyText.utf8)) as? [String: Any],
              replyObj["type"] as? String == "auth_ok" else {
            throw RelayTransportError.authRejected(replyText)
        }
        hostOnline = (replyObj["hostOnline"] as? Bool) ?? false
        if let hostX25519 = replyObj["hostX25519PublicKey"] as? String {
            cipher = try E2EESessionCipher.derive(
                localX25519PrivateKey: keys.x25519PrivateKey,
                remoteX25519PublicKeyB64: hostX25519,
                sessionId: sessionId
            )
        }
    }

    public func call(_ request: RPCRequest) async throws -> RPCResponse {
        var outgoing = request
        if direct != nil { outgoing.acceptsDirectResponse = true }
        let response = try await exchange(outgoing)
        guard let digest = response.directDigest else { return response }
        guard let path = direct, let cipher, digest.utf8.count == 64 else {
            throw RelayTransportError.protocolError("unexpected_direct_receipt")
        }
        let sequence = lastIncomingSeq
        if let data = await path.take(digest), direct != nil,
           data.count <= RelayConstants.maxCipherFrameBytes, DirectDigest.of(data) == digest,
           let frame = try? JSONDecoder().decode(OpaqueCipherFrame.self, from: data),
           frame.type == "cipher", frame.sessionId == sessionId, frame.seq == sequence,
           let payload = try? cipher.open(RPCResponse.self, frame: frame),
           payload.id == request.id, payload.directDigest == nil {
            return payload
        }
        // Fetch the completed result. Never replay the original method.
        direct = nil
        await path.close()
        return try await exchange(RPCRequest(
            id: request.id,
            method: "p2p.recover",
            params: ["digest": .string(digest)]
        ))
    }

    private func exchange(_ request: RPCRequest) async throws -> RPCResponse {
        while cipher == nil {
            let control = try await connection.receive()
            try handleControlMessage(control)
        }
        guard let activeCipher = cipher else {
            throw RelayTransportError.hostOffline
        }
        let seq = nextSeq
        nextSeq += 1
        let frame = try activeCipher.seal(request, sessionId: sessionId, seq: seq)
        let text = String(data: try frame.encodedData(), encoding: .utf8)!
        try await connection.send(text: text)

        while true {
            let incoming = try await connection.receive()
            if let obj = try? JSONSerialization.jsonObject(with: Data(incoming.utf8)) as? [String: Any],
               let type = obj["type"] as? String,
               type != "cipher" {
                try handleControlMessage(incoming)
                continue
            }
            let cipherFrame = try JSONDecoder().decode(OpaqueCipherFrame.self, from: Data(incoming.utf8))
            guard cipherFrame.sessionId == sessionId else {
                throw RelayTransportError.protocolError("session_id_mismatch")
            }
            guard cipherFrame.seq > lastIncomingSeq else {
                throw RelayTransportError.replayDetected(seq: cipherFrame.seq)
            }
            lastIncomingSeq = cipherFrame.seq
            let response = try activeCipher.open(RPCResponse.self, frame: cipherFrame)
            guard response.id == request.id else {
                throw RelayTransportError.protocolError("rpc_response_id_mismatch")
            }
            return response
        }
    }

    private func handleControlMessage(_ text: String) throws {
        guard let obj = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let type = obj["type"] as? String else {
            throw RelayTransportError.protocolError("malformed_control_frame")
        }
        switch type {
        case "host_online":
            hostOnline = true
            if let hostX25519 = obj["hostX25519PublicKey"] as? String {
                cipher = try E2EESessionCipher.derive(
                    localX25519PrivateKey: keys.x25519PrivateKey,
                    remoteX25519PublicKeyB64: hostX25519,
                    sessionId: sessionId
                )
            }
        case "host_offline":
            hostOnline = false
        case "error":
            let code = (obj["code"] as? Int) ?? RelayCloseCode.badFrame.rawValue
            let reason = (obj["reason"] as? String) ?? "relay_error"
            if code == RelayCloseCode.hostOffline.rawValue {
                throw RelayTransportError.hostOffline
            }
            throw RelayTransportError.closed(code: code, reason: reason)
        case "pong":
            break
        default:
            break
        }
    }

    public func close() async {
        let path = direct
        direct = nil
        await connection.close(code: 1000, reason: "client_closed")
        await path?.close()
    }
}

public actor RelayHostBridge {
    private struct ActivePeerState {
        let generation = UUID()
        let context: PeerAccessContext
        let cipher: E2EESessionCipher
        var direct: (any DirectResponsePath)?
        var saved: (digest: String, response: RPCResponse)?
        var lastIncomingSeq: Int = 0
        var nextOutgoingSeq: Int = 1
    }

    private let connection: WebSocketConnection
    private let hostId: String
    private let deviceId: String
    private let keys: DeviceKeyPair
    private let leaseEpoch: Int
    private let directFactory: @Sendable (String, String) -> (any DirectResponsePath)?
    private let dispatcher: HostRpcDispatcher
    private var peers: [String: ActivePeerState] = [:]
    private var requests: [UUID: (sessionId: String, task: Task<Void, Never>)] = [:]
    private var isRunning = false
    private var isClosed = false
    public private(set) var lastCloseCode: Int?

    public init(
        connection: WebSocketConnection,
        hostId: String,
        deviceId: String,
        keys: DeviceKeyPair,
        leaseEpoch: Int,
        dispatcher: HostRpcDispatcher,
        directFactory: @escaping @Sendable (String, String) -> (any DirectResponsePath)? = { _, _ in nil }
    ) {
        self.connection = connection
        self.hostId = hostId
        self.deviceId = deviceId
        self.keys = keys
        self.leaseEpoch = leaseEpoch
        self.dispatcher = dispatcher
        self.directFactory = directFactory
    }

    public func authenticate() async throws {
        let challengeText = try await connection.receive()
        guard let challengeObj = try JSONSerialization.jsonObject(with: Data(challengeText.utf8)) as? [String: Any],
              challengeObj["type"] as? String == "challenge",
              let nonce = challengeObj["nonce"] as? String else {
            throw RelayTransportError.protocolError("expected_challenge")
        }

        let transcript = Transcripts.hostAuth(
            hostId: hostId,
            deviceId: deviceId,
            leaseEpoch: leaseEpoch,
            nonce: nonce,
            protocolVersion: RelayConstants.relayProtocolVersion
        )
        let signature = try keys.signEd25519(transcript)
        let authFrame = HostAuthWireFrame(
            hostId: hostId,
            deviceId: deviceId,
            leaseEpoch: leaseEpoch,
            protocolVersion: RelayConstants.relayProtocolVersion,
            x25519PublicKey: keys.x25519PublicKeyB64,
            signature: signature
        )
        let authText = String(data: try JSONEncoder().encode(authFrame), encoding: .utf8)!
        try await connection.send(text: authText)

        let replyText = try await connection.receive()
        guard let replyObj = try JSONSerialization.jsonObject(with: Data(replyText.utf8)) as? [String: Any],
              replyObj["type"] as? String == "auth_ok" else {
            throw RelayTransportError.authRejected(replyText)
        }
        await dispatcher.updateLeaseEpoch(leaseEpoch)
        if let connected = replyObj["connectedPeers"] as? [[String: Any]] {
            for peerObj in connected {
                try await registerPeer(peerObj)
            }
        }
    }

    public func runLoop() async {
        // Only this loop receives after authentication; dispatch tasks never receive.
        guard !isRunning && !isClosed else { return }
        isRunning = true
        await withTaskCancellationHandler {
            await receiveLoop()
        } onCancel: {
            Task { await self.close() }
        }
        isRunning = false
    }

    private func receiveLoop() async {
        while !Task.isCancelled && !isClosed {
            do {
                let raw = try await connection.receive()
                guard !isClosed else { break }
                guard let obj = try JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any],
                      let type = obj["type"] as? String else {
                    continue
                }
                switch type {
                case "peer_joined":
                    try await registerPeer(obj)
                case "peer_left", "peer_revoked":
                    if let sid = obj["sessionId"] as? String {
                        await removePeer(sid)
                    }
                case "cipher":
                    guard let sessionId = obj["sessionId"] as? String else { continue }
                    try await handleCipherFrame(raw, sessionId: sessionId)
                case "pong":
                    continue
                default:
                    continue
                }
            } catch RelayTransportError.closed(let code, _) {
                lastCloseCode = code
                break
            } catch {
                break
            }
        }
        await removeAllPeers()
    }

    private func removePeer(_ sessionId: String) async {
        let path = peers.removeValue(forKey: sessionId)?.direct
        let pending = requests.filter { $0.value.sessionId == sessionId }
        // Keep ownership until each cancelled task unwinds and removes itself.
        for request in pending.values { request.task.cancel() }
        await dispatcher.cancelSession(sessionId)
        await path?.close()
    }

    private func removeAllPeers() async {
        let sessionIds = Array(peers.keys)
        for sessionId in sessionIds { await removePeer(sessionId) }
    }

    private func registerPeer(_ obj: [String: Any]) async throws {
        guard let sessionId = obj["sessionId"] as? String,
              let deviceId = obj["deviceId"] as? String,
              let peerX25519 = obj["x25519PublicKey"] as? String,
              let allowedSpaces = obj["allowedSpaces"] as? [String],
              let tierRaw = obj["capabilityTier"] as? String,
              let tier = CapabilityTier(rawValue: tierRaw) else {
            return
        }
        let explicitOptIn = (obj["explicitOptInSpaces"] as? [String]) ?? []
        let policy = SpaceRemotePolicy(allowedSpaces: allowedSpaces, explicitOptInSpaces: explicitOptIn)
        let cipher = try E2EESessionCipher.derive(
            localX25519PrivateKey: keys.x25519PrivateKey,
            remoteX25519PublicKeyB64: peerX25519,
            sessionId: sessionId
        )
        if peers[sessionId] != nil { await removePeer(sessionId) }
        peers[sessionId] = ActivePeerState(
            context: PeerAccessContext(
                sessionId: sessionId,
                deviceId: deviceId,
                policy: policy,
                capabilityTier: tier,
                isLocalTrusted: false
            ),
            cipher: cipher,
            direct: directFactory(deviceId, sessionId)
        )
    }

    private func handleCipherFrame(_ raw: String, sessionId: String) async throws {
        guard var peer = peers[sessionId] else { return }
        // Fail closed for this peer. A malformed or replayed request must
        // never reach dispatch or tear down the shared relay connection.
        guard let frame = try? JSONDecoder().decode(OpaqueCipherFrame.self, from: Data(raw.utf8)),
              frame.sessionId == sessionId, frame.seq > peer.lastIncomingSeq,
              let request = try? peer.cipher.open(RPCRequest.self, frame: frame) else {
            await removePeer(sessionId)
            return
        }
        // Commit inbound replay state before suspending or spawning any work.
        peer.lastIncomingSeq = frame.seq
        let saved = peer.saved
        peer.saved = nil
        peers[sessionId] = peer
        if request.method == "p2p.recover" {
            guard let saved,
                  request.params["digest"] == .string(saved.digest),
                  saved.response.id == request.id else {
                await removePeer(sessionId)
                return
            }
            let recovery = RPCRequest(id: request.id, method: "p2p.recover")
            try await sendResponse(saved.response, request: recovery, sessionId: sessionId, generation: peer.generation)
            return
        }
        let id = UUID()
        let context = peer.context
        let generation = peer.generation
        let task = Task {
            let response = await dispatcher.dispatch(request, context: context)
            if !Task.isCancelled {
                do {
                    try await sendResponse(response, request: request, sessionId: sessionId, generation: generation)
                } catch {
                    if peers[sessionId]?.generation == generation { await removePeer(sessionId) }
                }
            }
            requests.removeValue(forKey: id)
        }
        requests[id] = (sessionId, task)
    }

    private func sendResponse(_ response: RPCResponse, request: RPCRequest,
                              sessionId: String, generation: UUID) async throws {
        // Never resurrect a disconnected/replaced peer from a dispatch snapshot.
        guard var peer = peers[sessionId], peer.generation == generation else { return }
        let outSeq = peer.nextOutgoingSeq
        peer.nextOutgoingSeq += 1
        peers[sessionId] = peer
        let sealedReply: OpaqueCipherFrame
        do {
            sealedReply = try peer.cipher.seal(response, sessionId: sessionId, seq: outSeq)
        } catch ProtocolValidationError.frameTooLarge {
            // Keep the connection and sequence intact for the next request.
            let failure = RPCResponse(id: request.id,
                                      error: RPCError(code: -32013, message: "response_too_large"))
            do {
                sealedReply = try peer.cipher.seal(failure, sessionId: sessionId, seq: outSeq)
            } catch ProtocolValidationError.frameTooLarge {
                // Even the ID alone exhausts the frame. Isolate this session.
                await removePeer(sessionId)
                return
            }
        }
        var bytes = try sealedReply.encodedData()
        if request.acceptsDirectResponse == true, let path = peer.direct,
           response.error == nil, request.id.utf8.count <= 256,
           bytes.count <= 48 * 1024,
           (try? peer.cipher.open(RPCResponse.self, frame: sealedReply))?.error == nil,
           await path.offer(bytes) {
            guard peers[sessionId]?.generation == generation else { return }
            let digest = DirectDigest.of(bytes)
            peers[sessionId]?.saved = (digest, response)
            var receipt = RPCResponse(id: request.id)
            receipt.directDigest = digest
            bytes = try peer.cipher.seal(receipt, sessionId: sessionId, seq: outSeq).encodedData()
        }
        let replyText = String(decoding: bytes, as: UTF8.self)
        try await connection.send(text: replyText)
    }

    public func close() async {
        isClosed = true
        await connection.close(code: 1000, reason: "host_closed")
        await removeAllPeers()
    }
}
