import Foundation
import SubstrateTunnelKit
import Testing

@Test("Ed25519 sign, verify, and tamper rejection")
func ed25519SignVerify() throws {
    let keys = DeviceKeyPair()
    let message = Transcripts.hostAuth(
        hostId: "host_studio",
        deviceId: "dev_studio",
        leaseEpoch: 3,
        nonce: "nonce_0123456789abcdef",
        protocolVersion: 1
    )
    let signature = try keys.signEd25519(message)
    #expect(DeviceKeyPair.verifyEd25519(publicKeyB64: keys.ed25519PublicKeyB64, message: message, signatureB64: signature))
    #expect(!DeviceKeyPair.verifyEd25519(publicKeyB64: keys.ed25519PublicKeyB64, message: message + "x", signatureB64: signature))
}

@Test("X25519 + HKDF-SHA256 + AES-256-GCM roundtrip and AAD tamper rejection")
func e2eeSessionCipherRoundtrip() throws {
    let alice = DeviceKeyPair()
    let bob = DeviceKeyPair()
    let sessionId = "sess-1"

    let aliceCipher = try E2EESessionCipher.derive(
        localX25519PrivateKey: alice.x25519PrivateKey,
        remoteX25519PublicKeyB64: bob.x25519PublicKeyB64,
        sessionId: sessionId
    )
    let bobCipher = try E2EESessionCipher.derive(
        localX25519PrivateKey: bob.x25519PrivateKey,
        remoteX25519PublicKeyB64: alice.x25519PublicKeyB64,
        sessionId: sessionId
    )

    let request = RPCRequest(id: "req-1", method: "chat.send", params: ["text": .string("hello secret")])
    let frame = try aliceCipher.seal(request, sessionId: sessionId, seq: 1)
    let opened = try bobCipher.open(RPCRequest.self, frame: frame)
    #expect(opened == request)

    // Sequence tamper changes AAD and must fail authentication.
    let tamperedSeq = OpaqueCipherFrame(sessionId: frame.sessionId, seq: 2, nonce: frame.nonce, ciphertext: frame.ciphertext)
    #expect(throws: SubstrateCryptoError.authenticationFailed) {
        _ = try bobCipher.open(RPCRequest.self, frame: tamperedSeq)
    }

    // Wrong peer key must fail authentication.
    let eve = DeviceKeyPair()
    let eveCipher = try E2EESessionCipher.derive(
        localX25519PrivateKey: eve.x25519PrivateKey,
        remoteX25519PublicKeyB64: alice.x25519PublicKeyB64,
        sessionId: sessionId
    )
    #expect(throws: SubstrateCryptoError.authenticationFailed) {
        _ = try eveCipher.open(RPCRequest.self, frame: frame)
    }
}

@Test("PairingQRURI parsing accepts valid URIs and rejects malformed input")
func pairingQRURIParsing() throws {
    let original = PairingQRURI(
        pairingId: "qr_abc123",
        nonce: "nonce_0123456789abcdef0123",
        hostId: "host_studio"
    )
    let parsed = try PairingQRURI.parse(original.uriString)
    #expect(parsed == original)

    #expect(throws: ProtocolValidationError.self) {
        _ = try PairingQRURI.parse("https://evil.example/pair?pairingId=a&nonce=0123456789abcdef&host=h")
    }
    #expect(throws: ProtocolValidationError.self) {
        _ = try PairingQRURI.parse("substrate://pair/v1?pairingId=a&nonce=short&host=h")
    }
}

@Test("SpaceRemotePolicy denies webflow unless explicitly opted in")
func spaceRemotePolicyIsolation() throws {
    let csOnly = try SpaceRemotePolicy(allowedSpaces: ["create-something"]).validate()
    #expect(csOnly.allows(spaceId: "create-something"))
    #expect(!csOnly.allows(spaceId: "webflow"))

    #expect(throws: ProtocolValidationError.spaceDeniedWithoutExplicitOptIn("webflow")) {
        _ = try SpaceRemotePolicy(allowedSpaces: ["create-something", "webflow"]).validate()
    }

    let optedIn = try SpaceRemotePolicy(
        allowedSpaces: ["create-something", "webflow"],
        explicitOptInSpaces: ["webflow"]
    ).validate()
    #expect(optedIn.allows(spaceId: "webflow"))
}

@Test("CapabilityTier ACL matrix enforces observer/operator/remote boundaries")
func capabilityTierMatrix() {
    #expect(CapabilityTier.observer.allows(rpcMethod: "status.get"))
    #expect(CapabilityTier.observer.allows(rpcMethod: "inbox.list"))
    #expect(!CapabilityTier.observer.allows(rpcMethod: "chat.send"))
    #expect(!CapabilityTier.observer.allows(rpcMethod: "approval.decide"))
    #expect(!CapabilityTier.observer.allows(rpcMethod: "vault.edit"))

    #expect(CapabilityTier.operatorTier.allows(rpcMethod: "chat.send"))
    #expect(CapabilityTier.operatorTier.allows(rpcMethod: "approval.decide"))
    #expect(!CapabilityTier.operatorTier.allows(rpcMethod: "vault.edit"))
    #expect(!CapabilityTier.operatorTier.allows(rpcMethod: "mac.accessibility"))
    #expect(CapabilityTier.fullLocalOptIn.allows(rpcMethod: "mac.accessibility", isLocalTrusted: true))
}
