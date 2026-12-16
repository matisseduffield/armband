import SwiftUI
import WidgetKit

/// The home screen widgets' faces: the time to the next deadline, your week, the
/// group race, and head to head. The widgets (ios/Widget) show them; a debug build of the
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

/// A manager's colour from the page's #RRGGBB, or the app's green.
extension WidgetColors {
    func person(_ hex: String?) -> Color {
        guard let hex, hex.hasPrefix("#"), let v = UInt32(hex.dropFirst(), radix: 16) else { return live }
        return Color(hex: v)
    }
    var down: Color { dark ? Color(hex: 0xF08476) : Color(hex: 0xB8402F) }
    var upWash: Color { dark ? Color(hex: 0x1E3A29) : Color(hex: 0xDDF2E5) }
    var downWash: Color { dark ? Color(hex: 0x3D2624) : Color(hex: 0xF6E1DD) }

    static let number: NumberFormatter = {
        let f = NumberFormatter()
        f.numberStyle = .decimal
        // 1,012: a comma between the thousands, whatever the phone's region.
        f.locale = Locale(identifier: "en_US")
        f.usesGroupingSeparator = true
        return f
    }()
    static func total(_ n: Int) -> String { number.string(from: NSNumber(value: n)) ?? "\(n)" }
}

/// The small heading every face starts with: the shirt, a title, and on the right "● Live" or "Final".
struct Heading: View {
    let title: String
    let state: WidgetState?
    let colors: WidgetColors

    var body: some View {
        let live = state?.state == "live"
        HStack(spacing: 6) {
            Mark(colors: colors)
            Text(title).truncationMode(.tail)
            Spacer(minLength: 4)
            Text(live ? "● Live" : state?.state == "final" ? "Final" : "").foregroundStyle(live ? colors.live : colors.muted)
                .layoutPriority(1)
        }
        .font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
        .lineLimit(1)
    }
}

/// A small pill: "▲ 1" green, "▼ 2" red.
struct MovePill: View {
    let by: Int
    let colors: WidgetColors

    var body: some View {
        if by != 0 {
            Text((by > 0 ? "▲ " : "▼ ") + "\(abs(by))")
                .font(.system(size: 12, weight: .bold)).monospacedDigit()
                .foregroundStyle(by > 0 ? colors.live : colors.down)
                .padding(.horizontal, 7).padding(.vertical, 2)
                .background(by > 0 ? colors.upWash : colors.downWash, in: Capsule())
        }
    }
}

/// My week: this gameweek's points large, your place in the group, and how it moved.
struct WeekFace: View {
    let state: WidgetState?
    @Environment(\.colorScheme) private var scheme

    private var colors: WidgetColors { WidgetColors(dark: scheme == .dark) }

    var body: some View {
        let gw = state?.gw ?? 0
        VStack(alignment: .leading, spacing: 0) {
            Heading(title: gw > 0 ? "GW\(gw)" : "My week", state: state, colors: colors)
            Spacer(minLength: 2)
            if let me = state?.me {
                Text("\(me.gw)").font(.system(size: 52, weight: .heavy)).monospacedDigit().kerning(-1.5)
                    .foregroundStyle(colors.ink)
                Text("points").font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
                Spacer(minLength: 4)
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(LiveScore.ordinal(me.place)).font(.system(size: 17, weight: .heavy)).foregroundStyle(colors.ink)
                    Text("of \(me.of)").font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
                    Spacer(minLength: 2)
                    MovePill(by: me.move, colors: colors)
                }
            } else {
                Text("–").font(.system(size: 52, weight: .heavy)).foregroundStyle(colors.ink)
                Text("Open Sidekick").font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
                Spacer(minLength: 0)
            }
        }
        .lineLimit(1).minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// Group race: five managers with their colour, the first five or the five around you.
struct RaceFace: View {
    let state: WidgetState?
    @Environment(\.colorScheme) private var scheme

    private var colors: WidgetColors { WidgetColors(dark: scheme == .dark) }

