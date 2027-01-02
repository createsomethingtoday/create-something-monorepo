import SwiftUI
#if os(iOS)
import UIKit
import UserNotifications
#endif

struct IdentityConnectionView: View {
    @Bindable var model: SubstrateAppModel
    var compactDemo: Bool = false
    @State private var email = ""
    @State private var password = ""

    private var identityDetail: String {
        if model.isDemoPreview {
            return model.signedInEmail == nil ? "Demo" : "Verified · Demo"
        }
        return model.signedInEmail == nil ? "Signed out" : "Verified"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SubstrateSectionHeader("Identity", detail: identityDetail)

            VStack(alignment: .leading, spacing: 12) {
                if model.isDemoPreview {
                    if let signedInEmail = model.signedInEmail {
                        HStack(spacing: 10) {
                            Image(systemName: "checkmark.seal.fill")
                                .font(.subheadline)
                                .foregroundStyle(SubstrateTheme.replied)
                            Text(signedInEmail)
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(SubstrateTheme.ink)
                        }
                        Text("Previewing local demo host. Exit preview to manage live devices and paired hosts.")
                            .font(.subheadline)
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                        HStack(spacing: 10) {
                            Button("Exit Demo Preview") {
                                Task { await model.exitDemoPreview() }
                            }
                            .buttonStyle(SubstrateSecondaryButtonStyle())
                            Button("Sign Out") { Task { await model.signOut() } }
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(SubstrateTheme.danger)
                                .frame(minHeight: 44)
                                .padding(.horizontal, 14)
                                .background(SubstrateTheme.danger.opacity(0.10), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }
                    } else {
                        Text(compactDemo
                             ? "Previewing local demo host. Exit preview to sign in with your account."
                             : "Previewing local demo host. Exit preview to sign in and connect to your registered hosts.")
                            .font(.subheadline)
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                        Button("Exit Demo Preview") {
                            Task { await model.exitDemoPreview() }
                        }
                        .buttonStyle(SubstrateSecondaryButtonStyle())
                    }
                } else if let signedInEmail = model.signedInEmail {
                    HStack(spacing: 10) {
                        Image(systemName: "checkmark.seal.fill")
                            .font(.subheadline)
                            .foregroundStyle(SubstrateTheme.replied)
                        Text(signedInEmail)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(SubstrateTheme.ink)
                    }
                    Text("Claim a host pairing URI below to register this phone, then choose a host. Refreshing devices disconnects the current host.")
                        .font(.caption)
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                    #if os(iOS)
                    if let id = model.notificationDeviceID {
                        HStack(spacing: 10) {
                            Button("Enable Notifications") {
                                Task {
                                    do {
                                        guard try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) else {
                                            model.errorBanner = "Notifications are off in Settings."
                                            return
                                        }
                                        guard model.notificationDeviceID == id else { return }
                                        UIApplication.shared.registerForRemoteNotifications()
                                    } catch { model.errorBanner = "Could not request notifications." }
                                }
                            }
                            .buttonStyle(SubstrateSecondaryButtonStyle())

                            Button("Remove") {
                                UIApplication.shared.unregisterForRemoteNotifications()
                                Task { await model.updatePushToken(nil, deviceID: id) }
                            }
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(SubstrateTheme.danger)
                            .padding(.horizontal, 12)
                            .frame(minHeight: 44)
                            .background(SubstrateTheme.danger.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }
                    }
                    #endif
                    HStack(spacing: 10) {
                        Button("Refresh Devices") { Task { await model.refreshDevices() } }
                            .buttonStyle(SubstrateSecondaryButtonStyle())
                        Button("Sign Out") { Task { await model.signOut() } }
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(SubstrateTheme.danger)
                            .frame(minHeight: 44)
                            .padding(.horizontal, 14)
                            .background(SubstrateTheme.danger.opacity(0.10), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                } else {
                    Text("Sign in to connect to your registered hosts.")
                        .font(.subheadline)
                        .foregroundStyle(SubstrateTheme.secondaryInk)
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Email")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                        TextField(
                            "",
                            text: $email,
                            prompt: Text("you@example.com").foregroundStyle(SubstrateTheme.secondaryInk)
                        )
                            .textContentType(.username)
                            .autocorrectionDisabled()
                            .textFieldStyle(.plain)
                            .font(.subheadline)
                            .foregroundStyle(SubstrateTheme.ink)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 11)
                            .background(SubstrateTheme.surfaceMuted, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))
                    }
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Password")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                        SecureField(
                            "",
                            text: $password,
                            prompt: Text("Enter password").foregroundStyle(SubstrateTheme.secondaryInk)
                        )
                            .textContentType(.password)
                            .textFieldStyle(.plain)
                            .font(.subheadline)
                            .foregroundStyle(SubstrateTheme.ink)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 11)
                            .background(SubstrateTheme.surfaceMuted, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 11, style: .continuous).stroke(SubstrateTheme.hairline, lineWidth: 1))
                    }
                    Button("Sign In") {
                        let credential = password
                        password = ""
                        Task { await model.signIn(email: email, password: credential) }
                    }
                    .buttonStyle(SubstratePrimaryButtonStyle())
                    .disabled(email.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || password.isEmpty)
                }

                if !model.isDemoPreview && model.selectedHost == nil {
                    Button("Preview Demo Host") {
                        Task { await model.enterDemoPreview() }
                    }
                    .buttonStyle(SubstrateSecondaryButtonStyle())
                }

                if model.isConnecting {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("Contacting server…")
                            .font(.caption)
                            .foregroundStyle(SubstrateTheme.secondaryInk)
                    }
                }
            }
            .disabled(model.isConnecting)
            .padding(14)
            .substrateCard()
        }
    }
}
