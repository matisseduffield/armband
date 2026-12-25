import BackgroundTasks
import Foundation
import UserNotifications

/// A word before a price change, with the app closed.
///
/// FPL changes prices at midnight in the UK, and publishes how likely each change is. The page says whose prices
/// matter (web/native.js prices()): your players, either way, and the ones you plan to buy, for a rise. The rule is
/// the page's own (FPL.priceDue in web/fpl.js), and the Android app does the same in Prices.kt.
///
/// An iPhone app can't wake itself at a set time, so the notification is set for two hours before the change from
/// FPL's figures whenever the app is opened, and set again from fresher ones when iOS lets it refresh in the background.
enum Prices {
    static let task = "com.matisseduffield.sidekick.prices"
    /// The notification's id: Notices.replace leaves it alone.
    static let id = "prices"
    private static let kitKey = "prices.kit"
    private static let saidKey = "prices.said"
    private static let lookedKey = "prices.looked"
    private static let before: TimeInterval = 2 * 3600
    private static let sure = 5

    struct Kit: Codable { let on: Bool; let mine: [Int]?; let want: [Int]?; let zone: String? }
    /// One price about to change: cost is in tenths of a million, way is 1 for a rise and -1 for a fall.
    struct Move: Equatable { let name: String; let cost: Int; let way: Int }

    private struct Answer: Decodable { let elements: [Player] }
    private struct Player: Decodable {
        struct Projection: Decodable { let offset: Int; let likelihood: Int }
        let id: Int
        let web_name: String
        let now_cost: Int
        let removed: Bool?
        let price_change_calibrating: Bool?
        let price_change_locked_until: String?
        let price_change_projections: [Projection]?
    }

    // MARK: When

    /// The next change after `now`: midnight in the UK.
    static func change(after now: Date) -> Date {
        var uk = Calendar(identifier: .gregorian)
        uk.timeZone = TimeZone(identifier: "Europe/London") ?? .gmt
        let day = uk.date(byAdding: .day, value: 1, to: uk.startOfDay(for: now)) ?? now.addingTimeInterval(86400)
        return uk.startOfDay(for: day)
    }

