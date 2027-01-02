import Foundation

#if os(macOS)
import Darwin

public enum BloodP2PDirectError: Error, Sendable, Equatable {
    case closed
    case sidecarError(String)
    case timeout(String)
    case invalidEvent
    case pipeWouldBlock
}

/// Native macOS Blood P2P sidecar adapter implementing `DirectResponsePath`.
/// Runs one `substrate-blood-p2p` process per session with mandatory Ed25519 peer pinning.
public actor BloodP2PDirectPath: DirectResponsePath {
    private let process: Process
    private let stdinHandle: FileHandle
    private let receiveTimeoutSeconds: Double
    private let sendTimeoutSeconds: Double
    private var isConnected = false
    private var isTransportClosed = false
    private var isProcessCleanedUp = false
    private var receivedByDigest: [String: Data] = [:]
    private var bufferedBytes = 0
    private var digestWaiters: [String: [CheckedContinuation<Data?, Never>]] = [:]
    private var eventWaiters: [String: [CheckedContinuation<[String: JSONValue], Error>]] = [:]
    private var sendCounter = 0
    private var sendWaiters: [Int: CheckedContinuation<Bool, Never>] = [:]
    private var cachedEvents: [String: [String: JSONValue]] = [:]
    private let maxBufferedFrames = 64
    private let maxBufferedBytes = 1_048_576

    public var isSubprocessRunning: Bool {
        process.isRunning
    }

    public init(
        executableURL: URL,
        arguments: [String] = [],
        seedHex: String,
        peerKeyHex: String,
        initiator: Bool,
        allowPrivateLan: Bool = false,
        bindIp: String? = nil,
        allowRemoteIp: String? = nil,
        receiveTimeoutSeconds: Double = 1.5,
        sendTimeoutSeconds: Double = 1.0
    ) async throws {
        self.receiveTimeoutSeconds = receiveTimeoutSeconds
        self.sendTimeoutSeconds = sendTimeoutSeconds
        let proc = Process()
        proc.executableURL = executableURL
        proc.arguments = arguments
        let stdinPipe = Pipe()
        let stdoutPipe = Pipe()
        let stderrPipe = Pipe()
        proc.standardInput = stdinPipe
        proc.standardOutput = stdoutPipe
        proc.standardError = stderrPipe
        try proc.run()
        self.process = proc
        self.stdinHandle = stdinPipe.fileHandleForWriting

        // Configure stdin pipe non-blocking and suppress SIGPIPE so a stalled sidecar
        // can never block actor execution during offer() or close().
        let writeFD = stdinPipe.fileHandleForWriting.fileDescriptor
        let flags = fcntl(writeFD, F_GETFL)
        if flags >= 0 {
            _ = fcntl(writeFD, F_SETFL, flags | O_NONBLOCK)
        }
        _ = fcntl(writeFD, F_SETNOSIGPIPE, 1)

        let stdoutHandle = stdoutPipe.fileHandleForReading
        Task.detached { [weak self] in
            var buffer = Data()
            while true {
                let chunk = stdoutHandle.availableData
                if chunk.isEmpty { break }
                buffer.append(chunk)
                while let nl = buffer.firstIndex(of: 10) {
                    let line = Data(buffer[..<nl])
                    buffer.removeSubrange(...nl)
                    await self?.handleLine(line)
                }
            }
            await self?.handleEOF()
        }

        var initPayload: [String: Any] = [
            "op": "init",
            "seedHex": seedHex,
            "peerKey": peerKeyHex,
            "initiator": initiator
        ]
        if allowPrivateLan, let bindIp, let allowRemoteIp {
            initPayload["allowPrivateLan"] = true
            initPayload["bindIp"] = bindIp
            initPayload["allowRemoteIp"] = allowRemoteIp
        }
        do {
            try writeCommand(initPayload)
            _ = try await waitForEvent("ready", timeoutSeconds: 5)
        } catch {
            cleanupProcess()
            throw error
        }
    }

    public func createOffer() async throws -> String {
        try writeCommand(["op": "offer"])
        let ev = try await waitForEvent("offer", timeoutSeconds: 5)
        guard let sdp = ev["sdp"]?.stringValue else { throw BloodP2PDirectError.invalidEvent }
        return sdp
    }

    public func acceptOffer(_ sdp: String) async throws -> String {
        try writeCommand(["op": "accept", "sdp": sdp])
        let ev = try await waitForEvent("answer", timeoutSeconds: 5)
        guard let answer = ev["sdp"]?.stringValue else { throw BloodP2PDirectError.invalidEvent }
        return answer
    }

    public func applyAnswer(_ sdp: String) async throws {
        try writeCommand(["op": "answer", "sdp": sdp])
    }

    public func waitConnected(timeoutSeconds: Double = 5) async throws {
        if isConnected { return }
        _ = try await waitForEvent("connected", timeoutSeconds: timeoutSeconds)
    }

    public func offer(_ frame: Data) async -> Bool {
        guard isConnected, !isTransportClosed, !isProcessCleanedUp,
              !Task.isCancelled, frame.count <= 65_497 else { return false }
        sendCounter += 1
        let id = sendCounter
        let timeoutNs = UInt64(max(0.05, sendTimeoutSeconds) * 1_000_000_000)
        return await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                sendWaiters[id] = continuation
                do {
                    try writeCommand(["op": "send", "data": frame.base64EncodedString(), "id": id])
                } catch {
                    if let waiter = sendWaiters.removeValue(forKey: id) {
                        waiter.resume(returning: false)
                    }
                    Task { await self.close() }
                    return
                }
                Task {
                    try? await Task.sleep(nanoseconds: timeoutNs)
                    await self.expireSendWaiter(id: id)
                }
            }
        } onCancel: {
            Task { await self.cancelSendWaiter(id: id) }
        }
    }

    public func take(_ digest: String) async -> Data? {
        if let existing = receivedByDigest.removeValue(forKey: digest) {
            bufferedBytes = max(0, bufferedBytes - existing.count)
            return existing
        }
        guard !isTransportClosed, !isProcessCleanedUp, !Task.isCancelled else { return nil }
        let timeoutNs = UInt64(max(0.05, receiveTimeoutSeconds) * 1_000_000_000)
        return await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                digestWaiters[digest, default: []].append(continuation)
                Task {
                    try? await Task.sleep(nanoseconds: timeoutNs)
                    self.expireDigestWaiters(for: digest)
                }
            }
        } onCancel: {
            Task { await self.expireDigestWaiters(for: digest) }
        }
    }

    public func close() async {
        let shouldSendClose = !isTransportClosed && !isProcessCleanedUp
        if shouldSendClose {
            // Non-blocking best-effort close command; never waits on a stalled pipe.
            try? writeCommand(["op": "close"])
        }
        isTransportClosed = true
        isConnected = false
        cleanupProcess()
        failAllWaiters(BloodP2PDirectError.closed)
    }

    private func cleanupProcess() {
        guard !isProcessCleanedUp else { return }
        isProcessCleanedUp = true
        try? stdinHandle.close()
        if process.isRunning {
            process.terminate()
        }
    }

    /// Non-blocking single-command write to the sidecar stdin pipe.
    /// Fails closed immediately if the pipe buffer is full/stalled instead of blocking the actor.
    private func writeCommand(_ obj: [String: Any]) throws {
        guard !isTransportClosed, !isProcessCleanedUp else { throw BloodP2PDirectError.closed }
        var data = try JSONSerialization.data(withJSONObject: obj)
        data.append(10)
        let fd = stdinHandle.fileDescriptor
        guard fd >= 0 else { throw BloodP2PDirectError.closed }
        try data.withUnsafeBytes { rawBuffer in
            guard let base = rawBuffer.baseAddress else { return }
            var offset = 0
            while offset < rawBuffer.count {
                let written = Darwin.write(fd, base.advanced(by: offset), rawBuffer.count - offset)
                if written > 0 {
                    offset += written
                } else if written < 0 && errno == EINTR {
                    continue
                } else if written < 0 && (errno == EAGAIN || errno == EWOULDBLOCK) {
                    throw BloodP2PDirectError.pipeWouldBlock
                } else {
                    throw BloodP2PDirectError.closed
                }
            }
        }
    }

    private func waitForEvent(_ name: String, timeoutSeconds: Double) async throws -> [String: JSONValue] {
        if let cached = cachedEvents.removeValue(forKey: name) {
            return cached
        }
        guard !isTransportClosed, !isProcessCleanedUp else { throw BloodP2PDirectError.closed }
        let timeoutNs = UInt64(max(0.1, timeoutSeconds) * 1_000_000_000)
        return try await withCheckedThrowingContinuation { continuation in
            eventWaiters[name, default: []].append(continuation)
            Task {
                try? await Task.sleep(nanoseconds: timeoutNs)
                self.expireEventWaiters(for: name)
            }
        }
    }

    private func expireSendWaiter(id: Int) async {
        guard let waiter = sendWaiters.removeValue(forKey: id) else { return }
        waiter.resume(returning: false)
        // Stalled sidecar: tear down direct path so subsequent calls fall back to relay immediately.
        await close()
    }

    private func cancelSendWaiter(id: Int) async {
        guard let waiter = sendWaiters.removeValue(forKey: id) else { return }
        waiter.resume(returning: false)
        await close()
    }

    private func expireDigestWaiters(for digest: String) {
        guard let waiters = digestWaiters.removeValue(forKey: digest) else { return }
        for waiter in waiters { waiter.resume(returning: nil) }
    }

    private func expireEventWaiters(for name: String) {
        guard let waiters = eventWaiters.removeValue(forKey: name) else { return }
        for waiter in waiters { waiter.resume(throwing: BloodP2PDirectError.timeout(name)) }
    }

    private func handleLine(_ line: Data) {
        guard let obj = try? JSONDecoder().decode([String: JSONValue].self, from: line) else { return }
        handleEvent(obj)
    }

    private func handleEvent(_ obj: [String: JSONValue]) {
        guard let event = obj["event"]?.stringValue else { return }
        switch event {
        case "connected":
            isConnected = true
            resolveEvent("connected", obj)
        case "sent":
            if case .int(let id) = obj["id"], let waiter = sendWaiters.removeValue(forKey: id) {
                waiter.resume(returning: true)
            }
        case "receive":
            guard let b64 = obj["data"]?.stringValue,
                  let data = Data(base64Encoded: b64),
                  data.count <= RelayConstants.maxCipherFrameBytes else { return }
            let digest = DirectDigest.of(data)
            if let waiters = digestWaiters.removeValue(forKey: digest), !waiters.isEmpty {
                for waiter in waiters { waiter.resume(returning: data) }
            } else if receivedByDigest.count < maxBufferedFrames,
                      bufferedBytes + data.count <= maxBufferedBytes {
                if receivedByDigest[digest] == nil {
                    receivedByDigest[digest] = data
                    bufferedBytes += data.count
                }
            }
        case "error":
            let message = obj["message"]?.stringValue ?? "unknown_sidecar_error"
            for (_, waiter) in sendWaiters { waiter.resume(returning: false) }
            sendWaiters.removeAll()
            for (_, waiters) in eventWaiters {
                for waiter in waiters { waiter.resume(throwing: BloodP2PDirectError.sidecarError(message)) }
            }
            eventWaiters.removeAll()
        case "closed":
            isConnected = false
            isTransportClosed = true
            cleanupProcess()
            failAllWaiters(BloodP2PDirectError.closed)
        default:
            resolveEvent(event, obj)
        }
    }

    private func resolveEvent(_ name: String, _ obj: [String: JSONValue]) {
        if let waiters = eventWaiters.removeValue(forKey: name), !waiters.isEmpty {
            for waiter in waiters { waiter.resume(returning: obj) }
        } else {
            cachedEvents[name] = obj
        }
    }

    private func handleEOF() {
        isConnected = false
        isTransportClosed = true
        cleanupProcess()
        failAllWaiters(BloodP2PDirectError.closed)
    }

    private func failAllWaiters(_ error: Error) {
        receivedByDigest.removeAll()
        bufferedBytes = 0
        for (_, waiter) in sendWaiters { waiter.resume(returning: false) }
        sendWaiters.removeAll()
        for (_, waiters) in digestWaiters {
            for waiter in waiters { waiter.resume(returning: nil) }
        }
        digestWaiters.removeAll()
        for (_, waiters) in eventWaiters {
            for waiter in waiters { waiter.resume(throwing: error) }
        }
        eventWaiters.removeAll()
    }
}
#endif
