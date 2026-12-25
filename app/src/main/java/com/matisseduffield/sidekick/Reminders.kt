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
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray

/**
 * Reminders. The page plans them (web/native.js: a day and two hours before each
 * of the next few deadlines, and when the teams are out, as switched on in Settings) and sends
 * the list; each one is an inexact alarm that shows a notification when it goes
 * off. Opening the app sends the list again, so a moved deadline is picked up.
 *
 * Android drops every alarm when the phone restarts, so the list is kept here as
 * sent and set again after a restart (and after the app is updated).
 */
object Reminders {
    private const val CHANNEL = "deadline"
    private const val MOST = 14
    private const val WINDOW_MS = 10 * 60 * 1000L

    fun allowed(context: Context) = NotificationManagerCompat.from(context).areNotificationsEnabled()

    private const val PREFS = "reminders"
    private const val KEY = "items"

    /** The list the page sent: kept, and its alarms set in place of the last one's. */
    fun replace(context: Context, items: JSONArray) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, items.toString()).apply()
        set(context, items)
    }

    /** After a restart or an update: the alarms for what is left of the list last sent. */
    fun restore(context: Context) {
        val kept = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return
        runCatching { set(context, JSONArray(kept)) }
    }

    private fun set(context: Context, items: JSONArray) {
        val alarms = context.getSystemService(AlarmManager::class.java) ?: return
        for (i in 0 until MOST) {
            PendingIntent.getBroadcast(context, i, Intent(context, Receiver::class.java), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
                ?.let { alarms.cancel(it); it.cancel() }
        }
        for (i in 0 until minOf(items.length(), MOST)) {
            val item = items.optJSONObject(i) ?: continue
            val at = item.optLong("at")
            if (at <= System.currentTimeMillis()) continue
            val intent = Intent(context, Receiver::class.java)
                .putExtra("title", item.optString("title", "Fantasy Sidekick"))
                .putExtra("body", item.optString("body"))
                .putExtra("route", item.optString("route", "team"))
                .putExtra("id", item.optString("id"))
            val pending = PendingIntent.getBroadcast(context, i, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            alarms.setWindow(AlarmManager.RTC_WAKEUP, at, WINDOW_MS, pending)
        }
    }

    /** The phone has restarted, or the app has been updated: the alarms are set again. */
    class Boot : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) { restore(context); LiveScore.restore(context); Prices.plan(context) }
        }
    }

    class Receiver : BroadcastReceiver() {
        @SuppressLint("MissingPermission")
        override fun onReceive(context: Context, intent: Intent) {
            if (!allowed(context)) return
            if (Build.VERSION.SDK_INT >= 33 &&
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) return
            val manager = context.getSystemService(NotificationManager::class.java) ?: return
            manager.createNotificationChannel(NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_DEFAULT))
            // A tap opens the screen it is about: the squad before a deadline, the forecast once teams are out.
            val route = intent.getStringExtra("route")?.takeIf { Regex("^[a-z]+$").matches(it) } ?: "team"
            val open = Widgets.open(context, route)
            val note = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(intent.getStringExtra("title") ?: "Fantasy Sidekick")
                .setContentText(intent.getStringExtra("body") ?: "")
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
            runCatching { NotificationManagerCompat.from(context).notify(100 + (intent.getStringExtra("id") ?: "").hashCode().mod(1000), note) }
        }
    }
}
