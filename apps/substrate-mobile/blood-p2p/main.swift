import Foundation
import CryptoKit
import Security
import Darwin

// Blood owns the authenticated transport. This adapter owns only NDJSON and UDP I/O.
struct Failure: Error, CustomStringConvertible { let description: String; init(_ s: String) { description = s } }
func emit(_ object: [String: Any]) {
    let data = try! JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
    FileHandle.standardOutput.write(data + Data([10]))
}
func bytes(_ hex: String) throws -> Data {
    guard hex.count == 64, hex.allSatisfy({ $0.isASCII && $0.isHexDigit }) else { throw Failure("expected 32-byte hex key") }
    return Data(stride(from: 0, to: 64, by: 2).map { i in UInt8(hex.dropFirst(i).prefix(2), radix: 16)! })
}
func hex(_ data: Data) -> String { data.map { String(format: "%02x", $0) }.joined() }
func ipv4(_ value: String) throws -> UInt32 {
    let parts = value.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 4 else { throw Failure("invalid IPv4") }
    var result: UInt32 = 0
    for part in parts {
        guard let n = UInt8(part), String(n) == part else { throw Failure("IPv4 must be canonical dotted decimal") }
        result = result << 8 | UInt32(n)
    }
    return result
}
func privateIPv4(_ ip: UInt32) -> Bool {
    ip >> 24 == 10 || ip >> 20 == 0xac1 || ip >> 16 == 0xc0a8
}
func now() -> UInt64 { DispatchTime.now().uptimeNanoseconds }
func check(_ rc: Int32, _ operation: String) throws { if rc < 0 { throw Failure("\(operation): Blood error \(rc)") } }

