package com.matisseduffield.sidekick

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContract
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * Set-up without a link: the person signs in on FPL's own website, shown here,
 * and Sidekick learns one thing from it, the number of their team.
 *
 * What this screen does and does not do:
 *  - It shows FPL's pages as they are. Nothing is typed for the person, and what
 *    they type is never read: no script here looks at a form, a cookie or a token.
 *  - The team number comes from one of three places, all of them FPL's own:
 *    the address of the "my team" request FPL's page makes for whoever is signed
 *    in (/api/my-team/<number>/), FPL's answer to "who am I" (/api/me/) asked by
 *    the page itself, or the Points link in FPL's menu.
 *  - It runs in a WebView profile of its own, so the app's page never shares anything
 *    with it. Where the phone's WebView can, the sign-in is kept in that profile
 *    (FplSession) so Sidekick can show the person's own team as it stands; Sign out
 *    in Settings deletes it. On an older WebView nothing is kept: the profile is
 *    deleted, or the cookies and FPL's stored data cleared, when the screen closes.
 *  - The bar at the top always shows which site is on screen.
 */
class SignInActivity : ComponentActivity() {
    /** Opens the screen; answers the team number, 0 if the account has no team yet, or null if it was closed. */
    class Ask : ActivityResultContract<Unit, Int?>() {
        /** FPL's answer for the team as it stands, if the sign-in saw it (read once). */
        var team: String? = null
        override fun createIntent(context: Context, input: Unit) = Intent(context, SignInActivity::class.java)
        override fun parseResult(resultCode: Int, intent: Intent?): Int? =
            if (resultCode == Activity.RESULT_OK) intent?.getIntExtra(ENTRY, 0).also { team = intent?.getStringExtra(TEAM) } else null
    }

    companion object {
        const val ENTRY = "entry"
        const val TEAM = "team"
        private const val FPL = "fantasy.premierleague.com"
        private const val START = "https://$FPL/my-team"
        private const val PROFILE = "fpl-sign-in"
        private const val BRIDGE = "sidekickSignIn"
        private val MY_TEAM = Regex("^/api/my-team/(\\d{1,9})/")
        // Asked inside FPL's page, so the page's own sign-in answers it: who is signed in, and
        // the Points link in the menu. Only the number, or "none", is handed over.
        private const val WHO = """
            (async () => {
              const say = v => { try { $BRIDGE.postMessage(String(v)); } catch (e) {} };
              try {
                const link = [...document.querySelectorAll('nav a[href*="/entry/"], header a[href*="/entry/"]')].map(a => (a.getAttribute('href') || '').match(/\/entry\/(\d{1,9})\/event\/\d+/)).find(Boolean);
                if (link) return say(link[1]);
                const r = await fetch('/api/me/', { credentials: 'include' });
                const j = await r.json();
                if (j && j.player) say(j.player.entry ? j.player.entry : 'none');
              } catch (e) {}
            })()
        """

        /** Whether this phone's WebView can host the sign-in at all (the answer comes back over a message listener). */
        fun possible() = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
    }

