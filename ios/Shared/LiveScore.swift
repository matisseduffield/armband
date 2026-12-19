import Foundation

/// Your gameweek while matches are on, worked out by the Lock Screen widget itself with the app closed.
///
/// The page sends a kit when it is open (web/native.js live()): the group, each player's club, and when each
/// gameweek's matches run. The widget asks FPL (through Sidekick's server) for the picks, the live points and the
/// matches, and sums them as the page does (fpl.js managerLive and livePlayers). The Android app does the same in
/// LiveScore.kt.
struct LiveKit: Codable {
    struct Person: Codable { let id: Int; let name: String; let me: Bool; let adj: Int? }
    struct Window: Codable { let gw: Int; let from: Double; let until: Double }
    let on: Bool?
    /// The group's house rule: hits come off the week's score.
    let hitsWeek: Bool?
    let people: [Person]
    let teams: String
    /// Players' and clubs' short names, by id, joined with |.
    let names: String?
    let short: String?
    let events: [Window]

    private static let key = "livekit"

    static func load() -> LiveKit? {
        guard let data = UserDefaults(suiteName: WidgetState.group)?.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(LiveKit.self, from: data)
    }

    /// Keeps what the page sent. True when it differs from what was kept.
    static func save(_ msg: [String: Any]) -> Bool {
        var fields = msg
        fields.removeValue(forKey: "type")
        guard let raw = try? JSONSerialization.data(withJSONObject: fields),
              let kit = try? JSONDecoder().decode(LiveKit.self, from: raw),
              let data = try? JSONEncoder().encode(kit),
              let defaults = UserDefaults(suiteName: WidgetState.group) else { return false }
        if defaults.data(forKey: key) == data { return false }
        defaults.set(data, forKey: key)
        return true
    }

    /// The gameweek whose matches are on at `date`.
    func window(at date: Date) -> Window? {
        let ms = date.timeIntervalSince1970 * 1000
        return events.first { ms >= $0.from && ms <= $0.until }
    }

    /// When the next window opens after `date`.
    func next(after date: Date) -> Date? {
        let ms = date.timeIntervalSince1970 * 1000
        return events.filter { $0.from > ms }.map { Date(timeIntervalSince1970: $0.from / 1000) }.min()
    }
}

/// What the Lock Screen shows.
struct LiveLine: Equatable {
    let gw: Int
    let points: Int
    let place: Int
    let of: Int
    let rival: String
    let played: Int
    let starters: Int
    /// The games on now, each with your players in it: "MCI 1–0 CHE · Haaland 18 (C)".
    let games: [String]

    static let sample = LiveLine(gw: 15, points: 66, place: 2, of: 8, rival: "Tom 67", played: 7, starters: 11, games: ["MCI 2–1 CHE · Haaland 18 (C)", "ARS 1–0 BOU · Saka 7"])
}

enum LiveScore {
    private static let api = "https://sidekick.teloone.au/api/fpl/"
    private static let formation: [Int: ClosedRange<Int>] = [1: 1...1, 2: 3...5, 3: 2...5, 4: 1...3]

    private struct Player { let points: Int; let minutes: Int; let state: String }

    private static func fetch(_ path: String) async -> Any? {
        guard let url = URL(string: api + path) else { return nil }
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return try? JSONSerialization.jsonObject(with: data)
    }

    /// Your gameweek as it stands now, or nil outside the matches (or when FPL isn't answering).
    static func now(_ kit: LiveKit, at date: Date = Date()) async -> LiveLine? {
        guard kit.on != false, let gw = kit.window(at: date)?.gw,
              let fixtures = await fetch("fixtures/?event=\(gw)") as? [[String: Any]],
              let live = await fetch("event/\(gw)/live/") as? [String: Any] else { return nil }
        let teams = kit.teams.split(separator: ",", omittingEmptySubsequences: false).map { Int($0) ?? 0 }
        let players = players(fixtures: fixtures, live: live, teams: teams, gw: gw)

        // The week's scores as the app's Race shows them: hits come off only under the group's house rule.
        let hitsWeek = kit.hitsWeek == true
        struct Row { let name: String; let me: Bool; let gw: Int; let played: Int; let starters: Int; let lineup: [(Int, Int)] }
        var rows: [Row] = []
        await withTaskGroup(of: Row?.self) { group in
            for p in kit.people {
                group.addTask {
                    guard let picks = await fetch("entry/\(p.id)/event/\(gw)/picks/") as? [String: Any] else { return nil }
                    let m = sum(picks, players)
                    let hits = (picks["entry_history"] as? [String: Any])?["event_transfers_cost"] as? Int ?? 0
                    return Row(name: p.name, me: p.me, gw: m.points - (hitsWeek ? hits : 0), played: m.played, starters: m.starters, lineup: m.lineup)
                }
            }
            for await row in group { if let row { rows.append(row) } }
        }
        rows.sort { $0.gw > $1.gw }
        guard let at = rows.firstIndex(where: { $0.me }) else { return nil }
        let me = rows[at]
        let other = at == 0 ? (rows.count > 1 ? rows[1] : nil) : rows[at - 1]
        return LiveLine(gw: gw, points: me.gw, place: at + 1, of: rows.count, rival: other.map { "\($0.name) \($0.gw)" } ?? "", played: me.played, starters: me.starters,
                        games: games(kit, fixtures: fixtures, gw: gw, players: players, teams: teams, lineup: me.lineup))
    }

