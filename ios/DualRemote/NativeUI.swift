import UIKit

/// Experimental: Dual with the iPhone's own views instead of the web page. Talks to Dual's API directly
/// (the same calls the page makes) and follows its event stream for live updates.
final class DualClient: NSObject, URLSessionDataDelegate {
    let origin: String
    let key: String
    var onEvent: (([String: Any]) -> Void)?
    var onConnected: (() -> Void)?
    private var session: URLSession!
    private var stream: URLSessionDataTask?
    private var buffer = Data()
    private var alive = true
    private var wait: TimeInterval = 1

    init?(link: String) {
        guard let u = URL(string: link), let host = u.host, let port = u.port, let f = u.fragment, f.hasPrefix("t=") else { return nil }
        origin = "http://\(host):\(port)"
        key = String(f.dropFirst(2))
        super.init()
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 60
        session = URLSession(configuration: cfg, delegate: self, delegateQueue: .main)
    }

    func call(_ name: String, _ args: [Any] = [], done: ((Any?) -> Void)? = nil) {
        guard let url = URL(string: "\(origin)/api/\(name)") else { return }
        var r = URLRequest(url: url)
        r.httpMethod = "POST"
        r.setValue(key, forHTTPHeaderField: "X-Dual-Token")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: args)
        URLSession.shared.dataTask(with: r) { data, resp, _ in
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let obj = data.flatMap { try? JSONSerialization.jsonObject(with: $0, options: [.fragmentsAllowed]) }
            DispatchQueue.main.async {
                if code >= 400 || code == 0 {
                    let msg = code == 401 ? "This iPhone isn't paired anymore. Scan the QR code again."
                        : code == 0 ? "Can't reach Dual on your PC." : ((obj as? [String: Any])?["error"] as? String ?? "Something went wrong.")
                    NotificationCenter.default.post(name: .dualToast, object: msg)
                    return
                }
                done?(obj)
            }
        }.resume()
    }

    func follow() {
        guard alive, let url = URL(string: "\(origin)/api/events?t=\(key)") else { return }
        buffer = Data()
        var r = URLRequest(url: url)
        r.timeoutInterval = 60 // Dual pings every 20 s
        stream = session.dataTask(with: r)
        stream?.resume()
    }

    func stop() { alive = false; stream?.cancel(); session.invalidateAndCancel() }

    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        let ok = (response as? HTTPURLResponse)?.statusCode == 200
        if ok { wait = 1; onConnected?() }
        completionHandler(ok ? .allow : .cancel)
    }

    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        buffer.append(data)
        while let nl = buffer.firstIndex(of: 0x0A) {
            let line = buffer[buffer.startIndex..<nl]
            buffer.removeSubrange(buffer.startIndex...nl)
            guard let s = String(data: line, encoding: .utf8), s.hasPrefix("data:") else { continue }
            if let d = s.dropFirst(5).trimmingCharacters(in: .whitespaces).data(using: .utf8),
               let ev = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { onEvent?(ev) }
        }
    }

    func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard alive else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.follow() }
        wait = min(wait * 2, 15)
    }
}

extension Notification.Name { static let dualToast = Notification.Name("dualToast") }

// MARK: - chat list

final class NativeChatsController: UITableViewController {
    let client: DualClient
    var sessions: [[String: Any]] = []
    var onClassic: (() -> Void)?
    var onStatus: (([[String: Any]]) -> Void)?
    weak var openChat: NativeChatController?

