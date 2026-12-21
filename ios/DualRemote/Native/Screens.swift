import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

struct Host {
    let onClassic: () -> Void
    let onRescan: () -> Void
    let onSkyTok: (SkyTok.Action) -> Void
    let openURL: (URL) -> Void
}

struct DualApp: View {
    @Bindable var store: DualStore
    let host: Host
    @Environment(\.colorScheme) private var scheme
    @State private var photos: [PhotosPickerItem] = []
    @State private var viewer: ViewerItem?

    var body: some View {
        let theme = store.settings?.s("theme") ?? "system"
        let p = theme == "light" || (theme == "system" && scheme == .light) ? Pal.lightPal : Pal.darkPal
        ZStack(alignment: .top) {
            p.bg.ignoresSafeArea()
            if store.unpaired { Unpaired(host: host) }
            else {
                VStack(spacing: 0) {
                    TopBar(store: store)
                    ZStack {
                        if store.ready { MainArea(store: store, host: host) }
                        SidebarOverlay(store: store)
                        ActivitySheet(store: store)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                Toasts(store: store)
                if store.settingsOpen { SettingsSheet(store: store, host: host).transition(.opacity.combined(with: .scale(scale: 0.98))) }
                if store.offline || !store.ready { Offline(wasReady: store.ready, host: host) }
            }
            MenuLayer(store: store)
            if let v = viewer { ImageViewer(item: v) { viewer = nil }.zIndex(10) }
            if let id = store.renaming { RenameDialog(store: store, id: id) }
        }
        .environment(\.pal, p)
        .preferredColorScheme(p.dark ? .dark : .light)
        .onChange(of: p.dark, initial: true) { _, d in store.onTheme?(d) }
        .animation(easeStd(0.22), value: store.settingsOpen)
        .environment(\.openURL, OpenURLAction { url in route(url); return .handled })
        .environment(\.showImage) { v in UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil); viewer = v }
        .photosPicker(isPresented: $store.pickPhotos, selection: $photos, maxSelectionCount: 10, matching: .images)
        .onChange(of: photos) { _, items in
            guard !items.isEmpty else { return }
            photos = []
            Task {
                for it in items {
                    guard let data = try? await it.loadTransferable(type: Data.self) else { continue }
                    let img = UIImage(data: data)
                    // HEIC and others become JPEG, which Dual can show
                    let jpeg = img?.jpegData(compressionQuality: 0.9) ?? data
                    await store.upload(name: "photo.jpg", mime: "image/jpeg", data: jpeg, preview: img)
                }
            }
        }
        .fileImporter(isPresented: $store.pickFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { r in
            guard case .success(let urls) = r else { return }
            Task {
                for u in urls {
                    let ok = u.startAccessingSecurityScopedResource()
                    defer { if ok { u.stopAccessingSecurityScopedResource() } }
                    guard let data = try? Data(contentsOf: u) else { continue }
                    let mime = UTType(filenameExtension: u.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
                    await store.upload(name: u.lastPathComponent, mime: mime, data: data, preview: mime.hasPrefix("image/") ? UIImage(data: data) : nil)
                }
            }
        }
    }
    /// Links in messages: images open in the image viewer, web pages and files from the PC open inside the app.
    private func route(_ url: URL) {
        let href = url.scheme == "dual" ? (URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "u" }?.value ?? "") : url.absoluteString
        var target: URL? = nil
        if isLocalFile(href) {
            if let sid = store.activeId, store.friendActive == nil { target = store.api.attachmentURL(href) ?? store.api.fileURL(sid, href) }
        } else { target = URL(string: href) }
        guard let u = target else { return }
        if isImagePath(href) { viewer = ViewerItem(url: u) } else { host.openURL(u) }
    }
}

// MARK: top bar

private struct TopBar: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    var body: some View {
        HStack(spacing: 8) {
            IconBtn(icon: IconData.panelLeft) { withAnimation(easeEmph(0.32)) { store.sidebar.toggle() } }
            HStack(spacing: 10) {
                Logo(size: 20)
                Text(store.settings?.s("appName") ?? "Dual").ts(14, p.text, 600, ls: -0.01)
            }
            .padding(.horizontal, 6)
            Spacer()
            if let link = store.link, link.b("linked") {
                let on = link.s("status") == "connected"
                IconBtn(icon: IconData.radio) { store.toast("info", on ? "Linked with \(link.s("peerName") ?? "")" : "Friend link (not connected)") }
                    .overlay(alignment: .topTrailing) { Dot(color: on ? p.ok : p.text3, size: 6).padding(6) }
            }
            IconBtn(icon: IconData.panelRight, on: store.activity) { withAnimation(easeEmph(0.32)) { store.activity.toggle() } }
            IconBtn(icon: IconData.settings) { store.settingsOpen = true }
        }
        .padding(.horizontal, 12)
        .frame(height: 48)
    }
}

// MARK: main area

private func visible(_ list: [Msg]) -> [Msg] {
    list.filter { m in !m.superseded && !(m.status == "done" && m.kind == nil && m.text.isEmpty && m.steps.isEmpty && m.isAgent) }
}

/// Parallel build turns (same group) are shown together.
private func groupParallel(_ list: [Msg]) -> [[Msg]] {
    var out: [[Msg]] = []
    for m in list {
        if let g = m.group, let last = out.last, last.first?.group == g { out[out.count - 1].append(m) } else { out.append([m]) }
    }
    return out
}

@MainActor private func ctxFor(_ store: DualStore, owner: String?) -> MsgCtx {
    let sid = store.activeId
    let friend = store.link?.s("peerName").flatMap { $0.isEmpty ? nil : $0 } ?? "Your friend"
    return MsgCtx(
        friend: friend, owner: owner,
        imageURL: { src in
            if src.hasPrefix("http") { return URL(string: src) }
            if let sid, owner == nil, isLocalFile(src) { return store.api.fileURL(sid, src) }
            return nil
        },
        attachmentURL: { store.api.attachmentURL($0) },
        onRegenerate: { mid in if let sid { store.call("regenerate", [sid, mid]) } })
}

private struct MainArea: View {
    @Bindable var store: DualStore
    let host: Host
    var body: some View {
        if let f = store.friendActive { FriendConversation(store: store, id: f) }
        else {
            let list = visible(store.messages)
            if store.activeId == nil || list.isEmpty { EmptyState(store: store) } else { Conversation(store: store, list: list) }
        }
    }
}

/// Fades the messages out under the composer.
private struct Dock<Content: View>: View {
    @Environment(\.pal) var p
    @ViewBuilder let content: () -> Content
    var body: some View {
        VStack(spacing: 0) { content() }
            .padding(.horizontal, 12).padding(.top, 24).padding(.bottom, 8)
            .background(LinearGradient(stops: [.init(color: p.bg.opacity(0), location: 0), .init(color: p.bg, location: 0.38), .init(color: p.bg, location: 1)], startPoint: .top, endPoint: .bottom).ignoresSafeArea(edges: .bottom))
    }
}

private struct Conversation: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    let list: [Msg]
    @State private var atBottom = true
    @State private var follow = true
    @State private var dockH: CGFloat = 0

