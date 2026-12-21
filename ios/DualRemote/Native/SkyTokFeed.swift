import UIKit

// SkyTok provider for Dual's native launcher (SkyTok.handle).
//
// The ordinary Dual build has no embedded TikTok controller. SkyTok is a tweak
// for TikTok. The separate DUAL_LIVE_HOST build requests a guest window through
// LiveContainer instead of presenting a UIKit controller from this provider.
//
// makeViewController() therefore always returns nil, and Dual logs
// "Missing native SkyTok component". If TikTok ever ships an official embeddable
// native component, return its view controller here and set isAvailable to true.

/// Log-safe SkyTok problems. `rawValue` is fixed text, never URLs, account data or raw errors.
enum SkyTokFeedError: String, Error, CaseIterable {
    case notBundled = "SkyTok: no native TikTok component in this build"
}

enum SkyTokFeedEvent: Equatable {
    case loaded
    case failed(SkyTokFeedError)

    var logText: String {
        switch self {
        case .loaded: return "SkyTok: native screen loaded"
        case .failed(let error): return error.rawValue
        }
    }
}

@MainActor
enum SkyTokProvider {
    /// Dual's launch log hook. A future native component would report results here.
    static var onEvent: ((SkyTokFeedEvent) -> Void)?
    /// Hook for a "Copy logs" action inside a future native component.
    static var copyLogs: (() -> Void)?

    /// False: this build contains no native SkyTok screen (see the comment at the top).
    static let isAvailable = false

    /// Always nil, so Dual reports "Missing native SkyTok component". Never throws today.
    /// The signature is kept so a real native component can drop in without changing Dual.
    static func makeViewController() throws -> UIViewController? {
        nil
    }

    static func report(_ event: SkyTokFeedEvent) { onEvent?(event) }
}
