import SubstrateTunnelKit
import SwiftUI

public struct SpaceBotRosterView: View {
    @Bindable public var model: SubstrateAppModel

    public init(model: SubstrateAppModel) {
        self.model = model
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("SPACES")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                        .tracking(0.8)

                    ForEach(model.spaces) { space in
                        let allowed = model.selectedHost?.policy.allows(spaceId: space.spaceId) == true
                        Button {
                            Task { await model.selectSpace(space.spaceId) }
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(space.name)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(allowed ? SubstrateTheme.ink : SubstrateTheme.secondaryInk)
                                    Text("\(space.botCount) bots")
                                        .font(.caption)
                                        .foregroundStyle(SubstrateTheme.secondaryInk)
                                }
                                Spacer()
                                if allowed {
                                    if model.selectedSpaceId == space.spaceId {
                                        PillBadge("Active", tint: SubstrateTheme.ink)
                                    }
                                } else {
                                    PillBadge("Local-only", tint: SubstrateTheme.attention)
                                }
                            }
                            .padding(12)
                            .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .stroke(model.selectedSpaceId == space.spaceId ? SubstrateTheme.ink : SubstrateTheme.hairline, lineWidth: 1)
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("BOTS")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                        .tracking(0.8)

                    ForEach(model.filteredBots) { bot in
                        Button {
                            Task { await model.openBot(botId: bot.botId) }
                        } label: {
                            HStack(spacing: 12) {
                                StatusDot(color: botColor(bot.status), pulsing: bot.status == .working)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(bot.name)
                                        .font(.body.weight(.medium))
                                        .foregroundStyle(SubstrateTheme.ink)
                                    Text("\(bot.roleTitle) · \(bot.modelLabel)")
                                        .font(.caption)
                                        .foregroundStyle(SubstrateTheme.secondaryInk)
                                }
                                Spacer()
                                if bot.unreadCount > 0 {
                                    PillBadge("\(bot.unreadCount)", tint: SubstrateTheme.working)
                                }
                                Image(systemName: "chevron.right")
                                    .font(.caption)
                                    .foregroundStyle(SubstrateTheme.secondaryInk)
                            }
                            .padding(12)
                            .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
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
        .searchable(text: $model.searchQuery, prompt: "Find a bot")
        .navigationTitle("Bots")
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
