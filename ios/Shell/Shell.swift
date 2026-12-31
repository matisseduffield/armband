import UIKit
import WebKit
import UserNotifications

/// Where the app's pages live and how they talk to it. App.swift fills one in.
struct ShellConfig {
    /// The object pages talk to: `window.<bridge>.postMessage(json)`.
    let bridge: String
    /// Where the bundled pages appear to live: app://<host><root>...
    let host: String
    let root: String
    /// The first page.
    let start: String
    let background: UIColor
}

/// Shows the app's own bundled pages in a web view and gives them a few things
/// a page can't do alone: haptics, notifications, the bars' colours.
final class Shell: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    static let scheme = "app"
    static private(set) weak var current: Shell?

    let config: ShellConfig
    private(set) var web: WKWebView!
    /// The app is in front again.
    var onActive: () -> Void = {}
    /// Scripts to run before each page's own.
    var scripts: [String] = []
    /// Answers a page needs before it can carry on: `prompt('shell:<what>')`.
    var answer: (String) -> String? = { _ in nil }
    /// A message from a page that the shell itself doesn't handle.
    var other: (String, [String: Any]) -> Void = { _, _ in }
    private var first: String?
    private let tick = UISelectionFeedbackGenerator()
    private let tap = UIImpactFeedbackGenerator(style: .light)
    private let note = UINotificationFeedbackGenerator()

    init(config: ShellConfig) {
        self.config = config
        super.init(nibName: nil, bundle: nil)
        Shell.current = self
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    func url(_ path: String) -> URL { URL(string: "\(Shell.scheme)://\(config.host)\(path)")! }

    /// Opens a page of the app, now or as the first page if nothing is up yet.
    func show(_ path: String) {
        if isViewLoaded { web.load(URLRequest(url: url(path))) } else { first = path }
    }


    // MARK: Screen

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = config.background

        let setup = WKWebViewConfiguration()
        setup.setURLSchemeHandler(Pages(config: config), forURLScheme: Shell.scheme)
        setup.dataDetectorTypes = []
        let content = setup.userContentController
        content.add(self, name: "shell")
        let bridge = """
        (() => {
          const out = window.webkit.messageHandlers.shell;
          window.\(config.bridge) = { postMessage: s => out.postMessage(String(s)), onmessage: null };
        })();
        """
        pageScripts = [bridge, Shell.feel] + scripts
        #if DEBUG
        pageScripts.insert(Shell.tell, at: 1)
        // For the simulator run: -seedStorage leaves a kept copy of the storage, which
        // every start after it puts back.
        if ProcessInfo.processInfo.arguments.contains("-seedStorage") { try? Data(#"{"probe":"1"}"#.utf8).write(to: Shell.storageFile, options: .atomic) }
        // Which of the scripts a page gets to.
        pageScripts = [Shell.mark("scripts start")] + pageScripts.enumerated().map { $1 + Shell.mark("script \($0) done") }
        #endif
        addScripts(to: content)

        web = WKWebView(frame: view.bounds, configuration: setup)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = config.background
        web.scrollView.backgroundColor = config.background
        // The pages keep clear of the notch and home bar themselves.
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsBackForwardNavigationGestures = true
        web.allowsLinkPreview = false
        #if DEBUG
        web.isInspectable = true
        #endif
        view.addSubview(web)
        web.load(URLRequest(url: url(first ?? config.start)))
        #if DEBUG
        DebugNotes.add("opening \(first ?? config.start)")
        #endif

        // The phone's text size changed in Settings: pages from now on, and the one up.
        registerForTraitChanges([UITraitPreferredContentSizeCategory.self]) { (shell: Shell, _: UITraitCollection) in
            shell.addScripts(to: shell.web.configuration.userContentController)
            shell.run(Shell.textSize())
        }

        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(resigned), name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(active), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    private var pageScripts: [String] = []

    /// Every page's scripts, put in again whole when the text size or the kept storage changes.
    private func addScripts(to content: WKUserContentController) {
        content.removeAllUserScripts()
        for source in [Shell.restore()] + pageScripts + [Shell.textSize()] where !source.isEmpty {
            content.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
    }

    /// The phone's text size (Settings, Display & Brightness, Text Size), as the Android
    /// app follows its font size: the pages' text grows or shrinks with it and the layout
    /// stays. As a percentage of the usual size, the body text's 17 points.
    static func textSize() -> String {
        let body = UIFont.preferredFont(forTextStyle: .body).pointSize
        let percent = min(200, max(80, Int((body / 17 * 100).rounded())))
        return "document.documentElement.style.setProperty('-webkit-text-size-adjust', '\(percent)%');"
    }

    /// What makes the pages sit like an app: no pinch or double-tap zoom, no
    /// long-press menus or text selection outside fields, and nothing showing
    /// through behind the clock when a page scrolls.
    private static let feel = #"""
    (() => {
      const style = document.createElement('style');
      style.textContent =
        '*{-webkit-touch-callout:none}' +
        'body{-webkit-user-select:none;user-select:none}' +
        'input,textarea,[contenteditable]{-webkit-user-select:text;user-select:text}' +
        'a,img{-webkit-user-drag:none}' +
        'body::before{content:"";position:fixed;top:0;left:0;right:0;height:env(safe-area-inset-top,0px);background:inherit;z-index:9;pointer-events:none}';
      document.documentElement.appendChild(style);
      const fix = () => {
        const meta = document.querySelector('meta[name="viewport"]');
        if (meta && !/user-scalable/.test(meta.content)) meta.content += ',maximum-scale=1,user-scalable=no';
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fix); else fix();
    })();
    """#

    #if DEBUG
    /// Debug builds only: a page's errors, and what it has drawn a few seconds in, are
    /// noted (DebugNotes below) for the simulator run (.github/workflows/ios.yml) to read.
    private static let tell = #"""
    (() => {
      const out = window.webkit.messageHandlers.shell;
      const say = t => { try { out.postMessage(JSON.stringify({ type: 'log', text: String(t).slice(0, 400) })); } catch (e) {} };
      addEventListener('error', e => say('error: ' + e.message + ' ' + (e.filename || '') + ':' + e.lineno));
      addEventListener('unhandledrejection', e => say('rejection: ' + ((e.reason && e.reason.message) || e.reason)));
      const was = console.error;
      console.error = (...a) => { say('console.error: ' + a.join(' ')); was.apply(console, a); };
      addEventListener('DOMContentLoaded', () => say('loaded ' + location.href));
      // What the page has drawn a few seconds after it loaded (a slow simulator can take that long to load it).
      addEventListener('DOMContentLoaded', () => setTimeout(() => { const v = document.getElementById('view'); say('after 4s: ' + location.href + ', drawn ' + (v ? v.innerHTML.length : -1) + ' characters, stored ' + localStorage.length + ', App ' + typeof window.App); }, 4000));
    })();
    """#

    private static func mark(_ text: String) -> String {
        ";(() => { try { window.webkit.messageHandlers.shell.postMessage(JSON.stringify({ type: 'log', text: '\(text)' })); } catch (e) {} })();"
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { DebugNotes.add("started \(webView.url?.absoluteString ?? "")") }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { DebugNotes.add("committed \(webView.url?.absoluteString ?? "")") }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { DebugNotes.add("finished \(webView.url?.absoluteString ?? "")") }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { DebugNotes.add("failed \(error.localizedDescription)") }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { DebugNotes.add("failed to start \(error.localizedDescription)") }
    #endif

    @objc private func active() { onActive() }
    @objc private func resigned() { keepStorage() }

    // MARK: Messages

    /// To the page: arrives as `<bridge>.onmessage({ data: json })`.
    func send(_ message: [String: Any]) {
        guard isViewLoaded,
              let json = try? JSONSerialization.data(withJSONObject: message),
              let text = String(data: json, encoding: .utf8),
              let quoted = try? JSONSerialization.data(withJSONObject: text, options: .fragmentsAllowed),
              let literal = String(data: quoted, encoding: .utf8) else { return }
        run("(() => { const a = window.\(config.bridge); if (a && typeof a.onmessage === 'function') a.onmessage({ data: \(literal) }); })()")
    }

    /// Runs a line of script in the page.
    func run(_ script: String) {
        guard isViewLoaded else { return }
        web.evaluateJavaScript(script, completionHandler: nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        #if DEBUG
        // A note is kept whatever the web view says its address is at that moment.
        if let text = message.body as? String, text.hasPrefix("{\"type\":\"log\""),
           let data = text.data(using: .utf8), let msg = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
            return DebugNotes.add("\(msg["text"] as? String ?? "") [\(web.url?.scheme ?? "no address")]")
        }
        #endif
        // Only the app's own pages are ever the main frame: anything else opens in Safari.
        guard message.frameInfo.isMainFrame, web.url?.scheme == Shell.scheme,
              let text = message.body as? String, let data = text.data(using: .utf8),
              let msg = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let type = msg["type"] as? String else { return }
        switch type {
        case "hello":
            // The version is for Settings; whether notifications are allowed is for the deadline reminders.
            Notices.allowed { [weak self] allowed in
                self?.send([
                    "type": "info",
                    "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
                    "notifications": allowed,
                    "signin": true,
                    "kept": FplSession.entry,
                    "pictures": true,
                ])
            }
        case "share":
            // The phone's share sheet, for the invite link or the report.
            // With a picture the page drew (the report), the picture alone.
            var items: [Any] = [String((msg["text"] as? String ?? "").prefix(600))]
            if let url = msg["image"] as? String, url.hasPrefix("data:image/png;base64,"),
               let data = Data(base64Encoded: String(url.dropFirst("data:image/png;base64,".count))), data.count < 8_000_000,
               let picture = UIImage(data: data) {
                items = [picture]
            }
            let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
            if let title = msg["title"] as? String { sheet.setValue(title, forKey: "subject") }
            sheet.popoverPresentationController?.sourceView = view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 80, width: 1, height: 1)
            if presentedViewController == nil { present(sheet, animated: true) }
        case "signin":
            // Set-up without a link: FPL's own site to sign in on. The page hears the team number,
            // 0 for an account with no team yet, or nothing if the screen was closed (SignIn.swift).
            if presentedViewController == nil, !FplSession.held {
                FplSession.hold { [weak self] in
                    guard let self, self.presentedViewController == nil else { FplSession.held = false; return }
                    self.present(SignIn { [weak self] entry, team in
                        self?.send(["type": "signedin", "entry": entry.map { $0 as Any } ?? NSNull(), "kept": FplSession.entry > 0])
                        if let team { self?.send(["type": "myteam", "team": team]) }
                    }, animated: true)
                }
            }
        case "myteam":
            // The person's own team as it stands, through the kept sign-in (FplSession in SignIn.swift).
            FplSession.team(in: view) { [weak self] result in
                self?.send(result.hasPrefix("{") ? ["type": "myteam", "team": result] : ["type": "myteam", "error": result])
            }
        case "signout":
            FplSession.forget()
            send(["type": "signedout"])
        case "clip":
            // Set-up's Paste button. Only on a tap (iOS asks the person each time); the page's
            // own quiet look at the clipboard is an Android thing and is passed over here.
            if msg["quiet"] as? Bool != true {
                send(["type": "clip", "text": String((UIPasteboard.general.string ?? "").prefix(600)), "quiet": false])
            }
        case "haptic":
            // A light tap by default, a tick for a small change, and the phone's own "done" and "no".
            switch msg["kind"] as? String {
            case "tick": tick.selectionChanged()
            case "ok": note.notificationOccurred(.success)
            case "no": note.notificationOccurred(.error)
            default: tap.impactOccurred()
            }
        case "askNotifications":
            Notices.ask { [weak self] allowed in self?.send(["type": "notifications", "allowed": allowed]) }
        case "notify":
            Notices.replace(msg["items"] as? [[String: Any]] ?? [])
        case "openSettings":
            if let settings = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(settings) }
        case "theme":
            // Light or dark as picked in Settings; the bars and the page follow it.
            let mode = msg["mode"] as? String
            view.window?.overrideUserInterfaceStyle = mode == "light" ? .light : mode == "dark" ? .dark : .unspecified
        #if DEBUG
        case "log":
            DebugNotes.add(msg["text"] as? String ?? "")
        #endif
        default:
            other(type, msg)
        }
    }

    // MARK: Leaving the app's pages

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        if url.scheme == Shell.scheme || url.scheme == "about" { return decisionHandler(.allow) }
        if let frame = navigationAction.targetFrame, !frame.isMainFrame { return decisionHandler(.allow) }
        leave(to: url)
        decisionHandler(.cancel)
    }

    /// Opens a link outside the app, in Safari.
    private func leave(to url: URL) {
        guard url.scheme == "https" else { return }
        UIApplication.shared.open(url)
    }

    /// iOS ended the page's process to free memory: start the page again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        #if DEBUG
        DebugNotes.add("its process ended, starting it again")
        #endif
        if webView.url == nil { webView.load(URLRequest(url: url(config.start))) } else { webView.reload() }
    }

    // MARK: Answers for a page

    // The pages never ask for typed text this way, so prompt() is how one gets
    // an answer from the app without waiting for a message back.
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        #if DEBUG
        DebugNotes.add("asked \(prompt), main frame \(frame.isMainFrame), address \(webView.url?.absoluteString ?? "none")")
        #endif
        guard frame.isMainFrame, webView.url?.scheme == Shell.scheme, prompt.hasPrefix("shell:") else { return completionHandler(nil) }
        completionHandler(answer(String(prompt.dropFirst(6))))
    }

    // MARK: Keeping what the pages store

    // Pages keep their data in web storage, which iOS may clear when the phone
    // runs short of space. A copy goes in the app's own files, which are in the
    // phone's backup, and is put back if the storage is ever found empty.
    private static var storageFile: URL {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent("storage.json")
    }

    // Put back by a page that finds its storage empty. The copy rides in the script
    // itself, so the page never waits on the app for it before it can start: a page
    // that asked with prompt() stayed empty the second time the app was opened.
    private static func restore() -> String {
        guard let saved = kept(),
              let quoted = try? JSONSerialization.data(withJSONObject: saved, options: .fragmentsAllowed),
              let literal = String(data: quoted, encoding: .utf8) else { return "" }
        return "(() => { try { if (!localStorage.length) { const s = JSON.parse(\(literal)); for (const k in s) localStorage.setItem(k, s[k]); } } catch (e) {} })();"
    }

    private static func kept() -> String? {
        guard let saved = try? String(contentsOf: storageFile, encoding: .utf8), saved.hasPrefix("{"), saved.count > 2 else { return nil }
        return saved
    }

    /// One of the app's own pages is up, or on its way.
    var onAppPage: Bool { isViewLoaded && web.url?.scheme == Shell.scheme }

    func keepStorage() {
        guard isViewLoaded, web.url?.scheme == Shell.scheme else { return }
        web.evaluateJavaScript("JSON.stringify(localStorage)") { [weak self] value, _ in
            guard let text = value as? String, text.hasPrefix("{"), let data = text.data(using: .utf8) else { return }
            // Empty storage never replaces a copy that has something in it.
            if text.count <= 2, Shell.kept() != nil { return }
            try? data.write(to: Shell.storageFile, options: .atomic)
            // The next page to start gets this copy, not the one from when the app opened.
            if let self { self.addScripts(to: self.web.configuration.userContentController) }
        }
    }
}

/// Serves the bundled web folder to the web view.
final class Pages: NSObject, WKURLSchemeHandler {
    private let config: ShellConfig
    private let folder: URL
    // The kinds of file in the bundled folder (web/).
    private static let types = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
        "png": "image/png", "woff2": "font/woff2", "txt": "text/plain; charset=utf-8", "json": "application/json",
    ]

    init(config: ShellConfig) {
        self.config = config
        folder = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true).standardizedFileURL
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let file = file(for: url.path), let data = try? Data(contentsOf: file) else {
            #if DEBUG
            DebugNotes.add("no file for \(task.request.url?.absoluteString ?? "")")
            #endif
            return task.didFailWithError(URLError(.fileDoesNotExist))
        }
        #if DEBUG
        DebugNotes.add("file \(url.path) \(data.count)")
        #endif
        let type = Pages.types[file.pathExtension.lowercased()] ?? "application/octet-stream"
        let headers = ["Content-Type": type, "Content-Length": String(data.count), "Cache-Control": "no-cache"]
        guard let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) else {
            return task.didFailWithError(URLError(.badServerResponse))
        }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func file(for path: String) -> URL? {
        guard path.hasPrefix(config.root) else { return nil }
        var rest = String(path.dropFirst(config.root.count))
        if rest.isEmpty || rest.hasSuffix("/") { rest += "index.html" }
        let file = folder.appendingPathComponent(rest).standardizedFileURL
        var isFolder: ObjCBool = false
        if file.path.hasPrefix(folder.path + "/"), FileManager.default.fileExists(atPath: file.path, isDirectory: &isFolder), !isFolder.boolValue { return file }
        return nil
    }
}

#if DEBUG
/// Debug builds only: what the shell and its pages did, one line each, in Documents/page.log,
/// where the simulator run (.github/workflows/ios.yml) can read it.
enum DebugNotes {
    private static let file = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("page.log")
    private static let queue = DispatchQueue(label: "notes")

    static func add(_ text: String) {
        let line = String(format: "%.3f page: %@\n", Date().timeIntervalSince1970.truncatingRemainder(dividingBy: 1000), text)
        queue.async {
            guard let data = line.data(using: .utf8) else { return }
            if let handle = try? FileHandle(forWritingTo: file) { handle.seekToEndOfFile(); handle.write(data); try? handle.close() }
            else { try? data.write(to: file) }
        }
    }
}
#endif

/// Notifications the phone shows by itself at a set time. No server involved.
enum Notices {
    static func allowed(_ done: @escaping (Bool) -> Void) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let status = settings.authorizationStatus
            DispatchQueue.main.async { done(status == .authorized || status == .provisional) }
        }
    }

    static func ask(_ done: @escaping (Bool) -> Void) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { allowed, _ in
            DispatchQueue.main.async { done(allowed) }
        }
    }

    /// Swaps every reminder waiting for these: [{ id, at (ms), title, body }]. The price alert is
    /// set by itself (Prices.swift) and stays. iOS keeps at most 64 per app, so only the soonest go in.
    static func replace(_ items: [[String: Any]], limit: Int = 60) {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { waiting in
            center.removePendingNotificationRequests(withIdentifiers: waiting.map(\.identifier).filter { $0 != Prices.id })
            add(items, limit: limit, to: center)
        }
    }

    private static func add(_ items: [[String: Any]], limit: Int, to center: UNUserNotificationCenter) {
        let now = Date().timeIntervalSince1970 * 1000
        let due = items
            .compactMap { item -> (at: Double, item: [String: Any])? in
                guard let at = (item["at"] as? NSNumber)?.doubleValue, at > now else { return nil }
                return (at, item)
            }
            .sorted { $0.at < $1.at }
            .prefix(limit)
        for (at, item) in due {
            let content = UNMutableNotificationContent()
            content.title = item["title"] as? String ?? ""
            content.body = item["body"] as? String ?? ""
            content.sound = .default
            if let route = item["route"] as? String { content.userInfo = ["route": route] }
            let when = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: Date(timeIntervalSince1970: at / 1000))
            let id = item["id"] as? String ?? String(Int(at))
            center.add(UNNotificationRequest(identifier: id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: when, repeats: false)))
        }
    }
}

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        App.launched()
        return true
    }

    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let scene = UISceneConfiguration(name: "Default", sessionRole: connectingSceneSession.role)
        scene.delegateClass = SceneDelegate.self
        return scene
    }

    // A reminder that comes due while the app is open isn't shown: they're already here.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let route = response.notification.request.content.userInfo["route"] as? String
        DispatchQueue.main.async { App.openedReminder(route) }
        completionHandler()
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let shell = Shell(config: App.config)
        App.setUp(shell)
        let window = UIWindow(windowScene: scene)
        window.backgroundColor = App.config.background
        window.rootViewController = shell
        window.makeKeyAndVisible()
        self.window = window
        // Opened from a home screen widget.
        if let link = connectionOptions.urlContexts.first?.url { App.opened(link: link) }
    }

    // A home screen widget tapped while the app was running.
    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        if let link = contexts.first?.url { App.opened(link: link) }
    }
}
