import SubstrateTunnelKit
import SwiftUI

public struct PairingAndSecurityView: View {
    @Bindable public var model: SubstrateAppModel
    @State private var qrInput = ""
    @State private var selectedTier: CapabilityTier = .operatorTier
    @State private var optInWebflow = false

    public init(model: SubstrateAppModel) {
        self.model = model
    }

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                // Surface pending remote join approvals FIRST so actionable security decisions are never buried.
                if !model.pendingRemoteRequests.isEmpty {
                    remoteJoinRequestsSection
                }

                if model.isLiveMode || model.isDemoPreview {
                    IdentityConnectionView(model: model, compactDemo: model.isDemoPreview && !model.pendingRemoteRequests.isEmpty)
                }

                // QR Pairing section (collapsed in Demo Preview when a pending join request is surfaced above the fold)
                if !model.isDemoPreview {
                    qrPairingSection
                }

                if model.pendingRemoteRequests.isEmpty {
                    remoteJoinRequestsSection
                }

                // Biometrics + Revocation
                if !model.isDemoPreview {
                    devicesSection
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 40)
        }
        .background(SubstrateTheme.paper)
        .navigationTitle("Security")
    }

    private var qrPairingSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            SubstrateSectionHeader("Pair a Host", detail: "QR URI")
            VStack(alignment: .leading, spacing: 10) {
                Text("Pairing URI")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                TextField(
                    "",
                    text: $qrInput,
                    prompt: Text("substrate://pair/v1?pairingId=…").foregroundStyle(SubstrateTheme.secondaryInk)
                )
                    .textFieldStyle(.plain)
                    .font(.caption.monospaced())
                    .foregroundStyle(SubstrateTheme.ink)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 11)
                    .background(SubstrateTheme.surfaceMuted, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))

                Button {
                    if model.isLiveMode {
                        Task { await model.claimPairing(qrInput) }
                    } else {
                        _ = model.parseAndQueueQRPairing(qrInput)
                    }
                } label: {
                    Label(model.isLiveMode ? "Claim Pairing URI" : "Validate Pairing URI", systemImage: "qrcode")
                }
                .buttonStyle(SubstratePrimaryButtonStyle())
                .disabled(model.isLiveMode && (!model.isSignedIn || model.isConnecting || qrInput.isEmpty))
            }
            .padding(14)
            .substrateCard()
        }
    }

    private var devicesSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            SubstrateSectionHeader("Devices & Security")
            VStack(alignment: .leading, spacing: 12) {
                if !model.isLiveMode {
                    Toggle("Require Face ID to open Substrate", isOn: $model.biometricLockEnabled)
                        .font(.subheadline)
                        .foregroundStyle(SubstrateTheme.ink)
                        .tint(SubstrateTheme.ink)
                    if !model.pairedDevices.isEmpty {
                        Divider().overlay(SubstrateTheme.hairline)
                    }
                }

                if model.pairedDevices.isEmpty {
                    Text("No registered devices yet.")
                        .font(.subheadline)
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                } else {
                    ForEach(Array(model.pairedDevices.enumerated()), id: \.element.id) { idx, device in
                        HStack(spacing: 12) {
                            Image(systemName: device.role == .host ? "laptopcomputer" : "iphone")
                                .font(.subheadline)
                                .foregroundStyle(device.revokedAt == nil ? SubstrateTheme.ink : SubstrateTheme.secondaryInk)
                                .frame(width: 32, height: 32)
                                .background(SubstrateTheme.surfaceMuted, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(device.label)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(device.revokedAt == nil ? SubstrateTheme.ink : SubstrateTheme.secondaryInk)
                                Text("\(device.role.rawValue) · \(device.allowedSpaces.joined(separator: ", "))")
                                    .font(.caption)
                                    .foregroundStyle(SubstrateTheme.secondaryInk)
                            }
                            Spacer()
                            if device.revokedAt != nil {
                                PillBadge("Revoked", tint: SubstrateTheme.danger)
                            } else {
                                Button("Revoke") {
                                    model.revokeDevice(id: device.deviceId)
                                }
                                .disabled(model.isConnecting)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(SubstrateTheme.danger)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(SubstrateTheme.danger.opacity(0.12), in: Capsule())
                            }
                        }
                        .padding(.vertical, 2)
                        if idx < model.pairedDevices.count - 1 {
                            Divider().overlay(SubstrateTheme.hairline)
                        }
                    }
                }
            }
            .padding(14)
            .substrateCard()
        }
    }

    private var remoteJoinRequestsSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            SubstrateSectionHeader(
                "Remote Join Requests",
                detail: model.pendingRemoteRequests.isEmpty ? nil : "\(model.pendingRemoteRequests.count) pending"
            )
            if model.pendingRemoteRequests.isEmpty {
                HStack(spacing: 10) {
                    Image(systemName: "person.badge.key")
                        .font(.subheadline)
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                    Text("No pending device join requests.")
                        .font(.subheadline)
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(14)
                .substrateCard()
            } else {
                ForEach(model.pendingRemoteRequests) { req in
                    VStack(alignment: .leading, spacing: 14) {
                        // Requesting server identity + large monospaced verification code block.
                        VStack(alignment: .leading, spacing: 6) {
                            Text(req.label)
                                .font(.headline)
                                .foregroundStyle(SubstrateTheme.ink)
                            Text("Confirm terminal code")
                                .font(.footnote)
                                .foregroundStyle(SubstrateTheme.secondaryInk)
                            Text(req.verificationCode)
                                .font(.title2.monospaced().weight(.bold))
                                .tracking(2.2)
                                .foregroundStyle(SubstrateTheme.ink)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .background(SubstrateTheme.surfaceMuted, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                                        .stroke(SubstrateTheme.hairline, lineWidth: 1)
                                )
                                .padding(.top, 2)
                        }

                        Divider().overlay(SubstrateTheme.hairline)
                            .padding(.vertical, 2)

                        VStack(alignment: .leading, spacing: 10) {
                            Text("Access")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(SubstrateTheme.secondaryInk)

                            HStack(spacing: 4) {
                                ForEach([CapabilityTier.observer, .operatorTier], id: \.self) { tier in
                                    let selected = selectedTier == tier
                                    Button {
                                        selectedTier = tier
                                    } label: {
                                        Text(tier.displayName)
                                            .font(.subheadline.weight(selected ? .bold : .medium))
                                            .foregroundStyle(selected ? SubstrateTheme.ink : SubstrateTheme.secondaryInk)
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
                                    .accessibilityAddTraits(selected ? .isSelected : [])
                                }
                            }
                            .padding(3)
                            .background(SubstrateTheme.segmentTrackFill, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .stroke(SubstrateTheme.hairline, lineWidth: 1)
                            )

                            Text(selectedTier == .operatorTier
                                 ? "Operator can send messages and run scoped actions."
                                 : "Observer has read-only access to roster and history.")
                                .font(.footnote)
                                .foregroundStyle(SubstrateTheme.secondaryInk)

                            Toggle("Allow Webflow Space", isOn: $optInWebflow)
                                .font(.subheadline)
                                .foregroundStyle(SubstrateTheme.ink)
                                .tint(SubstrateTheme.attention)
                        }

                        Divider().overlay(SubstrateTheme.hairline)

                        HStack(spacing: 10) {
                            Button("Deny") {
                                model.decideRemoteRequest(id: req.requestId, approve: false)
                            }
                            .buttonStyle(SubstrateSecondaryButtonStyle())
                            .disabled(model.isConnecting)

                            Button("Approve") {
                                model.decideRemoteRequest(
                                    id: req.requestId,
                                    approve: true,
                                    capabilityTier: selectedTier,
                                    explicitOptInWebflow: optInWebflow
                                )
                            }
                            .buttonStyle(SubstratePrimaryButtonStyle())
                            .disabled(model.isConnecting)
                        }
                    }
                    .padding(16)
                    .substrateCard()
                }
            }
        }
    }
}
