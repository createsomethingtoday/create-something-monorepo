import Foundation
import SwiftUI

#if canImport(ActivityKit) && os(iOS)
import ActivityKit

public struct SubstrateTurnAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable, Sendable {
        public let snapshot: SubstrateActivitySnapshot

        public init(snapshot: SubstrateActivitySnapshot) {
            self.snapshot = snapshot
        }
    }

    public let hostId: String

    public init(hostId: String) {
        self.hostId = hostId
    }
}
#endif

/// Strictly metadata-only Live Activity payload — never carries prompts, titles, or transcripts.
public struct SubstrateActivitySnapshot: Codable, Hashable, Sendable, Equatable {
    public let status: String
    public let hostLabel: String
    public let spaceId: String
    public let botName: String
    public let activeTurnCount: Int
    public let needsApprovalCount: Int

    public init(
        status: String,
        hostLabel: String,
        spaceId: String,
        botName: String,
        activeTurnCount: Int,
        needsApprovalCount: Int
    ) {
        self.status = status
        self.hostLabel = hostLabel
        self.spaceId = spaceId
        self.botName = botName
        self.activeTurnCount = activeTurnCount
        self.needsApprovalCount = needsApprovalCount
    }
}

public struct SubstrateLiveActivityBannerView: View {
    public let snapshot: SubstrateActivitySnapshot

    public init(snapshot: SubstrateActivitySnapshot) {
        self.snapshot = snapshot
    }

    private var accentColor: Color {
        switch snapshot.status {
        case "needs_approval": SubstrateTheme.attention
        case "working": SubstrateTheme.working
        case "failed": SubstrateTheme.danger
        case "offline": SubstrateTheme.offline
        default: SubstrateTheme.replied
        }
    }

    private var statusTitle: String {
        switch snapshot.status {
        case "needs_approval": "Approval needed"
        case "working": "Working"
        case "failed": "Turn failed"
        case "offline": "Offline"
        default: "Ready"
        }
    }

    public var body: some View {
        HStack(spacing: 12) {
            StatusDot(color: accentColor, pulsing: snapshot.status == "working")
            VStack(alignment: .leading, spacing: 2) {
                Text("\(snapshot.botName) · \(statusTitle)")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(SubstrateTheme.ink)
                Text("\(snapshot.hostLabel) · \(snapshot.spaceId)")
                    .font(.caption)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
            }
            Spacer()
            if snapshot.needsApprovalCount > 0 {
                PillBadge("\(snapshot.needsApprovalCount) pending", tint: SubstrateTheme.attention)
            } else if snapshot.activeTurnCount > 0 {
                PillBadge("\(snapshot.activeTurnCount) active", tint: SubstrateTheme.working)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(SubstrateTheme.hairline, lineWidth: 1)
        )
    }
}