    /// The games on now (or, between kick-offs, the last ones played), each with your players in it and what they've scored for you.
    private static func games(_ kit: LiveKit, fixtures: [[String: Any]], gw: Int, players: [Int: Player], teams: [Int], lineup: [(Int, Int)]) -> [String] {
        let names = (kit.names ?? "").split(separator: "|", omittingEmptySubsequences: false).map(String.init)
        let short = (kit.short ?? "").split(separator: "|", omittingEmptySubsequences: false).map(String.init)
        let at = { (list: [String], i: Int) in i >= 0 && i < list.count ? list[i] : "" }
        let flag = { (f: [String: Any], k: String) in f[k] as? Bool ?? false }
        let over = { (f: [String: Any]) in flag(f, "finished_provisional") || flag(f, "finished") }
        let all = fixtures.filter { $0["event"] as? Int == gw && flag($0, "started") }
        let kick = { (f: [String: Any]) in f["kickoff_time"] as? String ?? "" }
        var on = all.filter { !over($0) }
        if on.isEmpty { on = Array(all.filter(over).sorted { kick($0) > kick($1) }.prefix(2)) }
        return on.sorted { kick($0) < kick($1) }.map { f in
            let h = f["team_h"] as? Int ?? 0, a = f["team_a"] as? Int ?? 0
            let team = { (id: Int) in id >= 0 && id < teams.count ? teams[id] : 0 }
            let mine = lineup.filter { team($0.0) == h || team($0.0) == a }
                .map { (id: $0.0, mult: $0.1, pts: (players[$0.0]?.points ?? 0) * $0.1) }
                .sorted { $0.pts > $1.pts }
                .map { "\(at(names, $0.id)) \($0.pts)\($0.mult > 1 ? " (C)" : "")" }
                .joined(separator: ", ")
            let score = "\(at(short, h)) \(f["team_h_score"] as? Int ?? 0)–\(f["team_a_score"] as? Int ?? 0) \(at(short, a))"
            return mine.isEmpty ? score : "\(score) · \(mine)"
        }
    }

