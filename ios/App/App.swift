import UIKit
import WidgetKit

/// Sidekick on iPhone: the pages in web/, kept in the app and shown at app://sidekick/.
@MainActor
enum App {
    static let config = ShellConfig(
        bridge: "sidekickApp",
        host: "sidekick",
        root: "/",
        start: "/index.html",
        background: UIColor(named: "Page") ?? .systemBackground
    )

    static func launched() {
        Prices.register()
        #if DEBUG
        DebugNotes.add("launched \(ProcessInfo.processInfo.arguments.dropFirst().joined(separator: " "))")
        WidgetShots.runIfAsked()
        Prices.checkIfAsked()
        #endif
    }

    static func setUp(_ shell: Shell) {
        // The deadlines and the tracked table for the home screen widgets (web/native.js),
        // kept where the widgets can read them.
        shell.other = { type, msg in
            if type == "widget", WidgetState.save(msg) { WidgetCenter.shared.reloadAllTimelines() }
            if type == "livekit", LiveKit.save(msg) { WidgetCenter.shared.reloadTimelines(ofKind: "live") }
            if type == "prices" { Prices.keep(msg) }
        }
        shell.onActive = { Prices.opened() }
    }

    /// A tapped reminder opens the screen it is about: the squad before a deadline,
    /// the forecast once the teams are out.
    static func openedReminder(_ route: String?) { open(route ?? "team") }

    /// A home screen widget tapped: sidekick-widget://open/<screen>.
    static func opened(link: URL) {
        guard link.scheme == "sidekick-widget", link.host == "open",
              let screen = link.pathComponents.first(where: { $0 != "/" }) else { return }
        open(screen)
    }

    private static func open(_ screen: String) {
        guard screen.range(of: "^[a-z]{1,12}$", options: .regularExpression) != nil, let shell = Shell.current else { return }
        // With the page up, it changes screen itself; otherwise it starts on that screen.
        if shell.onAppPage { shell.run("location.hash = '#/\(screen)'") } else { shell.show(config.start + "#/" + screen) }
    }
}
