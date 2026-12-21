// Compiled in LiveContainerSwiftUI, using its own registered app models.
import DualRemoteKit
import SwiftUI

struct DualContainerRoot: View {
    @Binding var appDataFolderNames: [String]
    @Binding var tweakFolderNames: [String]
    @State private var managing = false

    var body: some View {
        ZStack {
            DualPhoneView(managing: $managing)
                .ignoresSafeArea()
                .accessibilityHidden(managing)
                .allowsHitTesting(!managing)
            if managing {
                VStack(spacing: 0) {
                    HStack {
                        Button("Back to Dual") { managing = false }
                        Spacer()
                        Text("LiveContainer").foregroundStyle(.secondary)
                    }.padding()
                    LCTabView(appDataFolderNames: $appDataFolderNames, tweakFolderNames: $tweakFolderNames)
                }
                .background(Color(uiColor: .systemBackground).ignoresSafeArea())
            }
        }
    }
}

private struct DualPhoneView: UIViewControllerRepresentable {
    @Binding var managing: Bool

    func makeUIViewController(context: Context) -> UIViewController {
        let binding = $managing
        return DualLiveHost.makeRoot(open: { await openDualGuest() }, manage: { binding.wrappedValue = true })
    }

    func updateUIViewController(_ controller: UIViewController, context: Context) {}
}

enum DualWindowError: Error { case inUse }

@MainActor
private func openDualGuest() async -> DualGuestResult {
    guard let plugins = Bundle.main.builtInPlugInsURL,
          FileManager.default.fileExists(atPath: plugins.appendingPathComponent("LiveProcess.appex").path)
    else { return .extensionMissing }

    // Only consider visible, already registered guests. Never auto-select between copies.
    let knownIDs: Set<String> = ["com.zhiliaoapp.musically", "com.claudetok.ios"]
    let matches = DataManager.shared.model.apps.filter { model in
        !model.uiIsHidden && !model.appInfo.isHidden &&
            knownIDs.contains(model.appInfo.bundleIdentifier() ?? "")
    }
    guard let app = matches.first else { return .absent }
    guard matches.count == 1 else { return .multiple }
    guard !app.uiIsLocked, !app.appInfo.isLocked else { return .restricted }
    guard app.uiIsShared, app.appInfo.isShared else { return .unshared }
    guard !app.isAppRunning, !app.isSigningInProgress else { return .busy }
    guard !app.appInfo.isJITNeeded, UIDevice.current.userInterfaceIdiom == .phone else { return .unsupported }
    #if is32BitSupported
    guard !app.appInfo.is32bit else { return .unsupported }
    #endif

    // Request a maximized virtual window drawn inside Dual's own screen (mode 0).
    // Native-window mode (1) would open a separate system scene instead.
    // DecoratedAppSceneViewController and AppSceneViewController read both keys when
    // the window is created, which happens before runApp returns, so the user's own
    // LiveContainer settings are restored afterwards.
    let local = UserDefaults.standard
    let shared = LCUtils.appGroupUserDefault
    let oldMaximized = local.object(forKey: "LCLaunchMultitaskMaximized")
    let oldMode = shared.object(forKey: "LCMultitaskMode")
    local.set(true, forKey: "LCLaunchMultitaskMaximized")
    shared.set(0, forKey: "LCMultitaskMode")
    defer {
        local.set(oldMaximized, forKey: "LCLaunchMultitaskMaximized")
        shared.set(oldMode, forKey: "LCMultitaskMode")
    }
    // The host's existing close control returns to Dual.
    do {
        try await app.runApp(multitask: true, dualWindowOnly: true)
        return .requested
    } catch DualWindowError.inUse {
        return .inUse
    } catch {
        return .failed
    }
}