    init(client: DualClient) { self.client = client; super.init(style: .plain) }
    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Dual"
        navigationItem.largeTitleDisplayMode = .always
        tableView.backgroundColor = Theme.bg
        tableView.separatorColor = Theme.border
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "c")
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: "New chat", style: .done, target: self, action: #selector(newChat))
        navigationItem.leftBarButtonItem = UIBarButtonItem(image: UIImage(systemName: "ellipsis.circle"), menu: UIMenu(children: [
            UIAction(title: "Back to the classic view", image: UIImage(systemName: "globe")) { [weak self] _ in self?.onClassic?() },
            UIAction(title: "Refresh", image: UIImage(systemName: "arrow.clockwise")) { [weak self] _ in self?.load() },
        ]))
        refreshControl = UIRefreshControl()
        refreshControl?.addTarget(self, action: #selector(load), for: .valueChanged)
        let foot = UILabel()
        foot.text = "Experimental native view"
        foot.textColor = Theme.text2
        foot.font = .systemFont(ofSize: 12)
        foot.textAlignment = .center
        foot.frame = CGRect(x: 0, y: 0, width: 300, height: 44)
        tableView.tableFooterView = foot

        client.onEvent = { [weak self] ev in self?.event(ev) }
        client.onConnected = { [weak self] in self?.load(); self?.openChat?.reload() }
        client.follow()
        load()
    }

    @objc func load() {
        client.call("init") { [weak self] r in
            self?.refreshControl?.endRefreshing()
            if let s = (r as? [String: Any])?["sessions"] as? [[String: Any]] { self?.set(s) }
        }
    }

    func set(_ s: [[String: Any]]) {
        sessions = s
        tableView.reloadData()
        onStatus?(s)
        openChat?.sessionsChanged(s)
    }

    func event(_ ev: [String: Any]) {
        switch ev["type"] as? String {
        case "sessions": if let s = ev["sessions"] as? [[String: Any]] { set(s) }
        case "message": if let id = ev["sessionId"] as? String, let m = ev["message"] as? [String: Any] { openChat?.message(id, m) }
        case "meta": if let s = ev["session"] as? [String: Any] { openChat?.meta(s) }
        default: break
        }
    }

    @objc func newChat() {
        client.call("create") { [weak self] r in
            if let id = (r as? [String: Any])?["id"] as? String { self?.open(id) }
        }
    }

    func open(_ id: String) {
        let c = NativeChatController(client: client, id: id)
        openChat = c
        navigationController?.pushViewController(c, animated: true)
    }

    override func tableView(_ t: UITableView, numberOfRowsInSection s: Int) -> Int { sessions.count }

    override func tableView(_ t: UITableView, cellForRowAt ip: IndexPath) -> UITableViewCell {
        let s = sessions[ip.row]
        let c = t.dequeueReusableCell(withIdentifier: "c", for: ip)
        var conf = UIListContentConfiguration.subtitleCell()
        conf.text = (s["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "New session"
        conf.textProperties.color = Theme.text
        conf.textProperties.font = .systemFont(ofSize: 16, weight: .medium)
        let running = (s["running"] as? Bool) == true
        let preview = ((s["preview"] as? String) ?? "").replacingOccurrences(of: "\n", with: " ")
        conf.secondaryText = running ? "● Working" : preview
        conf.secondaryTextProperties.color = running ? .systemGreen : Theme.text2
        conf.secondaryTextProperties.numberOfLines = 2
        c.contentConfiguration = conf
        c.backgroundColor = Theme.bg
        c.accessoryType = .disclosureIndicator
        return c
    }

    override func tableView(_ t: UITableView, didSelectRowAt ip: IndexPath) {
        t.deselectRow(at: ip, animated: true)
        if let id = sessions[ip.row]["id"] as? String { open(id) }
    }
}

// MARK: - one chat

final class NativeChatController: UIViewController, UITableViewDataSource, UITableViewDelegate, UITextViewDelegate {
    let client: DualClient
    let id: String
    var messages: [[String: Any]] = []
    var running = false
    var mode = ""
    var target = "both"
    private let table = UITableView(frame: .zero, style: .plain)
    private let input = UITextView()
    private let placeholder = UILabel()
    private let targets = UISegmentedControl(items: ["Both", "Claude", "Codex"])
    private let send = UIButton(type: .system)
    private var inputHeight: NSLayoutConstraint!

    init(client: DualClient, id: String) { self.client = client; self.id = id; super.init(nibName: nil, bundle: nil) }
    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Theme.bg
        navigationItem.largeTitleDisplayMode = .never
        table.backgroundColor = Theme.bg
        table.separatorStyle = .none
        table.dataSource = self
        table.delegate = self
        table.keyboardDismissMode = .interactive // dragging the chat closes the keyboard
        table.register(UITableViewCell.self, forCellReuseIdentifier: "m")
        table.translatesAutoresizingMaskIntoConstraints = false

        let bar = UIView()
        bar.backgroundColor = UIColor(red: 0.1, green: 0.1, blue: 0.1, alpha: 1)
        bar.layer.cornerRadius = 22
        bar.layer.borderWidth = 1
        bar.layer.borderColor = Theme.border.cgColor
        bar.translatesAutoresizingMaskIntoConstraints = false
        input.backgroundColor = .clear
        input.textColor = Theme.text
        input.font = .systemFont(ofSize: 16)
        input.delegate = self
        input.isScrollEnabled = false
        input.translatesAutoresizingMaskIntoConstraints = false
        input.inputAccessoryView = nil
        placeholder.text = "Ask or instruct the agents"
        placeholder.textColor = UIColor(white: 0.4, alpha: 1)
        placeholder.font = .systemFont(ofSize: 16)
        placeholder.translatesAutoresizingMaskIntoConstraints = false
        targets.selectedSegmentIndex = 0
        targets.addAction(UIAction { [weak self] _ in self?.target = ["both", "claude", "codex"][self?.targets.selectedSegmentIndex ?? 0] }, for: .valueChanged)
        targets.translatesAutoresizingMaskIntoConstraints = false
        var sc = UIButton.Configuration.filled()
        sc.image = UIImage(systemName: "arrow.up")
        sc.baseBackgroundColor = .white
        sc.baseForegroundColor = Theme.bg
        sc.cornerStyle = .capsule
        send.configuration = sc
        send.addAction(UIAction { [weak self] _ in self?.sendOrStop() }, for: .touchUpInside)
        send.translatesAutoresizingMaskIntoConstraints = false
        for v in [input, placeholder, targets, send] { bar.addSubview(v) }
        view.addSubview(table)
        view.addSubview(bar)
        inputHeight = input.heightAnchor.constraint(equalToConstant: 38)
        NSLayoutConstraint.activate([
            table.topAnchor.constraint(equalTo: view.topAnchor),
            table.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            table.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            table.bottomAnchor.constraint(equalTo: bar.topAnchor, constant: -6),
            bar.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 10),
            bar.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -10),
            bar.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor, constant: -8),
            input.topAnchor.constraint(equalTo: bar.topAnchor, constant: 8),
            input.leadingAnchor.constraint(equalTo: bar.leadingAnchor, constant: 12),
            input.trailingAnchor.constraint(equalTo: bar.trailingAnchor, constant: -12),
            inputHeight,
            placeholder.leadingAnchor.constraint(equalTo: input.leadingAnchor, constant: 5),
            placeholder.topAnchor.constraint(equalTo: input.topAnchor, constant: 8),
            targets.topAnchor.constraint(equalTo: input.bottomAnchor, constant: 6),
            targets.leadingAnchor.constraint(equalTo: bar.leadingAnchor, constant: 12),
            targets.bottomAnchor.constraint(equalTo: bar.bottomAnchor, constant: -10),
            send.centerYAnchor.constraint(equalTo: targets.centerYAnchor),
            send.trailingAnchor.constraint(equalTo: bar.trailingAnchor, constant: -10),
            send.widthAnchor.constraint(equalToConstant: 40),
            send.heightAnchor.constraint(equalToConstant: 40),
        ])
        reload()
    }

    func reload() {
        client.call("session", [id]) { [weak self] r in
            guard let self = self, let s = r as? [String: Any] else { return }
            self.title = (s["title"] as? String) ?? "Chat"
            self.mode = (s["mode"] as? String) ?? ""
            if let t = s["target"] as? String, let i = ["both", "claude", "codex"].firstIndex(of: t) { self.target = t; self.targets.selectedSegmentIndex = i }
            self.messages = ((s["messages"] as? [[String: Any]]) ?? []).filter(Self.shown)
            self.setRunning((s["running"] as? Bool) == true)
            self.table.reloadData()
            self.scrollToEnd(animated: false)
        }
    }

    static func shown(_ m: [String: Any]) -> Bool { ["user", "claude", "codex"].contains((m["role"] as? String) ?? "") }

    func sessionsChanged(_ s: [[String: Any]]) {
        if let me = s.first(where: { ($0["id"] as? String) == id }) {
            setRunning((me["running"] as? Bool) == true)
            if let t = me["title"] as? String, !t.isEmpty { title = t }
        }
    }

    func meta(_ s: [String: Any]) {
        guard (s["id"] as? String) == id else { return }
        setRunning((s["running"] as? Bool) == true)
        if let t = s["title"] as? String, !t.isEmpty { title = t }
    }

    func message(_ sessionId: String, _ m: [String: Any]) {
        guard sessionId == id, Self.shown(m) else { return }
        let mid = m["id"] as? String
        let atEnd = table.contentOffset.y + table.bounds.height >= table.contentSize.height - 80
        if let i = messages.firstIndex(where: { ($0["id"] as? String) == mid }) {
            messages[i] = m
            UIView.performWithoutAnimation { table.reloadRows(at: [IndexPath(row: i, section: 0)], with: .none) }
        } else {
            messages.append(m)
            table.insertRows(at: [IndexPath(row: messages.count - 1, section: 0)], with: .fade)
        }
        if atEnd { scrollToEnd(animated: true) }
    }

    private func setRunning(_ r: Bool) {
        running = r
        var c = send.configuration
        c?.image = UIImage(systemName: r && input.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "stop.fill" : "arrow.up")
        send.configuration = c
    }

    private func sendOrStop() {
        let text = input.text.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { if running { client.call("stop", [id]) }; return }
        var payload: [String: Any] = ["text": text, "target": target, "attachments": []]
        if !mode.isEmpty { payload["mode"] = mode }
        client.call("send", [id, payload])
        input.text = ""
        textViewDidChange(input)
    }

    func textViewDidChange(_ t: UITextView) {
        placeholder.isHidden = !t.text.isEmpty
        let h = min(max(38, t.sizeThatFits(CGSize(width: t.bounds.width, height: .greatestFiniteMagnitude)).height), 140)
        inputHeight.constant = h
        t.isScrollEnabled = h >= 140
        setRunning(running)
    }

    private func scrollToEnd(animated: Bool) {
        guard !messages.isEmpty else { return }
        table.scrollToRow(at: IndexPath(row: messages.count - 1, section: 0), at: .bottom, animated: animated)
    }

    func tableView(_ t: UITableView, numberOfRowsInSection s: Int) -> Int { messages.count }

    func tableView(_ t: UITableView, cellForRowAt ip: IndexPath) -> UITableViewCell {
        let m = messages[ip.row]
        let c = t.dequeueReusableCell(withIdentifier: "m", for: ip)
        c.backgroundColor = Theme.bg
        c.selectionStyle = .none
        let role = (m["role"] as? String) ?? ""
        let remote = m["remote"] != nil && !(m["remote"] is NSNull)
        var who = role == "user" ? (remote ? "Friend" : "You") : role == "claude" ? "Claude" : "Codex"
        if remote && role != "user" { who = "Friend's " + who }
        if let model = m["model"] as? String, !model.isEmpty, role != "user" { who += "  ·  " + model }
        var text = (m["text"] as? String) ?? ""
        let status = (m["status"] as? String) ?? ""
        if text.isEmpty { text = status == "running" ? "Working…" : status == "error" ? "Error: \((m["error"] as? String) ?? "")" : "" }
        var conf = UIListContentConfiguration.subtitleCell()
        conf.text = who
        conf.textProperties.font = .systemFont(ofSize: 13, weight: .semibold)
        conf.textProperties.color = role == "user" ? Theme.text2 : Theme.text
        let opts = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        var body = (try? AttributedString(markdown: text, options: opts)) ?? AttributedString(text)
        body.foregroundColor = Theme.text
        body.font = .systemFont(ofSize: 15.5)
        conf.secondaryAttributedText = NSAttributedString(body)
        conf.textToSecondaryTextVerticalPadding = 6
        conf.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 10, leading: 16, bottom: 10, trailing: 16)
        c.contentConfiguration = conf
        return c
    }
}

