import SwiftUI

/// Reads a view's frame in global coordinates (to anchor menus to it).
struct FrameReader: ViewModifier {
    @Binding var frame: CGRect
    func body(content: Content) -> some View {
        content.background(GeometryReader { g in
            Color.clear
                .onAppear { frame = g.frame(in: .global) }
                .onChange(of: g.frame(in: .global)) { _, f in frame = f }
        })
    }
}
extension View { func readFrame(_ f: Binding<CGRect>) -> some View { modifier(FrameReader(frame: f)) } }

struct Chip<Content: View>: View {
    @Environment(\.pal) var p
    var open = false
    var round = false
    var faded = false
    let action: () -> Void
    @ViewBuilder let content: () -> Content
    var body: some View {
        HStack(spacing: 6) { content() }
            .padding(.horizontal, round ? 0 : 10)
            .frame(width: round ? 32 : nil, height: 32)
            .background(RoundedRectangle(cornerRadius: 16).fill(open ? p.hover : .clear))
            .opacity(faded ? 0.6 : 1)
            .press(action)
    }
}

struct Btn: View {
    @Environment(\.pal) var p
    let label: String
    var primary = false
    var small = false
    var icon: [PathCmd]? = nil
    let action: () -> Void
    var body: some View {
        HStack(spacing: 8) {
            if let i = icon { Ic(i, primary ? p.btnText : p.text, 15) }
            Text(label).ts(13.5, primary ? p.btnText : p.text, 500).lineLimit(1)
        }
        .padding(.horizontal, small ? 12 : 16).frame(height: small ? 30 : 36)
        .background(RoundedRectangle(cornerRadius: 10).fill(primary ? p.btn : .clear))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(primary ? .clear : p.borderStrong, lineWidth: 1))
        .press(action)
    }
}

struct DSwitch: View {
    @Environment(\.pal) var p
    let on: Bool
    let change: (Bool) -> Void
    var body: some View {
        let knob = p.dark ? (on ? Color(hex: 0x101010) : p.text2) : p.surface
        Capsule().fill(on ? p.btn : p.active).frame(width: 40, height: 24)
            .overlay(alignment: .leading) { Circle().fill(knob).frame(width: 18, height: 18).shadow(color: .black.opacity(0.2), radius: 1, y: 1).offset(x: on ? 19 : 3) }
            .animation(easeStd(0.2), value: on)
            .press { change(!on) }
    }
}

struct Seg: View {
    @Environment(\.pal) var p
    let options: [(String, String)]
    let value: String
    var small = false
    let change: (String) -> Void
    @Namespace private var ns
    var body: some View {
        HStack(spacing: 2) {
            ForEach(options, id: \.0) { o in
                let on = o.0 == value
                Text(o.1).ts(small ? 12 : 13, on ? p.text : p.text2).lineLimit(1)
                    .padding(.horizontal, small ? 10 : 12).frame(height: small ? 26 : 30)
                    .background { if on { RoundedRectangle(cornerRadius: 9).fill(p.dark ? p.active : p.surface).matchedGeometryEffect(id: "thumb", in: ns) } }
                    .press { withAnimation(easeStd(0.2)) { change(o.0) } }
            }
        }
        .padding(3)
        .fixedSize()
        .background(RoundedRectangle(cornerRadius: 12).fill(p.dark ? p.elev : p.surface2))
    }
}

let PERM_ICON = ["read": IconData.lock, "edit": IconData.pencilLine, "full": IconData.shieldAlert]

func shortModel(_ agent: String, _ id: String?, _ codex: [J]) -> String {
    let strip = { (s: String) in s.replacingOccurrences(of: "^GPT-", with: "", options: [.regularExpression, .caseInsensitive]) }
    guard let id, !id.isEmpty else { return agent == "codex" ? (codex.first { $0.b("isDefault") }?.s("name").map(strip) ?? "Default") : "Default" }
    if agent == "claude" { return CLAUDE_MODELS.first { $0.0 == id }.map { String($0.1.split(separator: " ").first ?? "") } ?? id }
    return strip(codex.first { $0.s("id") == id }?.s("name") ?? id)
}
func codexModel(_ codex: [J], _ id: String?) -> J? { codex.first { $0.s("id") == id } ?? codex.first { $0.b("isDefault") } }
func fastTier(_ codex: [J], _ model: String?) -> J? {
    codexModel(codex, model)?.a("tiers").first { ($0.s("name") ?? "").range(of: "fast", options: .caseInsensitive) != nil || $0.s("id") == "priority" }
}
func isFast(_ tiers: J, _ codex: [J], _ model: String?) -> Bool {
    guard let t = fastTier(codex, model) else { return false }
    if let v = tiers.s("codex"), !v.isEmpty { return v == t.s("id") }
    return codexModel(codex, model)?.s("defaultTier") == t.s("id")
}