    var body: some View {
        let groups = groupParallel(list)
        let lastAgentId = list.last { $0.isAgent && $0.kind == nil && $0.remote == nil }?.id
        let ctx = ctxFor(store, owner: nil)
        let tail = list.last.map { "\($0.id)\($0.text.count)\($0.steps.count)\($0.status)" } ?? ""
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 32) {
                    ForEach(groups, id: \.first!.id) { g in
                        Group {
                            if g.count > 1 { ParallelGroup(list: g, c: ctx) }
                            else { MessageView(m: g[0], canRegenerate: g[0].id == lastAgentId && !store.running, c: ctx) }
                        }
                        .modifier(Enter(animate: !store.seen.contains(g[0].id)))
                    }
                    Color.clear.frame(height: 1).id("end")
                        .onAppear { atBottom = true }
                        .onDisappear { atBottom = false }
                }
                .padding(.horizontal, 16).padding(.top, 24)
                .padding(.bottom, dockH + 16)
            }
            .scrollDismissesKeyboard(.interactively)
            .simultaneousGesture(DragGesture(minimumDistance: 10).onChanged { v in
                // scrolling up through the chat closes the keyboard and stops following
                if v.translation.height > 6 {
                    follow = false
                    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                }
            })
            .onChange(of: atBottom) { _, b in if b { follow = true } }
            .onAppear { DispatchQueue.main.async { proxy.scrollTo("end", anchor: .bottom) } }
            .onChange(of: store.activeId) { _, _ in follow = true; DispatchQueue.main.async { proxy.scrollTo("end", anchor: .bottom) } }
            .onChange(of: tail) { _, _ in if follow { proxy.scrollTo("end", anchor: .bottom) } }
            .onChange(of: groups.count) { _, _ in if follow { withAnimation(easeStd(0.25)) { proxy.scrollTo("end", anchor: .bottom) } } }
            .onChange(of: dockH) { _, _ in if follow { proxy.scrollTo("end", anchor: .bottom) } }
            .overlay(alignment: .bottom) {
                Dock {
                    if !atBottom {
                        HStack(spacing: 6) { Ic(IconData.arrowDown, p.text2, 14); Text("Jump to latest").ts(12.5, p.text2) }
                            .padding(.leading, 10).padding(.trailing, 12).frame(height: 32)
                            .background(Capsule().fill(p.raised).shadow(color: p.dark ? .clear : .black.opacity(0.08), radius: 4, y: 2))
                            .overlay(Capsule().stroke(p.borderStrong, lineWidth: 1))
                            .press { follow = true; withAnimation(easeStd(0.3)) { proxy.scrollTo("end", anchor: .bottom) } }
                            .padding(.bottom, 6)
                            .transition(.opacity.combined(with: .offset(y: 8)))
                    }
                    if let meta = store.meta {
                        let mode = meta.s("mode")
                        if (mode == "goal" || mode == "loop") && meta.b("running") && !(meta.s("goal") ?? "").isEmpty { GoalBar(store: store, meta: meta) }
                        if mode == "manual" && meta.s("target") == "both" && !meta.b("running") && store.messages.contains(where: { $0.isAgent && $0.remote == nil }) { ManualBar(store: store) }
                    }
                    Composer(store: store)
                }
                .animation(easeStd(0.2), value: atBottom)
                .background(GeometryReader { g in Color.clear.onAppear { dockH = g.size.height }.onChange(of: g.size.height) { _, h in dockH = h } })
            }
        }
    }
}

private let PHASE = ["planning": "Planning", "building": "Building", "checking": "Cross-check"]

private struct GoalBar: View {
    @Environment(\.pal) var p
    let store: DualStore
    let meta: J
    var body: some View {
        let parallel = meta.s("mode") == "goal"
        let max = store.settings?.i("goalMaxTurns", 30) ?? 30
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                HStack(spacing: 6) { Ic(IconData.target, p.text, 14); Text(parallel ? "Goal" : "Loop").ts(13, p.text, 600) }
                Text(meta.s("goal") ?? "").ts(13, p.text2).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                if parallel, let ph = meta.s("goalPhase") { Text(PHASE[ph] ?? ph).ts(11.5, p.text, 600).padding(.horizontal, 8).padding(.vertical, 2).background(Capsule().fill(p.active)) }
                Text("\(parallel ? "round" : "turn") \(Swift.max(1, meta.i("loopTurn", 1))) / \(max)").ts(12, p.text3)
                HStack(spacing: 8) { RoundedRectangle(cornerRadius: 2).fill(p.text).frame(width: 10, height: 10); Text("Stop").ts(13.5, p.text, 500) }
                    .padding(.horizontal, 12).frame(height: 30)
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(p.borderStrong, lineWidth: 1))
                    .press { store.stop() }
            }
            if parallel && meta.s("goalPhase") != nil {
                HStack(spacing: 8) {
                    ForEach(["claude", "codex"], id: \.self) { a in
                        let st = meta.o("agentState")?.o(a)
                        let on = st.map { $0.s("state") != "idle" && $0.s("state") != "waiting" } ?? false
                        HStack(spacing: 6) { AgentMark(role: a, size: 11); Text(doing(a)).ts(12, on ? p.text2 : p.text3).lineLimit(1) }.frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        }
        .padding(.leading, 14).padding(.trailing, 8).padding(.vertical, 8)
        .background(RoundedRectangle(cornerRadius: 16).fill(p.raised).shadow(color: p.dark ? .clear : .black.opacity(0.06), radius: 4, y: 2))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(p.borderStrong, lineWidth: 1))
        .padding(.horizontal, 6).padding(.bottom, 10)
    }
    private func doing(_ a: String) -> String {
        let st = meta.o("agentState")?.o(a)
        if meta.s("goalPhase") == "building", let plan = meta.o("goalPlan") { return st?.s("state") == "generating" ? (plan.o(a)?.s("task") ?? "") : "Done, waiting" }
        if let st, st.s("state") != "idle", st.s("state") != "waiting" { return (st.s("task") ?? "").isEmpty ? "Working" : st.s("task")! }
        return "Waiting"
    }
}

