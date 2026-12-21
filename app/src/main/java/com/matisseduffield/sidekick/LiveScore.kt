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
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.RemoteViews
import androidx.core.graphics.PathParser
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * The Premier League scores while matches are on, with the app closed: just the games, as scoreboards.
 *
 * The page sends a kit when it is open (web/native.js live()): the clubs' short names and kit colours, and when
 * each gameweek's matches run. While a game is on an alarm wakes this every minute, and between games at the
 * next kick-off; it asks FPL (through Sidekick's server) for the week's matches and updates the notifications.
 * A wake on the minute needs the phone's "Alarms & reminders" switch; without it Android holds the wakes back,
 * and the score can be many minutes old (offer() asks for it).
 *
 * One notification a game, from kick-off to a few minutes after the final whistle, with only the score and the
 * minute, on a card of its own (res/layout/live_*.xml): kits at the sides, the score, the minute in the middle.
 * It is not an Android 16 Live Update on purpose: those can't have a layout of their own, only plain text.
 */
object LiveScore {
    private const val PREFS = "live"
    private const val KIT = "kit"
    // A channel of default importance with no sound, so the score sits with the other notifications rather than
    // under Silent. (The first channel, "live", was Low: a channel's importance can't be raised once made.)
    private const val CHANNEL = "live_score"
    private const val OLD_CHANNEL = "live"
    private const val ASKED_EXACT = "askedExact"
    // The single notification of earlier versions; each game now has its own, GAME_ID + the match's FPL id.
    private const val ID = 2
    private const val GAME_ID = 10_000
    // A game's score stays up this long after the final whistle.
    private const val AFTER_MS = 15 * 60 * 1000L
    // Kept between wakes: whether a game is on or just over, the next kick-off, when each game was first seen over.
    private const val BUSY = "busy"
    private const val NEXT = "next"
    private const val OVER = "over"
    private const val EVERY_MS = 60 * 1000L
    // Without exact alarms Android spaces the wakes out itself, so asking every minute gains nothing.
    private const val EVERY_INEXACT_MS = 2 * 60 * 1000L
    private const val API = "https://sidekick.teloone.au/api/fpl/"
    private const val ACCENT = 0xFF4ADE80.toInt()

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

    /**
     * Sets the next wake. While a game is on, or a game has just ended and its score is still up: in a minute.
     * Otherwise at the next kick-off this gameweek (learnt from the last look at the matches), or when the next
     * gameweek's matches start.
     */
    fun plan(context: Context) {
        val alarms = context.getSystemService(AlarmManager::class.java) ?: return
        val wake = PendingIntent.getBroadcast(context, 900, Intent(context, Receiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        alarms.cancel(wake)
        val kit = kit(context) ?: return
        if (!kit.optBoolean("on", true)) return
        val now = System.currentTimeMillis()
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val exact = exact(alarms)
        val every = if (exact) EVERY_MS else EVERY_INEXACT_MS
        val busy = prefs.getBoolean(BUSY, false)
        val next = prefs.getLong(NEXT, 0L)
        val at = windows(kit).mapNotNull { (_, from, until) ->
            when {
                now in from..until && (busy || next == 0L) -> now + every
                now in from..until -> maxOf(next - 60_000L, now + every).coerceAtMost(until)
                from > now -> from
                else -> null
            }
        }.minOrNull() ?: return
        // Exact where the phone allows it (scores move by the minute); otherwise Android may push the wake back a few minutes.
        if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, wake)
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, wake)
    }

    /** Whether a wake can be set for an exact time: the phone's "Alarms & reminders" switch (always so before Android 12). */
    private fun exact(alarms: AlarmManager) = Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()

    /** Takes every game's notification down. */
    fun cancel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.cancel(ID)
        for (n in manager.activeNotifications) if (n.id >= GAME_ID) manager.cancel(n.id)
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

    private fun update(context: Context) {
        val kit = kit(context) ?: return
        if (!kit.optBoolean("on", true)) return
        val now = System.currentTimeMillis()
        val gw = windows(kit).firstOrNull { now in it.second..it.third }?.first ?: run { cancel(context); return }
        val fixtures = JSONArray(fetch("fixtures/?event=$gw") ?: return)
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val before = runCatching { JSONObject(prefs.getString(OVER, "{}") ?: "{}") }.getOrDefault(JSONObject())
        val all = games(kit, fixtures, gw)
        // A game that has ended stays up for a few minutes from when it was first seen over, then goes.
        val seen = JSONObject()
        // (First seen over long after it ended, as after a night with the phone off: counted from about the final whistle.)
        val ended = { g: Game -> runCatching { java.time.Instant.parse(g.kickoff).toEpochMilli() + 115 * 60_000L }.getOrDefault(now).coerceAtMost(now) }
        for (g in all) if (g.over) seen.put("${g.id}", before.optLong("${g.id}", ended(g)))
        val over = seen
        val shown = all.filter { !it.over || now - over.optLong("${it.id}", now) < AFTER_MS }
        val next = (0 until fixtures.length()).mapNotNull { fixtures.optJSONObject(it) }
            .filter { it.optInt("event") == gw && !it.optBoolean("started") }
            .mapNotNull { runCatching { java.time.Instant.parse(it.optString("kickoff_time")).toEpochMilli() }.getOrNull() }
            .filter { it > now - 30 * 60_000L }.minOrNull() ?: 0L
        prefs.edit().putString(OVER, over.toString()).putBoolean(BUSY, shown.isNotEmpty()).putLong(NEXT, next).apply()
        show(context, shown)
    }

    /** One game: both clubs (short name and kit colours), the score, the minute, and whether it is over. */
    class Game(val id: Int, val kickoff: String, val home: String, val away: String, val homeKit: String, val awayKit: String, val homeScore: Int, val awayScore: Int, val minute: Int, val over: Boolean) {
        val score get() = "$homeScore–$awayScore"
        val clock get() = if (over) "FT" else if (minute > 0) "$minute′" else "KO"
        val line get() = "$home $score $away"
    }

    /** This gameweek's games that have kicked off, earliest first. */
    private fun games(kit: JSONObject, fixtures: JSONArray, gw: Int): List<Game> {
        val short = kit.optString("short").split('|')
        val kits = kit.optString("kits").split('|')
        val club = { t: Int -> short.getOrNull(t)?.takeIf { it.isNotEmpty() } ?: "" }
        return (0 until fixtures.length()).mapNotNull { fixtures.optJSONObject(it) }
            .filter { it.optInt("event") == gw && it.optBoolean("started") }
            .sortedWith(compareBy({ it.optString("kickoff_time") }, { it.optInt("id") })).map { f ->
                val h = f.optInt("team_h"); val a = f.optInt("team_a")
                Game(f.optInt("id"), f.optString("kickoff_time"), club(h), club(a), kits.getOrNull(h) ?: "", kits.getOrNull(a) ?: "",
                    f.optInt("team_h_score"), f.optInt("team_a_score"), f.optInt("minutes"), f.optBoolean("finished_provisional") || f.optBoolean("finished"))
            }
    }

    /** Made-up games, for pictures of the notifications (debug builds' LiveShotsActivity): `count` games. */
    fun sample(context: Context, count: Int = 1) {
        val k = mapOf(
            "AVL" to "#6B1D3A,,#94C6EA,#94C6EA,#6B1D3A", "BRE" to "#D5202C,#FAFAFA,#D5202C,#161616,#161616", "NEW" to "#FAFAFA,#161616,#161616,#161616,#161616",
            "ARS" to "#DB1F2A,,#FAFAFA,#FAFAFA,#DB1F2A", "CHE" to "#1848B0,,#1848B0,#FAFAFA,#FAFAFA",
            "LIV" to "#C8102E,,#C8102E,#FAFAFA,#C8102E", "TOT" to "#FAFAFA,,#FAFAFA,#14213D,#14213D",
            "MCI" to "#8EC5EB,,#8EC5EB,#1C2C5B,#FAFAFA", "EVE" to "#1F4BA5,,#1F4BA5,#FAFAFA,#FAFAFA",
        )
        val ko = "2026-12-19T15:00:00Z"
        val all = listOf(
            Game(1, ko, "CHE", "AVL", k["CHE"]!!, k["AVL"]!!, 0, 2, 78, false), Game(2, ko, "BRE", "NEW", k["BRE"]!!, k["NEW"]!!, 2, 1, 67, false),
            Game(3, ko, "LIV", "TOT", k["LIV"]!!, k["TOT"]!!, 3, 1, 90, true), Game(4, ko, "MCI", "EVE", k["MCI"]!!, k["EVE"]!!, 1, 1, 22, false),
        )
        show(context, all.take(count))
    }

    @SuppressLint("MissingPermission")
    private fun show(context: Context, games: List<Game>) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.cancel(ID)
        val keep = games.map { GAME_ID + it.id }.toSet()
        for (n in manager.activeNotifications) if (n.id >= GAME_ID && n.id !in keep) manager.cancel(n.id)
        if (games.isEmpty()) return
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        if (manager.getNotificationChannel(CHANNEL) == null) {
            val channel = NotificationChannel(CHANNEL, "Live scores", NotificationManager.IMPORTANCE_DEFAULT)
            channel.description = "The scores while matches are on"
            channel.setSound(null, null)
            channel.enableVibration(false)
            channel.setShowBadge(false)
            manager.createNotificationChannel(channel)
            runCatching { manager.deleteNotificationChannel(OLD_CHANNEL) }
        }
        val density = context.resources.displayMetrics.density
        for (g in games) {
            // One notification a game: folded a row, open a scoreboard. (The title and text are what a watch or
            // a screen reader gets.)
            val pkg = context.packageName
            val small = RemoteViews(pkg, R.layout.live_small)
            fill(small, g, (density * 26).toInt())
            val big = RemoteViews(pkg, R.layout.live_board)
            fill(big, g, (density * 50).toInt())
            val builder = Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setColor(ACCENT)
                .setContentTitle(g.line)
                .setContentText(g.clock)
                .setContentIntent(Widgets.open(context, "gameweek"))
                .setOngoing(!g.over)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setSortKey("${g.kickoff}-${g.id}")
                .setTimeoutAfter(3 * 60 * 60 * 1000L)
                .setCategory(Notification.CATEGORY_STATUS)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setStyle(Notification.DecoratedCustomViewStyle())
                .setCustomContentView(small)
                .setCustomBigContentView(big)
            runCatching { manager.notify(GAME_ID + g.id, builder.build()) }.onFailure { android.util.Log.w("LiveShots", "not posted", it) }
        }
    }

    /** One game in either layout (live_small.xml, live_board.xml): both kits and clubs, the score, the minute. */
    private fun fill(v: RemoteViews, g: Game, kit: Int) {
        v.setImageViewBitmap(R.id.home_kit, shirt(g.homeKit, kit))
        v.setImageViewBitmap(R.id.away_kit, shirt(g.awayKit, kit))
        v.setTextViewText(R.id.home, g.home)
        v.setTextViewText(R.id.away, g.away)
        v.setTextViewText(R.id.home_score, "${g.homeScore}")
        v.setTextViewText(R.id.away_score, "${g.awayScore}")
        v.setTextViewText(R.id.minute, g.clock)
        v.setInt(R.id.minute, "setBackgroundResource", if (g.over) R.drawable.live_pill_over else R.drawable.live_pill)
    }

    /**
     * New installs start with exact alarms off, and then Android may hold a wake back for many minutes while a
     * game is on. The first time matches are on and that is so, offer the switch, once. Turning it on wakes the
     * Receiver, which looks at the scores and sets the next wake on the minute.
     */
    fun offer(activity: Activity) {
        if (Build.VERSION.SDK_INT < 31 || activity.isFinishing) return
        val kit = kit(activity) ?: return
        val now = System.currentTimeMillis()
        if (!kit.optBoolean("on", true) || windows(kit).none { now in it.second..it.third }) return
        val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean(ASKED_EXACT, false)) return
        val alarms = activity.getSystemService(AlarmManager::class.java) ?: return
        val manager = activity.getSystemService(NotificationManager::class.java) ?: return
        if (!manager.areNotificationsEnabled() || exact(alarms)) return
        prefs.edit().putBoolean(ASKED_EXACT, true).apply()
        AlertDialog.Builder(activity)
            .setTitle("Keep live scores up to the minute?")
            .setMessage("Allow alarms for Sidekick, so scores update on time while the app is closed.")
            .setPositiveButton("Allow") { _, _ ->
                runCatching { activity.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${activity.packageName}"))) }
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

}
