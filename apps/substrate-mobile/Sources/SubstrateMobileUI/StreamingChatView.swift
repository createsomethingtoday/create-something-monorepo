import SubstrateTunnelKit
import SwiftUI

public struct StreamingChatView: View {
    @Bindable public var model: SubstrateAppModel

    public init(model: SubstrateAppModel) {
        self.model = model
    }

    public var body: some View {
        VStack(spacing: 0) {
            headerBar
            Divider().overlay(SubstrateTheme.hairline)

            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(model.transcript) { turn in
                        turnBubble(turn)
                    }

                    ForEach(model.activeApprovalsForChat) { ticket in
                        approvalCard(ticket)
                    }
                }
                .padding(16)
            }
            .background(SubstrateTheme.paper)

            Divider().overlay(SubstrateTheme.hairline)
            if model.isLiveMode {
                Label("Read-only host snapshot", systemImage: "eye").font(.footnote).padding()
            } else {
                composerBar
            }
        }
        .navigationTitle(model.activeChatSummary?.title ?? "Chat")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }

    private var headerBar: some View {
        HStack {
            StatusDot(color: model.selectedHost?.connectionMode == .relayE2EE || model.selectedHost?.connectionMode == .lanDirect ? SubstrateTheme.working : SubstrateTheme.offline, pulsing: model.isSending)
            Text(model.selectedHost?.label ?? "Offline")
                .font(.caption.weight(.medium))
                .foregroundStyle(SubstrateTheme.ink)
            Text(model.selectedHost?.connectionMode == .relayE2EE ? "· E2EE" : "· \(model.selectedHost?.connectionMode.rawValue ?? "Offline")")
                .font(.caption)
                .foregroundStyle(SubstrateTheme.secondaryInk)
            Spacer()
            if let ratio = model.activeChatSummary?.contextUsageRatio {
                PillBadge("\(Int((ratio * 100).rounded()))% ctx", tint: ratio >= 0.9 ? SubstrateTheme.danger : SubstrateTheme.secondaryInk)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(SubstrateTheme.surface)
    }

    private func turnBubble(_ turn: ChatTurn) -> some View {
        let isUser = turn.role == .user
        let rendered = (try? AttributedString(markdown: turn.markdown)) ?? AttributedString(turn.markdown)
        return HStack {
            if isUser { Spacer(minLength: 40) }
            Text(rendered)
                .font(.callout)
                .foregroundStyle(isUser ? Color.white : SubstrateTheme.ink)
                .padding(12)
                .background(
                    isUser ? SubstrateTheme.ink : SubstrateTheme.surface,
                    in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .stroke(isUser ? Color.clear : SubstrateTheme.hairline, lineWidth: 1)
                )
            if !isUser { Spacer(minLength: 28) }
        }
    }

    private func approvalCard(_ ticket: ApprovalTicket) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                PillBadge("Approval required", tint: SubstrateTheme.attention)
                Spacer()
                Text(String(ticket.revisionDigest.prefix(14)))
                    .font(.caption2.monospaced())
                    .foregroundStyle(SubstrateTheme.secondaryInk)
            }
            Text(ticket.actionKind)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(SubstrateTheme.ink)
            Text(ticket.summary)
                .font(.caption)
                .foregroundStyle(SubstrateTheme.secondaryInk)
            HStack(spacing: 10) {
                Button {
                    Task { await model.decideApproval(ticket: ticket, approved: false) }
                } label: {
                    Text("Decline")
                        .font(.subheadline.weight(.medium))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                        .background(SubstrateTheme.paper, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))
                }
                .buttonStyle(.plain)

                Button {
                    Task { await model.decideApproval(ticket: ticket, approved: true) }
                } label: {
                    Text("Approve")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                        .background(SubstrateTheme.ink, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(14)
        .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(SubstrateTheme.attention.opacity(0.45), lineWidth: 1.2)
        )
    }

    private var composerBar: some View {
        HStack(spacing: 10) {
            TextField("Message bot…", text: $model.composerDraft, axis: .vertical)
                .textFieldStyle(.plain)
                .lineLimit(1...4)
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(SubstrateTheme.paper, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .stroke(SubstrateTheme.hairline, lineWidth: 1)
                )

            if model.isSending {
                Button {
                    Task { await model.stopActiveTurn() }
                } label: {
                    Image(systemName: "stop.circle.fill")
                        .font(.title2)
                        .foregroundStyle(SubstrateTheme.danger)
                }
                .buttonStyle(.plain)
            } else {
                Button {
                    Task { await model.sendMessage() }
                } label: {
                    Image(systemName: "arrow.up.circle.fill")
                        .font(.title2)
                        .foregroundStyle(model.composerDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? SubstrateTheme.offline : SubstrateTheme.ink)
                }
                .buttonStyle(.plain)
                .disabled(model.composerDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(12)
        .background(SubstrateTheme.surface)
    }
}
