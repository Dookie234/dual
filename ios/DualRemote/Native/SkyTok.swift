import SwiftUI
import UIKit

/// Only a native screen linked into Dual can be presented here. An installed
/// app, a patcher IPA, or a TikTok tweak does not supply a view controller.
@MainActor
enum SkyTok {
    // Same 24-point cloud as the classic settings tab.
    static let cloud: [PathCmd] = [
        .m(7, 17.5), .c(1.5, 19.2, 0, 12.1, 4.5, 10.9),
        .c(4.5, 9, 6, 7.8, 7.8, 8.3), .c(10, 3.5, 16.3, 4.3, 17.3, 9),
        .c(19, 8.7, 20, 9.9, 20, 11.3), .c(24, 12.7, 22.1, 19, 17.5, 17.6),
        .c(16.2, 19, 13.9, 19.3, 12, 18.2), .c(10.2, 19.3, 8.2, 18.9, 7, 17.5), .z
    ]

    enum Action { case open, copyLogs, manageApps }
    enum Mode: String, Codable { case native = "Native", classic = "Classic" }
    // Resolve the linked screen on every attempt. Only the simulator tests override this.
    static var makeViewController: @MainActor () throws -> UIViewController? = SkyTokProvider.makeViewController
    #if DUAL_LIVE_HOST
    private static var launchPending = false
    #endif

    // Keep only structured launch events. Never store URLs, chat state or raw errors here.
    private enum Event: String, Codable {
        case requested = "Open requested"
        case retry = "Retry requested"
        case missing = "Missing native SkyTok component"
        case loaded = "Native screen loaded"
        case failed = "Could not create native screen"
        case busy = "Another screen is open"
        case shown = "Native screen presented"
        case closed = "Returned to Dual"
        case guest = "LiveContainer"
    }

    private struct Entry: Codable {
        let time: Date
        let mode: Mode
        let event: Event
        let detail: String?
    }

    private static let logKey = "skyTokLaunchHistory"
    private static var history: [Entry] {
        guard let data = UserDefaults.standard.data(forKey: logKey),
              let entries = try? JSONDecoder().decode([Entry].self, from: data) else { return [] }
        return entries
    }

    private static func record(_ event: Event, _ mode: Mode, detail: String? = nil) {
        var entries = history
        entries.append(Entry(time: Date(), mode: mode, event: event, detail: detail))
        if let data = try? JSONEncoder().encode(Array(entries.suffix(12))) {
            UserDefaults.standard.set(data, forKey: logKey)
        }
    }

    private static func copyReport() -> String {
        let info = Bundle.main.infoDictionary
        // The LiveContainer build stores Dual's own version separately from the host's.
        let version = (info?["DualVersion"] ?? info?["CFBundleShortVersionString"]) as? String ?? "?"
        let build = (info?["DualBuild"] ?? info?["CFBundleVersion"]) as? String ?? "?"
        let events = history.map { entry in
            let detail = entry.detail.map { "  " + $0 } ?? ""
            return "\(entry.time.ISO8601Format())  \(entry.mode.rawValue)  \(entry.event.rawValue)" + detail
        }
        let header = "Dual \(version) (\(build)) · iOS \(UIDevice.current.systemVersion) · SkyTok"
        let report = ([header] + (events.isEmpty ? ["No launch attempts yet."] : events)).joined(separator: "\n")
        UIPasteboard.general.string = report
        return report
    }

    static func handle(_ action: Action, from host: UIViewController, mode: Mode) {
        guard UIDevice.current.userInterfaceIdiom == .phone else { return }
        guard host.presentedViewController == nil, host.viewIfLoaded?.window != nil else {
            if action == .open { record(.busy, mode) }
            return
        }
        #if DUAL_LIVE_HOST
        if action == .manageApps {
            DualLiveHost.manageApps?()
            return
        }
        #else
        if action == .manageApps { return } // only Dual LC has an app library
        #endif
        if action == .copyLogs {
            let alert = UIAlertController(title: "Logs copied", message: copyReport(), preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default))
            host.present(alert, animated: true)
            return
        }

