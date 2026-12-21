import UIKit
import WebKit
import UserNotifications
import ObjectiveC

/// Dual Remote for iPhone: scan the QR code from Dual (Settings > Remote), then Dual's own interface opens here.
final class MainViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var web: WKWebView?
    private var origin = ""
    private var pendingChat: String?
    private var running: [String: String] = [:]      // chat id -> title
    private var previews: [String: (String, String)] = [:] // chat id -> (title, preview)
    private var bgTask: UIBackgroundTaskIdentifier = .invalid

    #if DUAL_LIVE_HOST
    // Never put a pairing URL in the container's preferences or app group.
    private var pairingURL: String?
    #else
    private var pairingURL: String? {
        get { UserDefaults.standard.string(forKey: "url") }
        set { UserDefaults.standard.set(newValue, forKey: "url") }
    }
    #endif

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override var childForStatusBarStyle: UIViewController? { native }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Theme.bg
        // for the screenshot job: -open <chat id>, -shot sidebar|activity|settings
        let args = ProcessInfo.processInfo.arguments
        func arg(_ k: String) -> String? { args.firstIndex(of: k).flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil } }
        if let o = arg("-open") { pendingChat = o }
        NativeRoot.shot = arg("-shot")
        if let url = pairingURL {
            if UserDefaults.standard.bool(forKey: "native") { showNative(url) } else { openDual(url) }
        } else { showSetup(nil) }
        if NativeRoot.shot == nil { UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in } }
        NotificationCenter.default.addObserver(self, selector: #selector(wentBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(cameBack), name: UIApplication.willEnterForegroundNotification, object: nil)
    }

    /// Only links made by Dual: http://<address>:<port>/#t=<48 hex characters>
    static func validLink(_ s: String) -> Bool {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.range(of: "^http://[0-9A-Za-z.\\-\\[\\]:]+:[0-9]{2,5}/#t=[0-9a-f]{48}$", options: .regularExpression) != nil
    }

    // MARK: experimental native view

    private var native: NativeRoot?

    private func showNative(_ url: String) {
        clear()
        let open = pendingChat
        pendingChat = nil
        guard let n = NativeRoot(link: url, open: open, onClassic: { [weak self] in
            UserDefaults.standard.set(false, forKey: "native")
            self?.openDual(url)
        }, onRescan: { [weak self] in
            self?.forget(); self?.scan()
        }, onSkyTok: { [weak self] action in
            if let self { SkyTok.handle(action, from: self, mode: .native) }
        }, onStatus: { [weak self] sessions in
            // same running/done tracking the web view reports
            let running = sessions.filter { ($0["running"] as? Bool) == true }.map { ["id": $0["id"] ?? "", "title": $0["title"] ?? "Chat"] }
            let recent = sessions.prefix(30).map { ["id": $0["id"] ?? "", "title": $0["title"] ?? "Chat", "preview": $0["preview"] ?? ""] }
            if let d = try? JSONSerialization.data(withJSONObject: ["running": running, "recent": Array(recent)]), let j = String(data: d, encoding: .utf8) { self?.status(j) }
        }) else { openDual(url); return }
        addChild(n)
        n.view.frame = view.bounds
        n.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(n.view)
        n.didMove(toParent: self)
        native = n
    }

    private func clear() {
        if let n = native { n.shutdown(); n.willMove(toParent: nil); n.view.removeFromSuperview(); n.removeFromParent(); native = nil }
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "dual")
        web?.removeFromSuperview()
        web = nil
        view.subviews.forEach { $0.removeFromSuperview() }
    }

    // MARK: setup screen

    private func showSetup(_ error: String?) {
        clear()
        let title = label("Dual Remote", size: 30, weight: .bold, color: Theme.text)
        let body = label("Control Dual on your PC from here.\n\n1. Connect this iPhone to the same Wi-Fi as the PC (or turn on Tailscale).\n2. On the PC, open Dual → Settings → Remote → Show QR code.\n3. Scan it.", size: 16, weight: .regular, color: Theme.text2)
        let scan = button("Scan QR code", primary: true)
        scan.addAction(UIAction { [weak self] _ in self?.scan() }, for: .touchUpInside)
        let or = label("Or paste the link from Dual:", size: 13, weight: .regular, color: Theme.text2)
        let input = UITextField()
        input.attributedPlaceholder = NSAttributedString(string: "http://192.168.x.x:47822/#t=…", attributes: [.foregroundColor: UIColor(white: 0.4, alpha: 1)])
        input.textColor = Theme.text
        input.backgroundColor = Theme.field
        input.layer.cornerRadius = 14
        input.layer.borderWidth = 1
        input.layer.borderColor = Theme.border.cgColor
        input.autocapitalizationType = .none
        input.autocorrectionType = .no
        input.keyboardType = .URL
        input.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 14, height: 1)); input.leftViewMode = .always
        input.heightAnchor.constraint(equalToConstant: 48).isActive = true
        let go = button("Connect", primary: false)
        go.addAction(UIAction { [weak self, weak input] _ in self?.useLink(input?.text ?? "") }, for: .touchUpInside)

        var items: [UIView] = [title, body]
        if let error = error { items.append(label(error, size: 14, weight: .regular, color: Theme.err)) }
        items += [scan, or, input, go]
        #if DUAL_LIVE_HOST
        let open = button("Open SkyTok", primary: false)
        open.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            self.view.endEditing(true)
            SkyTok.handle(.open, from: self, mode: .native)
        }, for: .touchUpInside)
        let logs = button("Copy logs", primary: false)
        logs.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            SkyTok.handle(.copyLogs, from: self, mode: .native)
        }, for: .touchUpInside)
        let guestActions = UIStackView(arrangedSubviews: [open, logs])
        guestActions.spacing = 10
        guestActions.distribution = .fillEqually
        items.append(guestActions)
        #endif
        let stack = UIStackView(arrangedSubviews: items)
        stack.axis = .vertical
        stack.spacing = 14
        stack.setCustomSpacing(28, after: error == nil ? body : items[2])
        stack.setCustomSpacing(30, after: scan)
        stack.setCustomSpacing(8, after: or)
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 28),
            stack.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -28),
            stack.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
        ])
    }

    private func scan() {
        let s = ScannerViewController()
        s.onCode = { [weak self] code in self?.useLink(code) }
        s.modalPresentationStyle = .fullScreen
        present(s, animated: true)
    }

    private func useLink(_ s: String) {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        guard Self.validLink(t) else { showSetup("That isn't a Dual pairing code. Use the QR code from Dual → Settings → Remote."); return }
        pairingURL = t
        if UserDefaults.standard.bool(forKey: "native") { showNative(t) } else { openDual(t) }
    }

    private func forget() {
        pairingURL = nil
        showSetup(nil)
    }

    // MARK: Dual itself

    private func openDual(_ url: String) {
        clear()
        guard let u = URL(string: url), let host = u.host, let port = u.port else { showSetup(nil); return }
        origin = "http://\(host):\(port)"
        let cfg = WKWebViewConfiguration()
        #if DUAL_LIVE_HOST
        cfg.websiteDataStore = .nonPersistent()
        #endif
        let ucc = WKUserContentController()
        // the page talks to the app through the same small bridge as on Android
        let isPhone = UIDevice.current.userInterfaceIdiom == .phone
        let js = """
        window.DualAndroid = {
          rescan: function () { window.webkit.messageHandlers.dual.postMessage({ t: 'rescan' }); },
          status: function (j) { window.webkit.messageHandlers.dual.postMessage({ t: 'status', j: j }); },
          setNative: function (on) { window.webkit.messageHandlers.dual.postMessage({ t: 'native', on: !!on }); }
        };
        if (\(isPhone)) {
          window.DualAndroid.openSkyTok = function () { window.webkit.messageHandlers.dual.postMessage({ t: 'skytok' }); };
          window.DualAndroid.copySkyTokLogs = function () { window.webkit.messageHandlers.dual.postMessage({ t: 'skytokLogs' }); };
        }
        """
        ucc.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.add(WeakHandler(self), name: "dual")
        cfg.userContentController = ucc
        cfg.allowsInlineMediaPlayback = true
        let w = WKWebView(frame: .zero, configuration: cfg)
        w.navigationDelegate = self
        w.uiDelegate = self
        w.isOpaque = false
        w.backgroundColor = Theme.bg
        w.scrollView.backgroundColor = Theme.bg
        w.scrollView.contentInsetAdjustmentBehavior = .never
        w.scrollView.bounces = false
        w.scrollView.isScrollEnabled = false // Dual scrolls inside the page; the page itself must never slide up
        w.allowsBackForwardNavigationGestures = false
        w.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(w)
        // clear of the notch and home bar; shrinks above the keyboard so the message box stays visible
        NSLayoutConstraint.activate([
            w.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            w.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            w.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            w.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
        ])
        web = w
        w.removeKeyboardBar()
        w.load(URLRequest(url: u))
    }

    private func showOffline(_ url: String) {
        clear()
        let title = label("Can't reach Dual", size: 26, weight: .bold, color: Theme.text)
        let body = label("Check that:\n• Dual is open on your PC\n• Settings → Remote → \"Allow remote control\" is on\n• This iPhone is on the same Wi-Fi as the PC (or Tailscale is on, on both)\n• Dual Remote is allowed on the local network (iPhone Settings → Privacy → Local Network)", size: 16, weight: .regular, color: Theme.text2)
        let retry = button("Try again", primary: true)
        retry.addAction(UIAction { [weak self] _ in self?.openDual(url) }, for: .touchUpInside)
        let rescan = button("Scan a new QR code", primary: false)
        rescan.addAction(UIAction { [weak self] _ in self?.forget() }, for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [title, body, retry, rescan])
        stack.axis = .vertical
        stack.spacing = 12
        stack.setCustomSpacing(26, after: body)
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 28),
            stack.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -28),
            stack.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
        ])
    }

    func openChat(_ id: String) {
        guard id.range(of: "^[A-Za-z0-9_-]{1,80}$", options: .regularExpression) != nil else { return }
        if let n = native { n.open(id) }
        else if let w = web { w.evaluateJavaScript("window.__dualOpen && window.__dualOpen('\(id)')") } else { pendingChat = id }
    }

    // MARK: web view

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        let s = url.absoluteString
        if s.hasPrefix(origin + "/") || s == origin {
            let p = url.path
            let ok = p.isEmpty || p == "/" || p.hasPrefix("/assets/") || p.hasPrefix("/api/") || p.hasPrefix("/files") || p.hasPrefix("/attachments/")
            return decisionHandler(ok ? .allow : .cancel)
        }
        if s == "about:blank" { return decisionHandler(.allow) }
        // links in chats open in Safari, never inside the remote
        if let scheme = url.scheme?.lowercased(), ["http", "https", "mailto"].contains(scheme) { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if let url = pairingURL { showOffline(url) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // target=_blank links
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme), !url.absoluteString.hasPrefix(origin + "/") {
            UIApplication.shared.open(url)
        }
        return nil
    }

    // MARK: messages from the page

    fileprivate func message(_ message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.webView === web,
              let d = message.body as? [String: Any], let t = d["t"] as? String else { return }
        if t == "skytok" || t == "skytokLogs" {
            SkyTok.handle(t == "skytok" ? .open : .copyLogs, from: self, mode: .classic)
            return
        }
        if t == "rescan" { forget(); scan(); return }
        if t == "status", let j = d["j"] as? String { status(j) }
        if t == "native", (d["on"] as? Bool) == true, let url = pairingURL {
            UserDefaults.standard.set(true, forKey: "native")
            showNative(url)
        }
    }

    /// What is running in Dual: {running:[{id,title}], recent:[{id,title,preview}]}. A chat that stops running → "Done".
    private func status(_ json: String) {
        guard let data = json.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        var now: [String: String] = [:]
        for r in (o["running"] as? [[String: Any]]) ?? [] { if let id = r["id"] as? String { now[id] = (r["title"] as? String) ?? "Chat" } }
        for r in (o["recent"] as? [[String: Any]]) ?? [] {
            if let id = r["id"] as? String { previews[id] = ((r["title"] as? String) ?? "Chat", (r["preview"] as? String) ?? "") }
        }
        let active = UIApplication.shared.applicationState == .active
        for (id, title) in running where now[id] == nil && !active { notifyDone(id, title) }
        running = now
        if let c = pendingChat { pendingChat = nil; openChat(c) }
        if running.isEmpty { endBackgroundTime() }
    }

    private func notifyDone(_ id: String, _ fallback: String) {
        let info = previews[id]
        let c = UNMutableNotificationContent()
        c.title = "Done: " + (info?.0 ?? fallback)
        c.body = (info?.1.isEmpty == false) ? info!.1 : "Tap to see the result."
        c.sound = .default
        c.userInfo = ["chat": id]
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "done-" + id, content: c, trigger: nil))
    }

    // iOS stops apps soon after they leave the screen: ask for the most time it allows, so a chat that
    // finishes shortly after you switch away still sends its "Done" notification.
    @objc private func wentBackground() {
        guard !running.isEmpty, bgTask == .invalid else { return }
        bgTask = UIApplication.shared.beginBackgroundTask(withName: "dual-wait") { [weak self] in self?.endBackgroundTime() }
    }
    private func endBackgroundTime() {
        if bgTask != .invalid { UIApplication.shared.endBackgroundTask(bgTask); bgTask = .invalid }
    }
    @objc private func cameBack() {
        endBackgroundTime()
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        // the connection may have been cut while suspended; Dual's page reconnects by itself, but a dead page is reloaded
        if let w = web { w.evaluateJavaScript("typeof window.dual") { r, _ in if (r as? String) != "object" { w.reload() } } }
    }

    // MARK: small view helpers

    private func label(_ s: String, size: CGFloat, weight: UIFont.Weight, color: UIColor) -> UILabel {
        let l = UILabel()
        l.text = s
        l.font = .systemFont(ofSize: size, weight: weight)
        l.textColor = color
        l.numberOfLines = 0
        return l
    }

    private func button(_ title: String, primary: Bool) -> UIButton {
        var c = UIButton.Configuration.filled()
        c.title = title
        c.baseBackgroundColor = primary ? .white : Theme.field
        c.baseForegroundColor = primary ? Theme.bg : Theme.text
        c.cornerStyle = .large
        c.contentInsets = NSDirectionalEdgeInsets(top: 14, leading: 16, bottom: 14, trailing: 16)
        c.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { a in
            var a = a; a.font = .systemFont(ofSize: 16, weight: .semibold); return a
        }
        let b = UIButton(configuration: c)
        if !primary { b.layer.cornerRadius = 14; b.layer.borderWidth = 1; b.layer.borderColor = Theme.border.cgColor }
        return b
    }
}

