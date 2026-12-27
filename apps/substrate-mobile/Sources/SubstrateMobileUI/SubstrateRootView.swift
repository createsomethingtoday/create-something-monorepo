import SwiftUI

public struct SubstrateRootView: View {
    @Environment(\.scenePhase) private var scenePhase
    @State private var wasBackgrounded = false
    @Bindable public var model: SubstrateAppModel

    public init(model: SubstrateAppModel) {
        self.model = model
    }

    public var body: some View {
        ZStack {
            TabView(selection: $model.selectedTab) {
                NavigationStack {
                    ActivityInboxView(model: model)
                }
                .tabItem { Label("Inbox", systemImage: "tray") }
                .badge(model.unreadBadgeCount > 0 ? model.unreadBadgeCount : 0)
                .tag(SubstrateAppModel.AppTab.inbox)

                NavigationStack {
                    SpaceBotRosterView(model: model)
                }
                .tabItem { Label("Bots", systemImage: "square.grid.2x2") }
                .tag(SubstrateAppModel.AppTab.bots)

                NavigationStack {
                    StreamingChatView(model: model)
                }
                .tabItem { Label("Chat", systemImage: "bubble.left.and.text.bubble.right") }
                .tag(SubstrateAppModel.AppTab.chat)

                NavigationStack {
                    HostSwitcherView(model: model)
                }
                .tabItem { Label("Hosts", systemImage: "laptopcomputer") }
                .tag(SubstrateAppModel.AppTab.hosts)

                NavigationStack {
                    PairingAndSecurityView(model: model)
                }
                .tabItem { Label("Security", systemImage: "lock.shield") }
                .tag(SubstrateAppModel.AppTab.security)
            }
            .disabled(model.isLiveMode && (model.isConnecting || model.isRefreshing))
            .tint(SubstrateTheme.ink)
            .task {
                if !model.isLiveMode { await model.refreshAll() }
            }

            if model.isLocked {
                lockOverlay
            }
        }
        .preferredColorScheme(.light)
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { wasBackgrounded = true }
            if phase == .active && wasBackgrounded {
                wasBackgrounded = false
                Task { await model.verifyForegroundConnection() }
            }
        }
        .safeAreaInset(edge: .top) {
            if let error = model.errorBanner, model.selectedTab != .chat {
                banner(error, color: SubstrateTheme.danger) { model.errorBanner = nil }
            } else if model.errorBanner == nil, let info = model.statusBanner {
                banner(info, color: SubstrateTheme.ink) { model.statusBanner = nil }
            }
        }
    }

    private func banner(_ text: String, color: Color, dismiss: @escaping () -> Void) -> some View {
        HStack {
            Text(text)
                .font(.caption.weight(.medium))
                .foregroundStyle(Color.white)
            Spacer()
            Button(action: dismiss) {
                Image(systemName: "xmark")
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(Color.white.opacity(0.8))
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(color)
    }

    private var lockOverlay: some View {
        VStack(spacing: 16) {
            Image(systemName: "faceid")
                .font(.system(size: 42))
                .foregroundStyle(SubstrateTheme.ink)
            Text("Substrate Blood Locked")
                .font(.headline)
            Button("Unlock") {
                Task { await model.unlockWithBiometrics() }
            }
            .buttonStyle(.borderedProminent)
            .tint(SubstrateTheme.ink)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(SubstrateTheme.paper.opacity(0.98))
    }
}
