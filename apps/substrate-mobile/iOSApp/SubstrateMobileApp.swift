import SubstrateMobileUI
import SwiftUI

@MainActor
final class NotificationDelegate: NSObject, UIApplicationDelegate {
    weak var model: SubstrateAppModel?

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        guard let model, let id = model.notificationDeviceID else { return }
        Task { await model.updatePushToken(token, deviceID: id) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        model?.errorBanner = "Apple could not register this phone for notifications."
    }
}

@main
struct SubstrateMobileApp: App {
    @UIApplicationDelegateAdaptor(NotificationDelegate.self) private var notifications
    @State private var model = SubstrateAppModel.live()

    var body: some Scene {
        WindowGroup {
            SubstrateRootView(model: model)
                .onAppear { notifications.model = model }
        }
    }
}