struct Composer: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    var centered = false
    @FocusState private var focused: Bool
    @Environment(\.showImage) private var showImage
    @State private var agentF = CGRect.zero
    @State private var modeF = CGRect.zero
    @State private var permF = CGRect.zero
    @State private var modelF = CGRect.zero
    @State private var clipF = CGRect.zero
    @State private var cardF = CGRect.zero

    private func toggle(_ k: String, _ f: CGRect) {
        if k == "model" { store.loadCodexModels() }
        withAnimation(easeStd(0.18)) { store.menu = store.menu?.kind == k ? nil : MenuSpec(kind: k, frame: f) }
    }

    var body: some View {
        let target = store.target, mode = store.mode, permission = store.permission
        let models = store.prefs("models"), tiers = store.prefs("tiers")
        let fast = target != "claude" && isFast(tiers, store.codexModels, models.s("codex"))
        let hasText = !store.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !store.attachments.isEmpty
        let btn = store.stopping ? "stopping" : store.running && !hasText ? "stop" : hasText ? "ready" : "idle"
        let open = store.menu?.kind
        VStack(alignment: .leading, spacing: 0) {
            if let goal = store.pendingGoal {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .top, spacing: 10) {
                        Ic(IconData.shieldAlert, p.warn, 16)
                        (Text("/goal needs Can edit. ").font(Font(Fonts.ui(13, 600))) + Text("Both agents write their own files at the same time; on Read only they can't build anything.").font(Font(Fonts.ui(13)))).foregroundStyle(p.text)
                    }
                    HStack(spacing: 8) {
                        Btn(label: "Switch to Can edit and start", primary: true, small: true) {
                            store.pendingGoal = nil
                            Task { await store.setOpt(["permission": "edit"]); await store.sendText(goal, "both", "goal", "edit") }
                        }
                        Btn(label: "Cancel", small: true) { store.draft = goal; store.pendingGoal = nil }
                    }
                }
                .padding(.horizontal, 12).padding(.vertical, 10)
                .background(RoundedRectangle(cornerRadius: 16).fill(p.warnSoft))
                .padding(.horizontal, 6).padding(.top, 4).padding(.bottom, 6)
            }
            if !store.attachments.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(store.attachments) { a in
                            if let img = a.preview {
                                Image(uiImage: img).resizable().aspectRatio(contentMode: .fill).frame(width: 64, height: 64).clipShape(RoundedRectangle(cornerRadius: 10)).onTapGesture { showImage?(ViewerItem(image: img)) }
                                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(p.border, lineWidth: 1))
                                    .overlay(alignment: .topTrailing) {
                                        Ic(IconData.x, .white, 12).frame(width: 18, height: 18).background(Circle().fill(Color.black.opacity(0.6))).padding(4)
                                            .press { store.attachments.removeAll { $0.path == a.path } }
                                    }
                            } else { FileChip(name: a.name) { store.attachments.removeAll { $0.path == a.path } } }
                        }
                    }
                    .padding(.horizontal, 6).padding(.top, 4).padding(.bottom, 2)
                }
            }
            ZStack(alignment: .topLeading) {
                if store.draft.isEmpty {
                    Text(store.running ? "Interrupt and steer, or type /btw for a side question…" : "Ask or instruct the agents, or type / for commands")
                        .ts(15, p.text3, lh: 1.55).lineLimit(2).allowsHitTesting(false)
                }
                TextField("", text: $store.draft, axis: .vertical)
                    .focused($focused)
                    .lineLimit(1...10)
                    .font(Font(Fonts.ui(15)))
                    .foregroundStyle(p.text)
                    .tint(p.text)
            }
            .padding(.horizontal, 10).padding(.top, 8).padding(.bottom, 6)
            .frame(minHeight: 30)
            HStack(spacing: 4) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 4) {
                        Chip(open: open == "attach", round: true, action: { toggle("attach", clipF) }) { Ic(IconData.paperclip, p.text2, 15) }.readFrame($clipF)
                        Chip(open: open == "agent", action: { toggle("agent", agentF) }) {
                            if target == "both" { Logo(size: 16) } else { AgentMark(role: target, size: 13) }
                            Ic(IconData.chevronDown, p.text3, 13)
                        }.readFrame($agentF)
                        Chip(open: open == "mode", faded: target != "both", action: { toggle("mode", modeF) }) {
                            Text(target == "both" ? (MODE_LABEL[mode] ?? mode) : "Mode").ts(13, open == "mode" ? p.text : p.text2).lineLimit(1).frame(maxWidth: 76, alignment: .leading).fixedSize(horizontal: true, vertical: false)
                            Ic(IconData.chevronDown, p.text3, 13)
                        }.readFrame($modeF)
                        Chip(open: open == "perm", action: { toggle("perm", permF) }) {
                            Ic(PERM_ICON[permission] ?? IconData.lock, permission == "full" ? p.warn : (open == "perm" ? p.text : p.text2), 15)
                        }.readFrame($permF)
                        Chip(open: open == "model", action: { toggle("model", modelF) }) {
                            if fast { Ic(IconData.zap, p.warn, 15) } else { Ic(IconData.cpu, open == "model" ? p.text : p.text2, 15) }
                            Ic(IconData.chevronDown, p.text3, 13)
                        }.readFrame($modelF)
                    }
                }
                SendButton(state: btn) {
                    if btn == "stop" { store.stop() }
                    else if btn == "ready" { UIImpactFeedbackGenerator(style: .light).impactOccurred(); store.submit() }
                }
            }
            .accessibilityElement(children: .contain)
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: 24).fill(p.raised).shadow(color: p.dark ? .clear : .black.opacity(0.06), radius: 12, y: 4))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(focused ? p.text.opacity(0.26) : p.borderStrong, lineWidth: 1).animation(easeStd(0.2), value: focused))
        .readFrame($cardF)
        .onChange(of: store.draft) { _, d in
            let slash = d.range(of: "^/\\S*$", options: .regularExpression) != nil
            if slash && store.menu?.kind != "slash" { store.menu = MenuSpec(kind: "slash", frame: cardF) }
            else if !slash && store.menu?.kind == "slash" { store.menu = nil }
        }
    }
}