    /// Every player's gameweek as it stands, as fpl.js livePlayers.
    private static func players(fixtures: [[String: Any]], live: [String: Any], teams: [Int], gw: Int) -> [Int: Player] {
        let games = fixtures.filter { $0["event"] as? Int == gw }
        var teamGames: [Int: [[String: Any]]] = [:]
        for f in games { for t in [f["team_h"] as? Int ?? 0, f["team_a"] as? Int ?? 0] { teamGames[t, default: []].append(f) } }
        var byId: [Int: [String: Any]] = [:]
        for e in live["elements"] as? [[String: Any]] ?? [] { if let id = e["id"] as? Int { byId[id] = e } }
        let flag = { (f: [String: Any], k: String) in f[k] as? Bool ?? false }

        // Bonus not yet handed out, from the bonus points system, for matches over (none while a match is played).
        var provisional: [Int: Int] = [:]
        for f in games where flag(f, "finished_provisional") && !flag(f, "finished") {
            guard let bps = (f["stats"] as? [[String: Any]] ?? []).first(where: { $0["identifier"] as? String == "bps" }) else { continue }
            let list = ((bps["a"] as? [[String: Any]] ?? []) + (bps["h"] as? [[String: Any]] ?? [])).map { ($0["element"] as? Int ?? 0, $0["value"] as? Int ?? 0) }
            let confirmed = list.contains { pair in
                (byId[pair.0]?["explain"] as? [[String: Any]] ?? []).contains { x in
                    x["fixture"] as? Int == f["id"] as? Int && (x["stats"] as? [[String: Any]] ?? []).contains { $0["identifier"] as? String == "bonus" && ($0["points"] as? Int ?? 0) != 0 }
                }
            }
            if confirmed { continue }
            let sorted = list.sorted { $0.1 > $1.1 }
            var place = 0, i = 0
            while i < sorted.count && place < 3 {
                var j = i
                while j < sorted.count && sorted[j].1 == sorted[i].1 { j += 1 }
                for k in i..<j { provisional[sorted[k].0, default: 0] += 3 - place }
                place += j - i; i = j
            }
        }

        var out: [Int: Player] = [:]
        for (id, team) in teams.enumerated() where team != 0 {
            let mine = teamGames[team] ?? []
            let over = { (f: [String: Any]) in flag(f, "finished_provisional") || flag(f, "finished") }
            let state = mine.isEmpty ? "blank" : mine.allSatisfy(over) ? "done" : mine.contains(where: { flag($0, "started") && !over($0) }) ? "on" : "todo"
            let stats = byId[id]?["stats"] as? [String: Any]
            out[id] = Player(points: (stats?["total_points"] as? Int ?? 0) + (provisional[id] ?? 0), minutes: stats?["minutes"] as? Int ?? 0, state: state)
        }
        return out
    }

    /// One manager's points before hits, as fpl.js managerLive: automatic substitutions and the armband.
    private static func sum(_ picks: [String: Any], _ players: [Int: Player]) -> (points: Int, played: Int, starters: Int, lineup: [(Int, Int)]) {
        let chip = picks["active_chip"] as? String
        final class R { let id, type: Int; let captain, vice: Bool; var start: Bool; var used = false; var mult = 0
            init(_ p: [String: Any], _ chip: String?) {
                id = p["element"] as? Int ?? 0; type = p["element_type"] as? Int ?? 0
                captain = p["is_captain"] as? Bool ?? false; vice = p["is_vice_captain"] as? Bool ?? false
                start = chip == "bboost" || (p["position"] as? Int ?? 99) <= 11
            }
        }
        let rows = (picks["picks"] as? [[String: Any]] ?? []).sorted { ($0["position"] as? Int ?? 0) < ($1["position"] as? Int ?? 0) }.map { R($0, chip) }
        let p = { (r: R) in players[r.id] ?? Player(points: 0, minutes: 0, state: "blank") }
        let missed = { (r: R) in p(r).minutes == 0 && (p(r).state == "done" || p(r).state == "blank") }
        let canPlay = { (r: R) in p(r).minutes > 0 || p(r).state == "todo" || p(r).state == "on" }
        let settled = !(picks["automatic_subs"] as? [Any] ?? []).isEmpty
        if !settled && chip != "bboost" {
            let bench = rows.filter { !$0.start }
            for r in rows.filter({ $0.start }) where missed(r) {
                for b in bench where !b.start && !b.used && canPlay(b) && (r.type == 1) == (b.type == 1) {
                    var c: [Int: Int] = [:]
                    for x in rows where x.start { c[x.type, default: 0] += 1 }
                    c[r.type, default: 0] -= 1; c[b.type, default: 0] += 1
                    guard formation.allSatisfy({ range in range.value.contains(c[range.key] ?? 0) }) else { continue }
                    r.start = false; b.start = true; b.used = true
                    break
                }
            }
        }
        let factor = chip == "3xc" ? 3 : 2
        for r in rows { r.mult = r.start ? 1 : 0 }
        if let cap = rows.first(where: { $0.captain }), cap.start, !missed(cap) { cap.mult = factor }
        else if let vice = rows.first(where: { $0.vice }), vice.start, !missed(vice) { vice.mult = factor }
        var points = 0, played = 0, starters = 0
        for r in rows where r.start {
            starters += 1
            points += p(r).points * r.mult
            if p(r).state != "todo" { played += 1 }
        }
        return (points, played, starters, rows.filter { $0.start }.map { ($0.id, $0.mult) })
    }

    static func ordinal(_ n: Int) -> String {
        let s = (11...13).contains(n % 100) ? "th" : [1: "st", 2: "nd", 3: "rd"][n % 10] ?? "th"
        return "\(n)\(s)"
    }
}
