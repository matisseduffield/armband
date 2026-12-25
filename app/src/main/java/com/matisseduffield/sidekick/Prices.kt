package com.matisseduffield.sidekick

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.JsonReader
import android.util.JsonToken
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * A word before a price change, with the app closed.
 *
 * FPL changes prices at midnight in the UK, and publishes how likely each change is. Two hours before, an alarm
 * wakes this; it asks FPL (through Sidekick's server) and says which of your players are very likely to rise or
 * fall, and which players you plan to buy are very likely to rise. The page says whose prices matter
 * (web/native.js prices()); the rule is the page's own (FPL.priceDue in web/fpl.js). Nothing likely: no notification.
 */
object Prices {
    private const val PREFS = "prices"
    private const val KIT = "kit"
    private const val SAID = "said"
    private const val CHANNEL = "prices"
    private const val ID = 3
    private const val WAKE = 901
    private const val API = "https://sidekick.teloone.au/api/fpl/bootstrap-static/"
    private const val BEFORE_HOURS = 2L
    // No answer from FPL: asked again after this long, until a quarter of an hour before the change.
    private const val AGAIN_MS = 20 * 60 * 1000L
    private const val LAST_MS = 15 * 60 * 1000L
    private const val SURE = 5
    private val UK: ZoneId = ZoneId.of("Europe/London")

    /** One price about to change: cost is in tenths of a million, way is 1 for a rise and -1 for a fall. */
    data class Move(val id: Int, val name: String, val cost: Int, val way: Int)

    /** The page's list: kept, and the next look set (or, switched off, taken away). */
    fun keep(context: Context, kit: JSONObject) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KIT, kit.toString()).apply()
        plan(context)
    }

    private fun kit(context: Context): JSONObject? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KIT, null)
            ?.let { runCatching { JSONObject(it) }.getOrNull() }?.takeIf { it.optBoolean("on") }

    /** The next change after now: midnight in the UK. */
    fun change(now: Long): Long =
        ZonedDateTime.ofInstant(Instant.ofEpochMilli(now), UK).toLocalDate().plusDays(1).atStartOfDay(UK).toInstant().toEpochMilli()

    /** Sets the next look: two hours before the next change, or `at` when FPL didn't answer. */
    fun plan(context: Context, at: Long? = null) {
        val alarms = context.getSystemService(AlarmManager::class.java) ?: return
        val wake = PendingIntent.getBroadcast(context, WAKE, Intent(context, Receiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        alarms.cancel(wake)
        if (kit(context) == null) return
        val now = System.currentTimeMillis()
        val tonight = change(now)
        val look = tonight - BEFORE_HOURS * 3600_000L
        // Tonight's look has been and gone: tomorrow's.
        val next = at ?: if (look > now) look else change(tonight + 1000L) - BEFORE_HOURS * 3600_000L
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, wake)
    }

    class Receiver : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val done = goAsync()
            val app = context.applicationContext
            Thread {
                val now = System.currentTimeMillis()
                val answered = runCatching { look(app, now) }.getOrDefault(false)
                val again = now + AGAIN_MS
                plan(app, if (answered || again > change(now) - LAST_MS) null else again)
                done.finish()
            }.start()
        }
    }

    /** One look at FPL's figures. False when FPL didn't answer. */
    private fun look(context: Context, now: Long): Boolean {
        val kit = kit(context) ?: return true
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val at = change(now)
        // A phone that slept through the hour before may wake this just after midnight: too early for the next change.
        if (at - now > (BEFORE_HOURS + 1) * 3600_000L || prefs.getLong(SAID, 0L) == at) return true
        val moves = fetch { due(it, ids(kit, "mine"), ids(kit, "want"), at) } ?: return false
        prefs.edit().putLong(SAID, at).apply()
        if (moves.isNotEmpty()) show(context, moves, at, kit.optString("zone"))
        return true
    }

    private fun ids(kit: JSONObject, key: String): Set<Int> {
        val list = kit.optJSONArray(key) ?: JSONArray()
        return (0 until list.length()).map { list.optInt(it) }.toSet()
    }

    fun <T> fetch(read: (InputStream) -> T): T? = runCatching {
        val c = URL(API).openConnection() as HttpURLConnection
        c.connectTimeout = 10_000; c.readTimeout = 15_000
        c.setRequestProperty("Accept", "application/json")
        try { if (c.responseCode == 200) c.inputStream.use(read) else null } finally { c.disconnect() }
    }.getOrNull()

    /**
     * The changes FPL rates very likely at `change`: either way for yours, a rise for one you want to buy. FPL's answer is
     * nearly 2 MB, so it is read as it comes and only the few fields that matter are kept.
     */
    fun due(from: InputStream, mine: Set<Int>, want: Set<Int>, change: Long): List<Move> {
        val out = mutableListOf<Move>()
        JsonReader(from.bufferedReader()).use { r ->
            r.beginObject()
            while (r.hasNext()) {
                if (r.nextName() != "elements" || r.peek() != JsonToken.BEGIN_ARRAY) { r.skipValue(); continue }
                r.beginArray()
                while (r.hasNext()) player(r, change)?.takeIf { it.id in mine || (it.id in want && it.way > 0) }?.let { out += it }
                r.endArray()
            }
            r.endObject()
        }
        return out.sortedWith(compareByDescending<Move> { it.way }.thenByDescending { it.cost })
    }

    private fun player(r: JsonReader, change: Long): Move? {
        var id = 0; var name = ""; var cost = 0; var way = 0; var held = false
        r.beginObject()
        while (r.hasNext()) {
            val key = r.nextName()
            if (r.peek() == JsonToken.NULL) { r.nextNull(); continue }
            when (key) {
                "id" -> id = r.nextInt()
                "web_name" -> name = r.nextString()
                "now_cost" -> cost = r.nextInt()
                "removed", "price_change_calibrating" -> if (r.nextBoolean()) held = true
                "price_change_locked_until" -> if (runCatching { Instant.parse(r.nextString()).toEpochMilli() }.getOrDefault(0L) > change) held = true
                "price_change_projections" -> way = tonight(r)
                else -> r.skipValue()
            }
        }
        r.endObject()
        return if (held || kotlin.math.abs(way) < SURE) null else Move(id, name, cost, if (way > 0) 1 else -1)
    }

    /** How likely the next change is, from the first of the projections: -5 to 5. */
    private fun tonight(r: JsonReader): Int {
        if (r.peek() != JsonToken.BEGIN_ARRAY) { r.skipValue(); return 0 }
        var likely = 0
        r.beginArray()
        while (r.hasNext()) {
            var offset = -1; var rate = 0
            r.beginObject()
            while (r.hasNext()) {
                val key = r.nextName()
                if (r.peek() == JsonToken.NULL) { r.nextNull(); continue }
                when (key) { "offset" -> offset = r.nextInt(); "likelihood" -> rate = r.nextInt(); else -> r.skipValue() }
            }
            r.endObject()
            if (offset == 0) likely = rate
        }
        r.endArray()
        return likely
    }

    /** The words: one player's change with his price, or who is going up and who down. */
    fun words(moves: List<Move>, at: Long, zone: String): Pair<String, String> {
        val home = runCatching { ZoneId.of(zone) }.getOrDefault(ZoneId.systemDefault())
        val time = Instant.ofEpochMilli(at).atZone(home).format(DateTimeFormatter.ofPattern("h:mm a", Locale.UK)).lowercase(Locale.UK)
        val money = { tenths: Int -> "£" + String.format(Locale.UK, "%.1f", tenths / 10.0) + "m" }
        moves.singleOrNull()?.let { return "${it.name} likely to ${if (it.way > 0) "rise" else "fall"}" to "${money(it.cost)} to ${money(it.cost + it.way)} at $time" }
        val names = { way: Int, mark: String -> moves.filter { it.way == way }.takeIf { it.isNotEmpty() }?.let { l -> "$mark ${l.joinToString(", ") { it.name }}" } }
        return "${moves.size} likely price changes at $time" to listOfNotNull(names(1, "▲"), names(-1, "▼")).joinToString("\n")
    }

    @SuppressLint("MissingPermission")
    fun show(context: Context, moves: List<Move>, at: Long, zone: String) {
        if (!Reminders.allowed(context)) return
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Price changes", NotificationManager.IMPORTANCE_DEFAULT))
        val (title, body) = words(moves, at, zone)
        val note = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(title)
            .setContentText(body.replace("\n", "  "))
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(Widgets.open(context, "prices"))
            .setAutoCancel(true)
            // Once the change has happened there is nothing left to act on.
            .setTimeoutAfter(maxOf(60_000L, at - System.currentTimeMillis()))
            .build()
        runCatching { NotificationManagerCompat.from(context).notify(ID, note) }
    }
}