private struct ManualBar: View {
    @Environment(\.pal) var p
    let store: DualStore
    var body: some View {
        HStack(spacing: 8) {
            Text("Who goes next?").ts(13, p.text2)
            ForEach(["claude", "codex"], id: \.self) { a in
                HStack(spacing: 8) { AgentMark(role: a, size: 12); Text(AGENT_NAME[a]!).ts(13, p.text) }
                    .padding(.leading, 10).padding(.trailing, 14).frame(height: 32)
                    .background(Capsule().fill(p.raised)).overlay(Capsule().stroke(p.borderStrong, lineWidth: 1))
                    .press { if let id = store.activeId { store.call("next", [id, a]) } }
            }
        }
        .frame(maxWidth: .infinity).padding(.bottom, 10)
    }
}

// MARK: empty state

private struct Example { let icon: [PathCmd]; let label: String; let prompt: String; let mode: String }
private let EXAMPLES = [
    Example(icon: IconData.hammer, label: "Build something together", prompt: "Build a small, polished to-do app in a single HTML file. Claude, propose the structure; Codex, implement it; then refine it together.", mode: "collaborate"),
    Example(icon: IconData.scale, label: "Debate an idea", prompt: "Debate: should a small startup build its backend as a monolith or as microservices?", mode: "debate"),
    Example(icon: IconData.codeXml, label: "Review my code", prompt: "Review the code in this workspace folder for bugs, security issues and readability. One of you builds a list of fixes, the other reviews it.", mode: "build-review"),
    Example(icon: IconData.telescope, label: "Research a topic", prompt: "Research the trade-offs between SQLite and PostgreSQL for a desktop app that may later sync to the cloud. Combine your findings into one recommendation.", mode: "collaborate"),
]

private struct Rise: ViewModifier {
    let delay: Double
    var scaleFrom: CGFloat = 1
    var duration: Double = 0.5
    @State private var on = false
    func body(content: Content) -> some View {
        content
            .opacity(on ? 1 : 0)
            .scaleEffect(scaleFrom < 1 ? (on ? 1 : scaleFrom) : 1)
            .offset(y: scaleFrom < 1 || on ? 0 : 8)
            .onAppear { withAnimation((scaleFrom < 1 ? easeEmph(duration) : easeStd(duration)).delay(delay)) { on = true } }
    }
}

/// Lays chips out in rows, centered (the classic view's flex-wrap).
private struct FlowRow: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(proposal.width ?? .infinity, subviews)
        let maxW: CGFloat = rows.map { $0.w }.max() ?? 0
        let totalH: CGFloat = rows.map { $0.h }.reduce(0, +)
        let gaps: CGFloat = spacing * CGFloat(max(0, rows.count - 1))
        return CGSize(width: proposal.width ?? maxW, height: totalH + gaps)
    }
    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = b.minY
        for r in arrange(b.width, subviews) {
            var x = b.minX + (b.width - r.w) / 2
            for i in r.items { let s = subviews[i].sizeThatFits(.unspecified); subviews[i].place(at: CGPoint(x: x, y: y), proposal: .unspecified); x += s.width + spacing }
            y += r.h + spacing
        }
    }
    private func arrange(_ width: CGFloat, _ subviews: Subviews) -> [(items: [Int], w: CGFloat, h: CGFloat)] {
        var rows: [(items: [Int], w: CGFloat, h: CGFloat)] = []
        var cur: [Int] = [], w: CGFloat = 0, h: CGFloat = 0
        for (i, v) in subviews.enumerated() {
            let s = v.sizeThatFits(.unspecified)
            if !cur.isEmpty && w + spacing + s.width > width { rows.append((cur, w, h)); cur = []; w = 0; h = 0 }
            w += (cur.isEmpty ? 0 : spacing) + s.width; h = max(h, s.height); cur.append(i)
        }
        if !cur.isEmpty { rows.append((cur, w, h)) }
        return rows
    }
}

private struct EmptyState: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Spacer(minLength: 40)
                EmptyMark().modifier(Rise(delay: 0, scaleFrom: 0.94, duration: 0.6))
                Spacer().frame(height: 32)
                Text("Two minds. One workspace.").ts(28, p.text, 600, lh: 1.1, ls: -0.035).multilineTextAlignment(.center).modifier(Rise(delay: 0.05))
                Spacer().frame(height: 12)
                Text("Give Claude and Codex a problem, and watch them work through it together.").ts(16, p.text2, lh: 1.55).multilineTextAlignment(.center).frame(maxWidth: 460)
                    .modifier(Rise(delay: 0.1))
                Spacer().frame(height: 32)
                VStack(spacing: 16) {
                    Composer(store: store, centered: true)
                    FlowRow {
                        ForEach(EXAMPLES, id: \.label) { e in
                            HStack(spacing: 8) { Ic(e.icon, p.text2, 15); Text(e.label).ts(13, p.text2).lineLimit(1) }
                                .padding(.horizontal, 14).frame(height: 34)
                                .overlay(Capsule().stroke(p.border, lineWidth: 1))
                                .press { store.draft = e.prompt; store.opt(["mode": e.mode, "target": "both"]) }
                        }
                    }
                }
                .frame(maxWidth: 720)
                .modifier(Rise(delay: 0.15))
                Spacer(minLength: 48)
            }
            .padding(.horizontal, 16).padding(.top, 24)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .defaultScrollAnchor(.center)
    }
}

