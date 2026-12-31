package com.matisseduffield.sidekick

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.net.toUri
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/**
 * The FPL sign-in, kept on this phone so Sidekick can show the person's own team
 * as it stands for the coming gameweek, transfers made and all (FPL shows that to
 * the signed-in owner only).
 *
 * How it stays private:
 *  - The sign-in lives in a WebView profile of its own ("fpl"), apart from the app's
 *    page. Nothing reads its cookies or tokens, and nothing of it is sent anywhere
 *    but to FPL's own site.
 *  - To get the team, a WebView nobody sees opens FPL's My Team page in that profile.
 *    FPL's page asks FPL for the team as it always does; a script on FPL's page passes
 *    on that answer, and only that answer (the request for /api/my-team/<id>/).
 *  - Sign out (Settings) deletes the profile.
 *
 * How it lasts (FPL's page throws a sign-in away more readily than an app can live with):
 *  - The page is opened the way FPL's own app opens it (?webview). As a website it signs
 *    out anyone whose "global_sso_id" cookie has gone, though the sign-in itself is good.
 *  - FPL's page renews the sign-in every so often, and forgets it if that fails for any
 *    reason, a dropped connection included. The hook has it forget only when FPL said no.
 *  - Nothing cuts a renewal short: FPL would have moved on to the new one already.
 */
object FplSession {
    const val PROFILE = "fpl"
    const val HOST = "fantasy.premierleague.com"
    private const val PAGE = "https://$HOST/my-team?webview"
    private const val BRIDGE = "sidekickTeam"
    private const val PREFS = "fpl-session"

    /**
     * Run on FPL's page before its own scripts: hands on FPL's answer to "my team", and whether a renewal
     * of the sign-in is under way ("renewing", "renewed", "refused", or "unsure" if FPL couldn't be reached).
     * While unsure, a page nobody sees (HOLD) can't delete the sign-in ("held"): it is left for the next time.
     */
    const val HOOK = """
        (() => {
          if (window.__sidekickHook) return; window.__sidekickHook = 1;
          const want = p => /^\/api\/my-team\/\d{1,9}\/?$/.test(p);
          const path = u => { try { return new URL(u, location.href).pathname; } catch (e) { return ''; } };
          const say = t => { try { $BRIDGE.postMessage(t); } catch (e) {} };
          let unsure = false;
          const mind = r => { if (r.status === 401 || r.status === 403) unsure = !/json/.test(r.headers.get('content-type') || ''); return unsure; };
          const f = window.fetch;
          if (f) window.fetch = function (input) {
            const p = f.apply(this, arguments);
            try {
              const u = String(typeof input === 'string' ? input : (input && (input.url || input.href)) || ''), to = new URL(u, location.href);
              if (to.host === 'account.premierleague.com' && to.pathname === '/as/token') {
                say('renewing');
                p.then(r => { unsure = !r.ok && r.status !== 400 && r.status !== 401; say(r.ok ? 'renewed' : unsure ? 'unsure' : 'refused'); }, () => { unsure = true; say('unsure'); });
              } else if (to.host === location.host && to.pathname.startsWith('/api/')) {
                p.then(r => { const odd = mind(r); if (want(to.pathname)) { if (r.ok) r.clone().text().then(say); else say('status:' + (odd ? 0 : r.status)); } }).catch(() => {});
              }
            } catch (e) {}
            return p;
          };
          const drop = Storage.prototype.removeItem;
          Storage.prototype.removeItem = function (k) {
            if (unsure && window.__sidekickHold && String(k).startsWith('oidc.user:')) return say('held');
            return drop.apply(this, arguments);
          };
          const open = XMLHttpRequest.prototype.open;
          XMLHttpRequest.prototype.open = function (m, u) {
            try { if (want(path(u))) this.addEventListener('load', () => { try { say(this.status === 200 ? this.responseText : 'status:' + this.status); } catch (e) {} }); } catch (e) {}
            return open.apply(this, arguments);
          };
        })();
    """

    private const val HOLD = "window.__sidekickHold = 1;"

    /** Asked on FPL's page if FPL's own page hasn't asked by itself: the same request, with the page's own sign-in (the hook hears the answer). */
    private fun ask(entry: Int) = """
        (async () => {
          try { await fetch('/api/my-team/$entry/', { credentials: 'include' }); } catch (e) {}
        })()
    """

