package com.matisseduffield.sidekick

import android.app.Activity
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.widget.FrameLayout
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Debug builds only. Draws the home screen widgets as a launcher would (RemoteViews,
 * applied) to PNGs in the app's external files folder, in the phone's current light
 * or dark: widget-<case>-<kind>-<light|dark>.png.
 */
class WidgetShotsActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val dark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val now = System.currentTimeMillis()
        val people = listOf("Ben" to 951, "Alex" to 944, "Priya" to 930, "Tom" to 918, "Sam" to 905, "Jack" to 890)
        val colours = listOf("#e76624", "#338ced", "#00a888", "#9887ef", "#e24d8b", "#d28e05")
        fun state(leftMs: Long, live: Boolean) = JSONObject()
            .put("deadlines", JSONArray(listOf(JSONObject().put("gw", 16).put("at", now + leftMs))))
            .put("zone", "Australia/Adelaide").put("gw", 15).put("state", if (live) "live" else "final").put("league", "Sunday League")
            .put("rows", JSONArray(people.mapIndexed { i, (name, total) -> JSONObject().put("name", name).put("total", total).put("gw", 85 - i * 6).put("me", name == "Alex").put("color", colours[i]).put("move", if (i == 1) 1 else 0) }))
            .put("me", JSONObject().put("gw", 66).put("total", 944).put("place", 2).put("of", 8).put("move", 1)
                .put("rival", JSONObject().put("name", "Ben").put("gw", 85).put("total", 951).put("color", "#e76624")))
        val cases = listOf(
            "days" to state(3 * 86_400_000L + 11 * 3_600_000L + 60_000, live = true),
            "hours" to state(5 * 3_600_000L + 42 * 60_000L, live = false),
            "new" to null,
        )
        val out = getExternalFilesDir(null) ?: filesDir
        val dp = { v: Float -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).toInt() }
        for ((name, saved) in cases) for ((kind, slim) in Widgets.Kind.entries.map { it to false } + (Widgets.Kind.DEADLINE to true)) {
            val face = Widgets.views(this, saved, now, kind, slim).apply(this, FrameLayout(this))
            val label = if (slim) "slim" else kind.name.lowercase()
            // The slim deadline at the size ColorOS gives it.
            val w = dp(if (kind == Widgets.Kind.DUEL) 352f else if (slim) 150f else 170f)
            val h = dp(if (kind == Widgets.Kind.DEADLINE || kind == Widgets.Kind.DUEL) 84f else 170f)
            val margin = dp(24f)
            face.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
            face.layout(0, 0, w, h)
            val bitmap = Bitmap.createBitmap(w + 2 * margin, h + 2 * margin, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            canvas.drawColor(if (dark) Color.rgb(0x1B, 0x23, 0x33) else Color.rgb(0xC9, 0xD6, 0xEA))
            canvas.translate(margin.toFloat(), margin.toFloat())
            face.draw(canvas)
            File(out, "widget-$name-$label-${if (dark) "dark" else "light"}.png")
                .outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            // The widget alone, for the widget picker's preview (res/drawable-nodpi and -night-nodpi).
            if (name == "days" && !slim) {
                val alone = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                face.draw(Canvas(alone))
                File(out, "widget-preview-${kind.name.lowercase()}-${if (dark) "dark" else "light"}.png")
                    .outputStream().use { alone.compress(Bitmap.CompressFormat.PNG, 100, it) }
            }
        }
        File(out, "done-${if (dark) "dark" else "light"}").writeText("ok")
        finish()
    }
}
