import SwiftUI

/// Fade + rise in, like the classic view's messages (only for new ones).
struct Enter: ViewModifier {
    let animate: Bool
    @State private var shown = false
    func body(content: Content) -> some View {
        content
            .opacity(!animate || shown ? 1 : 0)
            .offset(y: !animate || shown ? 0 : 8)
            .onAppear { if animate { withAnimation(easeStd(0.32)) { shown = true } } }
    }
}

struct Skeleton: View {
    @Environment(\.pal) var p
    let fraction: CGFloat
    @State private var x: CGFloat = -1
    var body: some View {
        GeometryReader { g in
            RoundedRectangle(cornerRadius: 6).fill(p.surface2)
                .overlay(LinearGradient(colors: [p.surface2, p.hover, p.surface2], startPoint: .leading, endPoint: .trailing).frame(width: g.size.width).offset(x: x * g.size.width))
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .frame(width: g.size.width * fraction)
        }
        .frame(height: 12)
        .onAppear { withAnimation(.linear(duration: 1.6).repeatForever(autoreverses: false)) { x = 1 } }
    }
}

struct Tag: View {
    @Environment(\.pal) var p
    let text: String
    var strong = false
    var color: Color? = nil
    var body: some View {
        Text(text).ts(11.5, color ?? (strong ? p.text : p.text2), lh: 1.3).lineLimit(1)
            .padding(.horizontal, 8).padding(.vertical, 1)
            .overlay(Capsule().stroke(strong ? p.borderStrong : p.border, lineWidth: 1))
    }
}

private func clean(_ t: String) -> String {
    var s = t.replacingOccurrences(of: "(?i)\\[PLAN\\][\\s\\S]*?(\\[/PLAN\\]|$)", with: "", options: .regularExpression)
    s = s.replacingOccurrences(of: "(?i)\\[NO AGREEMENT\\]", with: "", options: .regularExpression)
    s = s.replacingOccurrences(of: "\\n?[ \\t]*\\[(FINAL|GOAL COMPLETE)\\][ \\t]*\\s*$", with: "", options: .regularExpression)
    while s.last?.isWhitespace == true { s.removeLast() }
    return s
}

private let PHASE_LABEL = ["plan": "Plan", "build": "Build", "check": "Cross-check"]

func fmtDuration(_ ms: Int) -> String {
    guard ms > 0 else { return "—" }
    let s = Double(ms) / 1000
    return s < 60 ? String(format: "%.1fs", s) : "\(Int(s / 60))m \(Int(s.truncatingRemainder(dividingBy: 60)))s"
}

func grouped(_ n: Int) -> String { let f = NumberFormatter(); f.numberStyle = .decimal; return f.string(from: NSNumber(value: n)) ?? "\(n)" }

struct MsgCtx {
    let friend: String
    let owner: String?
    let imageURL: (String) -> URL?
    let attachmentURL: (String) -> URL?
    let onRegenerate: @MainActor (String) -> Void
}

struct MessageView: View {
    let m: Msg
    let canRegenerate: Bool
    let c: MsgCtx
    var body: some View {
        if m.kind == "plan", m.j.o("plan") != nil { PlanCard(m: m) }
        else if m.kind == "ask" { AskCard(m: m, c: c) }
        else if m.kind == "ask-in" {
            SideCard(head: c.owner != nil ? "\(m.j.s("askFrom") ?? "An agent") asked \(c.owner!)'s \(AGENT_NAME[m.role] ?? "")" : "Question from \(m.j.s("askFrom") ?? "your friend's agent") · answered by your \(AGENT_NAME[m.role] ?? "")",
                     icon: IconData.arrowDownLeft, m: m, c: c, waiting: "Answering…")
        }
        else if m.kind == "btw" { SideCard(head: "Side question to \(AGENT_NAME[m.role] ?? "") · not shared with the other agent", icon: IconData.messageCircleQuestion, m: m, c: c, waiting: "Thinking about it…") }
        else if m.kind == "note" { Note(m: m) }
        else if m.role == "user" { UserMsg(m: m, c: c) }
        else { AgentMsg(m: m, canRegenerate: canRegenerate, c: c) }
    }
}