    private lateinit var web: WebView
    private lateinit var site: TextView
    private val later = Handler(Looper.getMainLooper())
    private var ownProfile = false
    // The sign-in is kept (FplSession), and what FPL's page said about the team while it was open.
    private var kept = false
    private var team: String? = null
    private var noTeam = false
    private var done = false
    // The person has been to another site (FPL's sign-in lives on one) and come back.
    private var wentToSignIn = false
    private var nudged = false

    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val bg = if (night) Color.rgb(0x0E, 0x10, 0x12) else Color.rgb(0xF2, 0xF3, 0xF0)
        val ink = if (night) Color.rgb(0xF1, 0xF3, 0xF2) else Color.rgb(0x15, 0x18, 0x1A)
        val muted = if (night) Color.rgb(0x97, 0x9D, 0x9C) else Color.rgb(0x62, 0x68, 0x67)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = !night
            isAppearanceLightNavigationBars = !night
        }
        val dp = resources.displayMetrics.density

        // The bar: which site this is, and the way out.
        site = TextView(this).apply {
            text = FPL
            setTextColor(muted)
            textSize = 14f
            maxLines = 1
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val close = TextView(this).apply {
            text = getString(R.string.sign_in_close)
            setTextColor(ink)
            textSize = 15f
            typeface = Typeface.DEFAULT_BOLD
            setPadding((16 * dp).toInt(), (12 * dp).toInt(), 0, (12 * dp).toInt())
            setOnClickListener { finish() }
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding((18 * dp).toInt(), 0, (18 * dp).toInt(), 0)
            addView(site)
            addView(close)
        }

        // A stale profile from a sign-in that was cut short is thrown away first.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            runCatching { ProfileStore.getInstance().deleteProfile(PROFILE) }
        }
        web = WebView(this)
        kept = FplSession.possible() && runCatching { FplSession.prepare(web) { if (it.startsWith("{") && it.length < 200_000) team = it } }.isSuccess
        if (!kept && WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            ownProfile = runCatching {
                ProfileStore.getInstance().getOrCreateProfile(PROFILE)
                WebViewCompat.setProfile(web, PROFILE)
            }.isSuccess
        }
        web.apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.setSupportMultipleWindows(false)
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
            webViewClient = object : WebViewClient() {
                // Only the address of a request is looked at, never what is in it.
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                    val url = request.url
                    if (url.host == FPL) {
                        MY_TEAM.find(url.path.orEmpty())?.groupValues?.get(1)?.toIntOrNull()?.let { id -> later.post { found(id) } }
                        // FPL's page asking "who am I" after a sign-in: ask the same, and if that says
                        // nothing, open My Team once, where FPL's page names the team itself.
                        if (url.path == "/api/me/" && wentToSignIn) later.postDelayed({ ask(); nudge() }, 2500)
                    }
                    return null
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    request.url.scheme != "https"      // nothing but secure pages

                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) = shown(url)
                override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) = shown(url)
                override fun onPageFinished(view: WebView, url: String) {
                    shown(url)
                    if (url.toUri().host == FPL) ask()
                }
            }
        }
        // The page's answer: a team number, or "none" for an account with no team yet. Only FPL's own site can send it.
        WebViewCompat.addWebMessageListener(web, BRIDGE, setOf("https://$FPL")) { _, message, origin, isMainFrame, _ ->
            if (!isMainFrame || origin != "https://$FPL".toUri()) return@addWebMessageListener
            val text = message.data.orEmpty()
            if (text == "none") found(0) else text.toIntOrNull()?.takeIf { it > 0 }?.let { found(it) }
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(bg)
            addView(bar)
            addView(web)
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)
        // Back goes back a page of FPL's site first, then leaves.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { if (web.canGoBack()) web.goBack() else finish() }
        })
        web.loadUrl(START)
    }

    // The bar follows the page: the person always sees whose site they are typing into.
    private fun shown(url: String) {
        if (done) return
        val host = url.toUri().host.orEmpty()
        site.text = host
        if (host.isNotEmpty() && host != FPL) wentToSignIn = true
    }

    private fun ask() {
        if (!done && web.url?.toUri()?.host == FPL) web.evaluateJavascript(WHO, null)
    }

    private fun nudge() {
        if (done || nudged || web.url?.toUri()?.host != FPL) return
        nudged = true
        if (web.url?.toUri()?.path?.contains("my-team") != true) web.loadUrl(START)
    }

    private fun found(entry: Int) {
        if (done) return
        // 0 is an account with no team: it only counts once the person has actually signed in.
        if (entry == 0 && !wentToSignIn) return
        done = true
        if (kept && entry > 0) FplSession.remember(this, entry)
        noTeam = entry == 0
        setResult(Activity.RESULT_OK, Intent().putExtra(ENTRY, entry).apply { team?.let { putExtra(TEAM, it) } })
        // FPL's page ends here: left running while the screen closes, it can go on to sign out (see FplSession).
        web.loadUrl("about:blank")
        finish()
    }

    // The sign-in is not kept: its profile goes, or on an older WebView its cookies and FPL's stored data.
    @SuppressLint("RequiresFeature")
    override fun onDestroy() {
        later.removeCallbacksAndMessages(null)
        web.stopLoading()
        (web.parent as? LinearLayout)?.removeView(web)
        web.destroy()
        if (kept) {
            // Kept for the team as it stands; an account with no team keeps nothing.
            if (done && noTeam) FplSession.forget(this)
        } else if (ownProfile) {
            runCatching { ProfileStore.getInstance().deleteProfile(PROFILE) }
        } else {
            // The app's own page keeps nothing in cookies, so clearing them all loses nothing of Sidekick's.
            runCatching { CookieManager.getInstance().removeAllCookies(null) }
            runCatching { for (host in listOf(FPL, "account.premierleague.com", "users.premierleague.com", "www.premierleague.com")) WebStorage.getInstance().deleteOrigin("https://$host") }
        }
        super.onDestroy()
    }
}
