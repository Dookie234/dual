import UIKit

// The two modules exchange only a launch request and fixed diagnostics.
// The host receives no pairing link, chat state, arbitrary URL or executable path.
public enum DualGuestResult: String {
    case requested = "In-app window requested"
    case absent = "No matching guest"
    case emptyLibrary = "No apps installed in container"
    case hidden = "Guest is hidden"
    case multiple = "Multiple matching guests"
    case restricted = "Guest is locked"
    case unshared = "Guest is not shared"
    case extensionMissing = "LiveProcess extension missing"
    case busy = "Guest is busy"
    case unsupported = "Unsupported guest configuration"
    case failed = "In-app launch failed"
    case inUse = "Guest is open in another container"

    var message: String {
        switch self {
        case .absent: return "Dual has apps installed, but none of them is TikTok or SkyTok. Add one in Manage apps."
        case .emptyLibrary: return "No apps are installed in Dual yet. Tap Manage apps, add a TikTok or SkyTok IPA, then try again."
        case .hidden: return "TikTok is installed but hidden. Unhide it in Manage apps and try again."
        case .multiple: return "Several matching apps are available. Keep one visible in Manage apps and try again."
        case .restricted: return "The app is locked. Review its settings in Manage apps."
        case .unshared: return "LiveContainer needs a shared app for in-app windows. Check the app’s settings in Manage apps."
        case .extensionMissing: return "The LiveProcess extension is missing. This installation can’t open in-app windows."
        case .busy: return "The app is still starting. Wait a moment and try again."
        case .unsupported: return "This app’s settings require a different launch mode. Dual can only open an in-app window."
        case .inUse: return "This app is running in another container. Close it there before trying again."
        case .failed: return "LiveContainer couldn’t open the window. Check the app and signing settings in Manage apps."
        case .requested: return "Window requested."
        }
    }
}

@MainActor
public enum DualLiveHost {
    static var openGuest: (@MainActor () async -> DualGuestResult)?
    static var manageApps: (@MainActor () -> Void)?

    public static func makeRoot(open: @escaping @MainActor () async -> DualGuestResult,
                                manage: @escaping @MainActor () -> Void) -> UIViewController {
        openGuest = open
        manageApps = manage
        return MainViewController()
    }
}
