import SwiftUI
import WidgetKit

/// The home screen widgets' faces: the time to the next deadline, the tracked table,
/// and both side by side. The widgets (ios/Widget) show them; a debug build of the
/// app can also draw them to pictures to look at. The same look as the Android
/// widgets (app/src/main/res/layout/widget_*.xml).
struct WidgetColors {
    let dark: Bool
    var card: Color { dark ? Color(hex: 0x181B1E) : .white }
    var ink: Color { dark ? Color(hex: 0xF1F3F2) : Color(hex: 0x15181A) }
    var muted: Color { dark ? Color(hex: 0x979D9C) : Color(hex: 0x626867) }
    var live: Color { dark ? Color(hex: 0x4ADE80) : Color(hex: 0x12894A) }
    var row: Color { dark ? Color(hex: 0x24282C) : Color(hex: 0xECEEEA) }
    var line: Color { dark ? Color(hex: 0x24282B) : Color(hex: 0xE4E6E2) }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

/// Which gameweek, the time left, and when the deadline is.
struct CountdownFace: View {
    let state: WidgetState?
    let date: Date
    @Environment(\.colorScheme) private var scheme

    private var colors: WidgetColors { WidgetColors(dark: scheme == .dark) }

    var body: some View {
        let next = state?.deadline(after: date)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Mark(colors: colors)
                Text(next.map { "Gameweek \($0.gw)" } ?? "Next deadline")
                    .font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
            }
            Spacer(minLength: 4)
            count(next)
            Text(next.map { CountdownFace.when($0.date, zone: state?.zone ?? "") } ?? "Open Sidekick")
                .font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
                .padding(.top, 4)
            if let next {
                // How much of the week before the deadline has gone.
                let gone = min(1, max(0.03, 1 - next.date.timeIntervalSince(date) / (7 * 86400)))
                GeometryReader { box in
                    ZStack(alignment: .leading) {
                        Capsule().fill(colors.row)
                        Capsule().fill(colors.live).frame(width: box.size.width * gone)
                    }
                }
                .frame(height: 4).padding(.top, 10)
            }
        }
        .lineLimit(1).minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    // "3d 11h" while more than a day is left; inside the last day a clock that runs
    // down by itself to the second, so it is right without being drawn again.
    @ViewBuilder private func count(_ next: WidgetState.Deadline?) -> some View {
        if let next {
            let left = next.date.timeIntervalSince(date)
            if left > 86400 {
                let hours = Int(left / 3600)
                (number("\(hours / 24)") + unit("d") + number(" \(hours % 24)") + unit("h")).kerning(-1)
            } else {
                Text(next.date, style: .timer)
                    .font(.system(size: 32, weight: .heavy)).monospacedDigit().kerning(-0.8)
                    .foregroundStyle(colors.ink)
                    .multilineTextAlignment(.leading)
            }
        } else {
            number("–")
        }
    }

    private func number(_ text: String) -> Text { Text(text).font(.system(size: 36, weight: .heavy)).foregroundColor(colors.ink) }
    private func unit(_ text: String) -> Text { Text(text).font(.system(size: 21, weight: .heavy)).foregroundColor(colors.muted) }

    /// "Sat 9:30 pm", in the zone picked in Settings or the phone's.
    static func when(_ date: Date, zone: String) -> String {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(identifier: zone) ?? .current
        format.dateFormat = "EEE h:mm"
        let day = format.string(from: date)
        format.dateFormat = "a"
        return day + " " + format.string(from: date).lowercased()
    }
}

/// Four managers around you: place, name, total, and on the wide widget this gameweek's points.
struct TableFace: View {
    let state: WidgetState?
    let wide: Bool
    @Environment(\.colorScheme) private var scheme

    private var colors: WidgetColors { WidgetColors(dark: scheme == .dark) }
    private static let number: NumberFormatter = {
        let f = NumberFormatter()
        f.numberStyle = .decimal
        // 1,012: a comma between the thousands, whatever the phone's region.
        f.locale = Locale(identifier: "en_US")
        f.usesGroupingSeparator = true
        return f
    }()

