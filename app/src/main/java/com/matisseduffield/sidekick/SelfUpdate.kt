package com.matisseduffield.sidekick

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.IntentCompat
import org.json.JSONObject
import java.io.File
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

/**
 * TEST builds only: the app fetches and installs its own newer builds, so a
 * tester downloads the APK once. Each push publishes a build and a small
 * version.json beside it (.github/workflows/test-apk.yml); on opening, the app
 * reads that file, downloads a newer build, checks it against the checksum in
 * the file, and offers it. Android itself checks that the build is signed with
 * the same key as the one installed.
 *
 * The Google Play build has none of this: BuildConfig.SELF_UPDATE is false there
 * (so this code is stripped) and its manifest has no install permission.
 */
object SelfUpdate {
    private const val BASE = "https://github.com/matisseduffield/armband/releases/download/test/"
    private const val ACTION = "com.matisseduffield.sidekick.SELF_UPDATE_STATUS"
    private const val CHANNEL = "updates"
    private const val EVERY_MS = 5 * 60 * 1000L

    @Volatile private var busy = false
    private var checked = 0L
    private var later = 0          // the build "Later" was said to; not offered again until the app restarts

    /** Called whenever the app comes to the front. */
    fun check(activity: Activity) {
        if (!BuildConfig.SELF_UPDATE || busy) return
        val now = SystemClock.elapsedRealtime()
        if (checked != 0L && now - checked < EVERY_MS) return
        checked = now
        busy = true
        val app = activity.applicationContext
        val front = WeakReference(activity)
        thread(name = "self-update") {
            try {
                val info = JSONObject(text(BASE + "version.json"))
                val code = info.getInt("code")
                val sum = info.getString("sha256")
                app.cacheDir.listFiles { f -> f.name.startsWith("update-") && f.name != "update-$code.apk" }?.forEach { it.delete() }
                if (code > BuildConfig.VERSION_CODE && code != later) {
                    val file = File(app.cacheDir, "update-$code.apk")
                    if (!file.exists() || sha256(file) != sum) download(BASE + "Fantasy-Sidekick-test.apk", file)
                    if (sha256(file) == sum) {
                        front.get()?.let { a -> a.runOnUiThread { offer(a, file, code, info.optString("name", code.toString())) } }
                    } else {
                        file.delete()      // the build and its version file are a moment apart; next time
                    }
                }
            } catch (_: Exception) {
                // No connection, or nothing published: try again next time.
            } finally {
                busy = false
            }
        }
    }

    private fun offer(activity: Activity, file: File, code: Int, name: String) {
        if (activity.isFinishing || activity.isDestroyed) return
        // A dialog theme of its own with a solid card behind it: under the app's see-through bars
        // theme the box was drawn almost clear over the page.
        val night = (activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val dialog = AlertDialog.Builder(activity, if (night) android.R.style.Theme_Material_Dialog_Alert else android.R.style.Theme_Material_Light_Dialog_Alert)
            .setTitle("Update ready")
            .setMessage("Test build $name")
            .setPositiveButton("Update") { _, _ ->
                if (!activity.packageManager.canRequestPackageInstalls()) {
                    // Android asks once: allow this app to install its updates. Coming back offers the update again.
                    checked = 0L
                    runCatching {
                        activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.packageName)))
                    }
                } else {
                    runCatching { install(activity.applicationContext, file) }
                        .onFailure { Toast.makeText(activity, "Update failed: ${it.message}", Toast.LENGTH_LONG).show() }
                }
            }
            .setNegativeButton("Later") { _, _ -> later = code }
            .create()
        dialog.window?.setBackgroundDrawable(
            GradientDrawable().apply {
                setColor(if (night) Color.rgb(0x1B, 0x1E, 0x21) else Color.WHITE)
                cornerRadius = 24 * activity.resources.displayMetrics.density
            },
        )
        dialog.show()
    }

    private fun install(context: Context, file: File) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(file.length())
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("base.apk", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val status = PendingIntent.getBroadcast(context, id, Intent(context, Status::class.java).setAction(ACTION), flags)
            session.commit(status.intentSender)
        }
    }

    private fun text(url: String): String = open(url).let { c -> try { c.inputStream.bufferedReader().readText() } finally { c.disconnect() } }

    private fun download(url: String, to: File) {
        val c = open(url)
        try { c.inputStream.use { input -> to.outputStream().use { input.copyTo(it) } } } finally { c.disconnect() }
    }

    private fun open(url: String): HttpURLConnection = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 15_000
        readTimeout = 30_000
        useCaches = false
        if (responseCode != 200) { disconnect(); throw IllegalStateException("HTTP $responseCode") }
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) { val n = input.read(buffer); if (n < 0) break; digest.update(buffer, 0, n) }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    /** What Android says about an install: asks to confirm it, or why it failed. */
    class Status : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    val confirm = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java) ?: return
                    runCatching { context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                }
                PackageInstaller.STATUS_SUCCESS -> Unit      // the app has been replaced by now
                else -> Toast.makeText(context, "Update failed: " + (intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "unknown"), Toast.LENGTH_LONG).show()
            }
        }
    }

    /** Updating closes the app, so a notification offers the way back in (if notifications are allowed). */
    class Replaced : BroadcastReceiver() {
        @SuppressLint("MissingPermission")      // asked for with the reminders; checked just below
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
            val notes = NotificationManagerCompat.from(context)
            if (!notes.areNotificationsEnabled()) return
            if (Build.VERSION.SDK_INT >= 26) {
                context.getSystemService(NotificationManager::class.java)
                    .createNotificationChannel(NotificationChannel(CHANNEL, "Test build updates", NotificationManager.IMPORTANCE_DEFAULT))
            }
            val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val note = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle("Fantasy Sidekick updated")
                .setContentText("Test build ${BuildConfig.VERSION_NAME}. Tap to open.")
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
            runCatching { notes.notify(9001, note) }
        }
    }
}
