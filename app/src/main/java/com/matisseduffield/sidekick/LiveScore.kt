package com.matisseduffield.sidekick

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlarmManager
import android.app.AlertDialog
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.os.Build
import android.provider.Settings
import android.view.View
import android.widget.RemoteViews
import androidx.core.graphics.PathParser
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
 *
 * Two looks. Where the phone lets it be a Live Update (Android 16, and on ColorOS once Live notifications are on
 * for Sidekick), the system draws it: your points and place, the games on now, and a bar of your eleven (played,
 * playing, still to play), with your points in the status bar chip. Anywhere else it is a card of its own
 * (res/layout/live_*.xml): your points large, the games on now as small scoreboards with both kits, the rival.
 */
object LiveScore {
    private const val PREFS = "live"
    private const val KIT = "kit"
    // A channel of default importance with no sound, so the score sits with the other notifications rather than
    // under Silent. (The first channel, "live", was Low: a channel's importance can't be raised once made.)
    private const val CHANNEL = "live_score"
    private const val OLD_CHANNEL = "live"
    private const val ASKED_LIVE = "askedLive"
    private const val ID = 2
    private const val EVERY_MS = 2 * 60 * 1000L
    private const val API = "https://sidekick.teloone.au/api/fpl/"
    // Notification.EXTRA_REQUEST_PROMOTED_ONGOING, by its value.
    private const val PROMOTED = "android.requestPromotedOngoing"
    private const val ACCENT = 0xFF4ADE80.toInt()
    // The bar's pieces: played, playing, still to play (Android lifts anything fainter than 3:1, so no dim pieces).
    private const val DONE = 0xFF22C55E.toInt()
    private const val ON = 0xFF86EFAC.toInt()
    private const val AHEAD = 0xFF747478.toInt()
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
        val line = Line(
            gw, me.gw, at + 1, rows.size, rival?.name ?: "", rival?.gw ?: 0,
            me.sum.played - me.sum.playing, me.sum.playing, me.sum.starters - me.sum.played,
            games(kit, fixtures, gw, players, teams, me.sum.lineup),
        )
        show(context, line)
    }

    /** One game for the notification: both clubs (short name and kit colours), the score, the minute, and your players in it. */
    class Game(val home: String, val away: String, val homeKit: String, val awayKit: String, val homeScore: Int, val awayScore: Int, val minute: Int, val over: Boolean, val mine: String) {
        val score get() = "$homeScore–$awayScore"
        val line get() = "$home $score $away" + if (mine.isNotEmpty()) "  ·  $mine" else ""
    }

    /** What the notification shows: your week's points and place, your eleven so far, the games, the rival nearest you. */
    class Line(val gw: Int, val points: Int, val place: Int, val of: Int, val rival: String, val rivalPoints: Int, val done: Int, val playing: Int, val toPlay: Int, val games: List<Game>)

    /** The games on now (or, between kick-offs, the last ones played), each with your players in it and what they've scored for you. */
    private fun games(kit: JSONObject, fixtures: JSONArray, gw: Int, players: Map<Int, Player>, teams: List<Int>, lineup: List<Pair<Int, Int>>): List<Game> {
        val names = kit.optString("names").split('|')
        val short = kit.optString("short").split('|')
        val kits = kit.optString("kits").split('|')
        val club = { t: Int -> short.getOrNull(t)?.takeIf { it.isNotEmpty() } ?: "" }
        val all = (0 until fixtures.length()).mapNotNull { fixtures.optJSONObject(it) }.filter { it.optInt("event") == gw && it.optBoolean("started") }
        val over = { f: JSONObject -> f.optBoolean("finished_provisional") || f.optBoolean("finished") }
        val on = all.filter { !over(it) }.ifEmpty { all.filter(over).sortedByDescending { it.optString("kickoff_time") }.take(2) }
        return on.sortedBy { it.optString("kickoff_time") }.map { f ->
            val h = f.optInt("team_h"); val a = f.optInt("team_a")
            val mine = lineup.filter { (id, _) -> teams.getOrNull(id) == h || teams.getOrNull(id) == a }
                .sortedByDescending { (id, mult) -> (players[id]?.points ?: 0) * mult }
                .joinToString(", ") { (id, mult) -> "${names.getOrNull(id) ?: ""} ${(players[id]?.points ?: 0) * mult}${if (mult > 1) " (C)" else ""}" }
            Game(club(h), club(a), kits.getOrNull(h) ?: "", kits.getOrNull(a) ?: "", f.optInt("team_h_score"), f.optInt("team_a_score"), f.optInt("minutes"), over(f), mine)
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

    private class Sum(val points: Int, val played: Int, val playing: Int, val starters: Int, val lineup: List<Pair<Int, Int>>)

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
        var points = 0; var played = 0; var playing = 0; var starters = 0
        for (r in rows) if (r.start) {
            starters++
            points += p(r).points * r.mult
            if (p(r).state != "todo") played++
            if (p(r).state == "on") playing++
        }
        return Sum(points, played, playing, starters, rows.filter { it.start }.map { it.id to it.mult })
    }

    /** A made-up week, for pictures of the notification (debug builds' LiveShotsActivity). */
    fun sample(context: Context, plain: Boolean) {
        context.getSystemService(NotificationManager::class.java)?.let { android.util.Log.i("LiveShots", "promotable=${promotable(it)} sdk=${Build.VERSION.SDK_INT}") }
        val bre = "#D5202C,#FAFAFA,#D5202C,#161616,#161616"; val new = "#FAFAFA,#161616,#161616,#161616,#161616"
        val ars = "#DB1F2A,,#FAFAFA,#FAFAFA,#DB1F2A"; val che = "#1848B0,,#1848B0,#FAFAFA,#FAFAFA"
        val line = Line(16, 34, 5, 8, "Mitchell", 41, 6, 3, 2, listOf(
            Game("BRE", "NEW", bre, new, 2, 1, 67, false, "Wissa 9 (C), Thiago 2"),
            Game("ARS", "CHE", ars, che, 0, 0, 23, false, "Saka 2"),
        ))
        show(context, line, if (plain) false else null)
    }

    @SuppressLint("MissingPermission")
    // live: null lets the phone decide; true or false draws that look anyway (pictures only).
    private fun show(context: Context, l: Line, live: Boolean? = null) {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL) == null) {
            val channel = NotificationChannel(CHANNEL, "Live score", NotificationManager.IMPORTANCE_DEFAULT)
            channel.description = "Your gameweek while matches are on"
            channel.setSound(null, null)
            channel.enableVibration(false)
            channel.setShowBadge(false)
            manager.createNotificationChannel(channel)
            runCatching { manager.deleteNotificationChannel(OLD_CHANNEL) }
        }
        val title = "${l.points} pts · ${ordinal(l.place)} of ${l.of}"
        val behind = l.rivalPoints - l.points
        val rival = if (l.rival.isEmpty()) "" else "${l.rival} ${l.rivalPoints}" + when {
            behind > 0 -> " · $behind ahead"
            behind < 0 -> " · ${-behind} behind"
            else -> " · level"
        }
        val builder = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notify)
            .setColor(ACCENT)
            .setSubText("Gameweek ${l.gw}")
            .setContentIntent(Widgets.open(context, "live"))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setTimeoutAfter(3 * 60 * 60 * 1000L)
            .setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
        if (live ?: promotable(manager)) {
            // A Live Update: the system's own layout. Points and place lead, then each game with your players in it,
            // the rival last; the bar is your eleven: played, playing, still to play.
            val lines = l.games.map { it.line } + listOfNotNull(rival.takeIf { it.isNotEmpty() })
            builder.setContentTitle("$title this week").setContentText(lines.joinToString("\n"))
            if (Build.VERSION.SDK_INT >= 36 && l.done + l.playing + l.toPlay > 0) builder.setStyle(bar(l))
            else builder.setStyle(Notification.BigTextStyle().bigText(lines.joinToString("\n")))
            builder.extras.putBoolean(PROMOTED, true)
            if (Build.VERSION.SDK_INT >= 36) runCatching {
                val set = runCatching { Notification.Builder::class.java.getMethod("setShortCriticalText", String::class.java) }
                    .getOrElse { Notification.Builder::class.java.getMethod("setShortCriticalText", CharSequence::class.java) }
                set.invoke(builder, "${l.points}")
            }
        } else {
            // A card of its own: the points large, the games as small scoreboards, the rival.
            val pkg = context.packageName
            val small = RemoteViews(pkg, R.layout.live_small)
            small.setTextViewText(R.id.pts, "${l.points}")
            small.setTextViewText(R.id.place, "${ordinal(l.place)} of ${l.of} this week")
            val first = l.games.firstOrNull()
            small.setViewVisibility(R.id.game, if (first != null) View.VISIBLE else View.GONE)
            if (first != null) {
                small.setTextViewText(R.id.score, "${first.home} ${first.score} ${first.away}")
                small.setTextViewText(R.id.minute, minute(first))
            }
            val big = RemoteViews(pkg, R.layout.live_big)
            big.setTextViewText(R.id.pts, "${l.points}")
            big.setTextViewText(R.id.place, ordinal(l.place))
            big.setTextViewText(R.id.of, "of ${l.of} this week")
            big.setTextViewText(R.id.eleven, when {
                l.toPlay > 0 && l.playing > 0 -> "${l.playing} playing · ${l.toPlay} to play"
                l.toPlay > 0 -> "${l.toPlay} to play"
                l.playing > 0 -> "${l.playing} playing"
                else -> "All played"
            })
            big.removeAllViews(R.id.games)
            val kitSize = (context.resources.displayMetrics.density * 22).toInt().coerceAtLeast(24)
            for (g in l.games.take(3)) {
                val row = RemoteViews(pkg, R.layout.live_game)
                row.setTextViewText(R.id.home, g.home)
                row.setTextViewText(R.id.away, g.away)
                row.setTextViewText(R.id.score, g.score)
                row.setTextViewText(R.id.minute, minute(g))
                row.setImageViewBitmap(R.id.home_kit, shirt(g.homeKit, kitSize))
                row.setImageViewBitmap(R.id.away_kit, shirt(g.awayKit, kitSize))
                row.setTextViewText(R.id.mine, g.mine)
                row.setViewVisibility(R.id.mine, if (g.mine.isNotEmpty()) View.VISIBLE else View.GONE)
                big.addView(R.id.games, row)
            }
            big.setTextViewText(R.id.rival, rival)
            big.setViewVisibility(R.id.rival, if (rival.isNotEmpty()) View.VISIBLE else View.GONE)
            builder.setContentTitle(title)
                .setContentText(first?.line ?: rival)
                .setStyle(Notification.DecoratedCustomViewStyle())
                .setCustomContentView(small)
                .setCustomBigContentView(big)
        }
        runCatching { manager.notify(ID, builder.build()) }.onFailure { android.util.Log.w("LiveShots", "not posted", it) }
    }

    private fun minute(g: Game) = if (g.over) "FT" else if (g.minute > 0) "${g.minute}′" else "KO"

    /** Whether the phone shows this app's ongoing notifications as Live Updates (Android 16; on ColorOS, Live notifications on). */
    private fun promotable(manager: NotificationManager): Boolean {
        if (Build.VERSION.SDK_INT < 36) return false
        // NotificationManager.canPostPromotedNotifications(), looked up by name: newer than some Android 16 builds.
        return runCatching { NotificationManager::class.java.getMethod("canPostPromotedNotifications").invoke(manager) as Boolean }.getOrDefault(false)
    }

    /** Your eleven as a bar: played, playing, still to play, each piece as long as the players in it. */
    @androidx.annotation.RequiresApi(36)
    private fun bar(l: Line): Notification.ProgressStyle {
        val parts = listOf(l.done to DONE, l.playing to ON, l.toPlay to AHEAD).filter { it.first > 0 }
        val segments = parts.map { (n, c) -> Notification.ProgressStyle.Segment(n * 100).setColor(c) }
        return Notification.ProgressStyle()
            .setStyledByProgress(false)
            .setProgressSegments(segments)
            .setProgress((l.done + l.playing) * 100)
    }

    /**
     * The phone keeps Live Updates off for an app until the person turns them on (ColorOS calls them Live
     * notifications), and then the score is only the card. The first time matches are on and that is so, offer
     * the switch, once.
     */
    fun offer(activity: Activity) {
        if (Build.VERSION.SDK_INT < 36 || activity.isFinishing) return
        val kit = kit(activity) ?: return
        val now = System.currentTimeMillis()
        if (!kit.optBoolean("on", true) || windows(kit).none { now in it.second..it.third }) return
        val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean(ASKED_LIVE, false)) return
        val manager = activity.getSystemService(NotificationManager::class.java) ?: return
        if (!manager.areNotificationsEnabled() || promotable(manager)) return
        prefs.edit().putBoolean(ASKED_LIVE, true).apply()
        AlertDialog.Builder(activity)
            .setTitle("Live score on your lock screen?")
            .setMessage("Turn on Live notifications for Sidekick to see your points at the top of the screen while matches are on.")
            .setPositiveButton("Turn on") { _, _ ->
                val pkg = activity.packageName
                val tries = listOf(
                    Intent("android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS").putExtra(Settings.EXTRA_APP_PACKAGE, pkg),
                    Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg),
                )
                for (intent in tries) if (runCatching { activity.startActivity(intent) }.isSuccess) break
            }
            .setNegativeButton("Not now", null)
            .show()
    }

    private val BODY by lazy { PathParser.createPathFromPathData("M17 3 7 7.5Q5 8.5 4.2 10.5L1 19Q.6 20.2 1.8 20.7L8.2 23Q9.3 23.4 9.8 22.3L12 17V39Q12 41 14 41H34Q36 41 36 39V17L38.2 22.3Q38.7 23.4 39.8 23L46.2 20.7Q47.4 20.2 47 19L43.8 10.5Q43 8.5 41 7.5L31 3Q24 9.5 17 3Z") }
    private val SLEEVES by lazy { PathParser.createPathFromPathData("M15.6 2 12 17V26H-2V0ZM32.4 2 36 17V26H50V0Z") }

    /** A club's shirt, as the app draws it (web/kits.js): body, stripes, sleeves, cuffs, collar. kit: "body,stripes,sleeves,collar,cuffs". */
    private fun shirt(kit: String, height: Int): Bitmap {
        val c = kit.split(',')
        val colour = { i: Int, fallback: String -> runCatching { Color.parseColor(c.getOrNull(i)?.takeIf { it.startsWith("#") } ?: fallback) }.getOrDefault(Color.parseColor(fallback)) }
        val body = colour(0, "#8A8F8E"); val stripes = c.getOrNull(1)?.takeIf { it.startsWith("#") }?.let { colour(1, "#8A8F8E") }
        val sleeves = colour(2, "#8A8F8E"); val collar = colour(3, "#5E6362"); val cuffs = colour(4, "#5E6362")
        val width = height * 48 / 44
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.scale(width / 48f, height / 44f)
        val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.BUTT; strokeJoin = Paint.Join.ROUND }
        canvas.save()
        canvas.clipPath(BODY)
        fill.color = body; canvas.drawRect(0f, 0f, 48f, 44f, fill)
        if (stripes != null) { fill.color = stripes; for (i in listOf(1, 3, 5)) canvas.drawRect(12 + i * 24f / 7, 0f, 12 + (i + 1) * 24f / 7, 44f, fill) }
        fill.color = sleeves; canvas.drawPath(SLEEVES, fill)
        line.color = cuffs; line.strokeWidth = 3.2f
        canvas.drawLine(1.5f, 20.2f, 9f, 23f, line); canvas.drawLine(46.5f, 20.2f, 39f, 23f, line)
        line.color = collar; line.strokeWidth = 3.4f
        canvas.drawPath(Path().apply { moveTo(17f, 3f); quadTo(24f, 9.5f, 31f, 3f) }, line)
        canvas.restore()
        line.color = 0x66808080; line.strokeWidth = 1.2f
        canvas.drawPath(BODY, line)
        return bitmap
    }

    private fun ordinal(n: Int): String {
        val s = if (n % 100 in 11..13) "th" else when (n % 10) { 1 -> "st"; 2 -> "nd"; 3 -> "rd"; else -> "th" }
        return "$n$s"
    }
}