/// Claude's circle, a moving dash, Codex's ring.
private struct EmptyMark: View {
    @Environment(\.pal) var p
    var body: some View {
        TimelineView(.animation) { t in
            let off = CGFloat(80 - (t.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 2.4) / 2.4) * 80)
            Canvas { ctx, sz in
                let u = sz.width / 168
                ctx.fill(Path(ellipseIn: CGRect(x: 8 * u, y: 8 * u, width: 28 * u, height: 28 * u)), with: .color(p.text))
                var line = Path(); line.move(to: CGPoint(x: 44 * u, y: 22 * u)); line.addLine(to: CGPoint(x: 124 * u, y: 22 * u))
                ctx.stroke(line, with: .color(p.borderStrong), lineWidth: 1.5 * u)
                ctx.stroke(line, with: .color(p.text), style: StrokeStyle(lineWidth: 1.5 * u, lineCap: .round, dash: [14 * u, 66 * u], dashPhase: off * u))
                ctx.stroke(Path(ellipseIn: CGRect(x: 132.75 * u, y: 8.75 * u, width: 26.5 * u, height: 26.5 * u)), with: .color(p.text), lineWidth: 1.5 * u)
            }
        }
        .frame(width: 168, height: 44)
    }
}

// MARK: friend's chat (live)

private struct FriendConversation: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    let id: String
    @State private var text = ""
    @State private var to = "both"
    @State private var sending = false
    @State private var dockH: CGFloat = 0
    var body: some View {
        let link = store.link
        let peer = link?.s("peerName").flatMap { $0.isEmpty ? nil : $0 } ?? "Friend"
        let chat = link?.a("chats").first { $0.s("id") == id }
        let me = link?.s("name")
        let list: [Msg] = visible(store.friendMsgs).map { m in
            if m.role == "system" || (m.role == "user" && m.j.s("author") != nil && m.j.s("author") == me) { return m }
            var j = m.j; j["remote"] = ["peer": m.role == "user" && m.j.s("author") != nil ? m.j.s("author")! : peer]
            return Msg(j: j)
        }
        let live = link?.s("status") == "connected"
        let ctx = ctxFor(store, owner: peer)
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 32) {
                    HStack(spacing: 10) {
                        Ic(IconData.eye, p.text2, 15)
                        Text("\(peer)'s chat" + (chat?.b("running") == true ? " · agents working" : "")).ts(13, p.text, 600).frame(maxWidth: .infinity, alignment: .leading)
                        HStack(spacing: 6) { Dot(color: live ? p.ok : p.text3, size: 6); Text(live ? "Live" : "Offline, last copy").ts(12, p.text2) }
                    }
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .overlay(RoundedRectangle(cornerRadius: 16).stroke(p.border, lineWidth: 1))
                    .padding(.bottom, -16)
                    ForEach(list) { m in MessageView(m: m, canRegenerate: false, c: ctx).modifier(Enter(animate: !store.seen.contains(m.id))) }
                    if list.isEmpty { Text("No messages yet.").ts(12.5, p.text3).padding(.vertical, 14) }
                    Color.clear.frame(height: 1).id("end")
                }
                .padding(.horizontal, 16).padding(.top, 24).padding(.bottom, dockH + 16)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: list.count) { _, _ in proxy.scrollTo("end", anchor: .bottom) }
            .onChange(of: list.last?.text.count) { _, _ in proxy.scrollTo("end", anchor: .bottom) }
            .onAppear { DispatchQueue.main.async { proxy.scrollTo("end", anchor: .bottom) } }
            .overlay(alignment: .bottom) {
                Dock {
                    VStack(alignment: .leading, spacing: 0) {
                        ZStack(alignment: .topLeading) {
                            if text.isEmpty { Text(live ? "Message \(peer)'s agents in this chat. \(peer) sees it too." : "\(peer)'s Dual is offline").ts(15, p.text3, lh: 1.55).lineLimit(2).allowsHitTesting(false) }
                            TextField("", text: $text, axis: .vertical).lineLimit(1...8).font(Font(Fonts.ui(15))).foregroundStyle(p.text).tint(p.text).disabled(!live)
                        }
                        .padding(.horizontal, 10).padding(.top, 8).padding(.bottom, 6)
                        HStack(spacing: 8) {
                            Text("To \(peer)'s").ts(12.5, p.text3)
                            Seg(options: [("both", "Both"), ("claude", "Claude"), ("codex", "Codex")], value: to, small: true) { to = $0 }
                            Spacer()
                            let ok = live && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !sending
                            Ic(IconData.arrowUp, ok ? p.btnText : p.text3, 17, stroke: 2.2).frame(width: 36, height: 36)
                                .background(RoundedRectangle(cornerRadius: 16).fill(ok ? p.btn : p.active))
                                .press {
                                    guard ok else { return }
                                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                    sending = true
                                    Task { if await store.friendSay(text.trimmingCharacters(in: .whitespacesAndNewlines), to) { text = "" }; sending = false }
                                }
                        }
                        .padding(.leading, 8).padding(.trailing, 2)
                    }
                    .padding(8)
                    .background(RoundedRectangle(cornerRadius: 24).fill(p.raised))
                    .overlay(RoundedRectangle(cornerRadius: 24).stroke(p.borderStrong, lineWidth: 1))
                    Text("\(peer)'s agents answer read-only unless \(peer) allows edits.").ts(12, p.text3).multilineTextAlignment(.center).frame(maxWidth: .infinity).padding(.top, 8)
                }
                .background(GeometryReader { g in Color.clear.onAppear { dockH = g.size.height }.onChange(of: g.size.height) { _, h in dockH = h } })
            }
        }
    }
}

// MARK: sidebar

