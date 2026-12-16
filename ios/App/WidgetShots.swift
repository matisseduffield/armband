#if DEBUG
import SwiftUI

/// Debug builds only: `-widgetShots` draws the home screen widgets' faces to pictures in
/// Documents (light and dark) for the simulator run (ios/shots.sh) to keep:
/// widget-<case>-<kind>-<light|dark>.png.
@MainActor
enum WidgetShots {
    static func runIfAsked() {
        guard ProcessInfo.processInfo.arguments.contains("-widgetShots"),
              let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
        let date = Date()
        let cases: [(String, WidgetState?)] = [
            ("days", .sample(from: date)),
            ("hours", .sample(left: 5 * 3600 + 42 * 60, live: false, from: date)),
            ("new", nil),
        ]
        for (name, state) in cases {
            for dark in [false, true] {
                save(CountdownFace(state: state, date: date), wide: false, dark: dark, to: docs.appendingPathComponent("widget-\(name)-countdown-\(dark ? "dark" : "light").png"))
                save(TableFace(state: state, wide: false), wide: false, dark: dark, to: docs.appendingPathComponent("widget-\(name)-table-\(dark ? "dark" : "light").png"))
                save(WideFace(state: state, date: date), wide: true, dark: dark, to: docs.appendingPathComponent("widget-\(name)-wide-\(dark ? "dark" : "light").png"))
            }
        }
    }

    private static func save(_ face: some View, wide: Bool, dark: Bool, to file: URL) {
        let shown = face
            .padding(16)
            .frame(width: wide ? 364 : 170, height: 170)
            .background(WidgetColors(dark: dark).card, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .padding(24)
            .background(dark ? Color(hex: 0x1B2333) : Color(hex: 0xC9D6EA))
            .environment(\.colorScheme, dark ? .dark : .light)
        let renderer = ImageRenderer(content: shown)
        renderer.scale = 3
        if let png = renderer.uiImage?.pngData() { try? png.write(to: file) }
    }
}
#endif
