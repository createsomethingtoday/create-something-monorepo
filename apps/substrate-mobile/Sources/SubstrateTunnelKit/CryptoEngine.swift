import CryptoKit
import Foundation

public enum SubstrateCryptoError: Error, Sendable, Equatable {
    case invalidKeyLength
    case invalidSignatureLength
    case invalidNonceLength
    case invalidCiphertextLength
    case authenticationFailed
}

public struct DeviceKeyPair: Sendable {
    public let ed25519PrivateKey: Curve25519.Signing.PrivateKey
    public let x25519PrivateKey: Curve25519.KeyAgreement.PrivateKey

    public init(
        ed25519PrivateKey: Curve25519.Signing.PrivateKey = .init(),
        x25519PrivateKey: Curve25519.KeyAgreement.PrivateKey = .init()
    ) {
        self.ed25519PrivateKey = ed25519PrivateKey
        self.x25519PrivateKey = x25519PrivateKey
    }

    public init(ed25519RawPrivateKey: Data, x25519RawPrivateKey: Data) throws {
        guard ed25519RawPrivateKey.count == 32, x25519RawPrivateKey.count == 32 else {
            throw SubstrateCryptoError.invalidKeyLength
        }
        self.ed25519PrivateKey = try Curve25519.Signing.PrivateKey(rawRepresentation: ed25519RawPrivateKey)
        self.x25519PrivateKey = try Curve25519.KeyAgreement.PrivateKey(rawRepresentation: x25519RawPrivateKey)
    }

    public var ed25519PublicKeyB64: String {
        Base64URL.encode(ed25519PrivateKey.publicKey.rawRepresentation)
    }

    public var x25519PublicKeyB64: String {
        Base64URL.encode(x25519PrivateKey.publicKey.rawRepresentation)
    }

    public var ed25519RawPrivateKeyData: Data {
        ed25519PrivateKey.rawRepresentation
    }

    public var x25519RawPrivateKeyData: Data {
        x25519PrivateKey.rawRepresentation
    }

    public func signEd25519(_ message: String) throws -> String {
        let sig = try ed25519PrivateKey.signature(for: Data(message.utf8))
        return Base64URL.encode(sig)
    }

    public static func verifyEd25519(publicKeyB64: String, message: String, signatureB64: String) -> Bool {
        guard let rawKey = try? Base64URL.decode(publicKeyB64), rawKey.count == 32,
              let sig = try? Base64URL.decode(signatureB64), sig.count == 64,
              let publicKey = try? Curve25519.Signing.PublicKey(rawRepresentation: rawKey) else {
            return false
        }
        return publicKey.isValidSignature(sig, for: Data(message.utf8))
    }

    public func serializedForStorage() -> Data {
        var data = Data(capacity: 64)
        data.append(ed25519PrivateKey.rawRepresentation)
        data.append(x25519PrivateKey.rawRepresentation)
        return data
    }

    public static func deserializeFromStorage(_ data: Data) throws -> DeviceKeyPair {
        guard data.count == 64 else {
            throw SubstrateCryptoError.invalidKeyLength
        }
        return try DeviceKeyPair(
            ed25519RawPrivateKey: Data(data.prefix(32)),
            x25519RawPrivateKey: Data(data.suffix(32))
        )
    }
}

public enum Transcripts {
    public static func hostAuth(
        hostId: String,
        deviceId: String,
        leaseEpoch: Int,
        nonce: String,
        protocolVersion: Int = RelayConstants.relayProtocolVersion
    ) -> String {
        [
            "substrate-relay/v1/host-auth",
            hostId,
            deviceId,
            String(leaseEpoch),
            nonce,
            String(protocolVersion)
        ].joined(separator: "\n")
    }

    public static func peerAuth(
        hostId: String,
        deviceId: String,
        sessionId: String,
        nonce: String,
        protocolVersion: Int = RelayConstants.relayProtocolVersion
    ) -> String {
        [
            "substrate-relay/v1/peer-auth",
            hostId,
            deviceId,
            sessionId,
            nonce,
            String(protocolVersion)
        ].joined(separator: "\n")
    }