    var body: some View {
        let rows = state?.shown ?? []
        let live = state?.state == "live"
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                Mark(colors: colors).padding(.trailing, 6)
                Text((state?.gw ?? 0) > 0 ? "GW\(state?.gw ?? 0)" : "League")
                Spacer(minLength: 4)
                Text(live ? "● Live" : state?.state == "final" ? "Final" : "").foregroundStyle(live ? colors.live : colors.muted)
            }
            .font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
            .padding(.horizontal, 6).padding(.bottom, 4)
            if rows.isEmpty {
                // On the wide widget the countdown beside it already says to open the app.
                Text(wide ? "" : state == nil ? "Open Sidekick to set up" : "Open Sidekick")
                    .font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ForEach(0..<4, id: \.self) { i in
                    if i < rows.count { line(rows[i].place, rows[i].row, live: live) } else { Color.clear.frame(maxHeight: .infinity) }
                }
            }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func line(_ place: Int, _ row: WidgetState.Row, live: Bool) -> some View {
        HStack(spacing: 0) {
            Text("\(place)").font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
                .frame(width: 18, alignment: .leading)
            Text(row.name).font(.system(size: 14, weight: .medium)).foregroundStyle(colors.ink)
                .truncationMode(.tail)
            Spacer(minLength: 4)
            Text(TableFace.number.string(from: NSNumber(value: row.total)) ?? "\(row.total)")
                .font(.system(size: 14, weight: .heavy)).monospacedDigit().foregroundStyle(colors.ink)
                .layoutPriority(1)
            if wide {
                Text("\(row.gw)").font(.system(size: 13, weight: .medium)).monospacedDigit()
                    .foregroundStyle(colors.live)
                    .frame(width: 34, alignment: .trailing)
                    .layoutPriority(1)
            }
        }
        .padding(.horizontal, 6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(row.me ? colors.row : .clear, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(place), \(row.name), \(row.total) points")
    }
}

/// The countdown and the table side by side, with a hairline between.
struct WideFace: View {
    let state: WidgetState?
    let date: Date
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        HStack(spacing: 0) {
            CountdownFace(state: state, date: date).frame(width: 118)
            Rectangle().fill(WidgetColors(dark: scheme == .dark).line).frame(width: 1).padding(.horizontal, 10)
            TableFace(state: state, wide: true)
        }
    }
}

/// The app's shirt, small and in its green, before a widget's heading.
struct Mark: View {
    let colors: WidgetColors
    var body: some View {
        Image(systemName: "tshirt.fill").font(.system(size: 11, weight: .semibold)).foregroundStyle(colors.live)
            .accessibilityHidden(true)
    }
}

/// The Lock Screen deadline: a line of words beside the clock, or a small block of three lines.
/// Drawn in the phone's own Lock Screen colours, so no card and no colours of its own.
struct LockFace: View {
    let state: WidgetState?
    let date: Date
    let inline: Bool

    var body: some View {
        let next = state?.deadline(after: date)
        if inline {
            if let next { Text("GW\(next.gw) · \(LockFace.left(next.date, from: date))") } else { Text("Sidekick") }
        } else {
            VStack(alignment: .leading, spacing: 1) {
                Label(next.map { "GW\($0.gw) deadline" } ?? "Next deadline", systemImage: "tshirt.fill")
                    .font(.system(size: 13, weight: .semibold)).labelStyle(.titleAndIcon)
                if let next {
                    if next.date.timeIntervalSince(date) > 86400 {
                        Text(LockFace.left(next.date, from: date)).font(.system(size: 24, weight: .heavy)).monospacedDigit()
                    } else {
                        Text(next.date, style: .timer).font(.system(size: 22, weight: .heavy)).monospacedDigit()
                    }
                    Text(CountdownFace.when(next.date, zone: state?.zone ?? "")).font(.system(size: 13, weight: .medium)).opacity(0.75)
                } else {
                    Text("Open Sidekick").font(.system(size: 15, weight: .semibold))
                }
            }
            .lineLimit(1).minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }

    /// "3d 11h", or "5h 42m" in the last day.
    static func left(_ deadline: Date, from now: Date) -> String {
        let mins = max(0, Int(deadline.timeIntervalSince(now) / 60))
        return mins >= 1440 ? "\(mins / 1440)d \(mins % 1440 / 60)h" : "\(mins / 60)h \(mins % 60)m"
    }
}
