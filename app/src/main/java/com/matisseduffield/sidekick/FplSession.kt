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
 */
object FplSession {
    const val PROFILE = "fpl"
    const val HOST = "fantasy.premierleague.com"
    private const val PAGE = "https://$HOST/my-team"
    private const val BRIDGE = "sidekickTeam"
    private const val PREFS = "fpl-session"

    /** Run on FPL's page before its own scripts: hands on FPL's answer to "my team", nothing else. */
    const val HOOK = """
        (() => {
          if (window.__sidekickHook) return; window.__sidekickHook = 1;
          const want = p => /^\/api\/my-team\/\d{1,9}\/?$/.test(p);
          const path = u => { try { return new URL(u, location.href).pathname; } catch (e) { return ''; } };
          const say = t => { try { $BRIDGE.postMessage(t); } catch (e) {} };
          const f = window.fetch;
          if (f) window.fetch = function (input) {
            const p = f.apply(this, arguments);
            try {
              const u = typeof input === 'string' ? input : (input && input.url) || '';
              if (want(path(u))) p.then(r => r.ok ? r.clone().text().then(say) : say('status:' + r.status)).catch(() => {});
            } catch (e) {}
            return p;
          };
          const open = XMLHttpRequest.prototype.open;
          XMLHttpRequest.prototype.open = function (m, u) {
            try { if (want(path(u))) this.addEventListener('load', () => { try { say(this.status === 200 ? this.responseText : 'status:' + this.status); } catch (e) {} }); } catch (e) {}
            return open.apply(this, arguments);
          };
        })();
    """

    /** Asked on FPL's page if FPL's own page hasn't asked by itself: the same request, with the page's own sign-in. */
    private fun ask(entry: Int) = """
        (async () => {
          const say = t => { try { $BRIDGE.postMessage(t); } catch (e) {} };
          try { const r = await fetch('/api/my-team/$entry/', { credentials: 'include' }); say(r.ok ? await r.text() : 'status:' + r.status); } catch (e) {}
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

    private var busy = false

    /**
     * Fetches the team as it stands, out of sight. [done] gets FPL's answer (JSON text),
     * or "signin" when FPL wants a fresh sign-in, or "failed".
     */
    @SuppressLint("RequiresFeature")
    fun team(activity: Activity, done: (String) -> Unit) {
        val entry = entry(activity)
        if (!possible() || entry <= 0) return done("signin")
        if (busy) return
        busy = true
        val later = Handler(Looper.getMainLooper())
        val web = WebView(activity)
        var over = false
        fun finish(result: String) {
            if (over) return
            over = true
            busy = false
            later.removeCallbacksAndMessages(null)
            later.post {
                web.stopLoading()
                (web.parent as? ViewGroup)?.removeView(web)
                web.destroy()
            }
            done(result)
        }
        prepare(web) { text ->
            when {
                text.startsWith("{") -> finish(text)
                text == "status:401" || text == "status:403" -> finish("signin")
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.scheme != "https"
            override fun onPageFinished(view: WebView, url: String) {
                val host = url.toUri().host.orEmpty()
                // Sent to the sign-in pages: the kept sign-in has run out.
                if (host.isNotEmpty() && host != HOST) return finish("signin")
                if (url.toUri().path?.startsWith("/my-team") == true) later.postDelayed({ if (!over) web.evaluateJavascript(ask(entry), null) }, 4000)
            }
        }
        // Out of sight but in the window, so the page runs as it would on screen.
        (activity.window.decorView as ViewGroup).addView(web, ViewGroup.LayoutParams(1, 1))
        web.alpha = 0f
        later.postDelayed({ finish("failed") }, 30000)
        web.loadUrl(PAGE)
    }
}
