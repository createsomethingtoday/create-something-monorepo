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
                ZStack(alignment: .bottomTrailing) {
                    conversation(proxy)
                    if !followsLatest {
                        Button {
                            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
                                proxy.scrollTo(Target.bottom, anchor: .bottom)
                            }
                        } label: {
                            Image(systemName: "arrow.down.to.line")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(SubstrateTheme.actionInk)
                                .frame(width: 36, height: 36)
                                .background(SubstrateTheme.actionFill, in: Circle())
                                .frame(width: 44, height: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Jump to latest")
                        .accessibilityIdentifier("chat.jumpToLatest")
                        .help("Jump to latest")
                        .padding(.trailing, 12)
                        .padding(.bottom, 8)
                    }
                }
            }

            if let error = model.errorBanner {
                HStack(spacing: 8) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.caption)
                    Text(error)
                        .font(.caption.weight(.medium))
                }
                .foregroundStyle(SubstrateTheme.danger)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(SubstrateTheme.danger.opacity(0.08))
            }
            if model.isLiveMode, let host = model.selectedHost, host.connectionMode == .offline {
                Button {
                    Task { await model.selectHost(host.id) }
                } label: {
                    Label("Reconnect to \(host.label)", systemImage: "arrow.clockwise")
                }
                .buttonStyle(SubstratePrimaryButtonStyle())
                .disabled(model.isConnecting || model.isRefreshing || model.isSending)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
            } else if model.canCompose || model.isSending || (!model.composerDraft.isEmpty && model.selectedHost?.capabilityTier == .operatorTier) {
                composerBar
            } else {
                HStack(spacing: 8) {
                    Image(systemName: "eye")
                        .font(.caption)
                    Text(model.composerUnavailableReason)
                        .font(.footnote)
                }
                .foregroundStyle(SubstrateTheme.secondaryInk)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 14)
                .padding(.horizontal, 16)
            }
        }
        .background(SubstrateTheme.paper)
        .navigationTitle(model.activeChatSummary?.title ?? "Chat")
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                navTitleView
            }
        }
        #endif
    }

    private var navTitleView: some View {
        let isConnected = model.selectedHost?.connectionMode == .relayE2EE || model.selectedHost?.connectionMode == .lanDirect
        let modeLabel = model.selectedHost?.connectionMode == .relayE2EE
            ? "E2EE"
            : (model.selectedHost?.connectionMode.rawValue ?? "Offline")
        let botName = model.activeChatSummary.flatMap { chat in
            model.bots.first(where: { $0.botId == chat.botId })?.name
        } ?? "Chat"
        return VStack(spacing: 1) {
            Text(botName)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(SubstrateTheme.ink)
            HStack(spacing: 5) {
                Circle()
                    .fill(isConnected ? SubstrateTheme.replied : SubstrateTheme.offline)
                    .frame(width: 6, height: 6)
                Text("\(model.selectedHost?.label ?? "Offline") · \(modeLabel)")
                    .font(.caption)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
            }
        }
    }

    private func conversation(_ proxy: ScrollViewProxy) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if model.isLoadingHistory {
                    ProgressView("Loading conversation…")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 32)
                } else if model.transcript.isEmpty {
                    SubstrateEmptyState(
                        systemImage: "bubble.left.and.text.bubble.right",
                        title: model.activeChatSummary?.title ?? "Start a conversation",
                        message: model.canCompose
                            ? "Send a message to your bot on the connected host."
                            : model.composerUnavailableReason
                    )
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
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(SubstrateTheme.surface, in: Capsule())
                    .overlay(Capsule().stroke(SubstrateTheme.hairline, lineWidth: 1))
                    .accessibilityElement(children: .combine)
                }
                ForEach(model.activeApprovalsForChat) { ticket in
                    approvalCard(ticket)
                }
                Color.clear.frame(height: 1).id(Target.bottom)
            }
            .padding(.horizontal, 16)
            .padding(.top, 16)
            .padding(.bottom, 6)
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

    @ViewBuilder
    private func formattedMarkdown(_ text: String, foreground: Color) -> some View {
        let lines = text.components(separatedBy: "\n")
        if lines.contains(where: { $0.hasPrefix("- ") }) {
            VStack(alignment: .leading, spacing: 7) {
                ForEach(Array(lines.enumerated()), id: \.offset) { _, rawLine in
                    if rawLine.trimmingCharacters(in: .whitespaces).isEmpty {
                        Color.clear.frame(height: 2)
                    } else if rawLine.hasPrefix("- ") {
                        let itemText = String(rawLine.dropFirst(2))
                        let attributed = (try? AttributedString(markdown: itemText, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(itemText)
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text("•")
                                .font(.callout.weight(.semibold))
                                .foregroundStyle(foreground.opacity(0.65))
                            Text(attributed)
                                .font(.callout)
                                .lineSpacing(3)
                                .foregroundStyle(foreground)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    } else {
                        let attributed = (try? AttributedString(markdown: rawLine, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(rawLine)
                        Text(attributed)
                            .font(.callout)
                            .lineSpacing(3)
                            .foregroundStyle(foreground)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        } else {
            let rendered = (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text)
            Text(rendered)
                .font(.callout)
                .lineSpacing(3)
                .foregroundStyle(foreground)
        }
    }

    private func turnBubble(_ turn: ChatTurn) -> some View {
        let isUser = turn.role == .user
        let shape = UnevenRoundedRectangle(
            topLeadingRadius: 16,
            bottomLeadingRadius: isUser ? 16 : 5,
            bottomTrailingRadius: isUser ? 5 : 16,
            topTrailingRadius: 16,
            style: .continuous
        )
        return HStack {
            if isUser { Spacer(minLength: 44) }
            VStack(alignment: isUser ? .trailing : .leading, spacing: 4) {
                formattedMarkdown(turn.markdown, foreground: isUser ? SubstrateTheme.userBubbleInk : SubstrateTheme.ink)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 11)
                    .background(isUser ? SubstrateTheme.userBubbleFill : SubstrateTheme.surface, in: shape)
                    .overlay(shape.stroke(isUser ? SubstrateTheme.userBubbleBorder : SubstrateTheme.hairline, lineWidth: 1))
                Text(RelativeTimestamp.string(fromMillis: turn.createdAt))
                    .font(.caption.monospacedDigit().weight(.medium))
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                    .padding(.horizontal, 6)
            }
            if !isUser { Spacer(minLength: 16) }
        }
    }

    private func humanActionTitle(_ raw: String) -> String {
        raw.split(separator: "_")
            .map { $0.prefix(1).uppercased() + $0.dropFirst() }
            .joined(separator: " ")
    }

    private func approvalCard(_ ticket: ApprovalTicket) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 10) {
                PillBadge("Approval needed", tint: SubstrateTheme.attention, systemImage: "checkmark.shield")
                VStack(alignment: .leading, spacing: 4) {
                    Text(ticket.summary)
                        .font(.callout.weight(.semibold))
                        .lineSpacing(3)
                        .foregroundStyle(SubstrateTheme.ink)
                    Text("Action: \(humanActionTitle(ticket.actionKind))")
                        .font(.footnote)
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                }
                if !model.isLiveMode && model.selectedHost?.capabilityTier == .operatorTier {
                    HStack(spacing: 10) {
                        Button("Decline") {
                            Task { await model.decideApproval(ticket: ticket, approved: false) }
                        }
                        .buttonStyle(SubstrateSecondaryButtonStyle())
                        .disabled(model.isSending)

                        Button("Approve") {
                            Task { await model.decideApproval(ticket: ticket, approved: true) }
                        }
                        .buttonStyle(SubstratePrimaryButtonStyle())
                        .disabled(model.isSending || (model.isLiveMode && model.selectedHost?.connectionMode == .offline))
                    }
                    .padding(.top, 2)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .substrateCard(cornerRadius: 16)
            Spacer(minLength: 16)
        }
    }

    private var composerBar: some View {
        let isEmpty = model.composerDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return VStack(alignment: .leading, spacing: 8) {
            if !model.canCompose && !model.isSending {
                Text(model.composerUnavailableReason + " Your draft is saved.")
                    .font(.caption)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                    .padding(.horizontal, 4)
            }
            if model.isSending && model.isLiveMode {
                Text("Replies can take up to 150 seconds. Stop disconnects from the host to cancel.")
                    .font(.caption)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                    .padding(.horizontal, 4)
            }
            HStack(alignment: .bottom, spacing: 8) {
                TextField(
                    "",
                    text: $model.composerDraft,
                    prompt: Text("Message your bot…").foregroundStyle(SubstrateTheme.secondaryInk),
                    axis: .vertical
                )
                    .accessibilityLabel("Message your bot")
                    .disabled(model.isSending || !model.canCompose)
                    .textFieldStyle(.plain)
                    .font(.callout)
                    .foregroundStyle(SubstrateTheme.ink)
                    .lineLimit(1...4)
                    .padding(.leading, 14)
                    .padding(.vertical, 10)

                if model.isSending {
                    Button {
                        Task { await model.stopActiveTurn() }
                    } label: {
                        Label(model.isLiveMode ? "Stop & disconnect" : "Stop", systemImage: "stop.fill")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(SubstrateTheme.danger)
                            .padding(.horizontal, 10)
                            .frame(minWidth: 44, minHeight: 36)
                            .background(SubstrateTheme.danger.opacity(0.12), in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .padding(.trailing, 4)
                    .padding(.vertical, 3)
                    .accessibilityHint(model.isLiveMode ? "Closes the peer connection. Reconnect to check the host outcome." : "Stops this turn.")
                } else {
                    Button {
                        Task { await model.sendMessage() }
                    } label: {
                        Image(systemName: "arrow.up")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(isEmpty ? SubstrateTheme.disabledInk : SubstrateTheme.actionInk)
                            .frame(width: 34, height: 34)
                            .background(isEmpty ? SubstrateTheme.disabledFill : SubstrateTheme.actionFill, in: Circle())
                            .frame(width: 40, height: 38)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .padding(.trailing, 3)
                    .padding(.vertical, 2)
                    .accessibilityLabel("Send message")
                    .disabled(!model.canCompose || model.isRefreshing || isEmpty)
                }
            }
            .substrateCard(cornerRadius: 24)
        }
        .padding(.horizontal, 16)
        .padding(.top, 4)
        .padding(.bottom, 10)
        .background(SubstrateTheme.paper)
    }
}
