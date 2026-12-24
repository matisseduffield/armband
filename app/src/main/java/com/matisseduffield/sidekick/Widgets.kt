package com.matisseduffield.sidekick

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The home screen widgets: the next deadline (2 by 1), My week (your points and
 * place), Group race (the first five of your group) and Head to head (you against
 * the nearest rival). The page works them out (web/native.js) and sends them
 * whenever it has fresh figures; they are kept here as sent.
 *
 * The page sends every deadline left in the season, so the countdown moves on
 * to the next gameweek by itself. The league rows are as they stood when the
 * app was last open.
 *
 *   { deadlines: [{ gw, at }], zone, gw, state: "live" | "final" | "", league,
 *     rows: [{ name, place, total, gw, me, color, move }],      in order, first place first (level totals share one)
 *     me: { gw, total, place, of, move, rival: { name, gw, total, color } } }
 */
object Widgets {
    private const val PREFS = "widget"
    private const val KEY = "state"
    const val TICK = "com.matisseduffield.sidekick.WIDGET_TICK"
    private const val ROUTE = "route"
    private const val DAY = 86_400_000L
    private const val HOUR = 3_600_000L

    enum class Kind(val layout: Int, val provider: Class<out AppWidgetProvider>, val route: String, val countdown: Boolean = false) {
        DEADLINE(R.layout.widget_deadline, DeadlineWidget::class.java, "team", countdown = true),
        WEEK(R.layout.widget_week, CountdownWidget::class.java, "live"),
        RACE(R.layout.widget_race, TableWidget::class.java, "league"),
        DUEL(R.layout.widget_duel, WideWidget::class.java, "live"),
    }

