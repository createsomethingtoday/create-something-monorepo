import SubstrateTunnelKit
import SwiftUI

public struct StreamingChatView: View {
    @Bindable public var model: SubstrateAppModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var followsLatest = true
    @State private var viewport: Viewport?
    @State private var showModelPicker = false
    @FocusState private var isComposerFocused: Bool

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
            if model.canCompose && model.activeBot != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isComposerFocused = false
                        Task { await model.startNewChat() }
                    } label: {
                        Image(systemName: "square.and.pencil")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(SubstrateTheme.ink)
                    }
                    .disabled(model.isSending || model.isRefreshing)
                    .accessibilityLabel("New chat")
                }
            }
        }
        #endif
        .sheet(isPresented: $showModelPicker) {
            ChatModelPickerSheet(model: model)
        }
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
            .contentShape(Rectangle())
            .onTapGesture {
                isComposerFocused = false
            }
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
        .scrollDismissesKeyboard(.interactively)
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
            if let activeModel = model.effectiveModel() {
                HStack(spacing: 8) {
                    Button {
                        isComposerFocused = false
                        showModelPicker = true
                    } label: {
                        HStack(spacing: 5) {
                            if model.isChatModelOverridden() {
                                Circle()
                                    .fill(SubstrateTheme.working)
                                    .frame(width: 5, height: 5)
                            }
                            Text(activeModel.summaryLabel)
                                .font(.caption.weight(.medium))
                                .foregroundStyle(SubstrateTheme.secondaryInk)
                                .lineLimit(1)
                            Image(systemName: "chevron.down")
                                .font(.system(size: 9, weight: .semibold))
                                .foregroundStyle(SubstrateTheme.secondaryInk.opacity(0.75))
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(SubstrateTheme.surface, in: Capsule())
                        .overlay(Capsule().stroke(SubstrateTheme.hairline, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .disabled(model.isSending)
                    .accessibilityLabel("Model and reasoning effort: \(activeModel.summaryLabel)")

                    Spacer(minLength: 8)

                    if let ratio = model.activeChatSummary?.contextUsageRatio, ratio >= 0.05 {
                        Text("\(Int((ratio * 100).rounded()))% ctx")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                            .padding(.trailing, 4)
                    }
                }
            }
            HStack(alignment: .bottom, spacing: 8) {
                TextField(
                    "",
                    text: $model.composerDraft,
                    prompt: Text("Message your bot…").foregroundStyle(SubstrateTheme.secondaryInk),
                    axis: .vertical
                )
                    .focused($isComposerFocused)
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
                        isComposerFocused = false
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

private struct ChatModelPickerSheet: View {
    @Bindable var model: SubstrateAppModel
    @Environment(\.dismiss) private var dismiss
    @State private var provider: ModelProviderKind = .antigravity
    @State private var selectedModelId: String = "gemini-4-neon"
    @State private var effort: ReasoningEffortLevel = .high

    private var catalog: HostModelsCatalog {
        model.modelsCatalog ?? .defaultCatalog
    }

    private var botName: String {
        model.activeBot?.name ?? "Bot"
    }

    private var currentPreference: ModelPreference {
        ModelPreference(provider: provider, model: selectedModelId, effort: effort)
    }

    private var isOverridden: Bool {
        if let base = model.defaultModel() {
            return currentPreference != base
        }
        return false
    }

    private var scopeLabel: String {
        if isOverridden { return "This chat only" }
        if let botId = model.activeBot?.botId,
           catalog.hasBotOverride(spaceId: model.selectedSpaceId, botId: botId) {
            return "\(botName) default"
        }
        return "Workspace default"
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    HStack(spacing: 8) {
                        PillBadge(
                            scopeLabel,
                            tint: isOverridden ? SubstrateTheme.working : SubstrateTheme.secondaryInk
                        )
                        Spacer()
                        if let ratio = model.activeChatSummary?.contextUsageRatio, ratio > 0 {
                            Text("Context \(Int((ratio * 100).rounded()))%")
                                .font(.caption.monospacedDigit().weight(.medium))
                                .foregroundStyle(SubstrateTheme.secondaryInk)
                        }
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        SubstrateSectionHeader("Provider")
                        HStack(spacing: 4) {
                            ForEach(ModelProviderKind.allCases) { item in
                                let selected = provider == item
                                let supported = !model.isLiveMode || catalog.supportedLiveProviders.contains(item)
                                Button {
                                    let options = catalog.options(for: item)
                                    let nextModel = options.contains(where: { $0.modelId == selectedModelId })
                                        ? selectedModelId
                                        : (options.first?.modelId ?? "")
                                    provider = item
                                    selectedModelId = nextModel
                                    model.setChatModelOverride(ModelPreference(provider: item, model: nextModel, effort: effort))
                                } label: {
                                    Text(item.displayName)
                                        .font(.subheadline.weight(selected ? .bold : .medium))
                                        .foregroundStyle(selected ? SubstrateTheme.ink : SubstrateTheme.secondaryInk)
                                        .opacity(supported ? 1.0 : 0.45)
                                        .frame(maxWidth: .infinity, minHeight: 36)
                                        .background(
                                            selected ? SubstrateTheme.segmentSelectedFill : Color.clear,
                                            in: RoundedRectangle(cornerRadius: 9, style: .continuous)
                                        )
                                        .overlay(
                                            RoundedRectangle(cornerRadius: 9, style: .continuous)
                                                .stroke(selected ? SubstrateTheme.strongBorder : Color.clear, lineWidth: 1)
                                        )
                                }
                                .buttonStyle(.plain)
                                .disabled(!supported)
                            }
                        }
                        .padding(3)
                        .background(SubstrateTheme.segmentTrackFill, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))

                        if model.isLiveMode && catalog.supportedLiveProviders.count < ModelProviderKind.allCases.count {
                            Text("Available live providers on this host: \(catalog.supportedLiveProviders.map(\.displayName).joined(separator: ", ")).")
                                .font(.caption)
                                .foregroundStyle(SubstrateTheme.secondaryInk)
                        }
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        SubstrateSectionHeader("Model")
                        VStack(spacing: 0) {
                            let options = catalog.options(for: provider)
                            ForEach(Array(options.enumerated()), id: \.element.id) { index, option in
                                let selected = option.modelId == selectedModelId
                                Button {
                                    selectedModelId = option.modelId
                                    model.setChatModelOverride(ModelPreference(provider: provider, model: option.modelId, effort: effort))
                                } label: {
                                    HStack(spacing: 10) {
                                        Text(option.displayName)
                                            .font(.subheadline.weight(selected ? .semibold : .regular))
                                            .foregroundStyle(SubstrateTheme.ink)
                                        Spacer()
                                        if selected {
                                            Image(systemName: "checkmark")
                                                .font(.caption.weight(.bold))
                                                .foregroundStyle(SubstrateTheme.ink)
                                        }
                                    }
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 12)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                if index < options.count - 1 {
                                    Divider().overlay(SubstrateTheme.hairline).padding(.leading, 14)
                                }
                            }
                        }
                        .substrateCard()
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        SubstrateSectionHeader("Reasoning Effort")
                        HStack(spacing: 4) {
                            ForEach(ReasoningEffortLevel.explicitLevels) { level in
                                let selected = effort == level
                                Button {
                                    effort = level
                                    model.setChatModelOverride(ModelPreference(provider: provider, model: selectedModelId, effort: level))
                                } label: {
                                    Text(level.displayName)
                                        .font(.footnote.weight(selected ? .bold : .medium))
                                        .foregroundStyle(selected ? SubstrateTheme.ink : SubstrateTheme.secondaryInk)
                                        .frame(maxWidth: .infinity, minHeight: 34)
                                        .background(
                                            selected ? SubstrateTheme.segmentSelectedFill : Color.clear,
                                            in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                                        )
                                        .overlay(
                                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                                .stroke(selected ? SubstrateTheme.strongBorder : Color.clear, lineWidth: 1)
                                        )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(3)
                        .background(SubstrateTheme.segmentTrackFill, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))
                    }

                    if isOverridden {
                        Button("Reset to \(botName) Default") {
                            model.setChatModelOverride(nil)
                            if let base = model.effectiveModel() {
                                provider = base.provider
                                selectedModelId = base.model
                                effort = base.effort == .defaultLevel ? .high : base.effort
                            }
                        }
                        .buttonStyle(SubstrateSecondaryButtonStyle())
                    }
                }
                .padding(16)
            }
            .background(SubstrateTheme.paper)
            .navigationTitle("Model for this chat")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .fontWeight(.semibold)
                }
            }
            .onAppear {
                if let active = model.effectiveModel() {
                    provider = active.provider
                    selectedModelId = active.model
                    effort = active.effort == .defaultLevel ? .high : active.effort
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