private struct SidebarOverlay: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    @State private var drag: CGFloat = 0
    var body: some View {
        GeometryReader { g in
            let w = min(g.size.width * 0.86, 340)
            ZStack(alignment: .leading) {
                if store.sidebar {
                    p.scrim.ignoresSafeArea().onTapGesture { close() }.transition(.opacity)
                    Sidebar(store: store)
                        .frame(width: w)
                        .offset(x: min(0, drag))
                        .gesture(DragGesture(minimumDistance: 12).onChanged { drag = $0.translation.width }.onEnded { v in
                            if v.translation.width < -60 || v.predictedEndTranslation.width < -140 { close() }
                            withAnimation(easeStd(0.2)) { drag = 0 }
                        })
                        .transition(.move(edge: .leading))
                }
            }
        }
        .onChange(of: store.sidebar) { _, on in if on { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) } }
    }
    private func close() { withAnimation(easeExit(0.22)) { store.sidebar = false } }
}

private struct Sidebar: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    @FocusState private var searchFocused: Bool
    var body: some View {
        let q = store.search.trimmingCharacters(in: .whitespaces).lowercased()
        let match = { (s: J) in q.isEmpty || (s.s("title") ?? "").lowercased().contains(q) || (s.s("preview") ?? "").lowercased().contains(q) }
        let list = store.sessions.filter(match)
        let pinned = list.filter { $0.b("pinned") }, recent = list.filter { !$0.b("pinned") }
        let link = store.link
        let friends = link?.b("linked") == true && link?.b("useFriend") == true ? (link?.a("chats") ?? []).filter(match) : []
        let activeId = store.friendActive != nil ? nil : store.activeId
        VStack(spacing: 4) {
            SideBtn(icon: IconData.squarePen, label: "New session") { Task { await store.newSession() } }
            HStack(spacing: 8) {
                Ic(IconData.search, p.text2, 15)
                ZStack(alignment: .leading) {
                    if store.search.isEmpty { Text("Search sessions").ts(13.5, p.text3).allowsHitTesting(false) }
                    TextField("", text: $store.search).focused($searchFocused).font(Font(Fonts.ui(13.5))).foregroundStyle(p.text).tint(p.text).submitLabel(.search)
                }
            }
            .padding(.horizontal, 10).frame(height: 36)
            .background(RoundedRectangle(cornerRadius: 10).fill(searchFocused ? p.surface2 : .clear))
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    if !pinned.isEmpty { SideSection(text: "Pinned"); ForEach(pinned, id: \.id) { SideItem(store: store, s: $0, active: $0.s("id") == activeId) } }
                    if !recent.isEmpty { SideSection(text: "Recent"); ForEach(recent, id: \.id) { SideItem(store: store, s: $0, active: $0.s("id") == activeId) } }
                    if !friends.isEmpty {
                        SideSection(text: "\(link?.s("peerName") ?? "")'s chats" + (link?.s("status") != "connected" ? " · offline" : ""))
                        ForEach(friends, id: \.id) { c in
                            let active = c.s("id") == store.friendActive
                            HStack(spacing: 8) {
                                if c.b("running") { LiveDot(color: p.text) }
                                Text(c.s("title") ?? "").ts(13.5, active ? p.text : p.text2).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .padding(.leading, 10).padding(.trailing, 6).frame(height: 34)
                            .background(RoundedRectangle(cornerRadius: 10).fill(active ? p.sideActive : .clear))
                            .press { store.openFriend(c.s("id") ?? "") }
                        }
                    }
                    if list.isEmpty { Text(q.isEmpty ? "No sessions yet" : "No matching sessions").ts(13, p.text3).padding(.horizontal, 10).padding(.vertical, 12) }
                }
            }
            .scrollDismissesKeyboard(.immediately)
            VStack(spacing: 0) {
                Usage(store: store)
                SideBtn(icon: IconData.settings, label: "Settings") { store.sidebar = false; store.settingsOpen = true }
            }
            .padding(.top, 8)
            .overlay(alignment: .top) { Rectangle().fill(p.border).frame(height: 1) }
        }
        .padding(.horizontal, 12).padding(.top, 4).padding(.bottom, 12)
        .frame(maxHeight: .infinity)
        .background(Rectangle().fill(p.bg).shadow(color: .black.opacity(p.dark ? 0.5 : 0.12), radius: 24).ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .trailing) { Rectangle().fill(p.border).frame(width: 1).ignoresSafeArea(edges: .bottom) }
    }
}

extension Dictionary where Key == String, Value == Any { var id: String { s("id") ?? "" } }

private struct SideBtn: View {
    @Environment(\.pal) var p
    let icon: [PathCmd]
    let label: String
    let action: () -> Void
    var body: some View {
        HStack(spacing: 10) { Ic(icon, p.text2, 16); Text(label).ts(13.5, p.text); Spacer(minLength: 0) }
            .padding(.horizontal, 10).frame(height: 36)
            .press(action)
    }
}

private struct SideSection: View {
    @Environment(\.pal) var p
    let text: String
    var body: some View { Text(text).ts(12, p.text3, 500).padding(.horizontal, 10).padding(.top, 16).padding(.bottom, 4) }
}

private struct SideItem: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    let s: J
    let active: Bool
    @State private var f = CGRect.zero
    var body: some View {
        let id = s.id
        let menuOpen = store.menu?.kind == "side:" + id
        HStack(spacing: 8) {
            if s.b("running") { LiveDot(color: p.text) }
            Text(s.s("title") ?? "").ts(13.5, active ? p.text : p.text2).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.leading, 10).padding(.trailing, 6).frame(height: 34)
        .background(RoundedRectangle(cornerRadius: 10).fill(active || menuOpen ? p.sideActive : .clear))
        .contentShape(Rectangle())
        .readFrame($f)
        .onTapGesture { store.open(id) }
        .onLongPressGesture(minimumDuration: 0.4) {
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            withAnimation(easeStd(0.18)) { store.menu = MenuSpec(kind: "side:" + id, frame: f) }
        }
    }
}

