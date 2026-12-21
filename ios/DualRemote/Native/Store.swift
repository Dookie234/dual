import SwiftUI
import Observation

typealias J = [String: Any]

extension Dictionary where Key == String, Value == Any {
    func s(_ k: String) -> String? { self[k] as? String }
    func b(_ k: String) -> Bool { (self[k] as? Bool) ?? false }
    func o(_ k: String) -> J? { self[k] as? J }
    func a(_ k: String) -> [J] { (self[k] as? [Any])?.compactMap { $0 as? J } ?? [] }
    func i(_ k: String, _ d: Int = 0) -> Int { (self[k] as? NSNumber)?.intValue ?? d }
    func d(_ k: String) -> Double? { (self[k] as? NSNumber)?.doubleValue }
    func has(_ k: String) -> Bool { self[k] != nil && !(self[k] is NSNull) }
}

struct ApiError: Error, LocalizedError {
    let code: Int; let message: String
    var errorDescription: String? { message }
}

/// Dual's HTTP API: the same calls the classic page makes.
final class DualAPI {
    let origin: String
    let key: String

    init?(link: String) {
        guard let u = URL(string: link), let host = u.host, let port = u.port, let f = u.fragment, f.hasPrefix("t=") else { return nil }
        origin = "http://\(host):\(port)"
        key = String(f.dropFirst(2))
    }

    func call(_ name: String, _ args: [Any] = []) async throws -> Any? {
        var r = URLRequest(url: URL(string: "\(origin)/api/\(name)")!)
        r.httpMethod = "POST"
        r.timeoutInterval = 60
        r.setValue(key, forHTTPHeaderField: "X-Dual-Token")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONSerialization.data(withJSONObject: args.map { $0 is NSNull ? NSNull() : $0 })
        let (data, resp) = try await URLSession.shared.data(for: r)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        let obj = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
        if code >= 400 { throw ApiError(code: code, message: (obj as? J)?.s("error") ?? (code == 401 ? "This iPhone isn't paired anymore." : "Error \(code)")) }
        return obj is NSNull ? nil : obj
    }

    func attachmentURL(_ path: String) -> URL? {
        guard path.range(of: "[\\\\/]attachments[\\\\/][^\\\\/]+\\.(png|jpe?g|gif|webp)$", options: [.regularExpression, .caseInsensitive]) != nil else { return nil }
        let name = path.split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? ""
        return URL(string: "\(origin)/attachments/\(enc(name))?t=\(enc(key))")
    }

    func fileURL(_ sid: String, _ p: String) -> URL? { URL(string: "\(origin)/files?s=\(enc(sid))&p=\(enc(p))&t=\(enc(key))") }

    private func enc(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? s }

    /// Dual's event stream, reconnecting until the task is cancelled.
    func follow(onOpen: @escaping @MainActor () async -> Void, onDown: @escaping @MainActor (Int) -> Void, onEvent: @escaping @MainActor (J) -> Void) async {
        var wait: UInt64 = 1
        while !Task.isCancelled {
            var code = 0
            do {
                var r = URLRequest(url: URL(string: "\(origin)/api/events?t=\(key)")!)
                r.timeoutInterval = 60 // Dual pings every 20 s
                let (bytes, resp) = try await URLSession.shared.bytes(for: r)
                code = (resp as? HTTPURLResponse)?.statusCode ?? 0
                if code == 200 {
                    wait = 1
                    await onOpen()
                    for try await line in bytes.lines {
                        guard line.hasPrefix("data:"), let d = line.dropFirst(5).trimmingCharacters(in: .whitespaces).data(using: .utf8),
                              let ev = try? JSONSerialization.jsonObject(with: d) as? J else { continue }
                        await onEvent(ev)
                    }
                }
            } catch {}
            if Task.isCancelled { break }
            await onDown(code)
            try? await Task.sleep(nanoseconds: wait * 1_000_000_000)
            wait = min(wait * 2, 15)
        }
    }
}

/// One chat message (a thin view over Dual's JSON).
struct Msg: Identifiable {
    let j: J
    var id: String { j.s("id") ?? "" }
    var role: String { j.s("role") ?? "" }
    var kind: String? { j.s("kind") }
    var text: String { j.s("text") ?? "" }
    var status: String { j.s("status") ?? "done" }
    var steps: [J] { j.a("steps") }
    var model: String? { j.s("model").flatMap { $0.isEmpty ? nil : $0 } }
    var remote: String? { j.o("remote")?.s("peer") }
    var group: String? { j.s("group") }
    var superseded: Bool { j.b("superseded") }
    var live: Bool { status == "streaming" }
    var isAgent: Bool { role == "claude" || role == "codex" }
}

