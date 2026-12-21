import UIKit
import UserNotifications

#if !DUAL_LIVE_HOST
@main
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        #if DUAL_UI_TESTS && targetEnvironment(simulator)
        // Exercise the real presenter and the WKWebView bridge without shipping a test screen.
        if ProcessInfo.processInfo.arguments.contains("-testHostedScreen") {
            SkyTok.makeViewController = {
                let controller = UIViewController()
                controller.title = "Native screen test"
                controller.view.backgroundColor = .systemBackground
                let button = UIButton(type: .system)
                button.setTitle("Check interaction", for: .normal)
                button.addAction(UIAction { [weak button] _ in
                    button?.setTitle("Interaction confirmed", for: .normal)
                }, for: .touchUpInside)
                button.translatesAutoresizingMaskIntoConstraints = false
                controller.view.addSubview(button)
                NSLayoutConstraint.activate([
                    button.centerXAnchor.constraint(equalTo: controller.view.centerXAnchor),
                    button.centerYAnchor.constraint(equalTo: controller.view.centerYAnchor)
                ])
                return controller
            }
        }
        #endif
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

#endif

enum Theme {
    static let bg = UIColor(red: 0x11 / 255.0, green: 0x11 / 255.0, blue: 0x11 / 255.0, alpha: 1)
    static let field = UIColor(red: 0x1C / 255.0, green: 0x1C / 255.0, blue: 0x1C / 255.0, alpha: 1)
    static let border = UIColor(red: 0x2E / 255.0, green: 0x2E / 255.0, blue: 0x2E / 255.0, alpha: 1)
    static let text = UIColor(red: 0xED / 255.0, green: 0xED / 255.0, blue: 0xED / 255.0, alpha: 1)
    static let text2 = UIColor(red: 0x9A / 255.0, green: 0x9A / 255.0, blue: 0x9A / 255.0, alpha: 1)
    static let err = UIColor(red: 1, green: 0x8A / 255.0, blue: 0x80 / 255.0, alpha: 1)
}
