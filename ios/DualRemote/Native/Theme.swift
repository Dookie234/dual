import SwiftUI
import UIKit
import CoreText

/// Dual's design tokens (src/styles.css), so the native view looks like the classic one.
struct Pal {
    let dark: Bool
    let bg, surface, surface2, elev, hover, active: Color
    let text, text2, text3, btn, btnText: Color
    let border, borderStrong, scrim, codeBg: Color
    let ok, warn, err, okSoft, warnSoft, errSoft, ringTrack: Color

    var raised: Color { dark ? elev : surface }
    var bubble: Color { dark ? elev : surface2 }
    var sideActive: Color { dark ? hover : active }
    var navBg: Color { dark ? Color(hex: 0x141414) : surface2 }

    static let darkPal = Pal(
        dark: true,
        bg: Color(hex: 0x101010), surface: Color(hex: 0x171717), surface2: Color(hex: 0x1B1B1B), elev: Color(hex: 0x202020), hover: Color(hex: 0x292929), active: Color(hex: 0x303030),
        text: Color(hex: 0xF5F5F5), text2: Color(hex: 0xA3A3A3), text3: Color(hex: 0x6B6B6B), btn: Color(hex: 0xF5F5F5), btnText: Color(hex: 0x171717),
        border: Color.white.opacity(0.08), borderStrong: Color.white.opacity(0.14), scrim: Color(hex: 0x101010).opacity(0.6), codeBg: Color(hex: 0x1B1B1B),
        ok: Color(hex: 0x4ADE80), warn: Color(hex: 0xF5B84B), err: Color(hex: 0xFF6B5E),
        okSoft: Color(hex: 0x4ADE80).opacity(0.10), warnSoft: Color(hex: 0xF5B84B).opacity(0.12), errSoft: Color(hex: 0xFF6B5E).opacity(0.12),
        ringTrack: Color.white.opacity(0.1))

    static let lightPal = Pal(
        dark: false,
        bg: Color(hex: 0xFAFAFA), surface: Color(hex: 0xFFFFFF), surface2: Color(hex: 0xF5F5F5), elev: Color(hex: 0xFFFFFF), hover: Color(hex: 0xEEEEEE), active: Color(hex: 0xE8E8E8),
        text: Color(hex: 0x141414), text2: Color(hex: 0x737373), text3: Color(hex: 0xA3A3A3), btn: Color(hex: 0x171717), btnText: Color(hex: 0xFFFFFF),
        border: Color.black.opacity(0.08), borderStrong: Color.black.opacity(0.14), scrim: Color(hex: 0xFAFAFA).opacity(0.6), codeBg: Color(hex: 0xF5F5F5),
        ok: Color(hex: 0x1F9D55), warn: Color(hex: 0xB7791F), err: Color(hex: 0xD93025),
        okSoft: Color(hex: 0x1F9D55).opacity(0.10), warnSoft: Color(hex: 0xB7791F).opacity(0.12), errSoft: Color(hex: 0xD93025).opacity(0.10),
        ringTrack: Color.black.opacity(0.08))
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255, opacity: 1)
    }
}

private struct PalKey: EnvironmentKey { static let defaultValue = Pal.darkPal }
extension EnvironmentValues {
    var pal: Pal { get { self[PalKey.self] } set { self[PalKey.self] = newValue } }
}

// MARK: fonts (Inter + Geist Mono, the same as the classic view)

enum Fonts {
    private static var registered = false
    private static var cache: [String: UIFont] = [:]

    static func register() {
        guard !registered else { return }
        registered = true
        for name in ["Inter", "GeistMono"] {
            if let url = Bundle.main.url(forResource: name, withExtension: "ttf") { CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil) }
        }
    }

    static func ui(_ size: CGFloat, _ weight: Int = 400, mono: Bool = false) -> UIFont {
        register()
        let key = "\(size)-\(weight)-\(mono)"
        if let f = cache[key] { return f }
        let family = mono ? "Geist Mono" : "Inter"
        let wghtTag = 0x77676874 // 'wght'
        var d = UIFontDescriptor(fontAttributes: [.family: family])
        d = d.addingAttributes([UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [wghtTag: weight]])
        var f = UIFont(descriptor: d, size: size)
        if f.familyName != family {
            let w: UIFont.Weight = weight >= 700 ? .bold : weight >= 600 ? .semibold : weight >= 500 ? .medium : .regular
            f = mono ? .monospacedSystemFont(ofSize: size, weight: w) : .systemFont(ofSize: size, weight: w)
        }
        cache[key] = f
        return f
    }
}

/// A text style in the classic view's units: px = pt, line height as a multiple, letter spacing in em.
struct TS: ViewModifier {
    let size: CGFloat, color: Color, weight: Int, lh: CGFloat, ls: CGFloat, mono: Bool
    func body(content: Content) -> some View {
        let f = Fonts.ui(size, weight, mono: mono)
        content
            .font(Font(f))
            .foregroundStyle(color)
            .lineSpacing(max(0, size * lh - f.lineHeight))
            .tracking(ls * size)
    }
}

extension View {
    func ts(_ size: CGFloat, _ color: Color, _ weight: Int = 400, lh: CGFloat = 1.5, ls: CGFloat = 0, mono: Bool = false) -> some View {
        modifier(TS(size: size, color: color, weight: weight, lh: lh, ls: ls, mono: mono))
    }
}

func easeStd(_ d: Double) -> Animation { .timingCurve(0.2, 0, 0, 1, duration: d) }
func easeEmph(_ d: Double) -> Animation { .timingCurve(0.333, 0, 0, 1, duration: d) }
func easeExit(_ d: Double) -> Animation { .timingCurve(0.3, 0, 0.8, 0.15, duration: d) }
