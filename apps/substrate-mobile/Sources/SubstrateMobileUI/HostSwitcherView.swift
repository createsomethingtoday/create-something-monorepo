import SubstrateTunnelKit
import SwiftUI

public struct HostSwitcherView: View {
    @Bindable public var model: SubstrateAppModel

    public init(model: SubstrateAppModel) {
        self.model = model
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Button {
                    model.selectedTab = .chat
                } label: {
                    SubstrateLiveActivityBannerView(snapshot: model.liveActivitySnapshot)
                }
                .buttonStyle(.plain)

                VStack(alignment: .leading, spacing: 10) {
                    SubstrateSectionHeader("Paired Hosts")

                    if model.isLiveMode && model.hosts.isEmpty {
                        SubstrateEmptyState(
                            systemImage: "laptopcomputer",
                            title: "No paired hosts",
                            message: "Sign in and pair this phone in Security to find your hosts.",
                            actionTitle: "Open Security",
                            action: { model.selectedTab = .security }
                        )
                    } else {
                        VStack(spacing: 12) {
                            ForEach(model.hosts) { host in
                                Button {
                                    Task { await model.selectHost(host.id) }
                                } label: {
                                    hostCard(host)
                                }
                                .buttonStyle(.plain)
                                .disabled(model.isConnecting)
                            }
                        }
                        if model.hosts.contains(where: { !$0.policy.allows(spaceId: "webflow") }) {
                            HStack(spacing: 6) {
                                Image(systemName: "lock.fill")
                                    .font(.caption)
                                    .foregroundStyle(SubstrateTheme.attention)
                                Text("Webflow Space stays local-only unless opted in per host.")
                                    .font(.footnote)
                                    .foregroundStyle(SubstrateTheme.secondaryInk)
                            }
                            .padding(.horizontal, 4)
                            .padding(.top, 2)
                        }
                    }
                }

                Button {
                    model.selectedTab = .security
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "qrcode.viewfinder")
                            .font(.body.weight(.medium))
                            .foregroundStyle(SubstrateTheme.ink)
                            .frame(width: 34, height: 34)
                            .background(SubstrateTheme.surfaceMuted, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                        Text("Pair a New Host")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(SubstrateTheme.ink)
                        Spacer()
                        Image(systemName: "chevron.right")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(SubstrateTheme.secondaryInk.opacity(0.65))
                    }
                    .padding(14)
                    .substrateCard(cornerRadius: 16)
                }
                .buttonStyle(.plain)
            }
            .padding(16)
        }
        .background(SubstrateTheme.paper)
        .navigationTitle("Hosts")
    }

    private func hostCard(_ host: PairedHostItem) -> some View {
        let isSelected = host.id == model.selectedHostId
        let tint: Color = switch host.connectionMode {
        case .relayE2EE: SubstrateTheme.working
        case .lanDirect: SubstrateTheme.replied
        case .connecting: SubstrateTheme.attention
        case .offline: SubstrateTheme.offline
        }
        let iconName = host.label.localizedCaseInsensitiveContains("studio") ? "macstudio" : "laptopcomputer"
        return VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Image(systemName: iconName)
                    .font(.system(size: 18, weight: .medium))
                    .foregroundStyle(SubstrateTheme.ink)
                    .frame(width: 40, height: 40)
                    .background(SubstrateTheme.surfaceMuted, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))

                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .center, spacing: 6) {
                        Text(host.label)
                            .font(.headline)
                            .lineLimit(1)
                            .foregroundStyle(SubstrateTheme.ink)
                        if isSelected {
                            Image(systemName: "checkmark.circle.fill")
                                .font(.caption)
                                .foregroundStyle(SubstrateTheme.ink)
                        }
                        Spacer(minLength: 8)
                        PillBadge(host.connectionMode.rawValue, tint: tint)
                    }
                    Text("\(host.policy.allowedSpaces.joined(separator: ", ")) · \(host.capabilityTier.displayName)")
                        .font(.footnote)
                        .lineLimit(1)
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                }
            }
        }
        .padding(14)
        .substrateCard(cornerRadius: 16)
    }
}
