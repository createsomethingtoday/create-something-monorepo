#if os(macOS)
import AppKit
import SwiftUI
@testable import SubstrateMobileUI
import SubstrateTunnelKit
import Testing

private actor RenderingSession: MobileRPCSession {
    let dispatcher = HostRpcDispatcher(seed: .sample())
    func call(_ request: RPCRequest) async throws -> RPCResponse {
        await dispatcher.dispatch(request, context: PeerAccessContext(sessionId: "fixture", deviceId: "fixture", policy: .defaultCreateSomething, capabilityTier: .operatorTier))
    }
    func close() async {}
}

/// Offscreen macOS SwiftUI fixtures, not device acceptance or live-host evidence.
@Test("Composer renders operator, waiting, observer, offline, and error fixtures at phone widths")
@MainActor
func composerRenderingFixtures() async throws {
    guard ProcessInfo.processInfo.environment["SUBSTRATE_RENDER_FIXTURES"] == "1" else { return }
    let output = URL(fileURLWithPath: "/tmp/cre2884-ui-fixtures", isDirectory: true)
    try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
    for width in [320, 390] {
        for state in ["operator", "waiting", "observer", "offline", "error"] {
            let model = SubstrateAppModel(session: RenderingSession())
            let fixture = SubstrateAppModel()
            model.hosts = fixture.hosts
            model.selectedHostId = fixture.selectedHostId
            model.selectedSpaceId = "create-something"
            await model.refreshAll()
            model.composerDraft = state == "observer" ? "" : "Please summarize the current work."
            if state == "waiting" { model.isSending = true }
            if state == "error" { model.errorBanner = "Host busy. Your draft is saved; try again." }
            if state == "observer" || state == "offline" {
                let host = model.hosts[0]
                model.hosts = [PairedHostItem(id: host.id, label: host.label, deviceId: host.deviceId,
                    leaseEpoch: host.leaseEpoch, connectionMode: state == "offline" ? .offline : .relayE2EE,
                    policy: host.policy, capabilityTier: state == "observer" ? .observer : .operatorTier,
                    platformLabel: host.platformLabel)]
            }
            let content = StreamingChatView(model: model)
                .frame(width: CGFloat(width), height: 720)
                .environment(\.colorScheme, .light)
            _ = NSApplication.shared
            let hosting = NSHostingView(rootView: content)
            hosting.frame = NSRect(x: 0, y: 0, width: width, height: 720)
            let window = NSWindow(contentRect: hosting.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            defer { window.close() }
            window.contentView = hosting
            hosting.layoutSubtreeIfNeeded()
            window.displayIfNeeded()
            let bitmap = try #require(hosting.bitmapImageRepForCachingDisplay(in: hosting.bounds))
            hosting.cacheDisplay(in: hosting.bounds, to: bitmap)
            let png = try #require(bitmap.representation(using: .png, properties: [:]))
            try png.write(to: output.appendingPathComponent("\(state)-\(width).png"))
        }
    }
}
#endif