private struct SendButton: View {
    @Environment(\.pal) var p
    let state: String
    let action: () -> Void
    var body: some View {
        let idle = state == "idle"
        let fg = idle ? p.text3 : p.btnText
        ZStack {
            RoundedRectangle(cornerRadius: 16).fill(idle ? p.active : p.btn)
            Group {
                if state == "stopping" { Spinner(color: fg, size: 17) }
                else if state == "stop" { RoundedRectangle(cornerRadius: 2).fill(fg).frame(width: 13, height: 13) }
                else { Ic(IconData.arrowUp, fg, 17, stroke: 2.2) }
            }
            .id(state == "ready" || state == "idle" ? "send" : state)
            .transition(.scale(scale: 0.6).combined(with: .opacity))
        }
        .frame(width: 36, height: 36)
        .animation(easeStd(0.16), value: state)
        .press { if !idle { action() } }
    }
}

// MARK: menus (the classic view's popovers), drawn above everything

struct MenuLabel: View {
    @Environment(\.pal) var p
    let text: String
    var body: some View { Text(text).ts(11.5, p.text3).padding(.horizontal, 10).padding(.top, 6).padding(.bottom, 4) }
}

struct MenuItem<Lead: View>: View {
    @Environment(\.pal) var p
    let label: String
    var desc: String? = nil
    var selected = false
    var danger = false
    @ViewBuilder var lead: () -> Lead
    let action: () -> Void
    var body: some View {
        HStack(spacing: 10) {
            lead()
            VStack(alignment: .leading, spacing: 1) {
                Text(label).ts(13.5, danger ? p.err : p.text, lh: 1.3)
                if let d = desc { Text(d).ts(12, p.text3, lh: 1.3) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if selected { Ic(IconData.check, p.text, 15) }
        }
        .padding(.horizontal, 10).padding(.vertical, 8)
        .contentShape(Rectangle())
        .press(action)
    }
}
extension MenuItem where Lead == EmptyView {
    init(label: String, desc: String? = nil, selected: Bool = false, danger: Bool = false, action: @escaping () -> Void) {
        self.init(label: label, desc: desc, selected: selected, danger: danger, lead: { EmptyView() }, action: action)
    }
}

struct MenuLayer: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    @State private var h: CGFloat = 0
    var body: some View {
        GeometryReader { g in
            if let m = store.menu {
                let screen = g.size
                let w = min(width(m.kind, m.frame), screen.width - 16)
                let above = !m.kind.hasPrefix("side:")
                let alignEnd = m.kind == "model"
                let x = min(max(8, alignEnd ? m.frame.maxX - w : m.frame.minX), screen.width - w - 8)
                let y = above ? m.frame.minY - 6 - h : m.frame.maxY + 6
                ZStack(alignment: .topLeading) {
                    if m.kind != "slash" {
                        Color.black.opacity(0.001).onTapGesture { withAnimation(easeStd(0.12)) { store.menu = nil } }
                    }
                    card(m.kind)
                        .frame(width: w)
                        .background(GeometryReader { c in Color.clear.onAppear { h = c.size.height }.onChange(of: c.size.height) { _, v in h = v } })
                        .opacity(h > 0 ? 1 : 0)
                        .offset(x: x, y: max(g.safeAreaInsets.top + 8, y))
                        .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: above ? (alignEnd ? .bottomTrailing : .bottomLeading) : .topLeading)))
                        .id(m.kind)
                }
            }
        }
        .ignoresSafeArea()
        .onChange(of: store.menu?.kind) { _, _ in h = 0 }
    }

    private func width(_ kind: String, _ f: CGRect) -> CGFloat {
        switch kind { case "mode": return 290; case "perm": return 300; case "model": return 320; case "slash": return f.width; case "attach": return 220; default: return 240 }
    }

    private func close() { withAnimation(easeStd(0.12)) { store.menu = nil } }

    @ViewBuilder private func card(_ kind: String) -> some View {
        VStack(alignment: .leading, spacing: 0) { content(kind) }
            .padding(6)
            .background(RoundedRectangle(cornerRadius: 16).fill(p.raised).shadow(color: .black.opacity(p.dark ? 0.5 : 0.12), radius: 20, y: 12))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(p.borderStrong, lineWidth: 1))
    }

    @ViewBuilder private func content(_ kind: String) -> some View {
        let target = store.target, starter = store.starter, mode = store.mode, permission = store.permission
        switch kind {
        case "attach":
            MenuItem(label: "Photo library", lead: { Ic(IconData.image, p.text2, 16) }) { close(); store.pickPhotos = true }
            MenuItem(label: "Files", lead: { Ic(IconData.file, p.text2, 16) }) { close(); store.pickFiles = true }
        case "agent":
            MenuLabel(text: "Send to")
            MenuItem(label: "Both · Claude first", desc: "Claude answers first, then they take turns", selected: target == "both" && starter == "claude", lead: { Logo(size: 16) }) { store.opt(["target": "both", "starter": "claude"]); close() }
            MenuItem(label: "Both · Codex first", desc: "Codex answers first, then they take turns", selected: target == "both" && starter == "codex", lead: { Logo(size: 16) }) { store.opt(["target": "both", "starter": "codex"]); close() }
            MenuItem(label: "Claude only", selected: target == "claude", lead: { AgentMark(role: "claude", size: 13) }) { store.opt(["target": "claude"]); close() }
            MenuItem(label: "Codex only", selected: target == "codex", lead: { AgentMark(role: "codex", size: 13) }) { store.opt(["target": "codex"]); close() }
        case "mode":
            MenuLabel(text: target == "both" ? "Collaboration mode" : "Collaboration mode · switches to both agents")
            let builder = store.settings?.s("builder") ?? "claude"
            ForEach(MODES, id: \.self) { m in
                let desc = m == "build-review" ? "\(AGENT_NAME[builder]!) builds, \(AGENT_NAME[builder == "claude" ? "codex" : "claude"]!) reviews" : MODE_HINT[m]
                MenuItem(label: MODE_LABEL[m]!, desc: desc, selected: mode == m) { store.opt(target == "both" ? ["mode": m] : ["mode": m, "target": "both"]); close() }
            }
        case "perm":
            MenuLabel(text: "Permissions")
            ForEach(PERM, id: \.0) { k in
                MenuItem(label: k.1, desc: k.2, selected: permission == k.0, lead: { Ic(PERM_ICON[k.0]!, p.text2, 16) }) { store.opt(["permission": k.0]); close() }
            }
        case "model":
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    let agents = target == "both" ? ["claude", "codex"] : [target]
                    ForEach(Array(agents.enumerated()), id: \.offset) { i, a in
                        if i > 0 { Rectangle().fill(p.border).frame(height: 1).padding(.vertical, 6) }
                        ModelSection(store: store, agent: a)
                    }
                }
            }
            .frame(maxHeight: 440)
            .fixedSize(horizontal: false, vertical: true)
        case "slash":
            let q = String(store.draft.dropFirst()).lowercased()
            let list = (COMMANDS + store.skills.filter { $0.b("enabled") }.map { Cmd(cmd: "/" + ($0.s("name") ?? ""), args: "request", desc: $0.s("description") ?? "", skill: true) })
                .filter { $0.cmd.dropFirst().hasPrefix(q) }
            if list.isEmpty { Text("No matching commands").ts(12.5, p.text3).padding(10) }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(list.enumerated()), id: \.offset) { i, c in
                        if i == 0 || list[i - 1].skill != c.skill { MenuLabel(text: c.skill ? "Skills" : "Commands") }
                        HStack(spacing: 12) {
                            Text(c.cmd).ts(12.5, p.text, mono: true).frame(minWidth: 76, alignment: .leading)
                            Text(c.desc).ts(13.5, p.text2).lineLimit(1)
                            Spacer(minLength: 0)
                        }
                        .padding(.horizontal, 10).padding(.vertical, 7)
                        .press { store.draft = c.cmd + (c.args.isEmpty ? "" : " "); store.menu = nil }
                    }
                }
            }
            .frame(maxHeight: 300)
            .fixedSize(horizontal: false, vertical: true)
        default:
            if kind.hasPrefix("side:") { SideMenu(store: store, id: String(kind.dropFirst(5))) }
        }
    }
}

