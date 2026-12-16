import Foundation

/// What the home screen widgets show (ios/Widget), as the page last sent it
/// (web/native.js, whenever Home or Live is drawn with fresh figures). The app keeps
/// it where the widgets can read it, in the app group both share.
///
///   { deadlines: [{ gw, at }], zone, gw, state: "live" | "final" | "",
///     rows: [{ name, total, gw, me }] }      rows are in order, first place first
///
/// The page sends every deadline left in the season, so the countdown moves on to the
/// next gameweek by itself. The rows are as they stood when the app was last open.
struct WidgetState: Codable, Equatable {
    struct Deadline: Codable, Equatable {
        let gw: Int
        /// Milliseconds since 1970.
        let at: Double
        var date: Date { Date(timeIntervalSince1970: at / 1000) }
    }

    struct Row: Codable, Equatable {
        let name: String
        let total: Int
        /// This gameweek's points.
        let gw: Int
        let me: Bool

        init(name: String, total: Int, gw: Int, me: Bool) {
            self.name = name; self.total = total; self.gw = gw; self.me = me
        }

        // A manager with no points yet has none to send: that is nought, not a row to drop.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = (try? c.decode(String.self, forKey: .name)) ?? ""
            total = (try? c.decode(Int.self, forKey: .total)) ?? 0
            gw = (try? c.decode(Int.self, forKey: .gw)) ?? 0
            me = (try? c.decode(Bool.self, forKey: .me)) ?? false
        }
    }

    let deadlines: [Deadline]
    /// The time zone picked in Settings, or "" for the phone's.
    let zone: String
    /// The gameweek the rows are for, or 0 before the season's first.
    let gw: Int
    /// live, final or "".
    let state: String
    let rows: [Row]

    static let group = "group.com.matisseduffield.sidekick"
    private static let key = "widget"

    static func load() -> WidgetState? {
        guard let data = UserDefaults(suiteName: group)?.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(WidgetState.self, from: data)
    }

    /// Keeps what the page sent. True when it differs from what was kept.
    static func save(_ msg: [String: Any]) -> Bool {
        var fields = msg
        fields.removeValue(forKey: "type")
        guard let raw = try? JSONSerialization.data(withJSONObject: fields),
              let state = try? JSONDecoder().decode(WidgetState.self, from: raw),
              let data = try? JSONEncoder().encode(state),
              let defaults = UserDefaults(suiteName: group) else { return false }
        if defaults.data(forKey: key) == data { return false }
        defaults.set(data, forKey: key)
        return true
    }

    /// The deadline still ahead at `date`, or nil when the page has sent none.
    func deadline(after date: Date) -> Deadline? { deadlines.first { $0.date > date } }

    /// Four rows: everyone when that is all there are, otherwise the four around you.
    /// Each with its place in the full order.
    var shown: [(place: Int, row: Row)] {
        let all = rows.enumerated().map { (place: $0.offset + 1, row: $0.element) }
        guard all.count > 4 else { return all }
        let mine = max(0, rows.firstIndex { $0.me } ?? 0)
        let from = min(max(mine - 2, 0), all.count - 4)
        return Array(all[from..<from + 4])
    }

    /// For the widget gallery. Made-up names.
    static func sample(left: TimeInterval = 3 * 86400 + 11 * 3600 + 60, live: Bool = true, from date: Date = Date()) -> WidgetState {
        let people = [("Tom", 1012), ("Lachie", 1001), ("Alex", 987), ("Sam", 975), ("Priya", 941), ("Jack", 930)]
        return WidgetState(
            deadlines: [Deadline(gw: 16, at: (date.timeIntervalSince1970 + left) * 1000)],
            zone: "",
            gw: 15,
            state: live ? "live" : "final",
            rows: people.enumerated().map { Row(name: $0.element.0, total: $0.element.1, gw: 71 - $0.offset * 6, me: $0.element.0 == "Alex") }
        )
    }
}
