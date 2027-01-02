import SwiftUI
#if os(iOS)
import UIKit
import UserNotifications
#endif

struct IdentityConnectionView: View {
    @Bindable var model: SubstrateAppModel
    @State private var email = ""
    @State private var password = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("CREATE SOMETHING IDENTITY")
                .font(.caption2.weight(.semibold))
                .foregroundStyle(SubstrateTheme.secondaryInk)
            if let signedInEmail = model.signedInEmail {
                Text(signedInEmail).font(.subheadline)
                Text("Claim a host pairing URI below to register this phone, then choose a host. Refreshing devices disconnects the current host.")
                    .font(.caption)
                    .foregroundStyle(SubstrateTheme.secondaryInk)
                #if os(iOS)
                if let id = model.notificationDeviceID {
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
                    Button("Remove Notifications") {
                        UIApplication.shared.unregisterForRemoteNotifications()
                        Task { await model.updatePushToken(nil, deviceID: id) }
                    }
                }
                #endif
                HStack {
                    Button("Refresh Devices") { Task { await model.refreshDevices() } }
                    Spacer()
                    Button("Sign Out") { Task { await model.signOut() } }
                }
            } else {
                Text("Sign in to connect to your registered hosts.")
                    .font(.subheadline)
                TextField("Email", text: $email)
                    .textContentType(.username)
                    .autocorrectionDisabled()
                SecureField("Password", text: $password)
                    .textContentType(.password)
                Button("Sign In") {
                    let credential = password
                    password = ""
                    Task { await model.signIn(email: email, password: credential) }
                }
                .buttonStyle(.borderedProminent)
                .tint(SubstrateTheme.ink)
                .disabled(email.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || password.isEmpty)
            }
            if model.isDemoPreview {
                Button("Exit Demo Preview") {
                    Task { await model.exitDemoPreview() }
                }
                .buttonStyle(.bordered)
            } else if model.selectedHost == nil {
                Button("Preview Demo Host") {
                    Task { await model.enterDemoPreview() }
                }
                .buttonStyle(.bordered)
            }
            if model.isConnecting { ProgressView("Contacting server…") }
        }
        .disabled(model.isConnecting)
        .padding(14)
        .background(SubstrateTheme.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}
