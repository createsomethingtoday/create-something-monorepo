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
            VStack(alignment: .leading, spacing: 18) {
                if model.isLiveMode {
                    IdentityConnectionView(model: model)
                }
                // QR Pairing section
                VStack(alignment: .leading, spacing: 10) {
                    Text("QR PAIRING")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                        .tracking(0.8)

                    TextField("substrate://pair/v1?pairingId=…&nonce=…&host=…", text: $qrInput)
                        .textFieldStyle(.plain)
                        .font(.caption.monospaced())
                        .padding(10)
                        .background(SubstrateTheme.paper, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))

                    Button {
                        if model.isLiveMode {
                            Task { await model.claimPairing(qrInput) }
                        } else {
                            _ = model.parseAndQueueQRPairing(qrInput)
                        }
                    } label: {
                        Label(model.isLiveMode ? "Claim Pairing URI" : "Validate Pairing URI", systemImage: "qrcode")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Color.white)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(SubstrateTheme.ink, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .disabled(model.isLiveMode && (!model.isSignedIn || model.isConnecting || qrInput.isEmpty))
                }
                .padding(14)
                .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))

                // Remote join approvals (--for <email>)
                VStack(alignment: .leading, spacing: 10) {
                    Text("REMOTE JOIN REQUESTS (--for email)")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                        .tracking(0.8)

                    if model.pendingRemoteRequests.isEmpty {
                        Text("No pending device join requests.")
                            .font(.caption)
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                    } else {
                        Picker("Capability Tier", selection: $selectedTier) {
                            Text("Observer").tag(CapabilityTier.observer)
                            Text("Operator").tag(CapabilityTier.operatorTier)
                        }
                        .pickerStyle(.segmented)

                        Toggle("Explicitly allow webflow Space (off by default)", isOn: $optInWebflow)
                            .font(.caption)
                            .tint(SubstrateTheme.attention)

                        ForEach(model.pendingRemoteRequests) { req in
                            VStack(alignment: .leading, spacing: 8) {
                                HStack {
                                    Text(req.label)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(SubstrateTheme.ink)
                                    Spacer()
                                    PillBadge(req.verificationCode, tint: SubstrateTheme.working)
                                }
                                Text("Confirm code matches the terminal before approving. No Identity credentials are transferred.")
                                    .font(.caption2)
                                    .foregroundStyle(SubstrateTheme.secondaryInk)
                                HStack(spacing: 10) {
                                    Button("Deny") {
                                        model.decideRemoteRequest(id: req.requestId, approve: false)
                                    }
                                    .buttonStyle(.bordered)
                                    .disabled(model.isConnecting)
                                    Button("Approve") {
                                        model.decideRemoteRequest(
                                            id: req.requestId,
                                            approve: true,
                                            capabilityTier: selectedTier,
                                            explicitOptInWebflow: optInWebflow
                                        )
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .disabled(model.isConnecting)
                                    .tint(SubstrateTheme.ink)
                                }
                            }
                            .padding(12)
                            .background(SubstrateTheme.paper, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        }
                    }
                }
                .padding(14)
                .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))

                // Biometrics + Revocation
                VStack(alignment: .leading, spacing: 10) {
                    Text("SECURITY & DEVICES")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                        .tracking(0.8)

                    if !model.isLiveMode {
                        Toggle("Require Face ID to open Substrate", isOn: $model.biometricLockEnabled)
                            .font(.subheadline)
                    }

                    ForEach(model.pairedDevices) { device in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(device.label)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(device.revokedAt == nil ? SubstrateTheme.ink : SubstrateTheme.secondaryInk)
                                Text("\(device.role.rawValue) · \(device.allowedSpaces.joined(separator: ", "))")
                                    .font(.caption2)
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
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }
                .padding(14)
                .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))
            }
            .padding(16)
        }
        .background(SubstrateTheme.paper)
        .navigationTitle("Security")
    }
}
