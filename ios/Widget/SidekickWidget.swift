import SwiftUI
import WidgetKit

/// The home screen widgets: the time left until the next deadline, your week, the
/// group race, and head to head with your nearest rival (ios/Shared/WidgetViews.swift).
/// The app keeps what the page last worked out (ios/Shared/WidgetState.swift) and asks
/// for a redraw when it changes. The countdown also draws itself again whenever its
/// words change.
@main
struct SidekickWidgets: WidgetBundle {
    var body: some Widget {
        CountdownWidget()
        WeekWidget()
        TableWidget()
        WideWidget()
        LockWidget()
        LiveWidget()
    }
}

/// Your gameweek on the Lock Screen while matches are on: it asks FPL itself every ten minutes or so
/// (ios/Shared/LiveScore.swift), and shows the next deadline the rest of the week.
struct LiveWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "live", provider: LiveProvider()) { entry in
            LockCard(family: nil, screen: "live") { family in LiveFace(entry: entry, inline: family == .accessoryInline) }
        }
        .configurationDisplayName("Live score")
        .description("Your points and place while matches are on.")
        .supportedFamilies([.accessoryRectangular, .accessoryInline])
    }
}

struct LiveEntry: TimelineEntry {
    let date: Date
    let line: LiveLine?
    let state: WidgetState?
}

struct LiveProvider: TimelineProvider {
    func placeholder(in context: Context) -> LiveEntry { LiveEntry(date: Date(), line: .sample, state: .sample()) }

    func getSnapshot(in context: Context, completion: @escaping (LiveEntry) -> Void) {
        if context.isPreview { return completion(placeholder(in: context)) }
        Task { completion(await entry(at: Date())) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<LiveEntry>) -> Void) {
        Task {
            let now = Date(), e = await entry(at: now), kit = LiveKit.load()
            // While matches are on, ask again in ten minutes; otherwise at the next first kick-off.
            let next: Date
            if kit?.window(at: now) != nil { next = now.addingTimeInterval(600) }
            else if let start = kit?.next(after: now) { next = start }
            else { next = now.addingTimeInterval(6 * 3600) }
            completion(Timeline(entries: [e], policy: .after(next)))
        }
    }

    private func entry(at date: Date) async -> LiveEntry {
        var line: LiveLine?
        if let kit = LiveKit.load() { line = await LiveScore.now(kit, at: date) }
        return LiveEntry(date: date, line: line, state: WidgetState.load())
    }
}

struct LiveFace: View {
    let entry: LiveEntry
    let inline: Bool

    var body: some View {
        if let l = entry.line {
            if inline {
                Text("\(l.points) pts · \(LiveScore.ordinal(l.place)) of \(l.of)")
            } else {
                VStack(alignment: .leading, spacing: 1) {
                    HStack(alignment: .firstTextBaseline, spacing: 5) {
                        Text("\(l.points)").font(.system(size: 20, weight: .heavy)).monospacedDigit()
                        Text("pts · \(LiveScore.ordinal(l.place)) of \(l.of)").font(.system(size: 13, weight: .semibold))
                    }
                    // The games on now with your players in each; the nearest rival when no game is listed.
                    ForEach(Array((l.games.isEmpty ? [l.rival] : l.games).prefix(2).enumerated()), id: \.offset) { _, line in
                        Text(line).font(.system(size: 12.5, weight: .medium)).opacity(0.8)
                    }
                }
                .lineLimit(1).minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
            }
        } else {
            // No matches on: the next deadline, as the Deadline widget shows it.
            LockFace(state: entry.state, date: entry.date, inline: inline)
        }
    }
}

/// The deadline on the Lock Screen: a short block, or one line above the clock.
struct LockWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "lock", provider: Provider(ticks: true)) { entry in
            LockCard(family: nil) { family in LockFace(state: entry.state, date: entry.date, inline: family == .accessoryInline) }
        }
        .configurationDisplayName("Deadline")
        .description("The next gameweek deadline on your Lock Screen.")
        .supportedFamilies([.accessoryRectangular, .accessoryInline])
    }
}

/// A Lock Screen face: no card of its own; a tap opens the team.
struct LockCard<Face: View>: View {
    let family: WidgetFamily?
    var screen = "team"
    @ViewBuilder let face: (WidgetFamily) -> Face
    @Environment(\.widgetFamily) private var shown

    var body: some View {
        face(family ?? shown)
            .containerBackground(for: .widget) { Color.clear }
            .widgetURL(URL(string: "sidekick-widget://open/\(screen)"))
    }
}

struct CountdownWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "countdown", provider: Provider(ticks: true)) { entry in
            Card(screen: "team") { CountdownFace(state: entry.state, date: entry.date) }
        }
        .configurationDisplayName("Deadline")
        .description("The time left until the next gameweek deadline.")
        .supportedFamilies([.systemSmall])
    }
}

struct WeekWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "week", provider: Provider(ticks: false)) { entry in
            Card(screen: "live") { WeekFace(state: entry.state) }
        }
        .configurationDisplayName("My week")
        .description("Your points this gameweek and your place in the group.")
        .supportedFamilies([.systemSmall])
    }
}

struct TableWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "table", provider: Provider(ticks: false)) { entry in
            Card(screen: "league") { RaceFace(state: entry.state) }
        }
        .configurationDisplayName("Group race")
        .description("The top of your group, or the places around you.")
        .supportedFamilies([.systemSmall])
    }
}

struct WideWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "wide", provider: Provider(ticks: false)) { entry in
            Card(screen: "live") { DuelFace(state: entry.state) }
        }
        .configurationDisplayName("Head to head")
        .description("You against your nearest rival this gameweek.")
        .supportedFamilies([.systemMedium])
    }
}

/// A face on the app's own card colour; a tap opens that screen of the app.
struct Card<Face: View>: View {
    let screen: String
    @ViewBuilder let face: () -> Face
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        face()
            .containerBackground(WidgetColors(dark: scheme == .dark).card, for: .widget)
            .widgetURL(URL(string: "sidekick-widget://open/\(screen)"))
    }
}

struct Entry: TimelineEntry {
    let date: Date
    let state: WidgetState?
}

struct Provider: TimelineProvider {
    /// Whether the face has a countdown, which changes with the clock.
    let ticks: Bool

    func placeholder(in context: Context) -> Entry { Entry(date: Date(), state: .sample()) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: Date(), state: context.isPreview ? .sample() : WidgetState.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let state = WidgetState.load()
        let now = Date()
        guard ticks, let next = state?.deadline(after: now) else {
            // Nothing here changes until the app sends something new.
            return completion(Timeline(entries: [Entry(date: now, state: state)], policy: .never))
        }
        completion(Timeline(entries: Provider.times(from: now, to: next.date).map { Entry(date: $0, state: state) }, policy: .atEnd))
    }

    /// When the countdown's words change: on each hour left while more than a day is
    /// left, when the last day starts (the running clock takes over), and when the
    /// deadline passes (the next gameweek's takes its place). At most two days' worth
    /// at a time; the widget asks again after the last.
    static func times(from now: Date, to deadline: Date) -> [Date] {
        var times = [now]
        let hours = Int(deadline.timeIntervalSince(now) / 3600)
        if hours >= 24 {
            for left in stride(from: hours, through: max(24, hours - 47), by: -1) {
                // A second past the hour, so the face reads the smaller number.
                times.append(deadline.addingTimeInterval(-Double(left) * 3600 + 1))
            }
            if hours - 47 > 24 { return times }
        }
        times.append(deadline.addingTimeInterval(1))
        return times
    }
}