struct Toast: Identifiable { let id: Int; let level: String; let text: String }
struct Attachment: Identifiable, Equatable { let path: String; let name: String; let preview: UIImage?; var id: String { path } }

let AGENT_NAME = ["claude": "Claude", "codex": "Codex", "user": "You", "system": "Dual"]
let MODES = ["collaborate", "debate", "build-review", "free", "manual", "goal", "loop"]
let MODE_LABEL = ["collaborate": "Collaborate", "debate": "Debate", "build-review": "Build & Review", "free": "Free conversation", "manual": "Manual", "goal": "Goal", "loop": "Loop"]
let MODE_HINT = ["collaborate": "Both work toward one combined result", "debate": "Argue opposing views, then summarize", "build-review": "One builds, the other reviews",
                 "free": "Take turns up to the turn limit", "manual": "Starter answers, then you pick who goes next",
                 "goal": "Split the work, build in parallel, cross-check until done", "loop": "Take turns until the goal is done and both agree"]
let MODE_ALIAS = ["collaborate": "collaborate", "collab": "collaborate", "debate": "debate", "build": "build-review", "review": "build-review", "build-review": "build-review", "free": "free", "manual": "manual", "goal": "goal", "parallel": "goal", "loop": "loop"]
let PERM: [(String, String, String)] = [("read", "Read only", "Agents can read and run safe commands"), ("edit", "Can edit", "Agents can edit files in the workspace"), ("full", "Full access", "No sandbox. Use with care")]
func permLabel(_ k: String) -> String { PERM.first { $0.0 == k }?.1 ?? k }
let CLAUDE_MODELS: [(String, String, String)] = [("", "Default", "Your Claude Code default"), ("opus", "Opus 5.5", "Most capable for hard, long work"), ("sonnet", "Sonnet 5.5", "Fast and smart for everyday coding"), ("haiku", "Haiku 5.5", "Fastest, lightest"), ("claude-fable-5-2", "Fable 5.2", "Claude Fable")]
let CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"]
func effortLabel(_ e: String) -> String { ["low": "Low", "medium": "Medium", "high": "High", "xhigh": "Extra high", "max": "Max", "minimal": "Minimal", "none": "None"][e] ?? e.capitalized }

struct Cmd: Identifiable { let cmd: String; let args: String; let desc: String; var skill = false; var id: String { cmd } }
let COMMANDS = [
    Cmd(cmd: "/goal", args: "what should be done", desc: "Split it, build in parallel, cross-check until done (needs Can edit)"),
    Cmd(cmd: "/loop", args: "what should be done", desc: "Take turns until the goal is done and both agents agree"),
    Cmd(cmd: "/btw", args: "claude|codex question", desc: "Side question in a private fork. Does not interrupt."),
    Cmd(cmd: "/claude", args: "message", desc: "Send to Claude only"), Cmd(cmd: "/codex", args: "message", desc: "Send to Codex only"), Cmd(cmd: "/both", args: "message", desc: "Send to both agents"),
    Cmd(cmd: "/stop", args: "", desc: "Stop all agents now"), Cmd(cmd: "/next", args: "claude|codex", desc: "Let one agent respond next"), Cmd(cmd: "/first", args: "claude|codex", desc: "Choose who answers first"),
    Cmd(cmd: "/model", args: "claude|codex <model>", desc: "Switch model, e.g. /model claude opus"), Cmd(cmd: "/effort", args: "claude|codex <level>", desc: "Set effort, e.g. /effort codex high"),
    Cmd(cmd: "/fast", args: "on|off", desc: "Codex Fast mode (quicker, uses more of your limit)"), Cmd(cmd: "/mode", args: "collaborate|debate|build|free|manual", desc: "Switch collaboration mode"),
    Cmd(cmd: "/turns", args: "number", desc: "Agent turns per message"), Cmd(cmd: "/edit", args: "on|off|full", desc: "File edit permission"), Cmd(cmd: "/new", args: "", desc: "Start a new session"), Cmd(cmd: "/settings", args: "", desc: "Open settings"),
]

/// A menu shown above everything, anchored to the button that opened it.
struct MenuSpec: Equatable {
    let kind: String          // agent | mode | perm | model | attach | side:<id> | slash
    let frame: CGRect         // the anchor, in global coordinates
    static func == (a: MenuSpec, b: MenuSpec) -> Bool { a.kind == b.kind && a.frame == b.frame }
}