private struct Usage: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    @State private var busy = false
    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 8) {
                Text("Usage left").ts(12, p.text3, 500).frame(maxWidth: .infinity, alignment: .leading)
                Text("5h").ts(11, p.text3).frame(width: 52, alignment: .leading)
                Text("week").ts(11, p.text3).frame(width: 52, alignment: .leading)
                Group { if busy { Spinner(color: p.text3, size: 12) } else { Ic(IconData.refreshCw, p.text3, 12) } }
                    .frame(width: 22, height: 22)
                    .press {
                        guard !busy else { return }
                        busy = true
                        Task { if let l = try? await store.api.call("refreshLimits", ["all"]) as? J { store.limits = l }; busy = false }
                    }
            }
            ForEach(["claude", "codex"], id: \.self) { a in
                HStack(spacing: 8) {
                    AgentMark(role: a, size: 11)
                    Text(AGENT_NAME[a]!).ts(12.5, p.text2).frame(maxWidth: .infinity, alignment: .leading)
                    ForEach(["fiveHour", "weekly"], id: \.self) { k in
                        let left = store.limits?.o(a)?.o(k).map { Swift.min(100, Swift.max(0, 100 - ($0.d("pct") ?? 0))) }
                        HStack(spacing: 6) {
                            Ring(left: left)
                            Text(left.map { "\(Int($0))%" } ?? "—").ts(12, left == nil ? p.text : left! <= 10 ? p.err : left! <= 25 ? p.warn : p.text)
                        }
                        .frame(width: 52, alignment: .leading)
                    }
                }
                .frame(height: 24)
            }
        }
        .padding(.horizontal, 10).padding(.top, 10).padding(.bottom, 6)
    }
}

private struct RenameDialog: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    let id: String
    @State private var name = ""
    @FocusState private var focused: Bool
    var body: some View {
        ZStack {
            p.scrim.ignoresSafeArea().onTapGesture { store.renaming = nil }
            VStack(alignment: .leading, spacing: 14) {
                Text("Rename session").ts(16, p.text, 600)
                TextField("", text: $name).focused($focused).font(Font(Fonts.ui(14))).foregroundStyle(p.text).tint(p.text)
                    .padding(.horizontal, 12).frame(height: 40)
                    .background(RoundedRectangle(cornerRadius: 10).fill(p.surface2))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(p.borderStrong, lineWidth: 1))
                    .submitLabel(.done).onSubmit(save)
                HStack(spacing: 8) { Spacer(); Btn(label: "Cancel", small: true) { store.renaming = nil }; Btn(label: "Save", primary: true, small: true, action: save) }
            }
            .padding(20)
            .frame(maxWidth: 380)
            .background(RoundedRectangle(cornerRadius: 24).fill(p.raised))
            .overlay(RoundedRectangle(cornerRadius: 24).stroke(p.border, lineWidth: 1))
            .padding(24)
        }
        .onAppear { name = store.sessions.first { $0.id == id }?.s("title") ?? ""; focused = true }
    }
    private func save() {
        let t = name.trimmingCharacters(in: .whitespaces)
        if !t.isEmpty { store.call("update", [id, ["title": t] as J]) }
        store.renaming = nil
    }
}

// MARK: activity (a bottom sheet on phones)

private let STATE_LABEL = ["idle": "Idle", "waiting": "Waiting", "planning": "Planning", "generating": "Generating", "reviewing": "Reviewing", "completed": "Completed", "failed": "Connection failed"]

private struct ActivitySheet: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .bottom) {
                if store.activity {
                    p.scrim.ignoresSafeArea().onTapGesture { close() }.transition(.opacity)
                    ScrollView { content.padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 24) }
                        .frame(height: g.size.height * 0.72)
                        .frame(maxWidth: .infinity)
                        .background(UnevenRoundedRectangle(topLeadingRadius: 24, topTrailingRadius: 24).fill(p.bg).shadow(color: .black.opacity(0.4), radius: 24).ignoresSafeArea(edges: .bottom))
                        .overlay(UnevenRoundedRectangle(topLeadingRadius: 24, topTrailingRadius: 24).stroke(p.border, lineWidth: 1).ignoresSafeArea(edges: .bottom))
                        .gesture(DragGesture().onEnded { if $0.translation.height > 80 { close() } })
                        .transition(.move(edge: .bottom))
                }
            }
        }
    }
    private func close() { withAnimation(easeStd(0.2)) { store.activity = false } }

    @ViewBuilder private var content: some View {
        let meta = store.meta
        let msgs = store.messages.filter { !$0.superseded }
        let running = meta?.b("running") == true
        VStack(alignment: .leading, spacing: 0) {
            HStack { Text("Agents").ts(12, p.text3, 500); Spacer(); IconBtn(icon: IconData.x) { close() } }.padding(.top, 12).padding(.bottom, 8)
            ForEach(["claude", "codex"], id: \.self) { a in
                let raw = meta?.o("agentState")?.o(a)?.s("state")
                let last = msgs.last { $0.role == a && $0.kind == nil && $0.remote == nil }
                let state = running && raw != nil && raw != "idle" ? raw! : !running && last?.status == "error" ? "failed" : !running && last?.status == "done" ? "completed" : (raw ?? "idle")
                let stats = meta?.o("agents")?.o(a)?.o("stats")
                let model = meta?.o("agents")?.o(a)?.s("model").flatMap { $0.isEmpty ? nil : $0 } ?? store.settings?.o("models")?.s(a).flatMap { $0.isEmpty ? nil : $0 } ?? "CLI default"
                let task = running ? (meta?.o("agentState")?.o(a)?.s("task") ?? "") : ""
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 10) {
                        AgentMark(role: a, size: 16)
                        Text(AGENT_NAME[a]!).ts(14, p.text, 600).frame(maxWidth: .infinity, alignment: .leading)
                        HStack(spacing: 6) {
                            switch state {
                            case "generating", "reviewing", "planning": LiveDot(color: p.text, size: 7)
                            case "waiting": Circle().stroke(p.text2, lineWidth: 1.5).frame(width: 7, height: 7)
                            case "completed": Dot(color: p.ok)
                            case "failed": Dot(color: p.err)
                            default: Dot(color: p.text3)
                            }
                            Text(STATE_LABEL[state] ?? state).ts(12, state == "failed" ? p.err : p.text2)
                        }
                    }
                    .padding(.bottom, 12)
                    Kv(k: "Model", v: model, mono: true)
                    Kv(k: "Messages", v: "\(stats?.i("messages") ?? 0)")
                    Kv(k: "Last response", v: fmtDuration(stats?.i("lastDurationMs") ?? 0))
                    Kv(k: "Tokens in", v: (stats?.i("inputTokens") ?? 0) > 0 ? grouped(stats!.i("inputTokens")) : "—")
                    Kv(k: "Tokens out", v: (stats?.i("outputTokens") ?? 0) > 0 ? grouped(stats!.i("outputTokens")) : "—")
                    if a == "claude" { Kv(k: "Cost (API est.)", v: (stats?.d("costUsd") ?? 0) > 0 ? String(format: "$%.4f", stats!.d("costUsd")!) : "—") }
                    if !task.isEmpty {
                        Text(task.count > 160 ? String(task.prefix(160)) + "…" : task).ts(12, p.text2, mono: true)
                            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 8).padding(.vertical, 6)
                            .background(RoundedRectangle(cornerRadius: 8).fill(p.surface2)).padding(.top, 7)
                    }
                }
                .padding(.top, 12).padding(.bottom, 16)
                if a == "claude" { Rectangle().fill(p.border).frame(height: 1) }
            }
            Text("Session").ts(12, p.text3, 500).padding(.top, 20).padding(.bottom, 8)
            if let meta {
                let mode = meta.s("mode") ?? "collaborate", tgt = meta.s("target") ?? "both"
                let s = store.settings
                Kv(k: "Messages", v: "\(msgs.filter { $0.kind == nil }.count)")
                Kv(k: "Mode", v: tgt == "both" ? (MODE_LABEL[mode] ?? mode) : "\(AGENT_NAME[tgt] ?? tgt) only")
                Kv(k: "Turn limit", v: mode == "goal" ? "\(s?.i("goalMaxTurns", 30) ?? 30) rounds" : mode == "loop" ? "\(s?.i("goalMaxTurns", 30) ?? 30) turns" : "\(s?.i("maxTurns", 6) ?? 6) per message")
                Kv(k: "Status", v: running ? "Running" : "Idle")
                Text("Workspace folder").ts(12, p.text3, 500).padding(.top, 20).padding(.bottom, 2)
                Text(meta.s("cwd") ?? "Created when the session starts").ts(12, p.text2, mono: true)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).padding(.vertical, 8)
                    .background(RoundedRectangle(cornerRadius: 10).fill(p.surface2)).padding(.top, 6)
            } else { Text("Start a session to see activity.").ts(13, p.text2) }
        }
    }
}

