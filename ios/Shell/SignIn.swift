import UIKit
import WebKit

/// Set-up without a link: the person signs in on FPL's own website, shown here,
/// and Sidekick learns one thing from it, the number of their team.
///
/// - It shows FPL's pages as they are. Nothing is typed for the person and what
///   they type is never read: no script here looks at a form, a cookie or a token.
/// - The team number comes from FPL itself: the address of the "my team" request
///   FPL's page makes for whoever is signed in (/api/my-team/<number>/), FPL's
///   answer to "who am I" (/api/me/) asked by the page, or the Points link in its menu.
/// - It signs in inside a data store of its own (FplSession.store), never the app page's.
///   The sign-in is kept there so Sidekick can show the person's own team as it stands
///   for the coming gameweek; Sign out in Settings deletes the store.
/// - The bar at the top always shows which site is on screen.
final class SignIn: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private static let fpl = "fantasy.premierleague.com"
    private static let start = URL(string: "https://fantasy.premierleague.com/my-team")!

    /// At the start of each of FPL's pages: tells the app the number in the address of a
    /// "my team" request. Only that number is passed on.
    private static let watch = """
    (() => {
      const say = v => { try { webkit.messageHandlers.signin.postMessage(String(v)); } catch (e) {} };
      const see = u => { const m = String(u).match(/\\/api\\/my-team\\/(\\d{1,9})\\//); if (m) say(m[1]); if (/\\/api\\/me\\/$/.test(String(u).split('?')[0])) say('asked'); return !!m; };
      // FPL's answer about the team as it stands is passed on as well (FplSession.hook does only that).
      const team = t => { try { webkit.messageHandlers.team.postMessage(String(t)); } catch (e) {} };
      const f = window.fetch;
      if (f) window.fetch = function (input) { let mine = false; try { mine = see(input && input.url ? input.url : input); } catch (e) {} const p = f.apply(this, arguments); if (mine) p.then(r => r.ok && r.clone().text().then(team)).catch(() => {}); return p; };
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url) { try { if (see(url)) this.addEventListener('load', () => { if (this.status === 200) team(this.responseText); }); } catch (e) {} return open.apply(this, arguments); };
    })();
    """
    /// Asked inside FPL's page, so the page's own sign-in answers it.
    private static let who = """
    (async () => {
      const say = v => { try { webkit.messageHandlers.signin.postMessage(String(v)); } catch (e) {} };
      try {
        const link = [...document.querySelectorAll('nav a[href*="/entry/"], header a[href*="/entry/"]')].map(a => (a.getAttribute('href') || '').match(/\\/entry\\/(\\d{1,9})\\/event\\/\\d+/)).find(Boolean);
        if (link) return say(link[1]);
        const r = await fetch('/api/me/', { credentials: 'include' });
        const j = await r.json();
        if (j && j.player) say(j.player.entry ? j.player.entry : 'none');
      } catch (e) {}
    })()
    """

    private var web: WKWebView!
    private let site = UILabel()
    /// The team number, 0 for an account with no team yet, or nil if the screen was closed; and FPL's answer for the team, if seen.
    private let done: (Int?, String?) -> Void
    private var team: String?
    private var finished = false
    private var wentToSignIn = false
    private var nudged = false

    init(done: @escaping (Int?, String?) -> Void) {
        self.done = done
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }
    required init?(coder: NSCoder) { fatalError("made in code") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        let config = WKWebViewConfiguration()
        config.websiteDataStore = FplSession.store
        config.userContentController.addUserScript(WKUserScript(source: SignIn.watch, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(self, name: "signin")
        config.userContentController.add(self, name: "team")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self

        site.text = SignIn.fpl
        site.font = .systemFont(ofSize: 14)
        site.textColor = .secondaryLabel
        let close = UIButton(type: .system)
        close.setTitle("Close", for: .normal)
        close.titleLabel?.font = .systemFont(ofSize: 15, weight: .semibold)
        close.addTarget(self, action: #selector(closed), for: .touchUpInside)
        let bar = UIStackView(arrangedSubviews: [site, close])
        bar.axis = .horizontal
        bar.isLayoutMarginsRelativeArrangement = true
        bar.layoutMargins = UIEdgeInsets(top: 4, left: 18, bottom: 4, right: 18)
        close.setContentHuggingPriority(.required, for: .horizontal)

        let stack = UIStackView(arrangedSubviews: [bar, web])
        stack.axis = .vertical
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            stack.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        web.load(URLRequest(url: SignIn.start))
    }

    @objc private func closed() { finish(nil) }

    private func finish(_ entry: Int?) {
        guard !finished else { return }
        finished = true
        web.stopLoading()
        web.configuration.userContentController.removeScriptMessageHandler(forName: "signin")
        web.configuration.userContentController.removeScriptMessageHandler(forName: "team")
        if let entry, entry > 0 { FplSession.entry = entry } else if entry == 0 { FplSession.forget() }
        // FPL's page ends here: left running while the screen closes, it can go on to sign out (see FplSession).
        web.load(URLRequest(url: URL(string: "about:blank")!))
        FplSession.held = false
        dismiss(animated: true) { [done, team] in done(entry, team) }
    }

    private func onFPL() -> Bool { web.url?.host == SignIn.fpl }
    private func ask() { if !finished, onFPL() { web.evaluateJavaScript(SignIn.who, completionHandler: nil) } }

    // The bar follows the page: the person always sees whose site they are typing into.
    private func shown() {
        guard !finished else { return }
        let host = web.url?.host ?? ""
        site.text = host
        if !host.isEmpty, host != SignIn.fpl { wentToSignIn = true }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { shown() }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { shown(); ask() }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // Nothing but secure pages.
        let scheme = navigationAction.request.url?.scheme
        decisionHandler(scheme == "https" || scheme == "about" ? .allow : .cancel)
    }

    // Only FPL's own site, in the main frame, is listened to; and only for a number, "none" or "asked".
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == SignIn.fpl, let text = message.body as? String else { return }
        if message.name == "team" { if text.hasPrefix("{"), text.count < 200_000 { team = text }; return }
        if text == "asked" {
            // FPL's page asking "who am I" after a sign-in: ask the same, and if that says nothing,
            // open My Team once, where FPL's page names the team itself.
            guard wentToSignIn else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [weak self] in
                guard let self, !self.finished, self.onFPL() else { return }
                self.ask()
                if !self.nudged { self.nudged = true; if self.web.url?.path.contains("my-team") != true { self.web.load(URLRequest(url: SignIn.start)) } }
            }
        } else if text == "none" {
            if wentToSignIn { finish(0) }      // an account with no team: it only counts once signed in
        } else if let entry = Int(text), entry > 0 {
            finish(entry)
        }
    }
}