        launch(from: host, mode: mode, retry: false)
    }

    private static func launch(from host: UIViewController, mode: Mode, retry: Bool) {
        record(retry ? .retry : .requested, mode)
        SkyTokProvider.copyLogs = { _ = copyReport() }
        SkyTokProvider.onEvent = { event in
            switch event {
            case .loaded: record(.loaded, mode)
            case .failed(.notBundled): record(.missing, mode)
            }
        }
        func showFailure(_ event: Event, _ message: String, detail: String? = nil) {
            record(event, mode, detail: detail)
            guard host.viewIfLoaded?.window != nil, host.presentedViewController == nil else { return }
            let alert = UIAlertController(title: "Couldn’t open SkyTok", message: message, preferredStyle: .alert)
            #if DUAL_LIVE_HOST
            alert.addAction(UIAlertAction(title: "Manage apps", style: .default) { _ in
                DualLiveHost.manageApps?()
            })
            #endif
            alert.addAction(UIAlertAction(title: "Try again", style: .default) { [weak host, weak alert] _ in
                // Wait for UIKit to finish dismissing this alert before presenting another screen.
                let retryLaunch = { [weak host] in
                    guard let host, host.viewIfLoaded?.window != nil,
                          host.presentedViewController == nil else {
                        record(.busy, mode)
                        return
                    }
                    launch(from: host, mode: mode, retry: true)
                }
                if let transition = alert?.transitionCoordinator,
                   transition.animate(alongsideTransition: nil, completion: { _ in retryLaunch() }) {
                    return
                }
                if let alert, host?.presentedViewController === alert {
                    alert.dismiss(animated: true, completion: retryLaunch)
                } else {
                    retryLaunch()
                }
            })
            alert.addAction(UIAlertAction(title: "Copy logs", style: .default) { _ in _ = copyReport() })
            alert.addAction(UIAlertAction(title: "OK", style: .cancel))
            host.present(alert, animated: true)
        }
        #if DUAL_LIVE_HOST
        guard !launchPending else { record(.busy, mode); return }
        guard let open = DualLiveHost.openGuest else {
            showFailure(.guest, "Dual couldn’t connect to LiveContainer.", detail: "Host unavailable")
            return
        }
        launchPending = true
        Task { @MainActor in
            defer { launchPending = false }
            let result = await open()
            if result == .requested {
                // Acknowledgement from the host does not prove a feed rendered.
                record(.guest, mode, detail: result.rawValue)
            } else {
                showFailure(.guest, result.message, detail: result.rawValue)
            }
        }
        #else
        let screen: UIViewController
        do {
            guard let controller = try makeViewController() else { throw SkyTokFeedError.notBundled }
            screen = controller
        } catch SkyTokFeedError.notBundled {
            showFailure(.missing, "This build of Dual doesn’t include the native SkyTok screen.")
            return
        } catch {
            showFailure(.failed, "SkyTok couldn’t start. You can try again or copy the launch logs.")
            return
        }
        let nav = UINavigationController(rootViewController: screen)
        nav.modalPresentationStyle = .fullScreen
        let done = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [weak nav] _ in
            nav?.dismiss(animated: true) { record(.closed, mode) }
        })
        screen.navigationItem.leftBarButtonItems = [done] + (screen.navigationItem.leftBarButtonItems ?? [])
        host.present(nav, animated: true) { record(.shown, mode) }
        #endif
    }
}

struct SkyTokPane: View {
    @Environment(\.pal) private var p
    let perform: (SkyTok.Action) -> Void

    var body: some View {
        VStack(spacing: 0) {
            Lucide(cmds: SkyTok.cloud)
                .fill(p.btnText)
                .overlay(Ic(SkyTok.cloud, p.btnText, 42))
                .frame(width: 42, height: 42)
                .frame(width: 68, height: 68)
                .background(RoundedRectangle(cornerRadius: 18).fill(p.btn))
                .accessibilityHidden(true)
            Text("SkyTok").ts(22, p.text, 600, ls: -0.025).padding(.top, 16)
                .accessibilityAddTraits(.isHeader)
            Text("Open SkyTok").ts(13.5, p.btnText, 500)
                .padding(.horizontal, 24).frame(height: 44)
                .background(RoundedRectangle(cornerRadius: 10).fill(p.btn))
                .press { perform(.open) }.padding(.top, 20)
            HStack(spacing: 7) {
                Ic(IconData.copy, p.text2, 15).accessibilityHidden(true)
                Text("Copy logs").ts(13, p.text2, 500)
            }
            .padding(.horizontal, 12).frame(height: 44).contentShape(Rectangle())
            .press { perform(.copyLogs) }.padding(.top, 4)
            #if DUAL_LIVE_HOST
            // Dual LC: LiveContainer's app library (add SkyTok/TikTok, certificate, settings).
            Text("Manage apps").ts(13, p.text2, 500)
            .padding(.horizontal, 12).frame(height: 44).contentShape(Rectangle())
            .press { perform(.manageApps) }
            #endif
            HStack(alignment: .top, spacing: 10) {
                Ic(IconData.shieldAlert, p.text2, 16)
                    .padding(.top, 2).accessibilityHidden(true)
                Text("An IPA from the internet may have been modified. Use it smartly.")
                    .ts(13, p.text2, lh: 1.5)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(14)
            .frame(maxWidth: 310, alignment: .leading)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(p.border, lineWidth: 1))
            .padding(.top, 12)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 80)
    }
}
