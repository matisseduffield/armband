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
/// - Its data store exists only in memory and only for this screen, so the sign-in
///   is gone when the screen closes and the app's own page never shares it.
/// - The bar at the top always shows which site is on screen.
final class SignIn: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private static let fpl = "fantasy.premierleague.com"
    private static let start = URL(string: "https://fantasy.premierleague.com/my-team")!

    /// At the start of each of FPL's pages: tells the app the number in the address of a
    /// "my team" request. Only that number is passed on.
    private static let watch = """
    (() => {
      const say = v => { try { webkit.messageHandlers.signin.postMessage(String(v)); } catch (e) {} };
      const see = u => { const m = String(u).match(/\\/api\\/my-team\\/(\\d{1,9})\\//); if (m) say(m[1]); if (/\\/api\\/me\\/$/.test(String(u).split('?')[0])) say('asked'); };
      const f = window.fetch;
      if (f) window.fetch = function (input) { try { see(input && input.url ? input.url : input); } catch (e) {} return f.apply(this, arguments); };
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url) { try { see(url); } catch (e) {} return open.apply(this, arguments); };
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
    /// The team number, 0 for an account with no team yet, or nil if the screen was closed.
    private let done: (Int?) -> Void
    private var finished = false
    private var wentToSignIn = false
    private var nudged = false

    init(done: @escaping (Int?) -> Void) {
        self.done = done
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }
    required init?(coder: NSCoder) { fatalError("made in code") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addUserScript(WKUserScript(source: SignIn.watch, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(self, name: "signin")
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
        dismiss(animated: true) { [done] in done(entry) }
    }

    private func onFPL() -> Bool { web.url?.host == SignIn.fpl }
    private func ask() { if !finished, onFPL() { web.evaluateJavaScript(SignIn.who, completionHandler: nil) } }

    // The bar follows the page: the person always sees whose site they are typing into.
    private func shown() {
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
