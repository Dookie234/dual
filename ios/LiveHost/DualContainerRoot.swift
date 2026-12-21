// Compiled in LiveContainerSwiftUI, using its own registered app models.
import DualRemoteKit
import SwiftUI

struct DualContainerRoot: View {
    @Binding var appDataFolderNames: [String]
    @Binding var tweakFolderNames: [String]
    @State private var managing = false

    var body: some View {
        ZStack {
            // Always mounted, only hidden: LCTabView owns LiveContainer's URL handling
            // (certificate import callback from SideStore/AltStore, opening .ipa files)
            // and its startup work. Mounting it only while managing dropped those URLs
            // whenever iOS relaunched the app from SideStore.
            VStack(spacing: 0) {
                HStack {
                    Button("Back to Dual") { managing = false }
                    Spacer()
                    Text("Manage apps").foregroundStyle(.secondary)
                }.padding()
                LCTabView(appDataFolderNames: $appDataFolderNames, tweakFolderNames: $tweakFolderNames)
            }
            .background(Color(uiColor: .systemBackground).ignoresSafeArea())
            .opacity(managing ? 1 : 0)
            .allowsHitTesting(managing)
            .accessibilityHidden(!managing)
            DualPhoneView(managing: $managing)
                .ignoresSafeArea()
                .opacity(managing ? 0 : 1)
                .allowsHitTesting(!managing)
                .accessibilityHidden(managing)
        }
        // A certificate callback or an opened .ipa needs LiveContainer's screens: show them.
        .onReceive(DataManager.shared.model.$deepLink) { link in
            if link != nil { managing = true }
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
    // Re-signed and tweaked copies often change the bundle ID or name, so match on
    // TikTok's ID prefix or a TikTok / SkyTok name.
    func isTikTok(_ model: LCAppModel) -> Bool {
        let id = (model.appInfo.bundleIdentifier() ?? "").lowercased()
        let name = (model.appInfo.displayName() ?? "").lowercased()
        // SkyStore / Sky Patcher (com.skytok.patcher) builds SkyTok; it is not SkyTok itself.
        if id.hasPrefix("com.skytok.patcher") || name.contains("skystore") || name.contains("patcher") { return false }
        return id.hasPrefix("com.zhiliaoapp.musically") || id == "com.claudetok.ios"
            || ["tiktok", "skytok"].contains { id.contains($0) || name.contains($0) }
    }
    // SkyTok builds (SkyStore output, bundle com.claudetok.ios or a SkyTok name) win over
    // plain TikTok, so keeping both installed still opens SkyTok.
    func isSkyTok(_ model: LCAppModel) -> Bool {
        let id = (model.appInfo.bundleIdentifier() ?? "").lowercased()
        let name = (model.appInfo.displayName() ?? "").lowercased()
        return id == "com.claudetok.ios" || id.contains("skytok") || name.contains("skytok")
    }
    let library = DataManager.shared.model
    let visible = library.apps.filter { !$0.uiIsHidden && !$0.appInfo.isHidden && isTikTok($0) }
    let skyTok = visible.filter(isSkyTok)
    // Prefer the SkyStore output bundle ID when several SkyTok-named copies exist.
    let exact = skyTok.filter { ($0.appInfo.bundleIdentifier() ?? "").lowercased() == "com.claudetok.ios" }
    let matches = exact.count == 1 ? exact : (skyTok.isEmpty ? visible : skyTok)
    guard let app = matches.first else {
        if library.hiddenApps.contains(where: isTikTok) || library.apps.contains(where: isTikTok) { return .hidden }
        return library.apps.isEmpty && library.hiddenApps.isEmpty ? .emptyLibrary : .absent
    }
    guard matches.count == 1 else { return .multiple }
    guard !app.uiIsLocked, !app.appInfo.isLocked else { return .restricted }
    // Private (unshared) apps work in a LiveProcess window and are sandboxed to their own
    // container there (AppSceneViewController), so they are allowed and even preferred.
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
