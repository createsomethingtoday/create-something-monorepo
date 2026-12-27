import Foundation
import Security

public enum KeyStoreError: Error, Sendable, Equatable {
    case osStatus(Int32)
    case corruptedData
}

public protocol DeviceKeyStore: Sendable {
    func loadOrCreate(account: String) async throws -> DeviceKeyPair
    func save(_ keys: DeviceKeyPair, account: String) async throws
    func delete(account: String) async throws
    func loadLeaseEpoch(hostId: String) async -> Int
    func incrementLeaseEpoch(hostId: String) async throws -> Int
}

public actor InMemoryKeyStore: DeviceKeyStore {
    private var keys: [String: DeviceKeyPair] = [:]
    private var epochs: [String: Int] = [:]

    public init() {}

    public func loadOrCreate(account: String) async throws -> DeviceKeyPair {
        if let existing = keys[account] {
            return existing
        }
        let created = DeviceKeyPair()
        keys[account] = created
        return created
    }

    public func save(_ keys: DeviceKeyPair, account: String) async throws {
        self.keys[account] = keys
    }

    public func delete(account: String) async throws {
        keys.removeValue(forKey: account)
    }

    public func loadLeaseEpoch(hostId: String) async -> Int {
        epochs[hostId] ?? 0
    }

    public func incrementLeaseEpoch(hostId: String) async throws -> Int {
        let next = (epochs[hostId] ?? 0) + 1
        epochs[hostId] = next
        return next
    }
}

public actor AppleKeychainKeyStore: DeviceKeyStore {
    private let service: String
    private let requireBiometricAccessControl: Bool

    public init(
        service: String = "com.createsomething.substrate.tunnel.v1",
        requireBiometricAccessControl: Bool = false
    ) {
        self.service = service
        self.requireBiometricAccessControl = requireBiometricAccessControl
    }

    public func loadOrCreate(account: String) async throws -> DeviceKeyPair {
        if let existing = try loadData(account: account) {
            return try DeviceKeyPair.deserializeFromStorage(existing)
        }
        let created = DeviceKeyPair()
        try await save(created, account: account)
        return created
    }

    public func save(_ keys: DeviceKeyPair, account: String) async throws {
        try saveData(keys.serializedForStorage(), account: account)
    }

    public func delete(account: String) async throws {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw KeyStoreError.osStatus(status)
        }
    }

    public func loadLeaseEpoch(hostId: String) async -> Int {
        let account = "lease_epoch:\(hostId)"
        guard let data = try? loadData(account: account),
              let str = String(data: data, encoding: .utf8),
              let value = Int(str) else {
            return 0
        }
        return value
    }

    public func incrementLeaseEpoch(hostId: String) async throws -> Int {
        let next = await loadLeaseEpoch(hostId: hostId) + 1
        let data = Data(String(next).utf8)
        try saveData(data, account: "lease_epoch:\(hostId)")
        return next
    }

    private func loadData(account: String) throws -> Data? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound {
            return nil
        }
        guard status == errSecSuccess else {
            throw KeyStoreError.osStatus(status)
        }
        guard let data = result as? Data else {
            throw KeyStoreError.corruptedData
        }
        return data
    }

    private func saveData(_ data: Data, account: String) throws {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account
        ]
        let attributes: [String: Any] = [
            kSecValueData as String: data
        ]
        let updateStatus = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if updateStatus == errSecSuccess {
            return
        }
        if updateStatus != errSecItemNotFound {
            throw KeyStoreError.osStatus(updateStatus)
        }

        var addQuery = query
        addQuery[kSecValueData as String] = data
        #if os(iOS)
        if requireBiometricAccessControl,
           let access = SecAccessControlCreateWithFlags(
               kCFAllocatorDefault,
               kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
               .biometryCurrentSet,
               nil
           ) {
            addQuery[kSecAttrAccessControl as String] = access
        } else {
            addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        }
        #else
        addQuery[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        #endif

        let addStatus = SecItemAdd(addQuery as CFDictionary, nil)
        guard addStatus == errSecSuccess else {
            throw KeyStoreError.osStatus(addStatus)
        }
    }
}
