import SwiftUI
import SafariServices

/// An image to look at full screen: from Dual (url) or one picked on the phone (image).
struct ViewerItem: Identifiable, Equatable {
    let id = UUID()
    var url: URL? = nil
    var image: UIImage? = nil
    static func == (a: ViewerItem, b: ViewerItem) -> Bool { a.id == b.id }
}

private struct ShowImageKey: EnvironmentKey { static let defaultValue: ((ViewerItem) -> Void)? = nil }
extension EnvironmentValues {
    /// Opens the in-app image viewer (set by DualApp).
    var showImage: ((ViewerItem) -> Void)? { get { self[ShowImageKey.self] } set { self[ShowImageKey.self] = newValue } }
}

func isImagePath(_ s: String) -> Bool {
    let path = s.split(separator: "?").first.map(String.init) ?? s
    return path.range(of: "\\.(png|jpe?g|gif|webp|heic|bmp)$", options: [.regularExpression, .caseInsensitive]) != nil
}

/// Full-screen image viewer: pinch or double-tap to zoom, drag to pan, swipe down to close, share/save.
struct ImageViewer: View {
    let item: ViewerItem
    let close: () -> Void
    @State private var img: UIImage?
    @State private var failed = false
    @State private var scale: CGFloat = 1
    @State private var lastScale: CGFloat = 1
    @State private var offset: CGSize = .zero
    @State private var lastOffset: CGSize = .zero
    @State private var dismissDrag: CGFloat = 0
    @State private var chrome = true
    @State private var shown = false

    var body: some View {
        GeometryReader { g in
            ZStack {
                Color.black.opacity(shown ? Double(max(0, 1 - abs(dismissDrag) / CGFloat(400))) : 0).ignoresSafeArea()
                if let img {
                    Image(uiImage: img)
                        .resizable().aspectRatio(contentMode: .fit)
                        .frame(width: g.size.width, height: g.size.height)
                        .scaleEffect(scale)
                        .offset(x: offset.width, y: offset.height + dismissDrag)
                        .scaleEffect(shown ? 1 : 0.94)
                        .opacity(shown ? 1 : 0)
                        .gesture(zoom.simultaneously(with: drag(g.size)))
                        .onTapGesture(count: 2) { location in
                            withAnimation(easeEmph(0.3)) {
                                if scale > 1 { scale = 1; lastScale = 1; offset = .zero; lastOffset = .zero }
                                else {
                                    scale = 2.5; lastScale = 2.5
                                    let o = CGSize(width: (g.size.width / 2 - location.x) * 1.5, height: (g.size.height / 2 - location.y) * 1.5)
                                    offset = clamp(o, g.size); lastOffset = offset
                                }
                            }
                        }
                        .onTapGesture { withAnimation(easeStd(0.2)) { chrome.toggle() } }
                } else if failed {
                    VStack(spacing: 10) {
                        Ic(IconData.circleAlert, Color(hex: 0xA3A3A3), 22)
                        Text("Couldn't load the image").ts(14, Color(hex: 0xA3A3A3))
                    }
                } else {
                    Spinner(color: Color(hex: 0x6B6B6B), size: 22)
                }
                if chrome {
                    VStack {
                        HStack(spacing: 8) {
                            Ic(IconData.x, .white, 18).frame(width: 40, height: 40)
                                .background(Circle().fill(Color.white.opacity(0.14))).press(dismiss)
                            Spacer()
                            if let img {
                                ShareLink(item: Image(uiImage: img), preview: SharePreview("Image", image: Image(uiImage: img))) {
                                    Ic(IconData.share, .white, 17).frame(width: 40, height: 40).background(Circle().fill(Color.white.opacity(0.14)))
                                }
                                .buttonStyle(Press())
                            }
                        }
                        .padding(.horizontal, 16).padding(.top, 8)
                        Spacer()
                    }
                    .opacity(shown ? Double(max(0, 1 - abs(dismissDrag) / CGFloat(200))) : 0)
                    .transition(.opacity)
                }
            }
        }
        .statusBarHidden(true)
        .task {
            withAnimation(easeEmph(0.28)) { shown = true }
            if let i = item.image { img = i }
            else if let u = item.url {
                if let i = await ImageCache.shared.load(u) { withAnimation(easeStd(0.2)) { img = i } } else { failed = true }
            } else { failed = true }
        }
    }

    private var zoom: some Gesture {
        MagnifyGesture()
            .onChanged { v in scale = min(6, max(0.8, lastScale * v.magnification)) }
            .onEnded { _ in
                withAnimation(easeEmph(0.25)) {
                    if scale < 1 { scale = 1; offset = .zero; lastOffset = .zero }
                    lastScale = scale
                }
            }
    }

    private func drag(_ size: CGSize) -> some Gesture {
        DragGesture(minimumDistance: 4)
            .onChanged { v in
                if scale > 1.01 {
                    offset = CGSize(width: lastOffset.width + v.translation.width, height: lastOffset.height + v.translation.height)
                } else {
                    dismissDrag = v.translation.height
                }
            }
            .onEnded { v in
                if scale > 1.01 {
                    withAnimation(easeStd(0.25)) { offset = clamp(offset, size) }
                    lastOffset = offset
                } else if abs(v.translation.height) > 120 || abs(v.predictedEndTranslation.height) > 300 {
                    dismiss()
                } else {
                    withAnimation(easeStd(0.25)) { dismissDrag = 0 }
                }
            }
    }

    private func clamp(_ o: CGSize, _ size: CGSize) -> CGSize {
        let mx = size.width * (scale - 1) / 2, my = size.height * (scale - 1) / 2
        return CGSize(width: min(mx, max(-mx, o.width)), height: min(my, max(-my, o.height)))
    }

    private func dismiss() {
        withAnimation(easeExit(0.2)) { shown = false; dismissDrag = dismissDrag == 0 ? 0 : dismissDrag * 1.5 }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { close() }
    }
}

/// Web pages and files from the PC open inside the app (not in Safari).
@MainActor func openInApp(_ url: URL) {
    guard url.scheme == "http" || url.scheme == "https" else { UIApplication.shared.open(url); return }
    let vc = SFSafariViewController(url: url)
    vc.dismissButtonStyle = .close
    vc.preferredControlTintColor = .label
    guard var top = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first?.rootViewController else { return }
    while let p = top.presentedViewController { top = p }
    top.present(vc, animated: true)
}