    /** Profiles (kept apart from the app's page), a script before FPL's own, and messages back: all three needed. */
    fun possible() = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) &&
        WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) &&
        WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)

    /** The team this phone signed in as, or 0. */
    fun entry(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("entry", 0)

    fun remember(context: Context, entry: Int) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("entry", entry).apply()
    }

    @SuppressLint("RequiresFeature")
    fun forget(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
        runCatching { ProfileStore.getInstance().deleteProfile(PROFILE) }
    }

    /** Puts a WebView in the kept profile, with the hook on FPL's pages and [heard] for what it passes on. */
    @SuppressLint("RequiresFeature", "SetJavaScriptEnabled")
    fun prepare(web: WebView, heard: (String) -> Unit) {
        ProfileStore.getInstance().getOrCreateProfile(PROFILE)
        WebViewCompat.setProfile(web, PROFILE)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.settings.setSupportMultipleWindows(false)
        val only = setOf("https://$HOST")
        WebViewCompat.addDocumentStartJavaScript(web, HOOK, only)
        WebViewCompat.addWebMessageListener(web, BRIDGE, only) { _, message, origin, isMainFrame, _ ->
            if (isMainFrame && origin == "https://$HOST".toUri()) message.data?.let(heard)
        }
    }

    private var stop: (() -> Unit)? = null
    private var renewing = false
    // The sign-in screen is open: it has the profile to itself, as two pages renewing at once would undo each other.
    private var held = false

    /** For the sign-in screen: ends a fetch under way, letting a renewal finish first, then runs [open]. */
    fun hold(waits: Int = 20, open: () -> Unit) {
        held = true
        if (renewing && waits > 0) { Handler(Looper.getMainLooper()).postDelayed({ hold(waits - 1, open) }, 200); return }
        stop?.invoke()
        open()
    }

    fun release() { held = false }

    /**
     * Fetches the team as it stands, out of sight. [done] gets FPL's answer (JSON text),
     * or "signin" when FPL wants a fresh sign-in, or "failed".
     */
    @SuppressLint("RequiresFeature")
    fun team(activity: Activity, done: (String) -> Unit) {
        val entry = entry(activity)
        if (!possible() || entry <= 0) return done("signin")
        if (held) return done("failed")
        if (stop != null) return
        val later = Handler(Looper.getMainLooper())
        val web = WebView(activity)
        var over = false
        var lapsed = false
        var again = false
        fun finish(result: String) {
            if (over) return
            over = true
            stop = null
            renewing = false
            later.removeCallbacksAndMessages(null)
            later.post {
                web.stopLoading()
                (web.parent as? ViewGroup)?.removeView(web)
                web.destroy()
            }
            done(result)
        }
        // FPL says the sign-in has run out. Its page then tries to sign in by itself, which works while
        // FPL still knows this phone: a little time for that, before asking the person to.
        fun lapse() {
            if (lapsed) return
            lapsed = true
            later.postDelayed({ finish("signin") }, 10000)
        }
        fun giveUp() { if (renewing) later.postDelayed({ finish("failed") }, 10000) else finish("failed") }
        stop = { finish("failed") }
        prepare(web) { text ->
            when {
                over -> Unit
                text.startsWith("{") -> finish(text)
                text == "renewing" -> renewing = true
                text == "renewed" -> {
                    renewing = false
                    // Signed in by itself: My Team once more.
                    if (lapsed && !again) { again = true; later.postDelayed({ if (!over) web.loadUrl(PAGE) }, 1500) }
                }
                text == "refused" -> { renewing = false; lapse() }
                text == "unsure" -> renewing = false
                text == "held" -> finish("failed")
                text == "status:401" || text == "status:403" -> lapse()
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.scheme != "https"
            override fun onPageFinished(view: WebView, url: String) {
                val at = url.toUri()
                if (at.scheme != "https") return
                // Sent to the sign-in pages.
                if (at.host != HOST) return lapse()
                if (at.path?.contains("/my-team") == true) later.postDelayed({ if (!over) web.evaluateJavascript(ask(entry), null) }, 4000)
            }
        }
        // Out of sight but in the window, so the page runs as it would on screen.
        (activity.window.decorView as ViewGroup).addView(web, ViewGroup.LayoutParams(1, 1))
        web.alpha = 0f
        WebViewCompat.addDocumentStartJavaScript(web, HOLD, setOf("https://$HOST"))
        later.postDelayed({ giveUp() }, 30000)
        web.loadUrl(PAGE)
    }
}