// MARK: - container

/// The navigation stack for the native view, plus the status reporting the web view used to do.
final class NativeRoot: UINavigationController {
    let client: DualClient
    let chats: NativeChatsController

    init?(link: String, onClassic: @escaping () -> Void, onStatus: @escaping ([[String: Any]]) -> Void) {
        guard let c = DualClient(link: link) else { return nil }
        client = c
        chats = NativeChatsController(client: c)
        super.init(nibName: nil, bundle: nil)
        chats.onClassic = onClassic
        chats.onStatus = onStatus
        viewControllers = [chats]
        navigationBar.prefersLargeTitles = true
        overrideUserInterfaceStyle = .dark
        let a = UINavigationBarAppearance()
        a.configureWithOpaqueBackground()
        a.backgroundColor = Theme.bg
        a.titleTextAttributes = [.foregroundColor: Theme.text]
        a.largeTitleTextAttributes = [.foregroundColor: Theme.text]
        a.shadowColor = .clear
        navigationBar.standardAppearance = a
        navigationBar.scrollEdgeAppearance = a
        navigationBar.tintColor = .white
        NotificationCenter.default.addObserver(self, selector: #selector(toast(_:)), name: .dualToast, object: nil)
    }
    required init?(coder: NSCoder) { fatalError() }

    func shutdown() { client.stop() }

    @objc private func toast(_ n: Notification) {
        guard let msg = n.object as? String, presentedViewController == nil else { return }
        let a = UIAlertController(title: nil, message: msg, preferredStyle: .alert)
        present(a, animated: true)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) { a.dismiss(animated: true) }
    }
}