    /// At launch, before the app has finished starting: iOS wants to know what to run in the background.
    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: nil) { work in
            plan()
            let look = Task {
                let answered = await look(open: false)
                work.setTaskCompleted(success: answered)
            }
            work.expirationHandler = { look.cancel() }
        }
    }

    /// Asks iOS for a refresh a little before the notification is due.
    private static func plan() {
        guard kit() != nil else { return BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: task) }
        let now = Date(), half: TimeInterval = 30 * 60
        var at = change(after: now).addingTimeInterval(-before - half)
        if at <= now { at = change(after: change(after: now)).addingTimeInterval(-before - half) }
        let request = BGAppRefreshTaskRequest(identifier: task)
        request.earliestBeginDate = at
        try? BGTaskScheduler.shared.submit(request)
    }

    // MARK: Whose

    private static func kit() -> Kit? {
        guard let data = UserDefaults.standard.data(forKey: kitKey), let kit = try? JSONDecoder().decode(Kit.self, from: data), kit.on else { return nil }
        return kit
    }

    /// The page's list: kept, and a look at once. Switched off, whatever was waiting goes.
    static func keep(_ msg: [String: Any]) {
        var fields = msg
        fields.removeValue(forKey: "type")
        guard let raw = try? JSONSerialization.data(withJSONObject: fields), (try? JSONDecoder().decode(Kit.self, from: raw)) != nil else { return }
        UserDefaults.standard.set(raw, forKey: kitKey)
        plan()
        if kit() == nil { clear() } else { Task { await look(open: true) } }
    }

    /// The app has come to the front: a fresh look, once an hour at most.
    static func opened() {
        guard kit() != nil, Date().timeIntervalSince1970 - UserDefaults.standard.double(forKey: lookedKey) > 3600 else { return }
        Task { await look(open: true) }
    }

    private static func clear() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id])
        UserDefaults.standard.removeObject(forKey: saidKey)
    }

    // MARK: Looking

    /// One look at FPL's figures, and the notification for tonight set from it. False when FPL didn't answer.
    @discardableResult
    private static func look(open: Bool) async -> Bool {
        guard let kit = kit() else { return true }
        let now = Date(), at = change(after: now), due = at.addingTimeInterval(-before), defaults = UserDefaults.standard
        // Its time has come: it has been shown, or they are in the app now and can see for themselves.
        if now >= due, open || defaults.double(forKey: saidKey) == at.timeIntervalSince1970 { return true }
        guard let url = URL(string: "https://sidekick.teloone.au/api/fpl/bootstrap-static/") else { return false }
        guard let (data, response) = try? await URLSession.shared.data(from: url), (response as? HTTPURLResponse)?.statusCode == 200,
              let found = moves(in: data, mine: Set(kit.mine ?? []), want: Set(kit.want ?? []), change: at) else { return false }
        defaults.set(now.timeIntervalSince1970, forKey: lookedKey)
        guard !found.isEmpty else { clear(); return true }
        let said = words(found, at: at, zone: kit.zone.flatMap { TimeZone(identifier: $0) } ?? .current)
        let content = UNMutableNotificationContent()
        content.title = said.title
        content.body = said.body
        content.sound = .default
        content.userInfo = ["route": "prices"]
        let wait = max(1, due.timeIntervalSinceNow)
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)))
        defaults.set(at.timeIntervalSince1970, forKey: saidKey)
        return true
    }

    /// The changes FPL rates very likely at `change`: either way for yours, a rise for one you want to buy.
    static func moves(in data: Data, mine: Set<Int>, want: Set<Int>, change: Date) -> [Move]? {
        guard let answer = try? JSONDecoder().decode(Answer.self, from: data) else { return nil }
        let clock = ISO8601DateFormatter()
        return answer.elements.compactMap { p -> Move? in
            let way = p.price_change_projections?.first { $0.offset == 0 }?.likelihood ?? 0
            guard abs(way) >= sure, p.removed != true, p.price_change_calibrating != true, mine.contains(p.id) || (want.contains(p.id) && way > 0) else { return nil }
            // "2026-12-29T22:00:06.865843Z": to the second is enough.
            if let held = p.price_change_locked_until, let until = clock.date(from: held.prefix(19) + "Z"), until > change { return nil }
            return Move(name: p.web_name, cost: p.now_cost, way: way > 0 ? 1 : -1)
        }.sorted { ($0.way, $0.cost) > ($1.way, $1.cost) }
    }

    /// The words: one player's change with his price, or who is going up and who down.
    static func words(_ moves: [Move], at: Date, zone: TimeZone) -> (title: String, body: String) {
        let clock = DateFormatter()
        clock.locale = Locale(identifier: "en_GB"); clock.timeZone = zone; clock.dateFormat = "h:mm a"
        let time = clock.string(from: at).lowercased()
        let money = { (tenths: Int) in String(format: "£%.1fm", Double(tenths) / 10) }
        if moves.count == 1, let one = moves.first {
            return ("\(one.name) likely to \(one.way > 0 ? "rise" : "fall")", "\(money(one.cost)) to \(money(one.cost + one.way)) at \(time)")
        }
        let names = { (way: Int, mark: String) -> String? in
            let list = moves.filter { $0.way == way }.map(\.name)
            return list.isEmpty ? nil : "\(mark) \(list.joined(separator: ", "))"
        }
        return ("\(moves.count) likely price changes at \(time)", [names(1, "▲"), names(-1, "▼")].compactMap { $0 }.joined(separator: "\n"))
    }

    #if DEBUG
    /// Debug builds only: `-priceCheck` tries the rule and the words on a made-up answer, then FPL's own, and notes
    /// what came out for the simulator run (.github/workflows/ios.yml) to read.
    static func checkIfAsked() {
        guard ProcessInfo.processInfo.arguments.contains("-priceCheck") else { return }
        let at = change(after: Date()), held = ISO8601DateFormatter().string(from: at.addingTimeInterval(1))
        let player = { (id: Int, name: String, cost: Int, likely: Int, until: String) in
            "{\"id\":\(id),\"web_name\":\"\(name)\",\"now_cost\":\(cost),\"price_change_projections\":[{\"offset\":0,\"projected_percent\":\"9\",\"likelihood\":\(likely)},{\"offset\":1,\"projected_percent\":\"9\",\"likelihood\":5}],\"price_change_locked_until\":\(until),\"price_change_calibrating\":false}"
        }
        let list = [player(1, "Barnes", 66, 5, "null"), player(2, "Wirtz", 81, -5, "null"), player(3, "Rogers", 80, 5, "null"), player(4, "Sold", 50, -5, "null"),
                    player(5, "Unsure", 50, 4, "null"), player(6, "Held", 50, 5, "\"\(held)\""), player(7, "Other", 50, 5, "null")]
        let found = moves(in: Data("{\"elements\":[\(list.joined(separator: ","))]}".utf8), mine: [1, 2, 5, 6], want: [3, 4], change: at) ?? []
        let zone = TimeZone(identifier: "Australia/Adelaide") ?? .gmt, all = words(found, at: at, zone: zone), one = words([found.first { $0.name == "Barnes" }].compactMap { $0 }, at: at, zone: zone)
        DebugNotes.add("prices: rule \(found.map { "\($0.name) \($0.way)" } == ["Rogers 1", "Barnes 1", "Wirtz -1"] ? "ok" : "WRONG \(found)"); \(one.title) | \(one.body); \(all.title) | \(all.body.replacingOccurrences(of: "\n", with: " "))")
        Task {
            guard let url = URL(string: "https://sidekick.teloone.au/api/fpl/bootstrap-static/"), let (data, _) = try? await URLSession.shared.data(from: url) else { return DebugNotes.add("prices: no answer") }
            DebugNotes.add("prices: FPL's own \(moves(in: data, mine: Set(1...2000), want: [], change: at).map { "\($0)" } ?? "unreadable")")
        }
    }
    #endif
}