private struct UserMsg: View {
    @Environment(\.pal) var p
    let m: Msg
    let c: MsgCtx
    var body: some View {
        let peer = m.remote
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                AgentMark(role: "user", letter: peer.map { String($0.first ?? "F").uppercased() })
                Text(peer ?? "You").ts(14, p.text, 600, ls: -0.01)
                if peer != nil { Tag(text: "friend", color: p.text3) }
                if let g = m.j["goal"], !(g is NSNull), (g as? Bool) != false { Tag(text: "Goal", strong: true) }
                if let s = m.j.s("skill") { Tag(text: "/\(s)") }
                if let t = m.j.s("target"), t != "both" { Tag(text: "to \(AGENT_NAME[t] ?? t)") }
            }
            .frame(minHeight: 24)
            let files = (m.j["attachments"] as? [String]) ?? []
            if !files.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(files, id: \.self) { f in
                        if let u = c.attachmentURL(f) {
                            NetImage(url: u).frame(maxWidth: 320, maxHeight: 240, alignment: .leading).clipShape(RoundedRectangle(cornerRadius: 16))
                                .overlay(RoundedRectangle(cornerRadius: 16).stroke(p.border, lineWidth: 1))
                        } else { FileChip(name: f.split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? f) }
                    }
                }
            }
            let count = m.j.i("attachedCount")
            if count > 0 { FileChip(name: "\(count) attached file\(count > 1 ? "s" : "") (on \(peer ?? "your friend")'s PC)") }
            if !m.text.isEmpty {
                Text(m.text).ts(15.5, p.text).textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(RoundedRectangle(cornerRadius: 16).fill(p.bubble))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct FileChip: View {
    @Environment(\.pal) var p
    let name: String
    var onRemove: (() -> Void)? = nil
    var body: some View {
        HStack(spacing: 6) {
            Ic(IconData.paperclip, p.text2, 12)
            Text(name).ts(12.5, p.text2, lh: 1.2).lineLimit(1).truncationMode(.middle)
            if let r = onRemove { Ic(IconData.x, p.text3, 13).frame(width: 18, height: 18).press(r) }
        }
        .padding(.leading, 10).padding(.trailing, onRemove == nil ? 10 : 6)
        .frame(height: 28)
        .frame(maxWidth: 260, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 10).fill(p.surface2))
    }
}

private struct AgentMsg: View {
    @Environment(\.pal) var p
    let m: Msg
    let canRegenerate: Bool
    let c: MsgCtx
    @State private var showMeta = false
    @State private var copied = false
    var body: some View {
        let peer = m.remote
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                AgentMark(role: m.role).opacity(peer != nil ? 0.55 : 1)
                Text(peer != nil ? "\(peer!)'s \(AGENT_NAME[m.role] ?? m.role)" : (AGENT_NAME[m.role] ?? m.role)).ts(14, p.text, 600, ls: -0.01).lineLimit(1)
                if peer != nil { Tag(text: "friend's agent", color: p.text3) }
                if let model = m.model { Text(model).ts(12, p.text3, mono: true).lineLimit(1) }
                if let ph = m.j.s("phase") { Tag(text: (m.j.i("round") > 0 ? "R\(m.j.i("round")) · " : "") + (PHASE_LABEL[ph] ?? ph)) }
                Spacer(minLength: 0)
                if !m.live && m.status != "error" {
                    HStack(spacing: 0) {
                        IconBtn(icon: copied ? IconData.check : IconData.copy, size: 28, iconSize: 15) {
                            UIPasteboard.general.string = clean(m.text); copied = true
                            DispatchQueue.main.asyncAfter(deadline: .now() + 1.4) { copied = false }
                        }
                        if canRegenerate { IconBtn(icon: IconData.rotateCcw, size: 28, iconSize: 15) { c.onRegenerate(m.id) } }
                        IconBtn(icon: IconData.info, size: 28, iconSize: 15, on: showMeta) { withAnimation(easeStd(0.2)) { showMeta.toggle() } }
                    }
                }
            }
            .frame(minHeight: 24)
            VStack(alignment: .leading, spacing: 0) {
                Steps(steps: m.steps, live: m.live)
                let text = clean(m.text)
                if !text.isEmpty { Markdown(text: text, imageURL: c.imageURL).textSelection(.enabled) }
                else if m.live && m.steps.isEmpty {
                    VStack(alignment: .leading, spacing: 8) { Skeleton(fraction: 0.92); Skeleton(fraction: 0.7) }.frame(maxWidth: 420).padding(.vertical, 6)
                }
                if m.status == "error" { ErrBox(text: m.j.s("error") ?? "Something went wrong.") }
                if m.status == "interrupted" {
                    HStack(spacing: 6) { Ic(IconData.circleSlash, p.text3, 13); Text("Interrupted").ts(12.5, p.text3) }.padding(.top, 6)
                }
                if showMeta && !m.live { MetaRow(m: m).transition(.opacity.combined(with: .move(edge: .top))) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct MetaRow: View {
    @Environment(\.pal) var p
    let m: Msg
    var body: some View {
        let meta = m.j.o("meta") ?? [:]
        let parts: [String] = ["Time \(fmtDuration(meta.i("durationMs")))"]
            + (meta.has("inputTokens") ? ["Input \(grouped(meta.i("inputTokens"))) tokens"] : [])
            + (meta.has("outputTokens") ? ["Output \(grouped(meta.i("outputTokens"))) tokens"] : [])
            + (meta.d("costUsd").map { [String(format: "Cost $%.4f", $0)] } ?? [])
            + (m.model.map { ["Model \($0)"] } ?? [])
        Text(parts.joined(separator: "    ")).ts(12, p.text3).padding(.top, 6)
    }
}

struct ErrBox: View {
    @Environment(\.pal) var p
    let text: String
    var body: some View {
        Text(text).ts(13, p.err, mono: true).frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 12).padding(.vertical, 10)
            .background(RoundedRectangle(cornerRadius: 10).fill(p.errSoft)).padding(.top, 6)
    }
}

private func stepIcon(_ t: String) -> [PathCmd] {
    switch t { case "command": return IconData.squareTerminal; case "file": return IconData.fileText; case "read": return IconData.fileSearch
    case "search": return IconData.search; case "note": return IconData.listChecks; default: return IconData.wrench }
}

private func summarize(_ steps: [J]) -> String {
    var cmd = 0, file = 0, other = 0
    for s in steps { switch s.s("type") { case "command": cmd += 1; case "file": file += 1; default: other += 1 } }
    var parts: [String] = []
    if cmd > 0 { parts.append("\(cmd) command\(cmd > 1 ? "s" : "")") }
    if file > 0 { parts.append("\(file) file change\(file > 1 ? "s" : "")") }
    if other > 0 { parts.append("\(other) other step\(other > 1 ? "s" : "")") }
    return parts.joined(separator: ", ")
}

private struct Steps: View {
    @Environment(\.pal) var p
    let steps: [J]
    let live: Bool
    @State private var open = false
    var body: some View {
        if !steps.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 6) {
                    Ic(IconData.chevronRight, p.text2, 14).rotationEffect(.degrees(open ? 90 : 0))
                    if live, let cur = steps.last(where: { $0.s("status") == "running" }) {
                        let t = String((cur.s("title") ?? "").split(separator: "\n").first ?? "").prefix(70)
                        Text((cur.s("type") == "command" ? "Running " : "Working: ") + t).ts(13, p.text2).lineLimit(1).shimmer()
                    } else {
                        Text("\(live ? "Working" : "Worked") · \(summarize(steps))").ts(13, p.text2)
                    }
                }
                .padding(.vertical, 3).padding(.trailing, 8)
                .press { withAnimation(easeStd(0.25)) { open.toggle() } }
                if open {
                    VStack(alignment: .leading, spacing: 2) { ForEach(Array(steps.enumerated()), id: \.offset) { _, s in StepRow(s: s) } }
                        .padding(.leading, 14).padding(.vertical, 2)
                        .overlay(alignment: .leading) { Rectangle().fill(p.border).frame(width: 1) }
                        .padding(.leading, 7).padding(.top, 4)
                        .transition(.opacity)
                }
            }
            .padding(.top, 2).padding(.bottom, 8)
        }
    }
}