private struct ModelSection: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    let agent: String
    var body: some View {
        let models = store.prefs("models"), efforts = store.prefs("efforts"), tiers = store.prefs("tiers")
        let codex = store.codexModels
        let model = models.s(agent) ?? ""
        let effort = efforts.s(agent) ?? ""
        let d = codex.first { $0.b("isDefault") }
        let options: [(String, String, String)] = agent == "claude" ? CLAUDE_MODELS
            : [("", "Default", d.map { "\($0.s("name") ?? "") (from your Codex config)" } ?? "From your Codex config")] + codex.map { ($0.s("id") ?? "", $0.s("name") ?? "", $0.s("description") ?? "") }
        let cur = codexModel(codex, model)
        let levels = agent == "claude" ? CLAUDE_EFFORTS : (cur?.a("efforts").compactMap { $0.s("value") } ?? [])
        let def = agent == "claude" ? nil : cur?.s("defaultEffort")
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 8) { AgentMark(role: agent, size: 12); Text(AGENT_NAME[agent]!).ts(12, p.text2, 600) }.padding(.horizontal, 6).padding(.top, 4).padding(.bottom, 8)
            ForEach(options, id: \.0) { o in
                let sel = o.0 == model
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(o.1).ts(13, p.text, 500, lh: 1.35)
                        if !o.2.isEmpty { Text(o.2).ts(11.5, p.text3, lh: 1.3).lineLimit(1) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if sel { Ic(IconData.check, p.text, 14) }
                }
                .padding(.horizontal, 8).padding(.vertical, 7)
                .background(RoundedRectangle(cornerRadius: 8).fill(sel ? p.active : .clear))
                .press {
                    var patch: J = ["models": [agent: o.0]]
                    if agent == "codex", !effort.isEmpty, let m = codexModel(codex, o.0), !m.a("efforts").contains(where: { $0.s("value") == effort }) { patch["efforts"] = ["codex": ""] }
                    store.opt(patch)
                }
            }
            if agent == "codex" && codex.isEmpty { Text("Loading Codex models…").ts(12, p.text3).padding(8) }
            if !levels.isEmpty { EffortSlider(levels: levels, value: effort, def: def) { store.opt(["efforts": [agent: $0]]) } }
            if agent == "codex", let t = fastTier(codex, model) {
                let on = isFast(tiers, codex, model)
                Rectangle().fill(p.border).frame(height: 1).padding(.top, 8)
                HStack(spacing: 10) {
                    Ic(IconData.zap, on ? p.warn : p.text3, 15)
                    VStack(alignment: .leading, spacing: 0) { Text(t.s("name") ?? "Fast").ts(13, p.text, 500); Text(t.s("description") ?? "").ts(11.5, p.text3).lineLimit(2) }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    DSwitch(on: on) { v in store.opt(["tiers": ["codex": v ? (t.s("id") ?? "priority") : "default"]]) }
                }
                .padding(.horizontal, 6).padding(.top, 10).padding(.bottom, 4)
            }
        }
        .padding(4)
    }
}

