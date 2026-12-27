import SubstrateTunnelKit
import SwiftUI

public struct HostSwitcherView: View {
    @Bindable public var model: SubstrateAppModel

    public init(model: SubstrateAppModel) {
        self.model = model
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                SubstrateLiveActivityBannerView(snapshot: model.liveActivitySnapshot)

                VStack(alignment: .leading, spacing: 10) {
                    Text("PAIRED HOSTS")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                        .tracking(0.8)

                    if model.isLiveMode && model.hosts.isEmpty {
                        Text("Sign in and pair this phone in Security to find your hosts.")
                            .font(.subheadline)
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                    }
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

                Button {
                    model.selectedTab = .security
                } label: {
                    HStack {
                        Image(systemName: "qrcode.viewfinder")
                        Text("Pair Device or Approve Join Request")
                            .fontWeight(.medium)
                        Spacer()
                        Image(systemName: "chevron.right")
                            .font(.caption)
                    }
                    .foregroundStyle(SubstrateTheme.ink)
                    .padding(14)
                    .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(SubstrateTheme.hairline, lineWidth: 1)
                    )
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
        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                StatusDot(color: tint, pulsing: host.connectionMode == .connecting)
                Text(host.label)
                    .font(.headline)
                    .foregroundStyle(SubstrateTheme.ink)
                Spacer()
                PillBadge(host.connectionMode.rawValue, tint: tint)
            }
            HStack(spacing: 8) {
                Text(host.platformLabel)
                    .font(.caption)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                Text("·")
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                Text(model.isLiveMode && host.leaseEpoch == 0 ? "Not connected" : "epoch \(host.leaseEpoch)")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                Spacer()
                PillBadge(host.capabilityTier.displayName, tint: SubstrateTheme.secondaryInk)
            }
            HStack(spacing: 6) {
                ForEach(host.policy.allowedSpaces, id: \.self) { space in
                    PillBadge(space, tint: SubstrateTheme.ink)
                }
                if !host.policy.allows(spaceId: "webflow") {
                    PillBadge("webflow local-only", tint: SubstrateTheme.offline)
                }
            }
        }
        .padding(14)
        .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(isSelected ? SubstrateTheme.ink : SubstrateTheme.hairline, lineWidth: isSelected ? 1.5 : 1)
        )
    }
}