private struct StepRow: View {
    @Environment(\.pal) var p
    let s: J
    @State private var open = false
    var body: some View {
        let type = s.s("type") ?? ""
        let status = s.s("status") ?? ""
        let detail = s.s("detail") ?? ""
        let output = s.s("output") ?? ""
        let more = !output.isEmpty || (!detail.isEmpty && type != "command")
        let mono = ["command", "file", "read"].contains(type)
        let badge = status == "running" ? "" : status == "error" ? (detail.isEmpty ? "failed" : detail) : status == "cancelled" ? "stopped" : (type == "command" ? detail : "")
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 8) {
                Ic(stepIcon(type), p.text2, 14).padding(.top, 3)
                let title = Text(s.s("title") ?? "").ts(mono ? 12.5 : 13, p.text2, lh: 1.55, mono: mono).frame(maxWidth: .infinity, alignment: .leading)
                if status == "running" { title.shimmer() } else { title }
                if !badge.isEmpty { Text(badge).ts(11, status == "error" ? p.err : p.text3).padding(.top, 2) }
            }
            .padding(.vertical, 3)
            .press { if more { withAnimation(easeStd(0.2)) { open.toggle() } } }
            if open && more {
                let txt = [type != "command" ? detail : "", output].filter { !$0.isEmpty }.joined(separator: "\n\n")
                ScrollView { Text(txt.isEmpty ? "(no output)" : txt).ts(12, p.text2, lh: 1.55, mono: true).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 12).padding(.vertical, 10) }
                    .frame(maxHeight: 280).fixedSize(horizontal: false, vertical: true)
                    .background(RoundedRectangle(cornerRadius: 10).fill(p.codeBg))
                    .padding(.leading, 22).padding(.top, 4).padding(.bottom, 6)
            }
        }
    }
}

