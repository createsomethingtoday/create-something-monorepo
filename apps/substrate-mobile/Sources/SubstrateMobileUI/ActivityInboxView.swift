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

    private func count(for item: InboxFilter) -> Int {
        switch item {
        case .all: model.inboxEntries.count
        case .needsYou: model.inboxEntries.filter { $0.state == .needsApproval }.count
        case .working: model.inboxEntries.filter { $0.state == .working }.count
        case .unread: model.inboxEntries.filter(\.unread).count
        case .failed: model.inboxEntries.filter { $0.state == .failed }.count
        }
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                // Primary filter pills fit comfortably inside the 16pt inset with no edge clipping;
                // secondary states (Working, Failed) live in a clean trailing filter menu.
                HStack(spacing: 8) {
                    ForEach([InboxFilter.all, .needsYou, .unread]) { item in
                        let selected = filter == item
                        let itemCount = count(for: item)
                        Button {
                            filter = item
                        } label: {
                            HStack(spacing: 5) {
                                Text(item.rawValue)
                                if item != .all && itemCount > 0 {
                                    Text("\(itemCount)")
                                        .font(.caption.monospacedDigit().weight(.semibold))
                                        .foregroundStyle(selected ? SubstrateTheme.actionInk.opacity(0.82) : SubstrateTheme.secondaryInk)
                                }
                            }
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(selected ? SubstrateTheme.actionInk : SubstrateTheme.ink)
                            .padding(.horizontal, 13)
                            .padding(.vertical, 8)
                            .background(
                                selected ? SubstrateTheme.actionFill : SubstrateTheme.surface,
                                in: Capsule()
                            )
                            .overlay(
                                Capsule().stroke(SubstrateTheme.hairline, lineWidth: selected ? 0 : 1)
                            )
                        }
                        .buttonStyle(.plain)
                    }

                    Spacer(minLength: 0)

                    let overflowSelected = filter == .working || filter == .failed
                    Menu {
                        Button {
                            filter = .working
                        } label: {
                            Label("Working (\(count(for: .working)))", systemImage: filter == .working ? "checkmark" : "bolt")
                        }
                        Button {
                            filter = .failed
                        } label: {
                            Label("Failed (\(count(for: .failed)))", systemImage: filter == .failed ? "checkmark" : "exclamationmark.triangle")
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Text(overflowSelected ? filter.rawValue : "More")
                            Image(systemName: "chevron.down")
                                .font(.caption2.weight(.semibold))
                        }
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(overflowSelected ? SubstrateTheme.actionInk : SubstrateTheme.secondaryInk)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(
                            overflowSelected ? SubstrateTheme.actionFill : SubstrateTheme.surface,
                            in: Capsule()
                        )
                        .overlay(
                            Capsule().stroke(SubstrateTheme.hairline, lineWidth: overflowSelected ? 0 : 1)
                        )
                    }
                    .accessibilityLabel("More inbox filters")
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 2)

                Group {
                    if filteredEntries.isEmpty {
                        let disconnected = model.isLiveMode && model.selectedHost?.connectionMode != .relayE2EE
                        SubstrateEmptyState(
                            systemImage: disconnected ? "laptopcomputer" : "tray",
                            title: disconnected ? "No host connected" : "All clear",
                            message: disconnected
                                ? "Choose a paired host in Hosts, or sign in through Security."
                                : "No conversations match this filter.",
                            actionTitle: disconnected ? "Open Security" : nil,
                            action: disconnected ? { model.selectedTab = .security } : nil
                        )
                    } else {
                        VStack(spacing: 10) {
                            ForEach(filteredEntries) { entry in
                                Button {
                                    Task { await model.openChat(chatId: entry.chatId) }
                                } label: {
                                    inboxCard(entry)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
            .padding(.top, 12)
            .padding(.bottom, 28)
        }
        .background(SubstrateTheme.paper)
        .navigationTitle("Inbox")
        .toolbar {
            if model.isDemoPreview {
                ToolbarItem(placement: .automatic) {
                    Button {
                        model.selectedTab = .security
                    } label: {
                        Text("Demo")
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                    }
                }
            }
        }
        .refreshable { await model.refreshAll() }
    }

    private func inboxCard(_ entry: InboxEntry) -> some View {
        let color = stateColor(entry.state)
        return HStack(alignment: .top, spacing: 12) {
            MonogramAvatar(name: entry.botName, statusColor: color, pulsing: entry.state == .working, showStatusDot: false)
            VStack(alignment: .leading, spacing: 5) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(entry.botName)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(SubstrateTheme.ink)
                    Spacer()
                    Text(RelativeTimestamp.string(fromMillis: entry.updatedAt))
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                }
                Text(cleanedSummary(entry.summary))
                    .font(.subheadline)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                    .multilineTextAlignment(.leading)
                    .lineLimit(2)
                HStack(spacing: 8) {
                    PillBadge(
                        entry.state == .needsApproval ? "Approval needed" : stateLabel(entry.state),
                        tint: color,
                        systemImage: entry.state == .needsApproval ? "checkmark.shield" : nil
                    )
                    Text(entry.spaceId)
                        .font(.footnote)
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                }
                .padding(.top, 2)
            }
        }
        .padding(14)
        .substrateCard()
    }

    private func cleanedSummary(_ raw: String) -> String {
        for prefix in ["Approval needed · ", "Replied · ", "Working · ", "Failed · "] {
            if raw.hasPrefix(prefix) {
                return String(raw.dropFirst(prefix.count))
            }
        }
        return raw
    }

    private func stateLabel(_ state: InboxState) -> String {
        switch state {
        case .working: "Approval needed" == state.rawValue ? "Approval" : "Working"
        case .replied: "Replied"
        case .needsApproval: "Approval"
        case .failed: "Failed"
        }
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
