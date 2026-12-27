#if os(macOS)
import Darwin
import Foundation
import Testing
import SubstrateTunnelKit
@testable import SubstrateTunnelDaemon

@Suite struct EncryptedHistoryTests {
    private func temporaryDirectory() throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("encrypted-history-" + UUID().uuidString)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func conversation(_ id: String = "../../private-chat", text: String = "private transcript sentinel") -> LiveConversation {
        LiveConversation(chat: ChatSummary(chatId: id, spaceId: "space", botId: "bot", title: "private title",
            turnCount: 1, updatedAt: 123, contextUsageRatio: 0.1, status: .idle),
            turns: [ChatTurn(id: "turn", role: .user, markdown: text, createdAt: 123)])
    }

    private func records(_ directory: URL) throws -> [URL] {
        let enumerator = try #require(FileManager.default.enumerator(at: directory, includingPropertiesForKeys: nil))
        return enumerator.compactMap { $0 as? URL }.filter { $0.pathExtension == "gcm" }.sorted { $0.path < $1.path }
    }

    @Test func encryptedReopenAtomicUpdateAndPermissions() throws {
        let directory = try temporaryDirectory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let keys = DeviceKeyPair()
        let original = conversation()
        let updated = conversation(text: "updated private sentinel")
        do {
            let store = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: keys)
            #expect(try store.load().isEmpty)
            try store.save(original)
            try store.save(updated)
            #expect(try store.load() == [updated])
        }
        let reopened = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: keys)
        #expect(try reopened.load() == [updated])
        let files = try records(directory)
        #expect(files.count == 1)
        let file = try #require(files.first)
        let bytes = try Data(contentsOf: file)
        #expect(bytes.range(of: Data(updated.turns[0].markdown.utf8)) == nil)
        #expect(bytes.range(of: Data(updated.chat.title.utf8)) == nil)
        #expect(file.lastPathComponent.count == 68)
        #expect(!file.path.contains("private-chat"))
        for url in [directory, file.deletingLastPathComponent(), file,
                    file.deletingLastPathComponent().appendingPathComponent(".writer.lock")] {
            let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
            let mode = try #require(attributes[.posixPermissions] as? NSNumber).intValue
            #expect(mode == (url == directory || url == file.deletingLastPathComponent() ? 0o700 : 0o600))
        }
    }

    @Test func exclusiveLockAndRelease() throws {
        let directory = try temporaryDirectory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let keys = DeviceKeyPair()
        do {
            let store = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: keys)
            #expect(throws: (any Error).self) {
                _ = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: keys)
            }
            try store.save(conversation())
            let record = try #require(records(directory).first)
            let child = Process()
            child.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
            child.arguments = ["-c", """
                import fcntl, os, sys
                fd = os.open(sys.argv[1], os.O_RDWR)
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    sys.exit(73)
                sys.exit(74)
                """, record.deletingLastPathComponent().appendingPathComponent(".writer.lock").path]
            try child.run()
            child.waitUntilExit()
            #expect(child.terminationStatus == 73)
            #expect(try store.load().count == 1) // Keep the lock owner alive through child exit.
        }
        let reopened = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: keys)
        #expect(try reopened.load().count == 1)
    }

    @Test func tamperAndWrongKeyAreRejected() throws {
        let directory = try temporaryDirectory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let keys = DeviceKeyPair()
        do {
            let store = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: keys)
            try store.save(conversation())
        }
        do {
            let wrongKey = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: DeviceKeyPair())
            #expect(throws: (any Error).self) { try wrongKey.load() }
        }
        let file = try #require(records(directory).first)
        var bytes = try Data(contentsOf: file)
        bytes[bytes.count - 1] ^= 1
        try bytes.write(to: file)
        let reopened = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: keys)
        #expect(throws: (any Error).self) { try reopened.load() }
        try Data([0, 1, 2]).write(to: file)
        #expect(throws: (any Error).self) { try reopened.load() }
    }

    @Test func hostDeviceAndChatIsolation() throws {
        let directory = try temporaryDirectory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let keys = DeviceKeyPair()
        let a = try EncryptedHistory(directory: directory, hostId: "a", deviceId: "b\nc", keys: keys)
        let b = try EncryptedHistory(directory: directory, hostId: "a\nb", deviceId: "c", keys: keys)
        let c = try EncryptedHistory(directory: directory, hostId: "a", deviceId: "other", keys: keys)
        try a.save(conversation("one"))
        try a.save(conversation("two"))
        #expect(try a.load().count == 2)
        #expect(try b.load().isEmpty)
        #expect(try c.load().isEmpty)
        try b.save(conversation("one", text: "another scope"))
        let files = try records(directory)
        let aFiles = files.filter {
            // Scope A is the directory containing two records.
            (try? FileManager.default.contentsOfDirectory(at: $0.deletingLastPathComponent(),
                includingPropertiesForKeys: nil).filter { $0.pathExtension == "gcm" }.count) == 2
        }
        let first = try #require(aFiles.first)
        let second = try #require(aFiles.last)
        let original = try Data(contentsOf: second)
        try Data(contentsOf: first).write(to: second)
        #expect(throws: (any Error).self) { try a.load() }
        try original.write(to: second)
        let bFile = try #require(files.first { $0.deletingLastPathComponent() != first.deletingLastPathComponent() })
        try Data(contentsOf: first).write(to: bFile)
        #expect(throws: (any Error).self) { try b.load() }
        #expect(try a.load().count == 2)
    }

    @Test func failedSavePreservesPriorRecord() throws {
        let directory = try temporaryDirectory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: DeviceKeyPair())
        let original = conversation()
        try store.save(original)
        let invalid = LiveConversation(chat: ChatSummary(chatId: original.chat.chatId, spaceId: "space", botId: "bot",
            title: "replacement", turnCount: 0, updatedAt: 124, contextUsageRatio: .nan, status: .idle), turns: [])
        #expect(throws: (any Error).self) { try store.save(invalid) }
        #expect(try store.load() == [original])
        #expect(try records(directory).count == 1)
    }

    @Test func unsafePermissionsAndSymlinkDirectoryAreRejected() throws {
        let directory = try temporaryDirectory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let keys = DeviceKeyPair()
        let store = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: keys)
        try store.save(conversation())
        let file = try #require(records(directory).first)
        try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path)
        #expect(throws: (any Error).self) { try store.load() }
        let alias = directory.appendingPathComponent("alias")
        try FileManager.default.createSymbolicLink(at: alias, withDestinationURL: file.deletingLastPathComponent())
        #expect(throws: (any Error).self) {
            _ = try EncryptedHistory(directory: alias, hostId: "other", deviceId: "device", keys: keys)
        }
    }

    @Test func symlinkAndHardLinkRecordsAreRejected() throws {
        let directory = try temporaryDirectory()
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = try EncryptedHistory(directory: directory, hostId: "host", deviceId: "device", keys: DeviceKeyPair())
        try store.save(conversation())
        let file = try #require(records(directory).first)
        let outside = directory.appendingPathComponent("outside")
        try FileManager.default.moveItem(at: file, to: outside)
        try FileManager.default.createSymbolicLink(at: file, withDestinationURL: outside)
        #expect(throws: (any Error).self) { try store.load() }
        try FileManager.default.removeItem(at: file)
        try FileManager.default.linkItem(at: outside, to: file)
        #expect(throws: (any Error).self) { try store.load() }
    }
}
#endif
