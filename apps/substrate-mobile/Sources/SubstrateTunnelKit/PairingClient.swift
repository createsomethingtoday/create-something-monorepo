import Foundation

public struct RegisteredDeviceInfo: Codable, Sendable, Equatable, Identifiable {
    public var id: String { deviceId }
    public let deviceId: String
    public let ownerSub: String
    public let role: DeviceRole
    public let hostId: String?
    public let label: String
    public let ed25519PublicKey: String
    public let x25519PublicKey: String
    public let allowedSpaces: [String]
    public let explicitOptInSpaces: [String]
    public let capabilityTier: CapabilityTier
    public let createdAt: Int64
    public let revokedAt: Int64?

    public init(
        deviceId: String,
        ownerSub: String,
        role: DeviceRole,
        hostId: String? = nil,
        label: String,
        ed25519PublicKey: String,
        x25519PublicKey: String,
        allowedSpaces: [String],
        explicitOptInSpaces: [String] = [],
        capabilityTier: CapabilityTier,
        createdAt: Int64,
        revokedAt: Int64? = nil
    ) {
        self.deviceId = deviceId
        self.ownerSub = ownerSub
        self.role = role
        self.hostId = hostId
        self.label = label
        self.ed25519PublicKey = ed25519PublicKey
        self.x25519PublicKey = x25519PublicKey
        self.allowedSpaces = allowedSpaces
        self.explicitOptInSpaces = explicitOptInSpaces
        self.capabilityTier = capabilityTier
        self.createdAt = createdAt
        self.revokedAt = revokedAt
    }
}

public struct QRStartResponse: Codable, Sendable, Equatable {
    public let pairingId: String
    public let nonce: String
    public let hostId: String
    public let hostDeviceId: String
    public let expiresAt: Int64
    public let allowedSpaces: [String]
    public let capabilityTier: CapabilityTier
    public let qrUri: String
}

public struct QRClaimResponse: Codable, Sendable, Equatable {
    public let device: RegisteredDeviceInfo
    public let hostId: String
}

public struct RemoteJoinRequestResponse: Codable, Sendable, Equatable {
    public let requestId: String
    public let verificationCode: String
    public let pollToken: String
    public let expiresAt: Int64
}

public struct RemoteJoinPollResponse: Codable, Sendable, Equatable {
    public let status: String
    public let deviceId: String?
    public let ownerSub: String?
    public let hostId: String?
    public let allowedSpaces: [String]?
    public let capabilityTier: CapabilityTier?
}

public struct PendingRemoteRequestSummary: Codable, Sendable, Equatable, Identifiable {
    public var id: String { requestId }
    public let requestId: String
    public let verificationCode: String
    public let role: DeviceRole
    public let hostId: String?
    public let label: String
    public let ed25519PublicKey: String
    public let x25519PublicKey: String
    public let status: String
    public let createdAt: Int64
    public let expiresAt: Int64

    public init(
        requestId: String,
        verificationCode: String,
        role: DeviceRole,
        hostId: String? = nil,
        label: String,
        ed25519PublicKey: String,
        x25519PublicKey: String,
        status: String = "pending",
        createdAt: Int64,
        expiresAt: Int64
    ) {
        self.requestId = requestId
        self.verificationCode = verificationCode
        self.role = role
        self.hostId = hostId
        self.label = label
        self.ed25519PublicKey = ed25519PublicKey
        self.x25519PublicKey = x25519PublicKey
        self.status = status
        self.createdAt = createdAt
        self.expiresAt = expiresAt
    }
}

public enum ControlPlaneError: Error, Sendable, Equatable {
    case httpStatus(Int, String)
    case invalidURL
}

