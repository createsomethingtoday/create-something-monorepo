import SubstrateTunnelKit
import SwiftUI

public struct ActivityInboxView: View {
    @Bindable public var model: SubstrateAppModel
    @State private var filter: InboxFilter = .all

    public enum InboxFilter: String, CaseIterable, Identifiable {
        case all = "All"
        case needsYou = "Needs you"
        case working = "Working"
        case unread = "Unread"
        case failed = "Failed"
        public var id: String { rawValue }
    }

    public init(model: SubstrateAppModel) {
        self.model = model
    }

    private var filteredEntries: [InboxEntry] {
        switch filter {
        case .all: model.inboxEntries
        case .needsYou: model.inboxEntries.filter { $0.state == .needsApproval }
        case .working: model.inboxEntries.filter { $0.state == .working }
        case .unread: model.inboxEntries.filter(\.unread)
        case .failed: model.inboxEntries.filter { $0.state == .failed }
        }
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(InboxFilter.allCases) { item in
                            Button {
                                filter = item
                            } label: {
                                Text(item.rawValue)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(filter == item ? Color.white : SubstrateTheme.ink)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(
                                        filter == item ? SubstrateTheme.ink : SubstrateTheme.surface,
                                        in: Capsule()
                                    )
                                    .overlay(
                                        Capsule().stroke(SubstrateTheme.hairline, lineWidth: filter == item ? 0 : 1)
                                    )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }

                if filteredEntries.isEmpty {
                    VStack(spacing: 8) {
                        Text(model.isLiveMode && model.selectedHost?.connectionMode != .relayE2EE ? "No host connected" : "All clear")
                            .font(.headline)
                            .foregroundStyle(SubstrateTheme.ink)
                        Text(model.isLiveMode && model.selectedHost?.connectionMode != .relayE2EE ? "Choose a paired host in Hosts, or sign in through Security." : "No conversations match this filter.")
                            .font(.subheadline)
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 40)
                } else {
                    ForEach(filteredEntries) { entry in
                        Button {
                            Task { await model.openChat(chatId: entry.chatId) }
                        } label: {
                            HStack(spacing: 12) {
                                StatusDot(color: stateColor(entry.state), pulsing: entry.state == .working)
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack {
                                        Text(entry.botName)
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(SubstrateTheme.ink)
                                        if entry.unread {
                                            PillBadge("Unread", tint: SubstrateTheme.working)
                                        }
                                        Spacer()
                                        PillBadge(entry.spaceId, tint: SubstrateTheme.secondaryInk)
                                    }
                                    Text(entry.summary)
                                        .font(.caption)
                                        .foregroundStyle(SubstrateTheme.secondaryInk)
                                        .lineLimit(2)
                                }
                            }
                            .padding(14)
                            .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .stroke(SubstrateTheme.hairline, lineWidth: 1)
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(16)
        }
        .background(SubstrateTheme.paper)
        .navigationTitle("Inbox")
        .refreshable { await model.refreshAll() }
    }

    private func stateColor(_ state: InboxState) -> Color {
        switch state {
        case .working: SubstrateTheme.working
        case .replied: SubstrateTheme.replied
        case .needsApproval: SubstrateTheme.attention
        case .failed: SubstrateTheme.danger
        }
    }
}