/// WKUserContentController keeps its handlers strongly; this avoids keeping the screen alive forever.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: MainViewController?
    init(_ t: MainViewController) { target = t }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.message(m) }
}

// MARK: no "∧ ∨ Done" bar above the keyboard

/// iOS shows a form bar (previous / next / Done) above the keyboard for web pages. Dual has its own send
/// button, so the bar only takes space. The bar comes from the web view's content view; give that view a
/// subclass whose inputAccessoryView is nil.
private final class NoKeyboardBar: NSObject {
    @objc var inputAccessoryView: AnyObject? { nil }
}

extension WKWebView {
    func removeKeyboardBar() {
        guard let content = scrollView.subviews.first(where: { String(describing: type(of: $0)).hasPrefix("WKContent") }),
              let base: AnyClass = object_getClass(content) else { return }
        let name = String(cString: class_getName(base)) + "_DualNoBar"
        var cls: AnyClass? = NSClassFromString(name)
        if cls == nil, let made = objc_allocateClassPair(base, name, 0),
           let m = class_getInstanceMethod(NoKeyboardBar.self, #selector(getter: NoKeyboardBar.inputAccessoryView)) {
            class_addMethod(made, #selector(getter: UIResponder.inputAccessoryView), method_getImplementation(m), method_getTypeEncoding(m))
            objc_registerClassPair(made)
            cls = made
        }
        if let cls = cls { object_setClass(content, cls) }
    }
}
