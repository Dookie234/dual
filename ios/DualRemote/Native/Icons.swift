import SwiftUI

enum PathCmd {
    case m(CGFloat, CGFloat), l(CGFloat, CGFloat), c(CGFloat, CGFloat, CGFloat, CGFloat, CGFloat, CGFloat), q(CGFloat, CGFloat, CGFloat, CGFloat), z
}

/// A lucide icon on its 24 grid, as a shape.
struct Lucide: Shape {
    let cmds: [PathCmd]
    func path(in r: CGRect) -> Path {
        let s = min(r.width, r.height) / 24
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: r.minX + x * s, y: r.minY + y * s) }
        var p = Path()
        for c in cmds {
            switch c {
            case let .m(x, y): p.move(to: pt(x, y))
            case let .l(x, y): p.addLine(to: pt(x, y))
            case let .c(a, b, c2, d, e, f): p.addCurve(to: pt(e, f), control1: pt(a, b), control2: pt(c2, d))
            case let .q(a, b, c2, d): p.addQuadCurve(to: pt(c2, d), control: pt(a, b))
            case .z: p.closeSubpath()
            }
        }
        return p
    }
}

/// Drawn the way the classic view draws icons (round caps, 1.75 stroke on the 24 grid).
struct Ic: View {
    let cmds: [PathCmd]
    var color: Color
    var size: CGFloat = 17
    var stroke: CGFloat = 1.75
    init(_ cmds: [PathCmd], _ color: Color, _ size: CGFloat = 17, stroke: CGFloat = 1.75) { self.cmds = cmds; self.color = color; self.size = size; self.stroke = stroke }
    var body: some View {
        Lucide(cmds: cmds)
            .stroke(color, style: StrokeStyle(lineWidth: stroke * size / 24, lineCap: .round, lineJoin: .round))
            .frame(width: size, height: size)
    }
}

/// The classic view's `.press`: 97% while pressed, no highlight.
struct Press: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(easeStd(0.12), value: configuration.isPressed)
    }
}

extension View {
    func press(_ action: @escaping () -> Void) -> some View {
        Button(action: action) { self }.buttonStyle(Press())
    }
}

struct Logo: View {
    @Environment(\.pal) var p
    var size: CGFloat = 20
    var body: some View {
        Canvas { ctx, sz in
            let u = sz.width / 32
            ctx.fill(Path(ellipseIn: CGRect(x: 2 * u, y: 7 * u, width: 18 * u, height: 18 * u)), with: .color(p.text))
            let ring = Path(ellipseIn: CGRect(x: 13 * u, y: 8 * u, width: 16 * u, height: 16 * u))
            ctx.fill(ring, with: .color(p.bg))
            ctx.stroke(ring, with: .color(p.text), lineWidth: 1.5 * u)
        }
        .frame(width: size, height: size)
    }
}

/// Claude = solid circle, Codex = outlined circle, you = a lettered disc.
struct AgentMark: View {
    @Environment(\.pal) var p
    let role: String
    var size: CGFloat = 18
    var letter: String? = nil
    var body: some View {
        let box = size + 6
        if role == "user" {
            let peer = letter != nil
            Text(letter ?? "Y").ts(11, peer ? p.text : p.text2, 600, lh: 1)
                .frame(width: box, height: box)
                .background(Circle().fill(peer ? Color.clear : p.active))
                .overlay(Circle().stroke(peer ? p.borderStrong : .clear, lineWidth: 1))
        } else {
            ZStack {
                if role == "claude" { Circle().fill(p.text).frame(width: size * 0.8, height: size * 0.8) }
                else { Circle().stroke(p.text, lineWidth: 1.5 * size / 20).frame(width: size * 0.725, height: size * 0.725) }
            }
            .frame(width: box, height: box)
        }
    }
}

struct Ring: View {
    @Environment(\.pal) var p
    let left: Double?
    var size: CGFloat = 14
    var body: some View {
        let fill = left == nil ? p.text : left! <= 10 ? p.err : left! <= 25 ? p.warn : p.text
        ZStack {
            Circle().stroke(p.ringTrack, lineWidth: 2.5)
            if let l = left {
                Circle().trim(from: 0, to: l / 100).stroke(fill, style: StrokeStyle(lineWidth: 2.5, lineCap: .round)).rotationEffect(.degrees(-90))
                    .animation(easeEmph(0.8), value: l)
            }
        }
        .padding(1.25)
        .frame(width: size, height: size)
    }
}

struct Spinner: View {
    let color: Color
    var size: CGFloat = 17
    @State private var spin = false
    var body: some View {
        Ic(IconData.loaderCircle, color, size, stroke: 2)
            .rotationEffect(.degrees(spin ? 360 : 0))
            .onAppear { withAnimation(.linear(duration: 0.8).repeatForever(autoreverses: false)) { spin = true } }
    }
}

struct LiveDot: View {
    let color: Color
    var size: CGFloat = 6
    @State private var on = false
    var body: some View {
        Circle().fill(color).frame(width: size, height: size).opacity(on ? 0.25 : 1)
            .onAppear { withAnimation(easeStd(0.8).repeatForever(autoreverses: true)) { on = true } }
    }
}

struct Dot: View {
    let color: Color
    var size: CGFloat = 7
    var body: some View { Circle().fill(color).frame(width: size, height: size) }
}

struct IconBtn: View {
    @Environment(\.pal) var p
    let icon: [PathCmd]
    var size: CGFloat = 32
    var iconSize: CGFloat = 17
    var on = false
    var color: Color? = nil
    let action: () -> Void
    var body: some View {
        Ic(icon, color ?? (on ? p.text : p.text2), iconSize)
            .frame(width: size, height: size)
            .contentShape(RoundedRectangle(cornerRadius: 10))
            .press(action)
    }
}

/// Live text sweep (the classic `.shimmer`).
struct Shimmer: ViewModifier {
    @Environment(\.pal) var p
    @State private var x: CGFloat = -1
    func body(content: Content) -> some View {
        content
            .overlay(
                GeometryReader { g in
                    LinearGradient(colors: [p.text3, p.text, p.text3], startPoint: .leading, endPoint: .trailing)
                        .frame(width: max(g.size.width, 200))
                        .offset(x: x * max(g.size.width, 200))
                }
                .mask(content)
            )
            .onAppear { withAnimation(.linear(duration: 1.8).repeatForever(autoreverses: false)) { x = 1 } }
    }
}

extension View {
    func shimmer() -> some View { modifier(Shimmer()) }
}