private struct EffortSlider: View {
    @Environment(\.pal) var p
    let levels: [String]
    let value: String
    let def: String?
    let change: (String) -> Void
    var body: some View {
        let auto = value.isEmpty || !levels.contains(value)
        let idx = !auto ? levels.firstIndex(of: value)! : (levels.firstIndex(of: def ?? "") ?? levels.count / 2)
        let n = levels.count
        VStack(alignment: .leading, spacing: 0) {
            Rectangle().fill(p.border).frame(height: 1).padding(.top, 8)
            HStack(spacing: 6) {
                Text("Effort").ts(12, p.text2, 600).frame(maxWidth: .infinity, alignment: .leading)
                if auto { Text("Default" + (def.map { " · \(effortLabel($0))" } ?? "")).ts(12.5, p.text3) }
                else {
                    Text(effortLabel(value)).ts(12.5, p.text, 600)
                    Text("Reset").ts(11.5, p.text3).padding(.horizontal, 6).padding(.vertical, 1).press { change("") }
                }
            }
            .padding(.top, 10).padding(.bottom, 10)
            GeometryReader { g in
                let w = g.size.width, thumb: CGFloat = 16
                let pos = { (i: Int) -> CGFloat in thumb / 2 + (n > 1 ? CGFloat(i) / CGFloat(n - 1) : 0) * (w - thumb) }
                ZStack(alignment: .leading) {
                    Capsule().fill(p.ringTrack).frame(height: 4)
                    Capsule().fill(auto ? p.text3 : p.text).frame(width: pos(idx), height: 4)
                    ForEach(0..<n, id: \.self) { i in Circle().fill(i <= idx ? p.bg.opacity(0.8) : p.text3.opacity(0.5)).frame(width: 4, height: 4).offset(x: pos(i) - 2) }
                    Circle().fill(p.surface).overlay(Circle().stroke(auto ? p.text3 : p.text, lineWidth: 2)).frame(width: thumb, height: thumb).offset(x: pos(idx) - thumb / 2)
                        .shadow(color: .black.opacity(0.25), radius: 1.5, y: 1)
                }
                .frame(height: 18)
                .contentShape(Rectangle())
                .gesture(DragGesture(minimumDistance: 0).onChanged { v in
                    let f = min(max((v.location.x - thumb / 2) / (w - thumb), 0), 1)
                    let i = Int((f * CGFloat(n - 1)).rounded())
                    if levels[i] != value { UISelectionFeedbackGenerator().selectionChanged(); change(levels[i]) }
                })
            }
            .frame(height: 18)
            HStack { Text(effortLabel(levels.first ?? "")).ts(11, p.text3); Spacer(); Text(effortLabel(levels.last ?? "")).ts(11, p.text3) }.padding(.top, 4)
        }
        .padding(.horizontal, 6).padding(.bottom, 4)
    }
}

private struct SideMenu: View {
    @Environment(\.pal) var p
    @Bindable var store: DualStore
    let id: String
    @State private var confirm = false
    var body: some View {
        let s = store.sessions.first { $0.s("id") == id } ?? [:]
        let pinned = s.b("pinned")
        MenuItem(label: "Rename", lead: { Ic(IconData.pencil, p.text2, 16) }) { store.menu = nil; store.renaming = id }
        MenuItem(label: pinned ? "Unpin" : "Pin", lead: { Ic(pinned ? IconData.pinOff : IconData.pin, p.text2, 16) }) { store.menu = nil; store.call("update", [id, ["pinned": !pinned] as J]) }
        MenuItem(label: confirm ? "Tap again to delete" : "Delete", danger: confirm, lead: { Ic(IconData.trash2, confirm ? p.err : p.text2, 16) }) {
            if !confirm { confirm = true; DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { confirm = false } }
            else { store.menu = nil; store.call("remove", [id]); if store.activeId == id { store.open(nil) } }
        }
    }
}