    public static func pushNotify(
        hostId: String,
        deviceId: String,
        category: PushCategory,
        spaceId: String,
        targetDeviceIds: [String],
        badgeCount: Int? = nil,
        timestamp: Int64,
        nonce: String
    ) -> String {
        let sortedTargets = targetDeviceIds.sorted().joined(separator: ",")
        return [
            "substrate-relay/v1/push-notify",
            hostId,
            deviceId,
            category.rawValue,
            spaceId,
            sortedTargets,
            badgeCount.map(String.init) ?? "",
            String(timestamp),
            nonce
        ].joined(separator: "\n")
    }
}

/// Wire-compatible with Web Crypto X25519 + HKDF-SHA256 + AES-256-GCM in `packages/substrate-relay`.
public struct E2EESessionCipher: Sendable {
    public let sessionId: String
    private let symmetricKey: SymmetricKey

    public init(sessionId: String, symmetricKey: SymmetricKey) {
        self.sessionId = sessionId
        self.symmetricKey = symmetricKey
    }

    public static func derive(
        localX25519PrivateKey: Curve25519.KeyAgreement.PrivateKey,
        remoteX25519PublicKeyB64: String,
        sessionId: String
    ) throws -> E2EESessionCipher {
        let remoteRaw = try Base64URL.decode(remoteX25519PublicKeyB64)
        guard remoteRaw.count == 32 else {
            throw SubstrateCryptoError.invalidKeyLength
        }
        let remotePublicKey = try Curve25519.KeyAgreement.PublicKey(rawRepresentation: remoteRaw)
        let sharedSecret = try localX25519PrivateKey.sharedSecretFromKeyAgreement(with: remotePublicKey)
        let derivedKey = sharedSecret.hkdfDerivedSymmetricKey(
            using: SHA256.self,
            salt: Data("substrate-e2ee-v1-salt".utf8),
            sharedInfo: Data("substrate-rpc/v1:\(sessionId)".utf8),
            outputByteCount: 32
        )
        return E2EESessionCipher(sessionId: sessionId, symmetricKey: derivedKey)
    }

    public func seal<T: Encodable>(_ payload: T, sessionId: String, seq: Int) throws -> OpaqueCipherFrame {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let plaintext = try encoder.encode(payload)
        let nonceBytes = Self.randomBytes(count: 12)
        let nonce = try AES.GCM.Nonce(data: nonceBytes)
        let aad = Data("\(sessionId):\(seq)".utf8)
        let sealedBox = try AES.GCM.seal(plaintext, using: symmetricKey, nonce: nonce, authenticating: aad)
        var combined = Data(capacity: sealedBox.ciphertext.count + sealedBox.tag.count)
        combined.append(sealedBox.ciphertext)
        combined.append(sealedBox.tag)
        let frame = OpaqueCipherFrame(
            sessionId: sessionId,
            seq: seq,
            nonce: Base64URL.encode(nonceBytes),
            ciphertext: Base64URL.encode(combined)
        )
        _ = try frame.encodedData()
        return frame
    }

    public func open<T: Decodable>(_ type: T.Type, frame: OpaqueCipherFrame) throws -> T {
        let nonceData = try Base64URL.decode(frame.nonce)
        guard nonceData.count == 12 else {
            throw SubstrateCryptoError.invalidNonceLength
        }
        let combined = try Base64URL.decode(frame.ciphertext)
        guard combined.count >= 16 else {
            throw SubstrateCryptoError.invalidCiphertextLength
        }
        let ciphertext = combined.dropLast(16)
        let tag = combined.suffix(16)
        let nonce = try AES.GCM.Nonce(data: nonceData)
        let sealedBox = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ciphertext, tag: tag)
        let aad = Data("\(frame.sessionId):\(frame.seq)".utf8)
        let plaintext: Data
        do {
            plaintext = try AES.GCM.open(sealedBox, using: symmetricKey, authenticating: aad)
        } catch {
            throw SubstrateCryptoError.authenticationFailed
        }
        return try JSONDecoder().decode(type, from: plaintext)
    }

    public static func randomBytes(count: Int) -> Data {
        var key = Data(count: count)
        key.withUnsafeMutableBytes { buffer in
            guard let base = buffer.baseAddress else { return }
            _ = SecRandomCopyBytes(kSecRandomDefault, count, base)
        }
        return key
    }

    public static func randomBase64URL(byteCount: Int = 16) -> String {
        Base64URL.encode(randomBytes(count: byteCount))
    }

    public static func sha256Hex(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
}
