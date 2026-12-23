import Foundation

/// What the home screen widgets show (ios/Widget), as the page last sent it
/// (web/native.js, whenever Home or Live is drawn with fresh figures). The app keeps
/// it where the widgets can read it, in the app group both share.
///
///   { deadlines: [{ gw, at }], zone, gw, state: "live" | "final" | "", league,
///     rows: [{ name, place, total, gw, me, color, move }],   rows are in order, first place first (level totals share one)
///     me: { gw, total, place, of, move, rival: { name, gw, total, color } } }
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
        /// The manager's colour in the app, as #RRGGBB.
        var color: String? = nil
        /// Places climbed (more than 0) or dropped this gameweek.
        var move: Int = 0
        /// Its place, shared when totals are level; nil from an older page, which sent none.
        var place: Int? = nil

        init(name: String, total: Int, gw: Int, me: Bool, color: String? = nil, move: Int = 0) {
            self.name = name; self.total = total; self.gw = gw; self.me = me; self.color = color; self.move = move
        }

        // A manager with no points yet has none to send: that is nought, not a row to drop.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = (try? c.decode(String.self, forKey: .name)) ?? ""
            total = (try? c.decode(Int.self, forKey: .total)) ?? 0
            gw = (try? c.decode(Int.self, forKey: .gw)) ?? 0
            me = (try? c.decode(Bool.self, forKey: .me)) ?? false
            color = try? c.decode(String.self, forKey: .color)
            move = (try? c.decode(Int.self, forKey: .move)) ?? 0
            place = try? c.decode(Int.self, forKey: .place)
        }
    }

    /// You this gameweek, and the rival nearest you in the table.
    struct Me: Codable, Equatable {
        struct Rival: Codable, Equatable {
            var name = ""
            var gw = 0
            var total = 0
            var color: String? = nil

            init(name: String, gw: Int, total: Int, color: String?) { self.name = name; self.gw = gw; self.total = total; self.color = color }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                name = (try? c.decode(String.self, forKey: .name)) ?? ""
                gw = (try? c.decode(Int.self, forKey: .gw)) ?? 0
                total = (try? c.decode(Int.self, forKey: .total)) ?? 0
                color = try? c.decode(String.self, forKey: .color)
            }
        }
        var gw = 0
        var total = 0
        var place = 0
        var of = 0
        var move = 0
        var rival: Rival? = nil

        init(gw: Int, total: Int, place: Int, of: Int, move: Int, rival: Rival?) {
            self.gw = gw; self.total = total; self.place = place; self.of = of; self.move = move; self.rival = rival
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            gw = (try? c.decode(Int.self, forKey: .gw)) ?? 0
            total = (try? c.decode(Int.self, forKey: .total)) ?? 0
            place = (try? c.decode(Int.self, forKey: .place)) ?? 0
            of = (try? c.decode(Int.self, forKey: .of)) ?? 0
            move = (try? c.decode(Int.self, forKey: .move)) ?? 0
            rival = try? c.decode(Rival.self, forKey: .rival)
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
    /// The league's name, or "".
    var league: String? = nil
    var me: Me? = nil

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

    /// Five rows: the first five, or the five around you when you are further down.
    /// Each with its place in the full order.
    var shown: [(place: Int, row: Row)] {
        let all = rows.enumerated().map { (place: $0.element.place ?? $0.offset + 1, row: $0.element) }
        guard all.count > 5 else { return all }
        let mine = max(0, rows.firstIndex { $0.me } ?? 0)
        let from = mine < 5 ? 0 : min(max(mine - 2, 0), all.count - 5)
        return Array(all[from..<from + 5])
    }

    /// Your colour in the group.
    var myColor: String? { rows.first { $0.me }?.color }

    /// For the widget gallery. Made-up names.
    static func sample(left: TimeInterval = 3 * 86400 + 11 * 3600 + 60, live: Bool = true, from date: Date = Date()) -> WidgetState {
        let people = [("Ben", 951, "#e76624"), ("Alex", 944, "#338ced"), ("Priya", 930, "#00a888"), ("Tom", 918, "#9887ef"), ("Sam", 905, "#e24d8b"), ("Jack", 890, "#d28e05")]
        return WidgetState(
            deadlines: [Deadline(gw: 16, at: (date.timeIntervalSince1970 + left) * 1000)],
            zone: "",
            gw: 15,
            state: live ? "live" : "final",
            rows: people.enumerated().map { Row(name: $0.element.0, total: $0.element.1, gw: 85 - $0.offset * 6, me: $0.element.0 == "Alex", color: $0.element.2, move: $0.offset == 1 ? 1 : 0) },
            league: "Sunday League",
            me: Me(gw: 66, total: 944, place: 2, of: 8, move: 1, rival: .init(name: "Ben", gw: 85, total: 951, color: "#e76624"))
        )
    }
}