private struct Kv: View {
    @Environment(\.pal) var p
    let k: String
    let v: String
    var mono = false
    var body: some View {
        HStack(spacing: 16) {
            Text(k).ts(12.5, p.text3)
            Text(v).ts(12.5, p.text, mono: mono).lineLimit(1).frame(maxWidth: .infinity, alignment: .trailing)
        }
        .padding(.vertical, 3.5)
    }
}

// MARK: settings (full screen on phones, tabs on top)

private struct SettingsSheet: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    let host: Host
    @State private var tab = NativeRoot.shot == "skytok" && UIDevice.current.userInterfaceIdiom == .phone ? "skytok" : "general"
    private var tabs: [(String, String, [PathCmd])] {
        var items = [("general", "General", IconData.settings), ("remote", "Remote", IconData.smartphone),
                     ("experimental", "Experimental", IconData.flaskConical)]
        if UIDevice.current.userInterfaceIdiom == .phone {
            items.insert(("skytok", "SkyTok", SkyTok.cloud), at: 1)
        }
        return items
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(tabs, id: \.0) { t in
                            HStack(spacing: 10) { Ic(t.2, p.text2, 16); Text(t.1).ts(13.5, p.text) }
                                .padding(.horizontal, 12).frame(height: 36)
                                .background(Capsule().fill(tab == t.0 ? p.sideActive : .clear))
                                .press { withAnimation(easeStd(0.15)) { tab = t.0 } }
                                .accessibilityAddTraits(tab == t.0 ? .isSelected : [])
                        }
                    }
                }
                IconBtn(icon: IconData.x) { store.settingsOpen = false }
            }
            .padding(12)
            .background(p.navBg)
            .overlay(alignment: .bottom) { Rectangle().fill(p.border).frame(height: 1) }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    switch tab {
                    case "general":
                        H3(text: "General")
                        Field(label: "Theme", hint: "Light, dark, or follow the system. This is Dual's setting, so it changes on the PC too.") {
                            Seg(options: [("system", "System"), ("light", "Light"), ("dark", "Dark")], value: store.settings?.s("theme") ?? "system") { v in Task { try? await store.saveSettings(["theme": v]) } }
                        }
                        let turns = store.settings?.i("maxTurns", 6) ?? 6
                        Field(label: "Agent turns per message", hint: "How many times the agents may answer each other after one message.") {
                            HStack(spacing: 6) {
                                Btn(label: "−", small: true) { if turns > 1 { Task { try? await store.saveSettings(["maxTurns": turns - 1]) } } }
                                Text("\(turns)").ts(14, p.text, 500).frame(width: 28)
                                Btn(label: "+", small: true) { if turns < 20 { Task { try? await store.saveSettings(["maxTurns": turns + 1]) } } }
                            }
                        }
                        Field(label: "All settings", hint: "Skills, MCP, models and the rest are in the classic view.", last: true) { Btn(label: "Open classic view", small: true) { host.onClassic() } }
                    case "remote":
                        H3(text: "Remote")
                        Field(label: "This iPhone", hint: "Paired with Dual on your PC at \(store.api.origin.replacingOccurrences(of: "http://", with: "")).") { Dot(color: store.offline ? p.text3 : p.ok, size: 8) }
                        Field(label: "Pair again", hint: "Scan a new QR code from Dual → Settings → Remote.", last: true) { Btn(label: "Scan QR code", small: true) { host.onRescan() } }
                    case "skytok":
                        SkyTokPane(perform: host.onSkyTok)
                    default:
                        H3(text: "Experimental")
                        Text("Features still being tried out. They may be rough or missing things.").ts(13, p.text2, lh: 1.55).padding(.bottom, 8)
                        Field(label: "Native app", hint: "You're using the iPhone's own screens instead of the web view. Turn it off to go back to the classic view.", last: true) {
                            DSwitch(on: true) { if !$0 { host.onClassic() } }
                        }
                    }
                }
                .padding(.horizontal, 16).padding(.top, 24).padding(.bottom, 32)
            }
        }
        .background(p.surface.ignoresSafeArea())
    }
}

