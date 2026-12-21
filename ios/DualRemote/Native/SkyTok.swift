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

    // A compatible native integration can register its factory before the UI starts.
    static var makeViewController: (() -> UIViewController)?

    static var isAvailable: Bool {
        UIDevice.current.userInterfaceIdiom == .phone && makeViewController != nil
    }

    static func present(from host: UIViewController) {
        guard isAvailable, host.presentedViewController == nil,
              let screen = makeViewController?() else { return }
        let nav = UINavigationController(rootViewController: screen)
        nav.modalPresentationStyle = .fullScreen
        let done = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [weak nav] _ in
            nav?.dismiss(animated: true)
        })
        screen.navigationItem.leftBarButtonItems = [done] + (screen.navigationItem.leftBarButtonItems ?? [])
        host.present(nav, animated: true)
    }
}

struct SkyTokPane: View {
    @Environment(\.pal) private var p
    let open: () -> Void

    var body: some View {
        let available = SkyTok.isAvailable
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
            if !available {
                Text("This build of Dual doesn’t include SkyTok.")
                    .ts(13, p.text2, lh: 1.55).multilineTextAlignment(.center).padding(.top, 6)
            }
            Text("Open SkyTok").ts(13.5, available ? p.btnText : p.text2, 500)
                .padding(.horizontal, 24).frame(height: 44)
                .background(RoundedRectangle(cornerRadius: 10).fill(available ? p.btn : p.active))
                .press(open).disabled(!available).padding(.top, 20)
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
            .padding(.top, 24)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 80)
    }
}
