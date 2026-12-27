import Foundation

public enum LanConnectionState: Sendable, Equatable {
    case relayE2EE
    case lanDirect(LanEndpointHint)
}

public enum LanUpgradeDecision: Sendable, Equatable {
    case upgraded(LanEndpointHint)
    case stayedOnRelay(reason: String)
}

/// Evaluates encrypted `lan.hint` messages received over E2EE sessions.
/// Restricts direct-path upgrades strictly to private RFC1918/loopback/IPv6 link-local/ULA addresses.
public actor LanDirectUpgradeManager {
    public private(set) var state: LanConnectionState = .relayE2EE
    public private(set) var lastFallbackReason: String?

    public init() {}

    public static func isPrivateLanHost(_ host: String) -> Bool {
        let trimmed = host.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !trimmed.isEmpty else { return false }

        // Reject hostnames / DNS redirects outright; accept literal private IPs only.
        if trimmed.contains(":") {
            if trimmed == "::1" { return true }
            if trimmed.hasPrefix("fe80:") { return true }
            if trimmed.hasPrefix("fc") || trimmed.hasPrefix("fd") {
                return trimmed.range(of: #"^f[cd][0-9a-f]{0,2}:"#, options: .regularExpression) != nil
            }
            return false
        }

        let parts = trimmed.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4 else { return false }
        var octets: [Int] = []
        for part in parts {
            guard !part.isEmpty, part.allSatisfy(\.isASCII), part.allSatisfy(\.isNumber),
                  let value = Int(part), (0...255).contains(value) else {
                return false
            }
            octets.append(value)
        }
        let (a, b) = (octets[0], octets[1])
        if a == 127 { return true }
        if a == 10 { return true }
        if a == 172 && (16...31).contains(b) { return true }
        if a == 192 && b == 168 { return true }
        return false
    }

    public static func isValidFingerprint(_ hex: String) -> Bool {
        let normalized = hex.lowercased()
        guard normalized.count == 64 else { return false }
        return normalized.allSatisfy { c in
            (c >= "0" && c <= "9") || (c >= "a" && c <= "f")
        }
    }

    public func evaluate(
        hint: LanEndpointHint,
        nowMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000),
        probe: @Sendable (String, Int) async -> Bool
    ) async -> LanUpgradeDecision {
        guard hint.expiresAt > nowMs else {
            return .stayedOnRelay(reason: "hint_expired")
        }
        guard (1024...65535).contains(hint.port) else {
            return .stayedOnRelay(reason: "invalid_port")
        }
        guard Self.isValidFingerprint(hint.certFingerprintSHA256) else {
            return .stayedOnRelay(reason: "invalid_cert_fingerprint")
        }
        guard Self.isPrivateLanHost(hint.host) else {
            return .stayedOnRelay(reason: "non_private_host_rejected")
        }
        let reachable = await probe(hint.host, hint.port)
        guard reachable else {
            return .stayedOnRelay(reason: "lan_probe_unreachable")
        }
        state = .lanDirect(hint)
        lastFallbackReason = nil
        return .upgraded(hint)
    }

    public func fallbackToRelay(reason: String) {
        state = .relayE2EE
        lastFallbackReason = reason
    }
}
