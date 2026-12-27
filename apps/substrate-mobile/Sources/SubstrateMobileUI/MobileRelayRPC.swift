import Foundation
import SubstrateTunnelKit

protocol MobileRPCSession: Sendable {
    func call(_ request: RPCRequest) async throws -> RPCResponse
    func close() async
}

/// RelayPeerClient owns one receive stream. Serialize complete exchanges so
/// concurrent SwiftUI tasks cannot consume one another's RPC replies.
actor MobileRelayRPC: MobileRPCSession {
    private let client: RelayPeerClient
    private var busy = false
    private var closed = false
    private var waiters: [CheckedContinuation<Void, Never>] = []

    init(client: RelayPeerClient) { self.client = client }

    private func acquire() async throws {
        if busy {
            await withCheckedContinuation { waiters.append($0) }
        } else {
            busy = true
        }
        guard !closed else {
            release()
            throw RelayTransportError.closed(code: 1000, reason: "connection_closed")
        }
    }

    private func release() {
        if waiters.isEmpty { busy = false }
        else { waiters.removeFirst().resume() }
    }

    // Closing the socket unblocks URLSession receive, including when a host
    // goes offline between authentication and its first RPC response.
    static func deadlineSeconds(for method: String) -> Int { method == "chat.send" ? 150 : 20 }

    private func deadline(seconds: Int = 20) -> Task<Void, Never> {
        let client = client
        return Task {
            do { try await Task.sleep(for: .seconds(seconds)) }
            catch { return }
            await client.close()
        }
    }

    func authenticate() async throws {
        try await acquire()
        let timeout = deadline()
        defer { timeout.cancel(); release() }
        try await client.authenticate()
    }

    func call(_ request: RPCRequest) async throws -> RPCResponse {
        try await acquire()
        let timeout = deadline(seconds: Self.deadlineSeconds(for: request.method))
        defer { timeout.cancel(); release() }
        let response = try await client.call(request)
        guard response.id == request.id else {
            throw RelayTransportError.protocolError("rpc_response_id_mismatch")
        }
        return response
    }

    func close() async {
        closed = true
        await client.close()
    }
}
