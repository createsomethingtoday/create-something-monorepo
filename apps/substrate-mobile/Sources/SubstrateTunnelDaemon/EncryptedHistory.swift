#if os(macOS)
import CryptoKit
import Darwin
import Foundation
import SubstrateTunnelKit

/// Private, per-host/device history. The process lock is held for this object's lifetime;
/// the mutex serializes callers sharing the object. No plaintext or private key is written.
final class EncryptedHistory: LiveHistoryStore, @unchecked Sendable {
    enum StoreError: Error {
        case systemCall(String, Int32)
        case unsafeFile
        case alreadyOpen
        case corruptRecord
    }

    private let directoryFD: Int32
    private let lockFD: Int32
    private let key: SymmetricKey
    private let nameKey: SymmetricKey
    private let scope: Data
    private let mutex = NSLock()

    init(directory: URL, hostId: String, deviceId: String, keys: DeviceKeyPair) throws {
        // JSON array encoding avoids delimiter ambiguity in arbitrary identifiers.
        let scope = try JSONEncoder().encode(["substrate-history/v1", hostId, deviceId])
        self.scope = scope
        let input = SymmetricKey(data: keys.x25519RawPrivateKeyData)
        key = HKDF<SHA256>.deriveKey(inputKeyMaterial: input,
            salt: Data("substrate-history/v1/at-rest".utf8), info: scope, outputByteCount: 32)
        nameKey = HKDF<SHA256>.deriveKey(inputKeyMaterial: input,
            salt: Data("substrate-history/v1/filenames".utf8), info: scope, outputByteCount: 32)

        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                attributes: [.posixPermissions: 0o700])
        let base = Darwin.open(directory.path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
        guard base >= 0 else { throw StoreError.systemCall("open history directory", errno) }
        defer { Darwin.close(base) }
        try Self.check(base, directory: true)
        guard fchmod(base, 0o700) == 0 else { throw StoreError.systemCall("chmod history directory", errno) }
        let name = Self.hex(SHA256.hash(data: scope))
        if mkdirat(base, name, 0o700) != 0 && errno != EEXIST {
            throw StoreError.systemCall("create history scope", errno)
        }
        let scoped = openat(base, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
        guard scoped >= 0 else { throw StoreError.systemCall("open history scope", errno) }
        var acquiredLock: Int32 = -1
        do {
            try Self.check(scoped, directory: true)
            guard fchmod(scoped, 0o700) == 0 else { throw StoreError.systemCall("chmod history scope", errno) }
            acquiredLock = openat(scoped, ".writer.lock", O_RDWR | O_CREAT | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK, 0o600)
            guard acquiredLock >= 0 else { throw StoreError.systemCall("open history lock", errno) }
            try Self.check(acquiredLock, directory: false)
            guard fchmod(acquiredLock, 0o600) == 0 else { throw StoreError.systemCall("chmod history lock", errno) }
            guard flock(acquiredLock, LOCK_EX | LOCK_NB) == 0 else {
                if errno == EWOULDBLOCK { throw StoreError.alreadyOpen }
                throw StoreError.systemCall("lock history", errno)
            }
        } catch {
            if acquiredLock >= 0 { Darwin.close(acquiredLock) }
            Darwin.close(scoped)
            throw error
        }
        directoryFD = scoped
        lockFD = acquiredLock
    }

    deinit {
        // Do not unlink the lock: another process may already hold its inode open.
        Darwin.close(lockFD)
        Darwin.close(directoryFD)
    }

    func load() throws -> [LiveConversation] {
        mutex.lock()
        defer { mutex.unlock() }
        // A new open file description keeps repeated directory enumeration independent.
        let listingFD = openat(directoryFD, ".", O_RDONLY | O_DIRECTORY | O_CLOEXEC)
        guard listingFD >= 0 else { throw StoreError.systemCall("list history", errno) }
        guard let listing = fdopendir(listingFD) else {
            let code = errno
            Darwin.close(listingFD)
            throw StoreError.systemCall("list history", code)
        }
        defer { closedir(listing) }
        var result: [LiveConversation] = []
        while true {
            errno = 0
            guard let entry = readdir(listing) else {
                if errno != 0 { throw StoreError.systemCall("read history directory", errno) }
                break
            }
            let name = withUnsafePointer(to: &entry.pointee.d_name) {
                $0.withMemoryRebound(to: CChar.self, capacity: Int(MAXNAMLEN) + 1) { String(cString: $0) }
            }
            if name == "." || name == ".." || name == ".writer.lock" || name.hasPrefix(".pending-") { continue }
            guard name.count == 68, name.hasSuffix(".gcm"),
                  name.dropLast(4).allSatisfy({ $0.isHexDigit && !$0.isUppercase }) else {
                throw StoreError.corruptRecord
            }
            let encrypted = try readRecord(name)
            let clear = try AES.GCM.open(AES.GCM.SealedBox(combined: encrypted), using: key,
                                         authenticating: authenticationData(name))
            let conversation = try JSONDecoder().decode(LiveConversation.self, from: clear)
            guard filename(conversation.chat.chatId) == name else { throw StoreError.corruptRecord }
            result.append(conversation)
        }
        return result.sorted { $0.chat.chatId < $1.chat.chatId }
    }

    func save(_ conversation: LiveConversation) throws {
        mutex.lock()
        defer { mutex.unlock() }
        let name = filename(conversation.chat.chatId)
        let clear = try JSONEncoder().encode(conversation)
        guard let encrypted = try AES.GCM.seal(clear, using: key,
            authenticating: authenticationData(name)).combined else { throw StoreError.corruptRecord }
        let temporary = ".pending-" + UUID().uuidString
        let fd = openat(directoryFD, temporary, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard fd >= 0 else { throw StoreError.systemCall("create history record", errno) }
        defer {
            Darwin.close(fd)
            unlinkat(directoryFD, temporary, 0)
        }
        guard fchmod(fd, 0o600) == 0 else { throw StoreError.systemCall("chmod history record", errno) }
        try encrypted.withUnsafeBytes { bytes in
            var offset = 0
            while offset < bytes.count {
                let count = Darwin.write(fd, bytes.baseAddress!.advanced(by: offset), bytes.count - offset)
                if count < 0 && errno == EINTR { continue }
                guard count > 0 else { throw StoreError.systemCall("write history record", errno) }
                offset += count
            }
        }
        guard fsync(fd) == 0 else { throw StoreError.systemCall("sync history record", errno) }
        guard renameat(directoryFD, temporary, directoryFD, name) == 0 else {
            throw StoreError.systemCall("replace history record", errno)
        }
        // Rename is the commit point. A later directory sync failure must not report a
        // failed save after the record has changed (LiveHistoryStore's rollback contract).
        _ = fsync(directoryFD)
    }

    private func filename(_ chatId: String) -> String {
        Self.hex(HMAC<SHA256>.authenticationCode(for: Data(chatId.utf8), using: nameKey)) + ".gcm"
    }

    private func authenticationData(_ filename: String) -> Data {
        scope + Data([0]) + Data(filename.utf8)
    }

    private func readRecord(_ name: String) throws -> Data {
        let fd = openat(directoryFD, name, O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK)
        guard fd >= 0 else { throw StoreError.systemCall("open history record", errno) }
        defer { Darwin.close(fd) }
        try Self.check(fd, directory: false)
        var buffer = [UInt8](repeating: 0, count: 16_384)
        var data = Data()
        while true {
            let count = Darwin.read(fd, &buffer, buffer.count)
            if count < 0 && errno == EINTR { continue }
            guard count >= 0 else { throw StoreError.systemCall("read history record", errno) }
            if count == 0 { return data }
            data.append(contentsOf: buffer.prefix(count))
        }
    }

    private static func check(_ fd: Int32, directory: Bool) throws {
        var value = stat()
        guard fstat(fd, &value) == 0 else { throw StoreError.systemCall("stat history", errno) }
        guard value.st_uid == geteuid(),
              value.st_mode & S_IFMT == (directory ? S_IFDIR : S_IFREG),
              directory || (value.st_nlink == 1 && value.st_mode & 0o077 == 0) else {
            throw StoreError.unsafeFile
        }
    }

    private static func hex<C: Sequence>(_ bytes: C) -> String where C.Element == UInt8 {
        bytes.map { String(format: "%02x", $0) }.joined()
    }
}
#endif
