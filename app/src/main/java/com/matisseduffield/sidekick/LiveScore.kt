package com.matisseduffield.sidekick

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Your gameweek on the lock screen while matches are on, with the app closed: your points, your place in
 * the group this week and the rival nearest you this week. On Android 16 and later it asks to be a Live Update.
 *
 * The page sends a kit when it is open (web/native.js live()): the group, each player's club, and when each
 * gameweek's matches run. From the first kick-off to two and a half hours after the last, an inexact alarm
 * wakes this every few minutes; it asks FPL (through Sidekick's server) for the picks, the live points and the
 * matches, sums them as the page does (fpl.js managerLive and livePlayers), and updates the notification.
 */
object LiveScore {
    private const val PREFS = "live"
    private const val KIT = "kit"
    private const val CHANNEL = "live"
    private const val ID = 2
    private const val EVERY_MS = 2 * 60 * 1000L
    private const val API = "https://sidekick.teloone.au/api/fpl/"
    // Notification.EXTRA_REQUEST_PROMOTED_ONGOING, by its value.
    private const val PROMOTED = "android.requestPromotedOngoing"
    private const val ACCENT = 0xFF4ADE80.toInt()
    private val FORMATION = mapOf(1 to (1..1), 2 to (3..5), 3 to (2..5), 4 to (1..3))

    /** The page's kit: kept, and the next wake set from it. */
    fun keep(context: Context, kit: JSONObject) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KIT, kit.toString()).apply()
        if (!kit.optBoolean("on", true)) cancel(context)
        plan(context)
        // Matches on now: the notification is brought up to date at once.
        val now = System.currentTimeMillis()
        if (kit.optBoolean("on", true) && windows(kit).any { now in it.second..it.third }) {
            val app = context.applicationContext
            Thread { runCatching { update(app) } }.start()
        }
    }

    private fun kit(context: Context): JSONObject? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KIT, null)?.let { runCatching { JSONObject(it) }.getOrNull() }

    /** The gameweek whose matches are on now, if any, and when the next window opens. */
    private fun windows(kit: JSONObject): List<Triple<Int, Long, Long>> {
        val list = kit.optJSONArray("events") ?: return emptyList()
        return (0 until list.length()).mapNotNull { list.optJSONObject(it) }
            .map { Triple(it.optInt("gw"), it.optLong("from"), it.optLong("until")) }
    }

    /** Sets the next wake: in a few minutes while matches are on, else at the next first kick-off. */
    fun plan(context: Context) {
        val alarms = context.getSystemService(AlarmManager::class.java) ?: return
        val wake = PendingIntent.getBroadcast(context, 900, Intent(context, Receiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        alarms.cancel(wake)
        val kit = kit(context) ?: return
        if (!kit.optBoolean("on", true)) return
        val now = System.currentTimeMillis()
        val at = windows(kit).mapNotNull { (_, from, until) ->
            when {
                now in from..until -> now + EVERY_MS
                from > now -> from
                else -> null
            }
        }.minOrNull() ?: return
        // Exact where the phone allows it (scores move by the minute); otherwise Android may push the wake back a few minutes.
        if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, wake)
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, wake)
    }

    fun cancel(context: Context) {
        context.getSystemService(NotificationManager::class.java)?.cancel(ID)
    }

    class Receiver : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val done = goAsync()
            Thread {
                try { update(context.applicationContext) } catch (_: Throwable) { /* next time */ }
                finally { plan(context.applicationContext); done.finish() }
            }.start()
        }
    }

    /** After a restart or an update the wake is set again (Reminders.Boot calls this). */
    fun restore(context: Context) = plan(context)

    private fun fetch(path: String): String? = runCatching {
        val c = URL(API + path).openConnection() as HttpURLConnection
        c.connectTimeout = 10_000; c.readTimeout = 15_000
        c.setRequestProperty("Accept", "application/json")
        try { if (c.responseCode == 200) c.inputStream.bufferedReader().readText() else null } finally { c.disconnect() }
    }.getOrNull()

    private data class Player(val points: Int, val minutes: Int, val state: String)

    private fun update(context: Context) {
        val kit = kit(context) ?: return
        if (!kit.optBoolean("on", true)) return
        val now = System.currentTimeMillis()
        val gw = windows(kit).firstOrNull { now in it.second..it.third }?.first ?: return
        val teams = kit.optString("teams").split(',').map { it.toIntOrNull() ?: 0 }
        val fixtures = JSONArray(fetch("fixtures/?event=$gw") ?: return)
        val live = JSONObject(fetch("event/$gw/live/") ?: return)
        val players = players(fixtures, live, teams, gw)

        val people = kit.optJSONArray("people") ?: return
        // The week's scores as the app's Race shows them: hits come off only under the group's house rule.
        val hitsWeek = kit.optBoolean("hitsWeek")
        data class Row(val name: String, val me: Boolean, val gw: Int, val sum: Sum)
        val rows = (0 until people.length()).mapNotNull { people.optJSONObject(it) }.mapNotNull { p ->
            val picks = fetch("entry/${p.optLong("id")}/event/$gw/picks/")?.let { JSONObject(it) } ?: return@mapNotNull null
            val m = sum(picks, players)
            val hits = picks.optJSONObject("entry_history")?.optInt("event_transfers_cost") ?: 0
            Row(p.optString("name"), p.optBoolean("me"), m.points - if (hitsWeek) hits else 0, m)
        }.sortedByDescending { it.gw }
        val at = rows.indexOfFirst { it.me }
        if (at < 0) return
        val me = rows[at]
        val rival = rows.getOrNull(if (at == 0) 1 else at - 1)
        post(context, gw, me.gw, at + 1, rows.size, rival?.let { "${it.name} ${it.gw}" } ?: "", games(kit, fixtures, gw, players, teams, me.sum.lineup))
    }

    /** The games on now (or, between kick-offs, the last ones played), each with your players in it and what they've scored for you. */
    private fun games(kit: JSONObject, fixtures: JSONArray, gw: Int, players: Map<Int, Player>, teams: List<Int>, lineup: List<Pair<Int, Int>>): List<String> {
        val names = kit.optString("names").split('|')
        val short = kit.optString("short").split('|')
        val club = { t: Int -> short.getOrNull(t)?.takeIf { it.isNotEmpty() } ?: "" }
        val all = (0 until fixtures.length()).mapNotNull { fixtures.optJSONObject(it) }.filter { it.optInt("event") == gw && it.optBoolean("started") }
        val over = { f: JSONObject -> f.optBoolean("finished_provisional") || f.optBoolean("finished") }
        val on = all.filter { !over(it) }.ifEmpty { all.filter(over).sortedByDescending { it.optString("kickoff_time") }.take(2) }
        return on.sortedBy { it.optString("kickoff_time") }.map { f ->
            val h = f.optInt("team_h"); val a = f.optInt("team_a")
            val mine = lineup.filter { (id, _) -> teams.getOrNull(id) == h || teams.getOrNull(id) == a }
                .sortedByDescending { (id, mult) -> (players[id]?.points ?: 0) * mult }
                .joinToString(", ") { (id, mult) -> "${names.getOrNull(id) ?: ""} ${(players[id]?.points ?: 0) * mult}${if (mult > 1) " (C)" else ""}" }
            "${club(h)} ${f.optInt("team_h_score")}–${f.optInt("team_a_score")} ${club(a)}" + if (mine.isNotEmpty()) "  ·  $mine" else ""
        }
    }

    /** Every player's gameweek as it stands, as fpl.js livePlayers: points with bonus not yet confirmed, and their state. */
    private fun players(fixtures: JSONArray, live: JSONObject, teams: List<Int>, gw: Int): Map<Int, Player> {
        val games = (0 until fixtures.length()).mapNotNull { fixtures.optJSONObject(it) }.filter { it.optInt("event") == gw }
        val teamGames = HashMap<Int, MutableList<JSONObject>>()
        for (f in games) for (t in listOf(f.optInt("team_h"), f.optInt("team_a"))) teamGames.getOrPut(t) { mutableListOf() }.add(f)
        val elements = live.optJSONArray("elements") ?: JSONArray()
        val byId = HashMap<Int, JSONObject>()
        for (i in 0 until elements.length()) elements.optJSONObject(i)?.let { byId[it.optInt("id")] = it }

        // Matches over, where FPL has not handed out bonus yet: bonus from the bonus points system (none while a match is played).
        val provisional = HashMap<Int, Int>()
        for (f in games) {
            if (!f.optBoolean("finished_provisional") || f.optBoolean("finished")) continue
            val stats = f.optJSONArray("stats") ?: continue
            val bps = (0 until stats.length()).mapNotNull { stats.optJSONObject(it) }.firstOrNull { it.optString("identifier") == "bps" } ?: continue
            val list = mutableListOf<Pair<Int, Int>>()
            for (side in listOf("a", "h")) bps.optJSONArray(side)?.let { a -> for (i in 0 until a.length()) a.optJSONObject(i)?.let { list.add(it.optInt("element") to it.optInt("value")) } }
            val confirmed = list.any { (el, _) ->
                val explain = byId[el]?.optJSONArray("explain") ?: return@any false
                (0 until explain.length()).mapNotNull { explain.optJSONObject(it) }.any { x ->
                    x.optInt("fixture") == f.optInt("id") && x.optJSONArray("stats")?.let { s -> (0 until s.length()).any { s.optJSONObject(it)?.let { st -> st.optString("identifier") == "bonus" && st.optInt("points") != 0 } == true } } == true
                }
            }
            if (confirmed) continue
            val sorted = list.sortedByDescending { it.second }
            var place = 0; var i = 0
            while (i < sorted.size && place < 3) {
                var j = i
                while (j < sorted.size && sorted[j].second == sorted[i].second) j++
                for (k in i until j) provisional[sorted[k].first] = (provisional[sorted[k].first] ?: 0) + (3 - place)
                place += j - i; i = j
            }
        }

        val out = HashMap<Int, Player>()
        for (id in teams.indices) {
            val team = teams[id]
            if (team == 0) continue
            val mine = teamGames[team] ?: emptyList<JSONObject>()
            val stats = byId[id]?.optJSONObject("stats")
            val state = when {
                mine.isEmpty() -> "blank"
                mine.all { it.optBoolean("finished_provisional") || it.optBoolean("finished") } -> "done"
                mine.any { it.optBoolean("started") && !(it.optBoolean("finished_provisional") || it.optBoolean("finished")) } -> "on"
                else -> "todo"
            }
            out[id] = Player((stats?.optInt("total_points") ?: 0) + (provisional[id] ?: 0), stats?.optInt("minutes") ?: 0, state)
        }
        return out
    }

    private class Sum(val points: Int, val played: Int, val starters: Int, val lineup: List<Pair<Int, Int>>)

    /** One manager's points before hits, as fpl.js managerLive: automatic substitutions and the armband. */
    private fun sum(picks: JSONObject, players: Map<Int, Player>): Sum {
        val chip = picks.optString("active_chip").takeIf { it.isNotEmpty() && it != "null" }
        class R(val id: Int, val type: Int, val captain: Boolean, val vice: Boolean, var start: Boolean, var used: Boolean = false, var mult: Int = 0)
        val list = picks.optJSONArray("picks") ?: JSONArray()
        val rows = (0 until list.length()).mapNotNull { list.optJSONObject(it) }.sortedBy { it.optInt("position") }.map {
            R(it.optInt("element"), it.optInt("element_type"), it.optBoolean("is_captain"), it.optBoolean("is_vice_captain"), chip == "bboost" || it.optInt("position") <= 11)
        }
        val p = { r: R -> players[r.id] ?: Player(0, 0, "blank") }
        val missed = { r: R -> p(r).minutes == 0 && (p(r).state == "done" || p(r).state == "blank") }
        val canPlay = { r: R -> p(r).minutes > 0 || p(r).state == "todo" || p(r).state == "on" }
        val settled = (picks.optJSONArray("automatic_subs")?.length() ?: 0) > 0
        if (!settled && chip != "bboost") {
            val bench = rows.filter { !it.start }
            for (r in rows.filter { it.start }) {
                if (!missed(r)) continue
                for (b in bench) {
                    if (b.start || b.used || !canPlay(b)) continue
                    if ((r.type == 1) != (b.type == 1)) continue
                    val c = HashMap<Int, Int>()
                    for (x in rows) if (x.start) c[x.type] = (c[x.type] ?: 0) + 1
                    c[r.type] = (c[r.type] ?: 0) - 1; c[b.type] = (c[b.type] ?: 0) + 1
                    if (!FORMATION.all { (t, range) -> (c[t] ?: 0) in range }) continue
                    r.start = false; b.start = true; b.used = true
                    break
                }
            }
        }
        val cap = rows.firstOrNull { it.captain }
        val vice = rows.firstOrNull { it.vice }
        val factor = if (chip == "3xc") 3 else 2
        for (r in rows) r.mult = if (r.start) 1 else 0
        if (cap != null && cap.start && !missed(cap)) cap.mult = factor
        else if (vice != null && vice.start && !missed(vice)) vice.mult = factor
        var points = 0; var played = 0; var starters = 0
        for (r in rows) if (r.start) {
            starters++
            points += p(r).points * r.mult
            if (p(r).state != "todo") played++
        }
        return Sum(points, played, starters, rows.filter { it.start }.map { it.id to it.mult })
    }

    @SuppressLint("MissingPermission")
    private fun post(context: Context, gw: Int, points: Int, place: Int, of: Int, rival: String, games: List<String>) {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL) == null) {
            val channel = NotificationChannel(CHANNEL, "Live score", NotificationManager.IMPORTANCE_LOW)
            channel.description = "Your gameweek while matches are on"
            channel.setShowBadge(false)
            manager.createNotificationChannel(channel)
        }
        val open = Widgets.open(context, "live")
        // Your points and place lead; then each game on now with your players in it; the nearest rival last.
        val title = "$points pts · ${ordinal(place)} of $of this week"
        val lines = games + listOfNotNull(rival.takeIf { it.isNotEmpty() })
        val builder = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notify)
            .setColor(ACCENT)
            .setContentTitle(title)
            .setContentText(lines.firstOrNull() ?: "")
            .setStyle(Notification.BigTextStyle().bigText(lines.joinToString("\n")))
            .setSubText("Gameweek $gw")
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setTimeoutAfter(3 * 60 * 60 * 1000L)
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
        // The few characters in the status bar chip, where the phone has one: your points.
        if (Build.VERSION.SDK_INT >= 36) runCatching {
            val set = runCatching { Notification.Builder::class.java.getMethod("setShortCriticalText", String::class.java) }
                .getOrElse { Notification.Builder::class.java.getMethod("setShortCriticalText", CharSequence::class.java) }
            set.invoke(builder, "$points")
        }
        builder.extras.putBoolean(PROMOTED, true)
        runCatching { manager.notify(ID, builder.build()) }
    }

    private fun ordinal(n: Int): String {
        val s = if (n % 100 in 11..13) "th" else when (n % 10) { 1 -> "st"; 2 -> "nd"; 3 -> "rd"; else -> "th" }
        return "$n$s"
    }
}