private struct Note: View {
    @Environment(\.pal) var p
    let m: Msg
    var body: some View {
        let level = m.j.s("level")
        let fg = level == "success" ? p.ok : level == "warning" ? p.warn : p.text2
        let bg = level == "success" ? p.okSoft : level == "warning" ? p.warnSoft : p.surface2
        HStack(spacing: 8) {
            Rectangle().fill(p.border).frame(height: 1)
            HStack(spacing: 6) { Ic(level == "success" ? IconData.check : IconData.flag, fg, 13); Text(m.text).ts(12.5, fg).lineLimit(2) }
                .padding(.horizontal, 12).padding(.vertical, 4).background(Capsule().fill(bg)).fixedSize()
            Rectangle().fill(p.border).frame(height: 1)
        }
    }
}

private struct SideCard: View {
    @Environment(\.pal) var p
    let head: String
    let icon: [PathCmd]
    let m: Msg
    let c: MsgCtx
    let waiting: String
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) { Ic(icon, p.text3, 14); Text(head).ts(12, p.text3) }.padding(.bottom, 6)
            Text(m.j.s("question") ?? "").ts(13.5, p.text2).padding(.bottom, 8)
            Steps(steps: m.steps, live: m.live)
            if !m.text.isEmpty { Markdown(text: m.text, imageURL: c.imageURL).textSelection(.enabled) }
            else if m.live { Text(waiting).ts(13, p.text2).shimmer() }
            if m.status == "error" { ErrBox(text: m.j.s("error") ?? "") }
        }
        .padding(.horizontal, 16).padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 16).fill(p.dark ? p.surface2 : p.surface))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(p.border, lineWidth: 1))
    }
}

private struct AskCard: View {
    @Environment(\.pal) var p
    let m: Msg
    let c: MsgCtx
    var body: some View {
        let from = m.j.s("askFrom") == "codex" ? "Codex" : "Claude"
        let to = m.j.s("askTo").flatMap { AGENT_NAME[$0] } ?? "agent"
        let title = c.owner != nil ? "\(c.owner!)'s \(from) asked your \(to)" : "\(from) asked \(c.friend)'s \(to)"
        let err = m.status == "error"
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Ic(IconData.arrowUpRight, p.text2, 14)
                Text(title).ts(13, p.text, 500).frame(maxWidth: .infinity, alignment: .leading)
                let st = m.live ? "Waiting for the answer…" : err ? "Not answered" : "Answered" + (m.j.s("answeredIn").map { " in \"\($0)\"" } ?? "")
                if m.live { Text(st).ts(12, p.text3).shimmer() } else { Text(st).ts(12, p.text3) }
            }
            if let chat = m.j.s("askChat") { Tag(text: "chat: \(chat)") }
            Text(m.j.s("question") ?? "").ts(13.5, p.text2)
            if err, let e = m.j.s("error") { ErrBox(text: e) }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(err ? p.err.opacity(0.35) : p.border, lineWidth: 1))
    }
}

private struct PlanCard: View {
    @Environment(\.pal) var p
    let m: Msg
    var body: some View {
        let plan = m.j.o("plan") ?? [:]
        let round = m.j.i("round")
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) { Ic(IconData.listChecks, p.text, 15); Text("Plan" + (round > 1 ? " · round \(round)" : "")).ts(13, p.text, 600); Text("building in parallel").ts(12, p.text3) }
            ForEach(["claude", "codex"], id: \.self) { a in
                if let part = plan.o(a) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 6) { AgentMark(role: a, size: 12); Text(AGENT_NAME[a]!).ts(12, p.text2, 600) }
                        Text(part.s("task") ?? "").ts(13.5, p.text, lh: 1.45)
                        let files = (part["files"] as? [String]) ?? []
                        if !files.isEmpty {
                            HStack(spacing: 4) { ForEach(files.prefix(4), id: \.self) { Text($0).ts(11.5, p.text2, mono: true).lineLimit(1).padding(.horizontal, 6).padding(.vertical, 1).background(RoundedRectangle(cornerRadius: 6).fill(p.surface2)) } }
                        }
                    }
                }
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 24).fill(p.raised))
        .overlay(RoundedRectangle(cornerRadius: 24).stroke(p.borderStrong, lineWidth: 1))
    }
}

/// Parallel build turns, stacked as cards on a phone.
struct ParallelGroup: View {
    @Environment(\.pal) var p
    let list: [Msg]
    let c: MsgCtx
    var body: some View {
        VStack(spacing: 20) {
            ForEach(list) { m in
                MessageView(m: m, canRegenerate: false, c: c).padding(.horizontal, 14).padding(.vertical, 12)
                    .overlay(RoundedRectangle(cornerRadius: 24).stroke(p.border, lineWidth: 1))
            }
        }
    }
}