    /** What the page sent: kept, and every widget drawn again if it changed. */
    fun save(context: Context, msg: JSONObject) {
        msg.remove("type")
        val text = msg.toString()
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getString(KEY, null) == text) return
        prefs.edit().putString(KEY, text).apply()
        refresh(context)
    }

    fun refresh(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        for (kind in Kind.entries) {
            val ids = manager.getAppWidgetIds(ComponentName(context, kind.provider))
            if (ids.isNotEmpty()) draw(context, manager, ids, kind)
        }
    }

    fun draw(context: Context, manager: AppWidgetManager, ids: IntArray, kind: Kind) {
        val saved = runCatching {
            JSONObject(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: "")
        }.getOrNull()
        val now = System.currentTimeMillis()
        for (id in ids) manager.updateAppWidget(id, views(context, saved, now, kind, kind == Kind.DEADLINE && slim(manager, id)))
        if (kind.countdown) nextTick(context, saved, now)
    }

    // ColorOS gives a widget one row tall the icons' labels' line too, so a full card
    // stands taller than the icons and folders beside it. There the deadline is drawn as
    // tall as an icon. Other launchers' icons sit differently, so they keep the full card.
    private val COLOR_OS = Build.MANUFACTURER.lowercase(Locale.ENGLISH) in setOf("oppo", "oneplus", "realme")

    private fun slim(manager: AppWidgetManager, id: Int): Boolean {
        if (!COLOR_OS) return false
        // Upright, a widget's height is its greatest one; 0 when the launcher hasn't said.
        val height = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
        return height == 0 || height in 70..130
    }

    /** The deadline still ahead at [now], as (gameweek, time), or null when the page has sent none. */
    private fun deadline(saved: JSONObject?, now: Long): Pair<Int, Long>? {
        val list = saved?.optJSONArray("deadlines") ?: return null
        for (i in 0 until list.length()) {
            val d = list.optJSONObject(i) ?: continue
            if (d.optLong("at") > now) return d.optInt("gw") to d.optLong("at")
        }
        return null
    }

    /** A widget's face at [now], from what the page last sent ([saved], or null before it has). */
    fun views(context: Context, saved: JSONObject?, now: Long, kind: Kind, slim: Boolean = false): RemoteViews {
        val views = RemoteViews(context.packageName, if (slim) R.layout.widget_slim else kind.layout)
        val said = when (kind) {
            Kind.DEADLINE -> countdown(context, views, saved, now, slim)
            Kind.WEEK -> week(context, views, saved)
            Kind.RACE -> race(context, views, saved)
            Kind.DUEL -> duel(context, views, saved)
        }
        views.setContentDescription(android.R.id.background, said)
        views.setOnClickPendingIntent(android.R.id.background, open(context, kind.route))
        return views
    }

    // "3d 2h" while more than a day is left; inside the last day a clock that
    // runs down by itself to the second, so it is right without being redrawn.
    private fun countdown(context: Context, views: RemoteViews, saved: JSONObject?, now: Long, slim: Boolean): String {
        val next = deadline(saved, now)
        views.setViewVisibility(if (slim) R.id.cdRing else R.id.cdBar, if (next == null) View.GONE else View.VISIBLE)
        if (next == null) {
            views.setTextViewText(R.id.cdTitle, "Deadline")
            // The slim card's text fits itself; the full card's is sized for "3d 2h".
            val ask = SpannableStringBuilder("Open Sidekick")
            if (!slim) ask.setSpan(RelativeSizeSpan(0.6f), 0, ask.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            views.setTextViewText(R.id.cdCount, ask)
            views.setViewVisibility(R.id.cdCount, View.VISIBLE)
            views.setViewVisibility(R.id.cdClock, View.GONE)
            return "No deadline yet"
        }
        val (gw, at) = next
        val left = at - now
        val zone = runCatching { ZoneId.of(saved?.optString("zone").orEmpty()) }.getOrDefault(ZoneId.systemDefault())
        val whenText = DateTimeFormatter.ofPattern(if (left <= DAY) "h:mm" else "EEE h:mm", Locale.ENGLISH).withZone(zone).format(Instant.ofEpochMilli(at)) +
            " " + DateTimeFormatter.ofPattern("a", Locale.ENGLISH).withZone(zone).format(Instant.ofEpochMilli(at)).lowercase(Locale.ENGLISH)
        views.setTextViewText(R.id.cdTitle, if (slim) whenText else "GW$gw · $whenText")
        if (slim) views.setTextViewText(R.id.cdGw, gw.toString())
        // The bar fills as the week before the deadline goes by.
        views.setProgressBar(R.id.cdBar, 1000, (1000 - left * 1000 / (7 * DAY)).coerceIn(30, 1000).toInt(), false)
        if (left > DAY) {
            views.setTextViewText(R.id.cdCount, small(context, listOf(left / DAY to "d", left % DAY / HOUR to "h")))
            views.setViewVisibility(R.id.cdCount, View.VISIBLE)
            views.setViewVisibility(R.id.cdClock, View.GONE)
        } else {
            views.setChronometer(R.id.cdClock, SystemClock.elapsedRealtime() + left, null, true)
            views.setChronometerCountDown(R.id.cdClock, true)
            views.setViewVisibility(R.id.cdClock, View.VISIBLE)
            views.setViewVisibility(R.id.cdCount, View.GONE)
        }
        return "Gameweek $gw deadline $whenText"
    }

    /** "3d 2h", the units smaller and quieter. */
    private fun small(context: Context, parts: List<Pair<Long, String>>): CharSequence {
        val muted = context.getColor(R.color.widget_muted)
        val text = SpannableStringBuilder()
        for ((n, unit) in parts) {
            if (text.isNotEmpty()) text.append(" ")
            text.append(n.toString())
            val from = text.length
            text.append(unit)
            text.setSpan(RelativeSizeSpan(0.55f), from, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            text.setSpan(ForegroundColorSpan(muted), from, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        return text
    }

    private fun ordinal(n: Int): String {
        val s = if (n % 100 in 11..13) "th" else when (n % 10) { 1 -> "st"; 2 -> "nd"; 3 -> "rd"; else -> "th" }
        return "$n$s"
    }

    private fun colour(hex: String?, fallback: Int): Int = runCatching { android.graphics.Color.parseColor(hex) }.getOrDefault(fallback)

    /** A place that moved: ▲ 1 in green, ▼ 2 in red, or nothing. */
    private fun move(context: Context, views: RemoteViews, id: Int, by: Int) {
        views.setViewVisibility(id, if (by == 0) View.GONE else View.VISIBLE)
        if (by == 0) return
        views.setTextViewText(id, (if (by > 0) "▲ " else "▼ ") + kotlin.math.abs(by))
        views.setTextColor(id, context.getColor(if (by > 0) R.color.widget_live else R.color.widget_down))
        views.setInt(id, "setBackgroundResource", if (by > 0) R.drawable.widget_pill_up else R.drawable.widget_pill_down)
    }

    private fun stateWord(saved: JSONObject?) = when (saved?.optString("state")) { "live" -> "● Live"; "final" -> "Final"; else -> "" }

    // My week: this gameweek's points large, your place in the group, and how it moved.
    private fun week(context: Context, views: RemoteViews, saved: JSONObject?): String {
        val me = saved?.optJSONObject("me")
        val gw = saved?.optInt("gw") ?: 0
        views.setTextViewText(R.id.wkTitle, if (gw > 0) "GW$gw" else "My week")
        views.setTextViewText(R.id.wkState, stateWord(saved))
        views.setTextColor(R.id.wkState, context.getColor(if (saved?.optString("state") == "live") R.color.widget_live else R.color.widget_muted))
        if (me == null) {
            views.setTextViewText(R.id.wkPoints, "–")
            views.setTextViewText(R.id.wkUnit, "Open Sidekick")
            views.setTextViewText(R.id.wkPlace, "")
            views.setTextViewText(R.id.wkOf, "")
            views.setViewVisibility(R.id.wkMove, View.GONE)
            return "My week: open Sidekick"
        }
        views.setTextViewText(R.id.wkPoints, me.optInt("gw").toString())
        views.setTextViewText(R.id.wkUnit, "points")
        views.setTextViewText(R.id.wkPlace, ordinal(me.optInt("place")))
        views.setTextViewText(R.id.wkOf, "of ${me.optInt("of")}")
        move(context, views, R.id.wkMove, me.optInt("move"))
        return "Gameweek $gw, ${me.optInt("gw")} points, ${ordinal(me.optInt("place"))} of ${me.optInt("of")}"
    }

    private class Row(val place: Int, val name: String, val total: Int, val me: Boolean, val color: String)

    // Group race: five rows, the first five or, if you are further down, the five around you.
    private fun race(context: Context, views: RemoteViews, saved: JSONObject?): String {
        val list = saved?.optJSONArray("rows")
        val rows = (0 until (list?.length() ?: 0)).mapNotNull { i ->
            val r = list?.optJSONObject(i) ?: return@mapNotNull null
            Row(r.optInt("place", i + 1), r.optString("name"), r.optInt("total"), r.optBoolean("me"), r.optString("color"))
        }
        views.setTextViewText(R.id.rcTitle, saved?.optString("league")?.takeIf { it.isNotEmpty() } ?: "Your group")
        views.setViewVisibility(R.id.rcEmpty, if (rows.isEmpty()) View.VISIBLE else View.GONE)
        val mine = rows.indexOfFirst { it.me }.coerceAtLeast(0)
        val from = if (rows.size <= RACE_ROWS || mine < RACE_ROWS) 0 else (mine - 2).coerceIn(0, rows.size - RACE_ROWS)
        val number = NumberFormat.getIntegerInstance(Locale.ENGLISH)
        val ink = context.getColor(R.color.widget_ink)
        val live = context.getColor(R.color.widget_live)
        for (slot in 0 until RACE_ROWS) {
            val row = rows.getOrNull(from + slot)
            views.setViewVisibility(ROW[slot], if (row == null) View.INVISIBLE else View.VISIBLE)
            if (row == null) continue
            views.setTextViewText(RANK[slot], row.place.toString())
            views.setTextColor(DOT[slot], colour(row.color, live))
            views.setTextViewText(NAME[slot], row.name)
            views.setTextColor(NAME[slot], if (row.me) live else ink)
            views.setTextViewText(TOTAL[slot], number.format(row.total))
        }
        return rows.drop(from).take(RACE_ROWS).joinToString(", ") { "${it.place} ${it.name} ${it.total}" }
    }

    // Head to head: you against the rival just above you (or just below, when you lead).
    private fun duel(context: Context, views: RemoteViews, saved: JSONObject?): String {
        val me = saved?.optJSONObject("me")
        val rival = me?.optJSONObject("rival")
        val live = context.getColor(R.color.widget_live)
        if (me == null || rival == null) {
            views.setTextViewText(R.id.hhMePts, "–")
            views.setTextViewText(R.id.hhRivalPts, "–")
            views.setTextViewText(R.id.hhRivalName, "Rival")
            views.setTextViewText(R.id.hhGap, "Open Sidekick")
            views.setTextColor(R.id.hhGap, context.getColor(R.color.widget_muted))
            views.setInt(R.id.hhGap, "setBackgroundResource", R.drawable.widget_pill_level)
            views.setProgressBar(R.id.hhBar, 1000, 500, false)
            views.setTextViewText(R.id.hhSub, "")
            return "Head to head: open Sidekick"
        }
        val mine = me.optInt("gw"); val theirs = rival.optInt("gw")
        // The gap that matters is in the table: totals.
        val gap = me.optInt("total") - rival.optInt("total")
        views.setTextViewText(R.id.hhMeName, "You")
        views.setTextColor(R.id.hhMeDot, colour(saved.optJSONArray("rows")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.firstOrNull { it.optBoolean("me") }?.optString("color") }, live))
        views.setTextViewText(R.id.hhMePts, mine.toString())
        views.setTextViewText(R.id.hhRivalName, rival.optString("name"))
        views.setTextColor(R.id.hhRivalDot, colour(rival.optString("color"), live))
        views.setTextViewText(R.id.hhRivalPts, theirs.toString())
        views.setTextViewText(R.id.hhGap, when { gap > 0 -> "$gap ahead"; gap < 0 -> "${-gap} behind"; else -> "Level" })
        views.setTextColor(R.id.hhGap, context.getColor(when { gap > 0 -> R.color.widget_live; gap < 0 -> R.color.widget_down; else -> R.color.widget_muted }))
        views.setInt(R.id.hhGap, "setBackgroundResource", when { gap > 0 -> R.drawable.widget_pill_up; gap < 0 -> R.drawable.widget_pill_down; else -> R.drawable.widget_pill_level })
        val both = (mine + theirs).coerceAtLeast(1)
        views.setProgressBar(R.id.hhBar, 1000, if (mine + theirs == 0) 500 else mine * 1000 / both, false)
        val gw = saved.optInt("gw")
        views.setTextViewText(R.id.hhSub, listOf(if (gw > 0) "GW$gw" else "", stateWord(saved).removePrefix("● ")).filter { it.isNotEmpty() }.joinToString(" · "))
        return "You $mine, ${rival.optString("name")} $theirs, ${if (gap >= 0) "$gap ahead" else "${-gap} behind"} in the table"
    }

    fun open(context: Context, route: String): PendingIntent {
        // A different address for each screen, so each has a PendingIntent of its own.
        val intent = Intent(context, MainActivity::class.java)
            .setAction(ROUTE).setData(Uri.parse("sidekick-widget://open/$route")).putExtra(ROUTE, route)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /** The screen a widget's tap asked for, or null. */
    fun routeIn(intent: Intent?): String? {
        if (intent?.action != ROUTE) return null
        val route = intent.getStringExtra(ROUTE)
        intent.action = Intent.ACTION_MAIN
        intent.removeExtra(ROUTE)
        return route
    }

    // The countdown is drawn again when its words change: on the hour while days
    // are left, when the last day starts (the running clock takes over), and
    // when the deadline passes (the next gameweek's takes its place).
    private fun nextTick(context: Context, saved: JSONObject?, now: Long) {
        val alarms = context.getSystemService(AlarmManager::class.java) ?: return
        val pending = PendingIntent.getBroadcast(
            context, 0,
            Intent(context, CountdownWidget::class.java).setAction(TICK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val at = deadline(saved, now)?.second
        if (at == null) { alarms.cancel(pending); return }
        val left = at - now
        val wait = if (left > DAY) (left - DAY).coerceAtMost(left % HOUR) else left
        alarms.setWindow(AlarmManager.RTC, now + wait + 1_000, 60_000, pending)
    }

    private const val RACE_ROWS = 5
    private val ROW = intArrayOf(R.id.row0, R.id.row1, R.id.row2, R.id.row3, R.id.row4)
    private val RANK = intArrayOf(R.id.rank0, R.id.rank1, R.id.rank2, R.id.rank3, R.id.rank4)
    private val DOT = intArrayOf(R.id.dot0, R.id.dot1, R.id.dot2, R.id.dot3, R.id.dot4)
    private val NAME = intArrayOf(R.id.name0, R.id.name1, R.id.name2, R.id.name3, R.id.name4)
    private val TOTAL = intArrayOf(R.id.total0, R.id.total1, R.id.total2, R.id.total3, R.id.total4)
}

/** My week, 2 by 2. (Named for the countdown it once was, so widgets already placed stay.) It also hears the deadline's alarm and a change of time or zone, and redraws them all. */
class CountdownWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) =
        Widgets.draw(context, manager, ids, Widgets.Kind.WEEK)

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Widgets.TICK || intent.action == Intent.ACTION_TIME_CHANGED ||
            intent.action == Intent.ACTION_TIMEZONE_CHANGED
        ) Widgets.refresh(context) else super.onReceive(context, intent)
    }
}

/** The deadline, 2 by 1: the gameweek and when, the time left, and the week's bar. */
class DeadlineWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) =
        Widgets.draw(context, manager, ids, Widgets.Kind.DEADLINE)

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
        Widgets.draw(context, manager, intArrayOf(id), Widgets.Kind.DEADLINE)
}

/** Group race, 2 by 2. */
class TableWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) =
        Widgets.draw(context, manager, ids, Widgets.Kind.RACE)
}

/** Head to head, 4 by 1. */
class WideWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) =
        Widgets.draw(context, manager, ids, Widgets.Kind.DUEL)
}
