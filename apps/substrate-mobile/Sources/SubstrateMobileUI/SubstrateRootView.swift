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
                .tabItem { Label("Chat", systemImage: "bubble.left") }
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
        .onChange(of: scenePhase) { _, phase in
            if phase == .background {
                wasBackgrounded = true
                model.handleSceneBackground()
            }
            if phase == .active && wasBackgrounded {
                wasBackgrounded = false
                if !model.isLocked {
                    Task { await model.verifyForegroundConnection() }
                }
            }
        }
        .safeAreaInset(edge: .top) {
            if let error = model.errorBanner, model.selectedTab != .chat {
                toastBanner(
                    error,
                    systemImage: "exclamationmark.triangle.fill",
                    fill: SubstrateTheme.dangerFill,
                    ink: SubstrateTheme.dangerInk,
                    bordered: false
                ) { model.errorBanner = nil }
            } else if model.errorBanner == nil, let info = model.statusBanner {
                toastBanner(
                    info,
                    systemImage: "info.circle",
                    fill: SubstrateTheme.surface,
                    ink: SubstrateTheme.secondaryInk,
                    bordered: true
                ) { model.statusBanner = nil }
            }
        }
    }

    private func toastBanner(
        _ text: String,
        systemImage: String,
        fill: Color,
        ink: Color,
        bordered: Bool,
        dismiss: @escaping () -> Void
    ) -> some View {
        HStack(spacing: 8) {
            Image(systemName: systemImage)
                .font(.caption.weight(.medium))
                .foregroundStyle(ink)
            Text(text)
                .font(.caption.weight(.medium))
                .foregroundStyle(bordered ? SubstrateTheme.ink : ink)
                .lineLimit(1)
            Spacer(minLength: 6)
            Button(action: dismiss) {
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(ink)
                    .frame(width: 28, height: 28)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Dismiss notice")
        }
        .padding(.leading, 12)
        .padding(.trailing, 6)
        .padding(.vertical, 5)
        .background(fill, in: Capsule())
        .overlay(Capsule().stroke(bordered ? SubstrateTheme.hairline : Color.clear, lineWidth: 1))
        .padding(.horizontal, 16)
        .padding(.top, 2)
    }

    private var lockOverlay: some View {
        VStack(spacing: 18) {
            Image(systemName: "faceid")
                .font(.system(size: 36, weight: .light))
                .foregroundStyle(SubstrateTheme.ink)
                .frame(width: 76, height: 76)
                .background(SubstrateTheme.surface, in: Circle())
                .overlay(Circle().stroke(SubstrateTheme.hairline, lineWidth: 1))

            VStack(spacing: 6) {
                Text("Substrate Locked")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(SubstrateTheme.ink)
                Text("Authenticate to access paired hosts and encrypted history.")
                    .font(.subheadline)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 32)
            }

            Button("Unlock with Face ID") {
                Task { await model.unlockWithBiometrics() }
            }
            .buttonStyle(SubstratePrimaryButtonStyle())
            .frame(maxWidth: 240)
            .padding(.top, 4)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(SubstrateTheme.paper.ignoresSafeArea())
    }
}