final class Endpoint {
    var engine: UInt64 = 0
    var conn: UInt64 = 0
    var socketFD: Int32 = -1
    var localPort: UInt16 = 0
    var peer = Data()
    var localIP: UInt32 = 0x7f000001
    var remoteIP: UInt32 = 0x7f000001
    var connected = false
    var closed = false
    let scratchSize = 1_048_576
    deinit {
        if conn != 0 { _ = bp_conn_free(engine, conn) }
        if engine != 0 { _ = bp_engine_free(engine) }
        if socketFD >= 0 { Darwin.close(socketFD) }
    }
    init(_ input: [String: Any]) throws {
        guard bp_version() == 0x00020100 else { throw Failure("unsupported Blood ABI") }
        guard let seedHex = input["seedHex"] as? String, let peerHex = input["peerKey"] as? String,
              let initiator = input["initiator"] as? Bool else { throw Failure("init requires seedHex, peerKey, initiator") }
        var seed = try bytes(seedHex)
        defer { seed.resetBytes(in: 0..<seed.count) }
        peer = try bytes(peerHex)
        let publicKey = try Curve25519.Signing.PrivateKey(rawRepresentation: seed).publicKey.rawRepresentation
        guard publicKey != peer else { throw Failure("peer must differ from local identity") }
        if input["bindIp"] != nil || input["allowRemoteIp"] != nil {
            guard input["allowPrivateLan"] as? Bool == true,
                  let bindIP = input["bindIp"] as? String, let allowed = input["allowRemoteIp"] as? String else {
                throw Failure("private LAN requires allowPrivateLan:true, bindIp and allowRemoteIp")
            }
            localIP = try ipv4(bindIP); remoteIP = try ipv4(allowed)
            guard privateIPv4(localIP), privateIPv4(remoteIP) else { throw Failure("LAN addresses must be RFC1918 IPv4") }
        } else if input["allowPrivateLan"] as? Bool == true {
            throw Failure("LAN mode requires exact bindIp and allowRemoteIp")
        }
        socketFD = Darwin.socket(AF_INET, SOCK_DGRAM, 0)
        guard socketFD >= 0 else { throw Failure("UDP socket failed") }
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = localIP.bigEndian
        let rc = withUnsafePointer(to: &address) { p in p.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(socketFD, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
        guard rc == 0 else { throw Failure("UDP bind failed") }
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        _ = withUnsafeMutablePointer(to: &address) { p in p.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(socketFD, $0, &length) } }
        localPort = UInt16(bigEndian: address.sin_port)
        _ = fcntl(socketFD, F_SETFL, O_NONBLOCK)
        engine = bp_engine_new(1)
        guard engine != 0 else { throw Failure("Blood engine allocation failed") }
        // 64-byte ABI form preserves the raw Ed25519 seed; 32-byte form derives another identity.
        var connectionSeed = seed
        var random = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, random.count, &random) == errSecSuccess else { throw Failure("secure random failed") }
        connectionSeed.append(contentsOf: random)
        defer {
            connectionSeed.resetBytes(in: 0..<connectionSeed.count)
            _ = random.withUnsafeMutableBytes { $0.initializeMemory(as: UInt8.self, repeating: 0) }
        }
        conn = connectionSeed.withUnsafeBytes { s in peer.withUnsafeBytes { p in
            bp_conn_new_ex(engine, initiator ? 1 : 0, 0, s.bindMemory(to: UInt8.self).baseAddress, connectionSeed.count, p.bindMemory(to: UInt8.self).baseAddress, peer.count, nil, 0, UInt64(Date().timeIntervalSince1970), now())
        } }
        guard conn != 0 else { throw Failure("Blood connection allocation failed") }
        try check(bp_conn_add_candidate(engine, conn, localIP, localPort, 0, now()), "candidate")
        emit(["event": "ready", "peerKey": hex(publicKey), "port": localPort, "abi": bp_version(), "scope": localIP == 0x7f000001 ? "loopback" : "private-lan"])
    }
    func output(_ operation: (UnsafeMutablePointer<UInt8>, Int) -> Int32) throws -> Data {
        var result = [UInt8](repeating: 0, count: scratchSize)
        let count = result.withUnsafeMutableBufferPointer { operation($0.baseAddress!, $0.count) }
        try check(count, "output")
        return Data(result.prefix(Int(count)))
    }
    func command(_ input: [String: Any]) throws {
        guard let op = input["op"] as? String else { throw Failure("missing op") }
        guard !closed else { throw Failure("connection closed") }
        switch op {
        case "offer":
            let data = try output { bp_conn_create_offer(engine, conn, now(), $0, $1) }
            emit(["event": "offer", "sdp": String(decoding: data, as: UTF8.self)])
        case "answer", "accept":
            guard let sdp = input["sdp"] as? String, sdp.utf8.count < 131072 else { throw Failure("invalid sdp") }
            let data = Data(sdp.utf8)
            if op == "accept" {
                let answer = try output { out, size in data.withUnsafeBytes { bp_conn_on_offer(engine, conn, $0.bindMemory(to: UInt8.self).baseAddress, data.count, now(), out, size) } }
                emit(["event": "answer", "sdp": String(decoding: answer, as: UTF8.self)])
            } else {
                try data.withUnsafeBytes { try check(bp_conn_on_answer(engine, conn, $0.bindMemory(to: UInt8.self).baseAddress, data.count, now()), "answer") }
            }
        case "candidate":
            guard let value = input["candidate"] as? String, value.utf8.count < 4096 else { throw Failure("invalid candidate") }
            let data = Data(value.utf8)
            try data.withUnsafeBytes { try check(bp_conn_on_remote_candidate(engine, conn, $0.bindMemory(to: UInt8.self).baseAddress, data.count, now()), "candidate") }
        case "send":
            guard connected else { throw Failure("not connected") }
            guard let encoded = input["data"] as? String, let data = Data(base64Encoded: encoded), data.count <= 65497 else { throw Failure("invalid base64 or frame exceeds 65497 bytes") }
            try data.withUnsafeBytes { try check(bp_conn_send(engine, conn, 0, $0.bindMemory(to: UInt8.self).baseAddress, data.count, now()), "send") }
            var event: [String: Any] = ["event": "sent", "bytes": data.count]
            if let id = input["id"] { event["id"] = id }
            emit(event)
        case "tick": break
        case "close":
            try check(bp_conn_close(engine, conn, now()), "close")
        default: throw Failure("unknown op")
        }
        try drain()
    }
    func step() throws {
        var buf = [UInt8](repeating: 0, count: 65536)
        // Bound UDP work per reactor tick so sustained traffic cannot starve stdin/timers/close.
        for _ in 0..<128 {
            var address = sockaddr_in(); var length = socklen_t(MemoryLayout<sockaddr_in>.size)
            let count = withUnsafeMutablePointer(to: &address) { p in p.withMemoryRebound(to: sockaddr.self, capacity: 1) { recvfrom(socketFD, &buf, buf.count, 0, $0, &length) } }
            if count < 0 { if errno == EAGAIN || errno == EWOULDBLOCK { break }; throw Failure("UDP receive failed") }
            guard address.sin_addr.s_addr == remoteIP.bigEndian else { continue }
            try buf.withUnsafeBufferPointer { try check(bp_conn_on_udp_v4(engine, conn, localIP, localPort, remoteIP, UInt16(bigEndian: address.sin_port), $0.baseAddress!, count, now()), "udp") }
        }
        if !closed { try check(bp_conn_on_timer(engine, conn, now()), "timer") }
        try drain()
    }
    func drain() throws {
        for _ in 0..<128 {
            let batch = try output { bp_conn_poll_batch(engine, conn, $0, $1) }
            if batch.isEmpty { return }
            var pos = 0
            while pos < batch.count {
                guard pos + 7 <= batch.count else { throw Failure("truncated Blood action") }
                let kind = batch[pos]
                let size = (0..<4).reduce(0) { $0 | (Int(batch[pos + 3 + $1]) << (8 * $1)) }
                pos += 7
                guard size <= batch.count - pos else { throw Failure("invalid Blood action size") }
                let payload = Data(batch[pos..<pos + size]); pos += size
                switch kind {
                case 1:
                    guard payload.count >= 8, payload[0] == 4 else { throw Failure("unsupported UDP address") }
                    // Defense in depth: SDP cannot expand the configured network boundary.
                    let target = (1...4).reduce(UInt32(0)) { $0 << 8 | UInt32(payload[$1]) }
                    guard target == remoteIP else { throw Failure("destination outside exact remote IP refused") }
                    let fromSize: Int
                    switch payload[7] { case 0: fromSize = 1; case 4: fromSize = 7; case 6: fromSize = 19; default: throw Failure("bad source address") }
                    guard payload.count >= 7 + fromSize else { throw Failure("bad UDP action") }
                    var address = sockaddr_in(); address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size); address.sin_family = sa_family_t(AF_INET)
                    address.sin_addr.s_addr = remoteIP.bigEndian; address.sin_port = (UInt16(payload[5]) << 8 | UInt16(payload[6])).bigEndian
                    let data = payload.dropFirst(7 + fromSize)
                    let count = data.withUnsafeBytes { b in withUnsafePointer(to: &address) { p in p.withMemoryRebound(to: sockaddr.self, capacity: 1) { sendto(socketFD, b.baseAddress, b.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } } }
                    guard count == data.count else { throw Failure("UDP send failed") }
                case 2: throw Failure("relay action refused")
                case 3:
                    guard payload.count >= 34, payload[1] == 1, Data(payload[2..<34]) == peer else { throw Failure("authenticated peer pin mismatch") }
                    connected = true
                    emit(["event": "connected", "peerKey": hex(peer), "path": "direct"])
                case 5:
                    guard connected else { throw Failure("frame before authentication") }
                    emit(["event": "receive", "data": payload.base64EncodedString()])
                case 6:
                    emit(["event": "halfClosed"])
                case 7:
                    closed = true; connected = false
                    emit(["event": "closed", "reason": payload.first ?? 255])
                case 9:
                    guard payload.count >= 2 else { throw Failure("invalid signal action") }
                    let n = Int(payload[0]) | Int(payload[1]) << 8
                    guard n + 2 <= payload.count else { throw Failure("invalid signal action") }
                    emit(["event": "signal", "kind": String(decoding: payload[2..<2+n], as: UTF8.self), "value": String(decoding: payload[(2+n)...], as: UTF8.self)])
                default: break
                }
            }
        }
        throw Failure("action budget exceeded")
    }
}

