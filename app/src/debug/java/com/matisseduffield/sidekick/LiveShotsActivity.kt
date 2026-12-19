package com.matisseduffield.sidekick

import android.app.Activity
import android.os.Bundle

/**
 * Debug builds only. Puts up the live score notification with a made-up week, for pictures of it
 * (.github/workflows/live-shots.yml): `--ez plain true` draws the card used where Live Updates are off.
 */
class LiveShotsActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        LiveScore.sample(this, intent.getBooleanExtra("plain", false))
        finish()
    }
}