/// The FPL sign-in, kept on this phone so Sidekick can show the person's own team as it
/// stands for the coming gameweek (FPL shows that to the signed-in owner only).
///
/// - It lives in a data store of its own, apart from the app's page. Nothing reads its
///   cookies or tokens, and nothing of it goes anywhere but FPL's own site.
/// - To get the team, a web view nobody sees opens FPL's My Team page in that store.
///   FPL's page asks FPL for the team as it always does, and a script on the page passes
///   on that answer, and only that (the request for /api/my-team/<id>/).
/// - Sign out (Settings) deletes the store.
///
/// How it lasts (FPL's page throws a sign-in away more readily than an app can live with):
/// - The page is opened the way FPL's own app opens it (?webview). As a website it signs out
///   anyone whose "global_sso_id" cookie has gone, though the sign-in itself is good.
/// - FPL's page renews the sign-in every so often, and forgets it if that fails for any reason,
///   a dropped connection included. A script has it forget only when FPL said no.
/// - Nothing cuts a renewal short: FPL would have moved on to the new one already.
enum FplSession {
    private static let id = UUID(uuidString: "5F1D3C2A-8B4E-4C6A-9E21-7A0B5D9C3E11")!
    static var store: WKWebsiteDataStore { WKWebsiteDataStore(forIdentifier: id) }
    static var entry: Int {
        get { UserDefaults.standard.integer(forKey: "fpl.entry") }
        set { UserDefaults.standard.set(newValue, forKey: "fpl.entry") }
    }
    static func forget() {
        UserDefaults.standard.removeObject(forKey: "fpl.entry")
        WKWebsiteDataStore.remove(forIdentifier: id) { _ in }
    }

    /// On the page nobody sees, before FPL's own scripts: says how a renewal of the sign-in goes ("renewing", "renewed",
    /// "refused", or "unsure" if FPL couldn't be reached), and while unsure keeps the page from deleting it ("held").
    static let keep = """
    (() => {
      if (window.__sidekickKeep) return; window.__sidekickKeep = 1;
      const say = t => { try { webkit.messageHandlers.team.postMessage(String(t)); } catch (e) {} };
      let unsure = false;
      const f = window.fetch;
      if (f) window.fetch = function (input) {
        const p = f.apply(this, arguments);
        try {
          const u = String(typeof input === 'string' ? input : (input && (input.url || input.href)) || ''), to = new URL(u, location.href);
          if (to.host === 'account.premierleague.com' && to.pathname === '/as/token') {
            say('renewing');
            p.then(r => { unsure = !r.ok && r.status !== 400 && r.status !== 401; say(r.ok ? 'renewed' : unsure ? 'unsure' : 'refused'); }, () => { unsure = true; say('unsure'); });
          } else if (to.host === location.host && to.pathname.startsWith('/api/')) {
            p.then(r => { if (r.status === 401 || r.status === 403) unsure = !/json/.test(r.headers.get('content-type') || ''); }, () => {});
          }
        } catch (e) {}
        return p;
      };
      const drop = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (k) {
        if (unsure && String(k).startsWith('oidc.user:')) return say('held');
        return drop.apply(this, arguments);
      };
    })();
    """