public actor RelayControlPlaneClient {
    private let baseURL: URL
    private let session: URLSession

    public init(baseURL: URL = URL(string: "https://relay.createsomething.space")!, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.session = session
    }

    public func startQRPairing(
        identityJWT: String,
        hostId: String,
        hostLabel: String,
        keys: DeviceKeyPair,
        policy: SpaceRemotePolicy,
        capabilityTier: CapabilityTier = .operatorTier
    ) async throws -> QRStartResponse {
        _ = try policy.validate()
        let body: [String: Any] = [
            "hostId": hostId,
            "hostLabel": hostLabel,
            "hostEd25519PublicKey": keys.ed25519PublicKeyB64,
            "hostX25519PublicKey": keys.x25519PublicKeyB64,
            "allowedSpaces": policy.allowedSpaces,
            "explicitOptInSpaces": policy.explicitOptInSpaces,
            "capabilityTier": capabilityTier.rawValue
        ]
        return try await requestJSON(
            method: "POST",
            path: "/v1/pairing/qr/start",
            bearerToken: identityJWT,
            jsonBody: body
        )
    }

    public func claimQRPairing(
        identityJWT: String,
        qr: PairingQRURI,
        label: String,
        keys: DeviceKeyPair
    ) async throws -> QRClaimResponse {
        let body: [String: Any] = [
            "pairingId": qr.pairingId,
            "nonce": qr.nonce,
            "label": label,
            "ed25519PublicKey": keys.ed25519PublicKeyB64,
            "x25519PublicKey": keys.x25519PublicKeyB64
        ]
        return try await requestJSON(
            method: "POST",
            path: "/v1/pairing/qr/claim",
            bearerToken: identityJWT,
            jsonBody: body
        )
    }

    public func submitRemoteJoinRequest(
        targetEmail: String,
        role: DeviceRole,
        hostId: String? = nil,
        label: String,
        keys: DeviceKeyPair
    ) async throws -> RemoteJoinRequestResponse {
        var body: [String: Any] = [
            "targetEmail": targetEmail,
            "role": role.rawValue,
            "label": label,
            "ed25519PublicKey": keys.ed25519PublicKeyB64,
            "x25519PublicKey": keys.x25519PublicKeyB64
        ]
        if let hostId { body["hostId"] = hostId }
        return try await requestJSON(
            method: "POST",
            path: "/v1/pairing/remote-request",
            bearerToken: nil,
            jsonBody: body
        )
    }

    public func pollRemoteJoinRequest(
        requestId: String,
        email: String,
        pollToken: String
    ) async throws -> RemoteJoinPollResponse {
        var components = URLComponents(url: baseURL.appendingPathComponent("/v1/pairing/remote-requests/\(requestId)"), resolvingAgainstBaseURL: false)
        components?.queryItems = [URLQueryItem(name: "email", value: email)]
        guard let url = components?.url else { throw ControlPlaneError.invalidURL }
        return try await sendURLRequest(method: "GET", url: url, bearerToken: pollToken, bodyData: nil)
    }

    public func listPendingRemoteRequests(identityJWT: String) async throws -> [PendingRemoteRequestSummary] {
        struct Wrapper: Codable { let requests: [PendingRemoteRequestSummary] }
        let res: Wrapper = try await requestJSON(
            method: "GET",
            path: "/v1/pairing/remote-requests",
            bearerToken: identityJWT,
            jsonBody: nil
        )
        return res.requests
    }

    public func decideRemoteRequest(
        identityJWT: String,
        requestId: String,
        approve: Bool,
        verificationCode: String? = nil,
        policy: SpaceRemotePolicy = .defaultCreateSomething,
        capabilityTier: CapabilityTier = .operatorTier
    ) async throws {
        var body: [String: Any] = ["decision": approve ? "approve" : "deny"]
        if approve {
            _ = try policy.validate()
            body["allowedSpaces"] = policy.allowedSpaces
            body["explicitOptInSpaces"] = policy.explicitOptInSpaces
            body["capabilityTier"] = capabilityTier.rawValue
            if let verificationCode {
                body["verificationCode"] = verificationCode
            }
        }
        let _: JSONValue = try await requestJSON(
            method: "POST",
            path: "/v1/pairing/remote-requests/\(requestId)/decide",
            bearerToken: identityJWT,
            jsonBody: body
        )
    }

    public func listDevices(identityJWT: String) async throws -> [RegisteredDeviceInfo] {
        struct Wrapper: Codable { let devices: [RegisteredDeviceInfo] }
        let res: Wrapper = try await requestJSON(
            method: "GET",
            path: "/v1/devices",
            bearerToken: identityJWT,
            jsonBody: nil
        )
        return res.devices
    }

    public func updateDevicePolicy(
        identityJWT: String,
        deviceId: String,
        policy: SpaceRemotePolicy,
        capabilityTier: CapabilityTier
    ) async throws -> RegisteredDeviceInfo {
        _ = try policy.validate()
        struct Wrapper: Codable { let device: RegisteredDeviceInfo }
        let res: Wrapper = try await requestJSON(
            method: "PATCH",
            path: "/v1/devices/\(deviceId)/policy",
            bearerToken: identityJWT,
            jsonBody: [
                "allowedSpaces": policy.allowedSpaces,
                "explicitOptInSpaces": policy.explicitOptInSpaces,
                "capabilityTier": capabilityTier.rawValue
            ]
        )
        return res.device
    }

    public func revokeDevice(identityJWT: String, deviceId: String) async throws {
        let _: JSONValue = try await requestJSON(
            method: "POST",
            path: "/v1/devices/\(deviceId)/revoke",
            bearerToken: identityJWT,
            jsonBody: nil
        )
    }

    public static var detectedApnsEnvironment: String {
        if let raw = Bundle.main.object(forInfoDictionaryKey: "SubstrateAPSEnvironment") as? String {
            switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
            case "development", "sandbox":
                return "sandbox"
            case "production":
                return "production"
            default:
                break
            }
        }
        #if DEBUG
        return "sandbox"
        #else
        return "production"
        #endif
    }

    public func setPushToken(
        identityJWT: String,
        deviceId: String,
        token: Data?,
        environment: String? = RelayControlPlaneClient.detectedApnsEnvironment
    ) async throws {
        guard deviceId.range(of: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$", options: .regularExpression) != nil else {
            throw ControlPlaneError.invalidURL
        }
        let body: [String: String]? = token.map { bytes in
            var payload = ["apnsToken": bytes.map { String(format: "%02x", $0) }.joined()]
            if let environment, environment == "sandbox" || environment == "production" {
                payload["environment"] = environment
            }
            return payload
        }
        let _: JSONValue = try await requestJSON(method: token == nil ? "DELETE" : "POST",
            path: "/v1/devices/\(deviceId)/push-token", bearerToken: identityJWT, jsonBody: body)
    }

    public func sendSignedPush(
        hostKeys: DeviceKeyPair,
        hostId: String,
        deviceId: String,
        targetDeviceIds: [String],
        category: PushCategory,
        spaceId: String,
        badgeCount: Int? = nil
    ) async throws -> JSONValue {
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)
        let nonce = E2EESessionCipher.randomBase64URL(byteCount: 16)
        let sortedTargets = Array(Set(targetDeviceIds)).sorted()
        let transcript = Transcripts.pushNotify(
            hostId: hostId,
            deviceId: deviceId,
            category: category,
            spaceId: spaceId,
            targetDeviceIds: sortedTargets,
            badgeCount: badgeCount,
            timestamp: timestamp,
            nonce: nonce
        )
        let signature = try hostKeys.signEd25519(transcript)
        let payload = PushNotifyPayload(
            hostId: hostId,
            deviceId: deviceId,
            targetDeviceIds: sortedTargets,
            category: category,
            spaceId: spaceId,
            badgeCount: badgeCount,
            timestamp: timestamp,
            nonce: nonce,
            signature: signature
        )
        let bodyData = try JSONEncoder().encode(payload)
        return try await sendURLRequest(
            method: "POST",
            url: baseURL.appendingPathComponent("/v1/push/notify"),
            bearerToken: nil,
            bodyData: bodyData
        )
    }

    private func requestJSON<T: Decodable>(
        method: String,
        path: String,
        bearerToken: String?,
        jsonBody: [String: Any]?
    ) async throws -> T {
        let url = baseURL.appendingPathComponent(path)
        let bodyData = try jsonBody.map { try JSONSerialization.data(withJSONObject: $0) }
        return try await sendURLRequest(method: method, url: url, bearerToken: bearerToken, bodyData: bodyData)
    }

    private func sendURLRequest<T: Decodable>(
        method: String,
        url: URL,
        bearerToken: String?,
        bodyData: Data?
    ) async throws -> T {
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let bearerToken {
            req.setValue("Bearer \(bearerToken)", forHTTPHeaderField: "Authorization")
        }
        if let bodyData {
            req.httpBody = bodyData
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await session.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(status) else {
            let reason = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String ?? "request_failed"
            throw ControlPlaneError.httpStatus(status, reason)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}

public struct IdentityLoginResponse: Codable, Sendable {
    public let accessToken: String
    public let userEmail: String
    public let userSub: String

    public init(accessToken: String, userEmail: String, userSub: String) {
        self.accessToken = accessToken
        self.userEmail = userEmail
        self.userSub = userSub
    }
}

public actor IdentityAuthClient {
    private let issuer: URL
    private let audience: String
    private let session: URLSession

    public init(
        issuer: URL = RelayConstants.defaultIdentityIssuer,
        audience: String = RelayConstants.defaultIdentityAudience,
        session: URLSession = .shared
    ) {
        self.issuer = issuer
        self.audience = audience
        self.session = session
    }

    public func login(email: String, password: String) async throws -> IdentityLoginResponse {
        var req = URLRequest(url: issuer.appendingPathComponent("/v1/auth/login"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.httpBody = try JSONSerialization.data(withJSONObject: [
            "email": email.trimmingCharacters(in: .whitespacesAndNewlines),
            "password": password,
            "audience": audience
        ])
        let (data, response) = try await session.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            throw ControlPlaneError.httpStatus(status, "identity_login_failed")
        }
        guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let accessToken = obj["access_token"] as? String,
              let user = obj["user"] as? [String: Any],
              let userEmail = user["email"] as? String,
              let userSub = user["id"] as? String else {
            throw ControlPlaneError.httpStatus(status, "malformed_identity_response")
        }
        return IdentityLoginResponse(accessToken: accessToken, userEmail: userEmail, userSub: userSub)
    }
}