    var body: some View {
        let rows = state?.shown ?? []
        VStack(spacing: 0) {
            Heading(title: (state?.league).flatMap { $0.isEmpty ? nil : $0 } ?? "Your group", state: nil, colors: colors)
                .padding(.bottom, 4)
            if rows.isEmpty {
                Text(state == nil ? "Open Sidekick to set up" : "Open Sidekick")
                    .font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
                    .multilineTextAlignment(.center).lineLimit(2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ForEach(0..<5, id: \.self) { i in
                    if i < rows.count { line(rows[i].place, rows[i].row) } else { Color.clear.frame(maxHeight: .infinity) }
                }
            }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func line(_ place: Int, _ row: WidgetState.Row) -> some View {
        HStack(spacing: 0) {
            Text("\(place)").font(.system(size: 12, weight: .medium)).monospacedDigit().foregroundStyle(colors.muted)
                .frame(width: 14, alignment: .leading)
            Circle().fill(colors.person(row.color)).frame(width: 7, height: 7).padding(.trailing, 6)
            Text(row.name).font(.system(size: 13.5, weight: row.me ? .bold : .medium))
                .foregroundStyle(row.me ? colors.live : colors.ink)
                .truncationMode(.tail)
            Spacer(minLength: 4)
            Text(WidgetColors.total(row.total))
                .font(.system(size: 13.5, weight: .heavy)).monospacedDigit().foregroundStyle(colors.ink)
                .layoutPriority(1)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(place), \(row.name), \(row.total) points")
    }
}

/// Head to head: you against the rival nearest you in the table, this week's points
/// large, the gap in the table between, and a bar of the week's points.
struct DuelFace: View {
    let state: WidgetState?
    @Environment(\.colorScheme) private var scheme

    private var colors: WidgetColors { WidgetColors(dark: scheme == .dark) }

    var body: some View {
        let me = state?.me, rival = me?.rival
        let gap = (me?.total ?? 0) - (rival?.total ?? 0)
        let mine = me?.gw ?? 0, theirs = rival?.gw ?? 0
        let gw = state?.gw ?? 0
        let live = state?.state == "live"
        VStack(spacing: 0) {
            HStack(alignment: .center, spacing: 8) {
                side(name: "You", color: state?.myColor, points: me.map { "\($0.gw)" } ?? "–", leading: true)
                VStack(spacing: 5) {
                    if rival != nil {
                        Text(gap > 0 ? "\(gap) ahead" : gap < 0 ? "\(-gap) behind" : "Level")
                            .font(.system(size: 13, weight: .bold)).monospacedDigit()
                            .foregroundStyle(gap > 0 ? colors.live : gap < 0 ? colors.down : colors.muted)
                            .padding(.horizontal, 10).padding(.vertical, 3)
                            .background(gap > 0 ? colors.upWash : gap < 0 ? colors.downWash : colors.row, in: Capsule())
                    } else {
                        Text("Open Sidekick").font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted)
                    }
                    Text([gw > 0 ? "GW\(gw)" : "", live ? "Live" : state?.state == "final" ? "Final" : ""].filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.system(size: 12, weight: .medium)).foregroundStyle(live ? colors.live : colors.muted)
                }
                .frame(maxWidth: .infinity)
                side(name: rival?.name ?? "Rival", color: rival?.color, points: rival.map { "\($0.gw)" } ?? "–", leading: false)
            }
            .frame(maxHeight: .infinity)
            // This week's points, yours from the left in your colour, theirs from the right.
            GeometryReader { box in
                let share = mine + theirs == 0 ? 0.5 : Double(mine) / Double(mine + theirs)
                HStack(spacing: 3) {
                    Capsule().fill(colors.person(state?.myColor)).frame(width: max(4, (box.size.width - 3) * share))
                    Capsule().fill(rival == nil ? colors.row : colors.person(rival?.color))
                }
            }
            .frame(height: 6)
        }
        .lineLimit(1).minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }

    private func side(name: String, color: String?, points: String, leading: Bool) -> some View {
        VStack(alignment: leading ? .leading : .trailing, spacing: 0) {
            HStack(spacing: 5) {
                if leading { Circle().fill(colors.person(color)).frame(width: 7, height: 7) }
                Text(name).font(.system(size: 13, weight: .medium)).foregroundStyle(colors.muted).truncationMode(.tail)
                if !leading { Circle().fill(colors.person(color)).frame(width: 7, height: 7) }
            }
            Text(points).font(.system(size: 40, weight: .heavy)).monospacedDigit().kerning(-1)
                .foregroundStyle(colors.ink)
        }
        .frame(width: 100, alignment: leading ? .leading : .trailing)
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
