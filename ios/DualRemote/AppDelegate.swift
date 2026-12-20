import UIKit
import UserNotifications

@main
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.backgroundColor = Theme.bg
        w.rootViewController = MainViewController()
        w.makeKeyAndVisible()
        window = w
        return true
    }

    // a tapped "Done" notification opens its chat
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        if let id = response.notification.request.content.userInfo["chat"] as? String {
            (window?.rootViewController as? MainViewController)?.openChat(id)
        }
        done()
    }
}

enum Theme {
    static let bg = UIColor(red: 0x11 / 255.0, green: 0x11 / 255.0, blue: 0x11 / 255.0, alpha: 1)
    static let field = UIColor(red: 0x1C / 255.0, green: 0x1C / 255.0, blue: 0x1C / 255.0, alpha: 1)
    static let border = UIColor(red: 0x2E / 255.0, green: 0x2E / 255.0, blue: 0x2E / 255.0, alpha: 1)
    static let text = UIColor(red: 0xED / 255.0, green: 0xED / 255.0, blue: 0xED / 255.0, alpha: 1)
    static let text2 = UIColor(red: 0x9A / 255.0, green: 0x9A / 255.0, blue: 0x9A / 255.0, alpha: 1)
    static let err = UIColor(red: 1, green: 0x8A / 255.0, blue: 0x80 / 255.0, alpha: 1)
}