/// Everything the native view shows, kept in step with Dual's event stream.
@MainActor @Observable
final class DualStore {
    let api: DualAPI
    var ready = false
    var offline = false
    var unpaired = false
    var sessions: [J] = []
    var settings: J? = nil
    var activeId: String? = nil
    var meta: J? = nil
    var messages: [Msg] = []
    var link: J? = nil
    var friendActive: String? = nil
    var friendMsgs: [Msg] = []
    var limits: J? = nil
    var codexModels: [J] = []
    var skills: [J] = []
    var toasts: [Toast] = []
    var draft = ""
    var attachments: [Attachment] = []
    var pendingGoal: String? = nil
    var stopping = false
    var sidebar = false
    var activity = false
    var settingsOpen = false
    var search = ""
    var menu: MenuSpec? = nil
    var renaming: String? = nil
    var pickPhotos = false
    var pickFiles = false
    var seen: Set<String> = []
    @ObservationIgnored var onSessions: (([J]) -> Void)?
    @ObservationIgnored var onTheme: ((Bool) -> Void)?
    @ObservationIgnored private var pendingOpen: String?
    @ObservationIgnored private var toastSeq = 0
    @ObservationIgnored private var tasks: [Task<Void, Never>] = []

    init(api: DualAPI) { self.api = api }

