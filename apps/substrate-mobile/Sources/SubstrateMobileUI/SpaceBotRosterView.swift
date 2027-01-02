import SubstrateTunnelKit
import SwiftUI

public struct SpaceBotRosterView: View {
    @Bindable public var model: SubstrateAppModel

    public init(model: SubstrateAppModel) {
        self.model = model
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if !model.spaces.isEmpty {
                    VStack(alignment: .leading, spacing: 10) {
                        SubstrateSectionHeader("Spaces")
                        let columns = [
                            GridItem(.flexible(), spacing: 10),
                            GridItem(.flexible(), spacing: 10)
                        ]
                        LazyVGrid(columns: columns, spacing: 10) {
                            ForEach(model.spaces) { space in
                                spaceCard(space)
                            }
                        }
                    }
                }

                VStack(alignment: .leading, spacing: 10) {
                    SubstrateSectionHeader("Bots")

                    if model.filteredBots.isEmpty {
                        SubstrateEmptyState(
                            systemImage: "square.grid.2x2",
                            title: model.selectedHost == nil ? "No host connected" : "No bots found",
                            message: model.selectedHost == nil
                                ? "Connect to a paired host or preview the demo host in Security."
                                : "No bots match your current Space or search filter."
                        )
                    } else {
                        VStack(spacing: 0) {
                            ForEach(Array(model.filteredBots.enumerated()), id: \.element.id) { index, bot in
                                Button {
                                    Task { await model.openBot(botId: bot.botId) }
                                } label: {
                                    botRow(bot)
                                }
                                .buttonStyle(.plain)
                                if index < model.filteredBots.count - 1 {
                                    Divider()
                                        .overlay(SubstrateTheme.hairline)
                                        .padding(.leading, 66)
                                }
                            }
                        }
                        .substrateCard()
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 28)
        }
        .background(SubstrateTheme.paper)
        .searchable(text: $model.searchQuery, prompt: "Find a bot")
        .navigationTitle("Bots")
        .sheet(item: $model.conversationBot) { bot in
            SavedConversationsView(model: model, bot: bot)
        }
    }

    private func spaceCard(_ space: SpaceSummary) -> some View {
        let allowed = model.selectedHost?.policy.allows(spaceId: space.spaceId) == true
        let isActive = allowed && model.selectedSpaceId == space.spaceId
        return Button {
            Task { await model.selectSpace(space.spaceId) }
        } label: {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 4) {
                    if isActive {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.caption)
                            .foregroundStyle(SubstrateTheme.ink)
                    } else if !allowed {
                        Image(systemName: "lock.fill")
                            .font(.caption2)
                            .foregroundStyle(SubstrateTheme.attention)
                    }
                    Text(space.name)
                        .font(.footnote.weight(.semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.88)
                        .foregroundStyle(allowed ? SubstrateTheme.ink : SubstrateTheme.secondaryInk)
                }
                Text(allowed ? "\(space.botCount) bots" : "Local-only · \(space.botCount) bots")
                    .font(.footnote)
                    .lineLimit(1)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 12)
            .background(
                isActive ? SubstrateTheme.selectedSurface : SubstrateTheme.surface,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(isActive ? SubstrateTheme.strongBorder : SubstrateTheme.hairline, lineWidth: isActive ? 1.25 : 1)
            )
        }
        .buttonStyle(.plain)
    }

    private func botStatusLabel(_ status: BotAvailability) -> String {
        switch status {
        case .working: "Working"
        case .replied: "Replied"
        case .needsApproval: "Approval"
        case .failed: "Failed"
        case .idle: "Idle"
        }
    }

    private func botRow(_ bot: BotSummary) -> some View {
        let color = botColor(bot.status)
        return HStack(spacing: 12) {
            MonogramAvatar(name: bot.name, statusColor: color, pulsing: bot.status == .working, showStatusDot: false)
            VStack(alignment: .leading, spacing: 4) {
                Text(bot.name)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(SubstrateTheme.ink)
                Text(bot.roleTitle)
                    .font(.footnote)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                    .lineLimit(1)
                HStack(spacing: 4) {
                    if bot.status == .needsApproval {
                        Image(systemName: "checkmark.shield")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(color)
                    }
                    Text(bot.status == .needsApproval ? "Approval needed" : botStatusLabel(bot.status))
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(bot.status == .idle ? SubstrateTheme.secondaryInk : color)
                }
                .padding(.top, 1)
            }
            Spacer(minLength: 8)
            if bot.unreadCount > 0 {
                Text("\(bot.unreadCount) unread")
                    .font(.caption.monospacedDigit().weight(.medium))
                    .foregroundStyle(SubstrateTheme.secondaryInk)
            }
            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(SubstrateTheme.secondaryInk.opacity(0.65))
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 13)
        .contentShape(Rectangle())
    }

    private func botColor(_ status: BotAvailability) -> Color {
        switch status {
        case .working: SubstrateTheme.working
        case .replied: SubstrateTheme.replied
        case .needsApproval: SubstrateTheme.attention
        case .failed: SubstrateTheme.danger
        case .idle: SubstrateTheme.offline
        }
    }
}

struct SavedConversationsView: View {
    @Bindable var model: SubstrateAppModel
    let bot: BotSummary

    var body: some View {
        NavigationStack {
            List(model.conversations(for: bot)) { chat in
                Button {
                    Task { await model.openChat(chatId: chat.chatId) }
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(chat.title)
                            .foregroundStyle(SubstrateTheme.ink)
                            .lineLimit(nil)
                            .fixedSize(horizontal: false, vertical: true)
                            .multilineTextAlignment(.leading)
                        Text(chat.turnCount == 1 ? "1 message" : "\(chat.turnCount) messages")
                            .font(.caption)
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                    }
                    .padding(.vertical, 6)
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .navigationTitle(bot.name)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { model.conversationBot = nil }
                }
                if model.selectedHost?.capabilityTier == .operatorTier {
                    ToolbarItem(placement: .primaryAction) {
                        Button {
                            Task { await model.startNewChat(botId: bot.botId) }
                        } label: {
                            Label("New Chat", systemImage: "square.and.pencil")
                        }
                        .disabled(model.isSending || model.isRefreshing)
                    }
                }
            }
        }
        .frame(minWidth: 280, minHeight: 280)
    }
}
