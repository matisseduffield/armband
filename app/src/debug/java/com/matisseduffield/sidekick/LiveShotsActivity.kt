package com.matisseduffield.sidekick

import android.app.Activity
import android.os.Bundle

/**
 * Debug builds only. Puts up the live scores notification with made-up games, for pictures of it
 * (.github/workflows/live-shots.yml): `--ez plain true` draws the card used where Live Updates are off,
 * `--ei games N` shows N games at once.
 */
class LiveShotsActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        LiveScore.sample(this, intent.getBooleanExtra("plain", false), intent.getIntExtra("games", 1))
        finish()
    }
}
