#if os(macOS)
import AppKit
import SwiftUI
@testable import SubstrateMobileUI
import SubstrateTunnelKit
import Testing

/// Real SwiftUI/AppKit interaction with synthetic data; no host or desktop control.
@Test("Long chat preserves reading position and jumps to the latest reply", arguments: [320, 390])
@MainActor
func streamingChatJumpToLatestRendering(width: Int) async throws {
    guard ProcessInfo.processInfo.environment["SUBSTRATE_RENDER_FIXTURES"] == "1" else { return }
    let model = SubstrateAppModel()
    model.transcript = (0..<48).map { index in
        ChatTurn(id: "fixture-\(index)", role: index.isMultiple(of: 2) ? .user : .assistant,
                 markdown: "Turn \(index). " + String(repeating: "A longer conversation preserves the reader’s place. ", count: 4),
                 createdAt: Int64(index))
    }
    _ = NSApplication.shared
    let hosting = NSHostingView(rootView: StreamingChatView(model: model)
        .frame(width: CGFloat(width), height: 720).environment(\.colorScheme, .light))
    hosting.frame = NSRect(x: 0, y: 0, width: CGFloat(width), height: 720)
    let window = NSWindow(contentRect: NSRect(x: -10000, y: -10000, width: CGFloat(width), height: 720),
                          styleMask: [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.contentView = hosting
    window.alphaValue = 0
    window.order(.below, relativeTo: 0)
    defer { window.close() }
    // Never order front, activate the application, or synthesize desktop input.
    await settleChatFixture(hosting, window: window)
    let scroll = try #require(chatScrollView(in: hosting))
    let document = try #require(scroll.documentView)
    #expect(document.bounds.height > scroll.contentView.bounds.height * 3)
    #expect(chatEndDistance(scroll) < 40, "A populated chat must initially open at its latest turn")

    model.transcript.append(ChatTurn(id: "pinned", role: .assistant,
        markdown: "This should stay in view at the bottom.", createdAt: 99))
    await settleChatFixture(hosting, window: window)
    #expect(chatEndDistance(scroll) < 40, "Follow replies while already at the end")

    let upperPosition = document.isFlipped ? CGFloat(500) : document.bounds.maxY - scroll.contentView.bounds.height - 500
    scroll.contentView.scroll(to: NSPoint(x: 0, y: upperPosition))
    scroll.reflectScrolledClipView(scroll.contentView)
    await settleChatFixture(hosting, window: window)
    try saveChatFixture(hosting, path: "/tmp/cre2889-up-\(width).png")
    #expect(chatEndDistance(scroll) > 300, "The fixture must actually scroll away from the end")
    let readingPosition = scroll.contentView.bounds.origin.y
    model.transcript.append(ChatTurn(id: "incoming-turn", role: .assistant,
        markdown: "Incoming turn: the reader should stay with the earlier conversation.", createdAt: 100))
    await settleChatFixture(hosting, window: window)
    #expect(abs(scroll.contentView.bounds.origin.y - readingPosition) < 4,
            "An incoming turn must preserve the reader’s scroll position")
    // Deliver the click to this offscreen fixture only, without moving the pointer.
    let point = NSPoint(x: hosting.bounds.width - 28, y: hosting.bounds.height - 22)
    for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let event = try #require(NSEvent.mouseEvent(with: type, location: point, modifierFlags: [],
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
            context: nil, eventNumber: 1, clickCount: 1, pressure: 1))
        window.sendEvent(event)
    }
    await settleChatFixture(hosting, window: window)
    try saveChatFixture(hosting, path: "/tmp/cre2889-end-\(width).png")
    #expect(chatEndDistance(scroll) < 40, "Jump to latest must reach the transcript end")

}

@MainActor
private func settleChatFixture(_ hosting: NSView, window: NSWindow) async {
    for _ in 0..<12 {
        hosting.layoutSubtreeIfNeeded()
        window.displayIfNeeded()
        try? await Task.sleep(for: .milliseconds(50))
    }
}

@MainActor
private func chatScrollView(in view: NSView) -> NSScrollView? {
    if let scroll = view as? NSScrollView { return scroll }
    return view.subviews.lazy.compactMap { chatScrollView(in: $0) }.first
}

@MainActor
private func chatEndDistance(_ scroll: NSScrollView) -> CGFloat {
    guard let document = scroll.documentView else { return .infinity }
    return document.isFlipped
        ? document.bounds.maxY - scroll.contentView.bounds.maxY
        : scroll.contentView.bounds.minY - document.bounds.minY
}

@MainActor
private func saveChatFixture(_ view: NSView, path: String) throws {
    let bitmap = try #require(view.bitmapImageRepForCachingDisplay(in: view.bounds))
    view.cacheDisplay(in: view.bounds, to: bitmap)
    let png = try #require(bitmap.representation(using: .png, properties: [:]))
    try png.write(to: URL(fileURLWithPath: path))
}
#endif