private struct H3: View {
    @Environment(\.pal) var p
    let text: String
    var body: some View { Text(text).ts(18, p.text, 600, ls: -0.01).padding(.bottom, 24) }
}

private struct Field<C: View>: View {
    @Environment(\.pal) var p
    let label: String
    let hint: String?
    var last = false
    @ViewBuilder let control: () -> C
    var body: some View {
        HStack(spacing: 24) {
            VStack(alignment: .leading, spacing: 2) {
                Text(label).ts(14, p.text)
                if let h = hint { Text(h).ts(12.5, p.text2, lh: 1.45).fixedSize(horizontal: false, vertical: true) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            control()
        }
        .padding(.vertical, 16)
        .overlay(alignment: .bottom) { if !last { Rectangle().fill(p.border).frame(height: 1) } }
    }
}

// MARK: toasts, offline, unpaired

private struct Toasts: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    var body: some View {
        VStack(spacing: 8) {
            ForEach(store.toasts) { t in
                let (icon, color): ([PathCmd], Color) = {
                    switch t.level {
                    case "error": return (IconData.circleAlert, p.dark ? p.err : Color(hex: 0xFF8A80))
                    case "warning": return (IconData.triangleAlert, Color(hex: 0xF5C26B))
                    case "success": return (IconData.check, p.dark ? Color(hex: 0x1F9D55) : Color(hex: 0x6EE7A0))
                    default: return (IconData.info, p.btnText)
                    }
                }()
                HStack(spacing: 10) {
                    Ic(icon, color, 15)
                    Text(t.text).ts(13, p.btnText).fixedSize(horizontal: false, vertical: true)
                    Ic(IconData.x, p.btnText.opacity(0.6), 15)
                }
                .padding(.leading, 14).padding(.trailing, 12).padding(.vertical, 10)
                .background(RoundedRectangle(cornerRadius: 14).fill(p.btn).shadow(color: .black.opacity(0.25), radius: 16, y: 6))
                .frame(maxWidth: 560)
                .padding(.horizontal, 16)
                .onTapGesture { withAnimation(easeStd(0.2)) { store.toasts.removeAll { $0.id == t.id } } }
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .padding(.top, 56)
    }
}

private struct Offline: View {
    @Environment(\.pal) var p
    let wasReady: Bool
    let host: Host
    var body: some View {
        ZStack {
            p.bg.opacity(wasReady ? 0.7 : 1).ignoresSafeArea().contentShape(Rectangle()).onTapGesture {}
            if !wasReady { Spinner(color: p.text3, size: 20) }
            else {
                VStack(spacing: 10) {
                    Spinner(color: p.text3, size: 20)
                    Text("Can't reach Dual").ts(17, p.text, 600)
                    Text("Trying to reconnect… Make sure Dual is open on your PC, and that this iPhone is on the same Wi-Fi (or Tailscale is on, on both).").ts(13.5, p.text2, lh: 1.5).multilineTextAlignment(.center)
                    Btn(label: "Scan a new QR code") { host.onRescan() }.padding(.top, 6)
                }
                .padding(28)
                .frame(maxWidth: 420)
                .background(RoundedRectangle(cornerRadius: 24).fill(p.raised))
                .overlay(RoundedRectangle(cornerRadius: 24).stroke(p.border, lineWidth: 1))
                .padding(16)
            }
        }
    }
}

private struct Unpaired: View {
    @Environment(\.pal) var p
    let host: Host
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("This iPhone isn't paired").ts(22, p.text, 600, ls: -0.01)
            Text("On your PC, open Dual and go to Settings → Remote, then tap Show QR code and scan it. If you removed this iPhone there, pair it again the same way.").ts(14.5, p.text2, lh: 1.55)
            Btn(label: "Scan QR code", primary: true) { host.onRescan() }
        }
        .frame(maxWidth: 380)
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: the UIKit host

/// Hosts the native screens inside the app's view controller.
final class NativeRoot: UIHostingController<AnyView> {
    let store: DualStore

    init?(link: String, open: String? = nil, onClassic: @escaping () -> Void, onRescan: @escaping () -> Void, onSkyTok: @escaping (SkyTok.Action) -> Void, onStatus: @escaping ([J]) -> Void) {
        guard let api = DualAPI(link: link) else { return nil }
        Fonts.register()
        let store = DualStore(api: api)
        self.store = store
        store.onSessions = onStatus
        let host = Host(onClassic: onClassic, onRescan: onRescan, onSkyTok: onSkyTok, openURL: { openInApp($0) })
        super.init(rootView: AnyView(DualApp(store: store, host: host)))
        view.backgroundColor = UIColor(red: 0x10 / 255, green: 0x10 / 255, blue: 0x10 / 255, alpha: 1)
        store.start(open: open)
        store.onTheme = { [weak self] d in self?.dark = d }
        if let s = Self.shot {
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                withAnimation { store.sidebar = s == "sidebar"; store.activity = s == "activity"; store.settingsOpen = s == "settings" || s == "skytok" }
            }
        }
    }

    static var shot: String?
    var dark = true { didSet { if dark != oldValue { parent?.setNeedsStatusBarAppearanceUpdate() } } }
    override var preferredStatusBarStyle: UIStatusBarStyle { dark ? .lightContent : .darkContent }

    @MainActor required dynamic init?(coder: NSCoder) { fatalError() }

    func open(_ id: String) { store.open(id) }
    func shutdown() { store.shutdown() }
}
