import SubstrateTunnelKit
import SwiftUI

public struct StreamingChatView: View {
    @Bindable public var model: SubstrateAppModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var followsLatest = true
    @State private var viewport: Viewport?

    private enum Target: Hashable { case bottom }

    private struct Viewport: Equatable {
        let contentHeight: CGFloat
        let visibleHeight: CGFloat
        let nearBottom: Bool
    }

    public init(model: SubstrateAppModel) {
        self.model = model
    }

    public var body: some View {
        VStack(spacing: 0) {
            ScrollViewReader { proxy in
                VStack(spacing: 0) {
                    headerBar(proxy)
                    Divider().overlay(SubstrateTheme.hairline)
                    conversation(proxy)
                }
            }

            if let error = model.errorBanner {
                Label(error, systemImage: "exclamationmark.triangle")
                    .font(.caption)
                    .foregroundStyle(SubstrateTheme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 16).padding(.vertical, 8)
            }
            Divider().overlay(SubstrateTheme.hairline)
            if model.isLiveMode, let host = model.selectedHost, host.connectionMode == .offline {
                Button {
                    Task { await model.selectHost(host.id) }
                } label: {
                    Label("Reconnect to \(host.label)", systemImage: "arrow.clockwise")
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.borderedProminent)
                .tint(SubstrateTheme.ink)
                .disabled(model.isConnecting || model.isRefreshing || model.isSending)
                .padding(12)
            } else if model.canCompose || model.isSending || (!model.composerDraft.isEmpty && model.selectedHost?.capabilityTier == .operatorTier) {
                composerBar
            } else {
                Label(model.composerUnavailableReason, systemImage: "eye")
                    .font(.footnote).padding()
            }
        }
        .background(SubstrateTheme.surface)
        .navigationTitle(model.activeChatSummary?.title ?? "Chat")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }

    private func conversation(_ proxy: ScrollViewProxy) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if model.isLoadingHistory {
                    ProgressView("Loading conversation…")
                        .frame(maxWidth: .infinity)
                } else if model.transcript.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("\(model.activeChatSummary?.title ?? "Start a conversation")")
                            .font(.headline)
                        Text(model.canCompose ? "Send a message to your bot on the connected host." : model.composerUnavailableReason)
                            .font(.callout)
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                    }
                    .padding(.vertical, 16)
                }
                ForEach(model.transcript) { turn in
                    turnBubble(turn)
                }

                if model.isSending {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("Waiting for the host’s reply…")
                            .font(.caption)
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                    }
                    .accessibilityElement(children: .combine)
                }
                ForEach(model.activeApprovalsForChat) { ticket in
                    approvalCard(ticket)
                }
            }
            .padding(16)
            .onGeometryChange(for: Viewport.self) { geometry in
                let visible = geometry.bounds(of: .scrollView) ?? .zero
                return Viewport(contentHeight: geometry.size.height,
                                visibleHeight: visible.height,
                                nearBottom: geometry.size.height - visible.maxY <= 16)
            } action: { new in
                guard new.visibleHeight > 0 else { return }
                // A taller reply or keyboard resize is not a user scrolling away.
                let resized = viewport?.contentHeight != new.contentHeight || viewport?.visibleHeight != new.visibleHeight
                viewport = new
                if resized && followsLatest && !new.nearBottom {
                    proxy.scrollTo(Target.bottom, anchor: .bottom)
                } else {
                    followsLatest = new.nearBottom
                }
            }
            Color.clear.frame(height: 1).id(Target.bottom)
        }
        .background(SubstrateTheme.paper)
        .onChange(of: model.activeChatId, initial: true) { _, _ in
            followsLatest = true
            proxy.scrollTo(Target.bottom, anchor: .bottom)
        }
        .onChange(of: model.isSending) { _, sending in
            if sending {
                followsLatest = true
                proxy.scrollTo(Target.bottom, anchor: .bottom)
            }
        }
    }

    private func headerBar(_ proxy: ScrollViewProxy) -> some View {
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
            if !followsLatest {
                Button {
                    withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
                        proxy.scrollTo(Target.bottom, anchor: .bottom)
                    }
                } label: {
                    Image(systemName: "arrow.down.to.line")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(SubstrateTheme.surface)
                        .frame(width: 32, height: 32)
                        .background(SubstrateTheme.ink, in: Circle())
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Jump to latest")
                .accessibilityIdentifier("chat.jumpToLatest")
                .help("Jump to latest")
            }
        }
        .frame(minHeight: 44)
        .padding(.leading, 16)
        .padding(.trailing, followsLatest ? 16 : 6)
        .background(SubstrateTheme.surface)
    }

    private func turnBubble(_ turn: ChatTurn) -> some View {
        let isUser = turn.role == .user
        let rendered = (try? AttributedString(markdown: turn.markdown, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(turn.markdown)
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
            if !model.isLiveMode && model.selectedHost?.capabilityTier == .operatorTier {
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
                    .disabled(model.isSending)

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
                .disabled(model.isSending || (model.isLiveMode && model.selectedHost?.connectionMode == .offline))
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
        VStack(alignment: .leading, spacing: 8) {
            if !model.canCompose && !model.isSending {
                Text(model.composerUnavailableReason + " Your draft is saved.")
                    .font(.caption).foregroundStyle(SubstrateTheme.secondaryInk)
            }
            if model.isSending && model.isLiveMode {
                Text("Replies can take up to 150 seconds. Stop disconnects from the host to cancel.")
                    .font(.caption).foregroundStyle(SubstrateTheme.secondaryInk)
            }
            HStack(spacing: 10) {
                TextField("Message your bot…", text: $model.composerDraft, axis: .vertical)
                    .accessibilityLabel("Message your bot")
                    .disabled(model.isSending || !model.canCompose)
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
                        Label(model.isLiveMode ? "Stop & disconnect" : "Stop", systemImage: "stop.fill")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(SubstrateTheme.danger)
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint(model.isLiveMode ? "Closes the peer connection. Reconnect to check the host outcome." : "Stops this turn.")
                } else {
                    Button {
                        Task { await model.sendMessage() }
                    } label: {
                        Image(systemName: "arrow.up.circle.fill")
                            .font(.title2)
                            .frame(minWidth: 44, minHeight: 44)
                            .foregroundStyle(model.composerDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? SubstrateTheme.offline : SubstrateTheme.ink)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Send message")
                    .disabled(!model.canCompose || model.isRefreshing || model.composerDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
        .padding(12)
        .background(SubstrateTheme.surface)
    }
}