    static let hook = """
    (() => {
      if (window.__sidekickHook) return; window.__sidekickHook = 1;
      const want = u => { try { return /^\\/api\\/my-team\\/\\d{1,9}\\/?$/.test(new URL(u, location.href).pathname); } catch (e) { return false; } };
      const say = t => { try { webkit.messageHandlers.team.postMessage(String(t)); } catch (e) {} };
      const f = window.fetch;
      if (f) window.fetch = function (input) {
        const p = f.apply(this, arguments);
        try { const u = typeof input === 'string' ? input : (input && input.url) || ''; if (want(u)) p.then(r => r.ok ? r.clone().text().then(say) : say('status:' + (/json/.test(r.headers.get('content-type') || '') ? r.status : 0))).catch(() => {}); } catch (e) {}
        return p;
      };
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (m, u) {
        try { if (want(u)) this.addEventListener('load', () => { say(this.status === 200 ? this.responseText : 'status:' + this.status); }); } catch (e) {}
        return open.apply(this, arguments);
      };
    })();
    """

    private static var running: Fetch?
    /// The sign-in screen is open: it has the store to itself, as two pages renewing at once would undo each other.
    static var held = false

    /// For the sign-in screen: ends a fetch under way, letting a renewal finish first, then runs `open`.
    static func hold(waits: Int = 20, open: @escaping () -> Void) {
        held = true
        if let running, running.renewing, waits > 0 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { hold(waits: waits - 1, open: open) }
            return
        }
        running?.finish("failed")
        open()
    }

    /// The team as it stands: FPL's answer (JSON text), "signin" when FPL wants a fresh sign-in, or "failed".
    static func team(in view: UIView, done: @escaping (String) -> Void) {
        guard entry > 0 else { return done("signin") }
        guard !held else { return done("failed") }
        guard running == nil else { return }
        let f = Fetch(entry: entry) { result in running = nil; done(result) }
        running = f
        f.start(in: view)
    }

    private final class Fetch: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        let entry: Int
        let done: (String) -> Void
        var web: WKWebView?
        var over = false
        var renewing = false
        private var lapsed = false
        private var again = false
        private static let page = URL(string: "https://fantasy.premierleague.com/my-team?webview")!
        init(entry: Int, done: @escaping (String) -> Void) { self.entry = entry; self.done = done }

        func start(in view: UIView) {
            let config = WKWebViewConfiguration()
            config.websiteDataStore = FplSession.store
            config.userContentController.addUserScript(WKUserScript(source: FplSession.keep, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            config.userContentController.addUserScript(WKUserScript(source: FplSession.hook, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            config.userContentController.add(self, name: "team")
            let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1), configuration: config)
            web.alpha = 0
            web.navigationDelegate = self
            view.addSubview(web)
            self.web = web
            web.load(URLRequest(url: Fetch.page))
            DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
                guard let self, self.renewing else { self?.finish("failed"); return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.finish("failed") }
            }
        }

        /// FPL says the sign-in has run out. Its page then tries to sign in by itself, which works while
        /// FPL still knows this phone: a little time for that, before asking the person to.
        private func lapse() {
            guard !lapsed else { return }
            lapsed = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.finish("signin") }
        }

        func finish(_ result: String) {
            guard !over else { return }
            over = true
            web?.stopLoading()
            web?.configuration.userContentController.removeScriptMessageHandler(forName: "team")
            web?.removeFromSuperview()
            web = nil
            done(result)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard let host = webView.url?.host else { return }
            // Sent to the sign-in pages.
            if host != "fantasy.premierleague.com" { return lapse() }
            guard webView.url?.path.contains("/my-team") == true else { return }
            // If FPL's page hasn't asked by itself, the same request with the page's own sign-in.
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
                guard let self, !self.over else { return }
                webView.evaluateJavaScript("(async () => { try { await fetch('/api/my-team/\(self.entry)/', { credentials: 'include' }); } catch (e) {} })()", completionHandler: nil)
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            let scheme = navigationAction.request.url?.scheme
            decisionHandler(scheme == "https" || scheme == "about" ? .allow : .cancel)
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == "fantasy.premierleague.com", let text = message.body as? String else { return }
            if text.hasPrefix("{") { return finish(text) }
            switch text {
            case "renewing": renewing = true
            case "renewed":
                renewing = false
                // Signed in by itself: My Team once more.
                if lapsed, !again {
                    again = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.web?.load(URLRequest(url: Fetch.page)) }
                }
            case "refused": renewing = false; lapse()
            case "unsure": renewing = false
            case "held": finish("failed")
            case "status:401", "status:403": lapse()
            default: break
            }
        }
    }
}
