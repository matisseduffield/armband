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
        val people = listOf("Tom" to 1012, "Lachie" to 1001, "Alex" to 987, "Sam" to 975, "Priya" to 941, "Jack" to 930)
        fun state(leftMs: Long, live: Boolean) = JSONObject()
            .put("deadlines", JSONArray(listOf(JSONObject().put("gw", 16).put("at", now + leftMs))))
            .put("zone", "Australia/Adelaide").put("gw", 15).put("state", if (live) "live" else "final")
            .put("rows", JSONArray(people.mapIndexed { i, (name, total) -> JSONObject().put("name", name).put("total", total).put("gw", 71 - i * 6).put("me", name == "Alex") }))
        val cases = listOf(
            "days" to state(3 * 86_400_000L + 11 * 3_600_000L + 60_000, live = true),
            "hours" to state(5 * 3_600_000L + 42 * 60_000L, live = false),
            "new" to null,
        )
        val out = getExternalFilesDir(null) ?: filesDir
        val dp = { v: Float -> TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).toInt() }
        for ((name, saved) in cases) for (kind in Widgets.Kind.entries) {
            val face = Widgets.views(this, saved, now, kind).apply(this, FrameLayout(this))
            val w = dp(if (kind == Widgets.Kind.WIDE) 352f else 170f)
            val h = dp(if (kind == Widgets.Kind.DEADLINE) 76f else 170f)
            val margin = dp(24f)
            face.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
            face.layout(0, 0, w, h)
            val bitmap = Bitmap.createBitmap(w + 2 * margin, h + 2 * margin, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            canvas.drawColor(if (dark) Color.rgb(0x1B, 0x23, 0x33) else Color.rgb(0xC9, 0xD6, 0xEA))
            canvas.translate(margin.toFloat(), margin.toFloat())
            face.draw(canvas)
            File(out, "widget-$name-${kind.name.lowercase()}-${if (dark) "dark" else "light"}.png")
                .outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        File(out, "done-${if (dark) "dark" else "light"}").writeText("ok")
        finish()
    }
}
