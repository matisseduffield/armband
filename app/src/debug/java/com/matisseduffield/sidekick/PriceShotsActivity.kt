package com.matisseduffield.sidekick

import android.app.Activity
import android.os.Bundle
import android.util.Log

/**
 * Debug builds only. Puts up the price alert from a made-up answer of FPL's, for pictures of it
 * (.github/workflows/live-shots.yml), after checking the rule on it: `--ei moves 1` for one change,
 * otherwise three. Then reads FPL's real answer and notes what it found and how long that took.
 */
class PriceShotsActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val now = System.currentTimeMillis()
        val at = Prices.change(now)
        val held = java.time.Instant.ofEpochMilli(at + 1000L)
        fun p(id: Int, name: String, cost: Int, likely: Int, more: String = "") =
            """{"id":$id,"web_name":"$name","now_cost":$cost,"news":null,"price_change_projections":[{"offset":0,"projected_percent":"9","likelihood":$likely},{"offset":1,"projected_percent":"9","likelihood":5}],"price_change_locked_until":null,"price_change_calibrating":false$more}"""
        val json = """{"events":[{"id":1}],"elements":[${p(1, "Barnes", 66, 5)},${p(2, "Wirtz", 81, -5)},${p(3, "Rogers", 80, 5)},${p(4, "Sold", 50, -5)},${p(5, "Unsure", 50, 4)},${p(6, "Held", 50, 5).replace("\"price_change_locked_until\":null", "\"price_change_locked_until\":\"$held\"")},${p(7, "Other", 50, 5)}],"teams":[]}"""
        // Yours: 1, 2, 5 and 6. Planned: 3 and 4 (a fall for him is good news, so nothing is said).
        val moves = Prices.due(json.byteInputStream(), setOf(1, 2, 5, 6), setOf(3, 4), at)
        Log.i("PriceShots", if (moves.map { it.name to it.way } == listOf("Rogers" to 1, "Barnes" to 1, "Wirtz" to -1)) "rule ok" else "rule WRONG: $moves")
        Prices.show(this, if (intent.getIntExtra("moves", 3) == 1) moves.filter { it.name == "Barnes" } else moves, at, "Australia/Adelaide")
        Thread {
            val start = System.currentTimeMillis()
            val real = Prices.fetch { Prices.due(it, (1..2000).toSet(), emptySet(), at) }
            Log.i("PriceShots", "FPL's own: ${real?.joinToString { "${it.name} ${it.way}" } ?: "no answer"} in ${System.currentTimeMillis() - start} ms, next change ${java.time.Instant.ofEpochMilli(at)}")
        }.start()
        finish()
    }
}