var endpoint: Endpoint?
var input = Data()
var running = true
_ = fcntl(STDIN_FILENO, F_SETFL, O_NONBLOCK)
while running {
    var fds = [pollfd(fd: STDIN_FILENO, events: Int16(POLLIN), revents: 0)]
    if let ep = endpoint { fds.append(pollfd(fd: ep.socketFD, events: Int16(POLLIN), revents: 0)) }
    _ = poll(&fds, nfds_t(fds.count), 10)
    if fds[0].revents & Int16(POLLIN | POLLHUP) != 0 {
        var buffer = [UInt8](repeating: 0, count: 16384)
        let n = Darwin.read(STDIN_FILENO, &buffer, buffer.count)
        if n == 0 { running = false }
        else if n > 0 { input.append(contentsOf: buffer.prefix(n)) }
    }
    if input.count > 262144 { emit(["event": "error", "message": "input limit exceeded"]); break }
    while let newline = input.firstIndex(of: 10) {
        let line = Data(input[..<newline]); input.removeSubrange(...newline)
        do {
            guard let object = try JSONSerialization.jsonObject(with: line) as? [String: Any], let op = object["op"] as? String else { throw Failure("expected JSON object with op") }
            if op == "identity" {
                guard endpoint == nil, let value = object["seedHex"] as? String else { throw Failure("identity requires seedHex before init") }
                var seed = try bytes(value); defer { seed.resetBytes(in: 0..<seed.count) }
                emit(["event": "identity", "peerKey": hex(try Curve25519.Signing.PrivateKey(rawRepresentation: seed).publicKey.rawRepresentation)])
            } else if op == "init" {
                guard endpoint == nil else { throw Failure("already initialized") }
                endpoint = try Endpoint(object)
            } else {
                guard let ep = endpoint else { throw Failure("init required") }
                try ep.command(object)
            }
        } catch { emit(["event": "error", "message": String(describing: error)]) }
    }
    do { try endpoint?.step() } catch { emit(["event": "error", "message": String(describing: error)]); running = false }
}
endpoint = nil