    func start(open: String?) {
        pendingOpen = open
        tasks.append(Task { [weak self] in
            guard let api = self?.api else { return }
            await api.follow(
                onOpen: { [weak self] in self?.offline = false; self?.unpaired = false; await self?.refresh() },
                onDown: { [weak self] code in guard let self else { return }; if code == 401 { self.unpaired = true } else if self.ready { self.offline = true } },
                onEvent: { [weak self] ev in self?.apply(ev) })
        })
        tasks.append(Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 30_000_000_000)
                if let l = try? await self?.api.call("limits") as? J { self?.limits = l }
            }
        })
    }

    func shutdown() { tasks.forEach { $0.cancel() } }

    func refresh() async {
        do {
            guard let r = try await api.call("init") as? J else { return }
            settings = r.o("settings")
            setSessions(r.a("sessions"))
            ready = true
            if let id = activeId { await load(id) }
            if let f = friendActive { openFriend(f) }
            if let o = pendingOpen { pendingOpen = nil; open(o) }
            link = try? await api.call("linkInfo") as? J
            limits = (try? await api.call("limits") as? J) ?? limits
            skills = ((try? await api.call("skills")) as? [Any])?.compactMap { $0 as? J } ?? []
            loadCodexModels()
        } catch let e as ApiError {
            if e.code == 401 { unpaired = true } else { toast("error", e.message) }
        } catch { offline = true }
    }

    func loadCodexModels() {
        guard codexModels.isEmpty else { return }
        Task { codexModels = ((try? await api.call("codexModels")) as? [Any])?.compactMap { $0 as? J } ?? [] }
    }

    private func setSessions(_ list: [J]) { sessions = list; onSessions?(list) }

    private func apply(_ ev: J) {
        switch ev.s("type") {
        case "sessions": setSessions(ev.a("sessions"))
        case "meta": if let m = ev.o("session"), m.s("id") == activeId { meta = m; if !m.b("running") { stopping = false } }
        case "full": if let s = ev.o("session"), s.s("id") == activeId { setFull(s) }
        case "message": if ev.s("sessionId") == activeId, let m = ev.o("message") { upsert(&messages, Msg(j: m)) }
        case "toast": toast(ev.s("level") ?? "info", ev.s("text") ?? "")
        case "limits": limits = ev.o("limits")
        case "link":
            if let l = ev.o("link") {
                link = l
                if let f = friendActive, !l.a("chats").contains(where: { $0.s("id") == f }) { friendActive = nil }
            }
        case "friend-messages":
            if ev.s("chatId") == friendActive {
                let list = ev.a("messages").map { Msg(j: $0) }
                if ev.b("full") { friendMsgs = list } else { for m in list { upsert(&friendMsgs, m) } }
            }
        default: break
        }
    }

    private func upsert(_ list: inout [Msg], _ m: Msg) {
        if let i = list.firstIndex(where: { $0.id == m.id }) { list[i] = m } else { list.append(m) }
    }

    private func setFull(_ s: J) {
        let ms = s.a("messages").map { Msg(j: $0) }
        var copy = s; copy.removeValue(forKey: "messages")
        meta = copy
        seen.formUnion(ms.map(\.id))
        messages = ms
    }

    private func load(_ id: String) async {
        do { if let s = try await api.call("session", [id]) as? J, id == activeId { setFull(s) } }
        catch { toast("error", error.localizedDescription) }
    }

    func open(_ id: String?) {
        friendActive = nil
        sidebar = false
        if id == activeId && id != nil { return }
        activeId = id; meta = nil; messages = []; seen = []; pendingGoal = nil
        if let id { Task { await load(id) } }
    }

    func openFriend(_ id: String) {
        friendActive = id
        sidebar = false
        Task {
            do {
                let r = try await api.call("friendChat", [id]) as? J
                let ms = (r?.a("messages") ?? []).map { Msg(j: $0) }
                if friendActive == id { seen = Set(ms.map(\.id)); friendMsgs = ms }
            } catch { toast("error", error.localizedDescription) }
        }
    }

    @discardableResult
    func newSession() async -> String? {
        do {
            let r = try await api.call("create") as? J
            guard let id = r?.s("id") else { return nil }
            friendActive = nil; sidebar = false; activeId = id; meta = r; messages = []; seen = []
            return id
        } catch { toast("error", error.localizedDescription); return nil }
    }

    func toast(_ level: String, _ text: String) {
        guard !text.isEmpty else { return }
        toastSeq += 1
        let t = Toast(id: toastSeq, level: level, text: text)
        withAnimation(easeStd(0.24)) { toasts.append(t); if toasts.count > 3 { toasts.removeFirst() } }
        Task { try? await Task.sleep(nanoseconds: level == "error" ? 6_000_000_000 : 3_500_000_000); withAnimation(easeStd(0.2)) { toasts.removeAll { $0.id == t.id } } }
    }

    // MARK: composer choices (the chat's own, else the default for new chats)

    private func pick(_ k: String, _ sk: String? = nil, _ def: String) -> String { meta?.s(k) ?? settings?.s(sk ?? k) ?? def }
    var target: String { pick("target", nil, "both") }
    var mode: String { pick("mode", nil, "collaborate") }
    var permission: String { pick("permission", nil, "read") }
    var starter: String { pick("starter", "startAgent", "claude") }
    var running: Bool { meta?.b("running") == true }
    func prefs(_ k: String) -> J { meta?.o(k) ?? settings?.o(k) ?? [:] }

    private func merged(_ into: J, _ patch: J) -> J {
        var out = into
        for (k, v) in patch {
            if let n = v as? J, ["models", "efforts", "tiers"].contains(k) { var cur = out.o(k) ?? [:]; for (x, y) in n { cur[x] = y }; out[k] = cur } else { out[k] = v }
        }
        return out
    }

    func setOpt(_ patch: J) async {
        do {
            if let id = activeId {
                if let m = meta { meta = merged(m, patch) }
                _ = try await api.call("update", [id, patch])
                if let s = settings { settings = merged(s, patch.filter { ["models", "efforts", "tiers"].contains($0.key) }) }
            } else {
                var p: J = [:]
                for (k, v) in patch { p[k == "starter" ? "startAgent" : k] = v }
                if let s = settings { p = merged([:], p); for k in ["models", "efforts", "tiers"] { if let n = p.o(k) { p[k] = merged(s, [k: n]).o(k) } } }
                try await saveSettings(p)
            }
        } catch { toast("error", error.localizedDescription) }
    }
    func opt(_ patch: J) { Task { await setOpt(patch) } }

    func saveSettings(_ p: J) async throws {
        if let s = settings { var c = s; for (k, v) in p { c[k] = v }; settings = c }
        if let r = try await api.call("settings", [p]) as? J { settings = r }
    }

    // MARK: sending

    private func ensureSession() async -> String? { if let a = activeId { return a }; return await newSession() }

    func submit() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty || !attachments.isEmpty else { return }
        Task {
            if text.hasPrefix("/") && !text.hasPrefix("//") { await runCommand(text) }
            else { await sendText(text.hasPrefix("//") ? String(text.dropFirst()) : text) }
        }
    }

    func sendText(_ text: String, _ t: String? = nil, _ m: String? = nil, _ perm: String? = nil) async {
        let t = t ?? target, m = m ?? mode, perm = perm ?? permission
        if m == "goal" && t == "both" && perm == "read" { pendingGoal = text; return }
        pendingGoal = nil
        guard let id = await ensureSession() else { return }
        let files = attachments.map(\.path)
        draft = ""; attachments = []
        do { _ = try await api.call("send", [id, ["text": text, "target": t, "mode": m, "attachments": files, "permission": perm, "starter": starter] as J]) }
        catch { toast("error", error.localizedDescription) }
    }

    func stop() { guard let id = activeId else { return }; stopping = true; Task { _ = try? await api.call("stop", [id]) } }

    func call(_ name: String, _ args: [Any] = []) { Task { do { _ = try await api.call(name, args) } catch { toast("error", error.localizedDescription) } } }

    private func agentArg(_ s: String) -> String? { let l = s.lowercased(); return l == "claude" || l == "codex" ? l : nil }

    private func runCommand(_ raw: String) async {
        let body = raw.dropFirst()
        let cmd = String(body.prefix { !$0.isWhitespace }).lowercased()
        let arg = body.dropFirst(cmd.count).trimmingCharacters(in: .whitespacesAndNewlines)
        switch cmd {
        case "btw":
            let parts = arg.split(maxSplits: 1, whereSeparator: \.isWhitespace).map(String.init)
            let named = agentArg((parts.first ?? "").trimmingCharacters(in: CharacterSet(charactersIn: "[(<@])>:,")))
            let agent = named ?? (target == "codex" ? "codex" : "claude")
            let q = (named != nil ? (parts.count > 1 ? parts[1] : "") : arg).trimmingCharacters(in: .whitespaces)
            if q.isEmpty { return toast("info", "Usage: /btw [claude|codex] your question") }
            guard let id = await ensureSession() else { return }
            draft = ""; call("btw", [id, agent, q])
        case "goal", "loop":
            await setOpt(["mode": cmd, "target": "both"])
            if arg.isEmpty { draft = ""; return toast("success", cmd == "goal" ? "Goal mode: describe the goal and send. They split it, build in parallel and cross-check until done." : "Loop mode: describe the goal and send. They take turns until it is done.") }
            if cmd == "loop" && permission == "read" { toast("info", "Heads up: agents are read-only. Use /edit on if the goal needs file changes.") }
            await sendText(arg, "both", cmd)
        case "claude", "codex", "both":
            if arg.isEmpty { await setOpt(["target": cmd]); draft = ""; return toast("success", "Now talking to \(cmd == "both" ? "both agents" : AGENT_NAME[cmd]!)") }
            await sendText(arg, cmd)
        case "stop": draft = ""; stop()
        case "next":
            guard let a = agentArg(arg) else { return toast("info", "Usage: /next claude or /next codex") }
            guard let id = await ensureSession() else { return }
            draft = ""; call("next", [id, a])
        case "first":
            guard let a = agentArg(arg) else { return toast("info", "Usage: /first claude or /first codex") }
            await setOpt(["starter": a, "target": "both"]); draft = ""; toast("success", "\(AGENT_NAME[a]!) answers first")
        case "mode":
            guard let md = MODE_ALIAS[arg.lowercased()] else { return toast("info", "Modes: collaborate, debate, build, free, manual") }
            await setOpt(["mode": md]); draft = ""; toast("success", "Mode: \(MODE_LABEL[md]!)")
        case "turns":
            guard let n = Int(arg), (1...20).contains(n) else { return toast("info", "Usage: /turns 1-20") }
            try? await saveSettings(["maxTurns": n]); draft = ""; toast("success", "Up to \(n) agent turns per message")
        case "edit":
            guard let p = ["on": "edit", "off": "read", "full": "full"][arg.lowercased()] else { return toast("info", "Usage: /edit on, off or full") }
            await setOpt(["permission": p]); draft = ""; toast("success", permLabel(p))
        case "model", "effort", "fast": toast("info", "Use the model button next to Send to change models, effort and Fast mode.")
        case "folder": toast("info", "The workspace folder can only be changed on the PC.")
        case "new": draft = ""; await newSession()
        case "settings": draft = ""; settingsOpen = true
        default: await sendText(raw)
        }
    }

    func friendSay(_ text: String, _ to: String) async -> Bool {
        guard let id = friendActive else { return false }
        do { _ = try await api.call("friendSay", [id, text, to]); return true }
        catch { toast("error", error.localizedDescription.replacingOccurrences(of: "Error: ", with: "")); return false }
    }

    func upload(name: String, mime: String, data: Data, preview: UIImage?) async {
        let image = mime.range(of: "^image/(png|jpeg|jpg|gif|webp)$", options: .regularExpression) != nil
        if data.count > (image ? 20 : 25) * 1024 * 1024 { return toast("error", "\(name) is larger than \(image ? 20 : 25) MB.") }
        let url = "data:\(mime);base64," + data.base64EncodedString()
        do {
            let r = image ? try await api.call("saveImage", [url]) : try await api.call("saveUpload", [name, url])
            guard let path = r as? String else { return }
            if !attachments.contains(where: { $0.path == path }) { attachments.append(Attachment(path: path, name: name, preview: image ? preview : nil)) }
        } catch { toast("error", error.localizedDescription) }
    }
}
