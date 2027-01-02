import CryptoKit
import Foundation

public protocol DirectResponsePath: Sendable {
    func offer(_ frame: Data) async -> Bool
    func take(_ digest: String) async -> Data?
    func close() async
}

public enum DirectDigest {
    public static func of(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
}
