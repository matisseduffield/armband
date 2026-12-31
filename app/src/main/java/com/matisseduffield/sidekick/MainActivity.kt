package com.matisseduffield.sidekick

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.view.textclassifier.TextClassifier
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * Hosts web/index.html (bundled as assets) in a WebView. The asset loader serves
 * it from a real https origin, so the page's storage behaves exactly as it does
 * in a browser. A message bridge, limited to that origin, lets the page drive
 * Back, the bar colours, the widgets and the deadline reminders.
 *
 * The page draws under the status bar and the gesture bar; it is told how tall
 * they are and keeps its own content clear of them.
 */
class MainActivity : ComponentActivity() {
    private companion object {
        const val APP_HOST = WebViewAssetLoader.DEFAULT_DOMAIN
        const val APP_ORIGIN = "https://$APP_HOST"
        const val START_URL = "$APP_ORIGIN/assets/index.html"
        const val BRIDGE_NAME = "sidekickApp"
        // The page's sidekickBack() goes back a screen and says whether it did.
        const val BACK_JS = "(() => typeof sidekickBack === 'function' && sidekickBack() === true)()"
        val ROUTE = Regex("^[a-z]+$")
        // The only links set-up starts from: a page of the FPL website, or a group's invite.
        val LINK = Regex("fantasy\\.premierleague\\.com/|sidekick\\.teloone\\.au/join/", RegexOption.IGNORE_CASE)
        val TEXT_KINDS = listOf(ClipDescription.MIMETYPE_TEXT_PLAIN, ClipDescription.MIMETYPE_TEXT_HTML, ClipDescription.MIMETYPE_TEXT_URILIST)
    }

    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private var renderGone = false
    private var page: JavaScriptReplyProxy? = null
    // The bars' heights, in the page's own units, as last measured.
    private var barTop = 0
    private var barBottom = 0
    // Text shared to the app before its page was ready to hear it.
    private var shared: String? = null
    // The clipboard as last looked at without being asked, so the same copy is only looked at once.
    private var clipSeen = -1L
    private var clipWhenFocused = false

    // Back is only intercepted while the page has somewhere to go back to (it
    // says so), so the system's predictive back gesture works on Home.
    private val pageBack = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            web.evaluateJavascript(BACK_JS) { handled -> if (handled != "true") moveTaskToBack(true) }
        }
    }

    // Light or dark as picked in Settings (the page sends it); "system" follows the phone.
    private fun showBars(mode: String) {
        val night = when (mode) {
            "dark" -> true
            "light" -> false
            else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        }
        val bg = if (night) Color.rgb(0x0E, 0x10, 0x12) else Color.rgb(0xF2, 0xF3, 0xF0)
        root.setBackgroundColor(bg)
        web.setBackgroundColor(bg)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = !night
            isAppearanceLightNavigationBars = !night
        }
    }

    // Asking to send deadline reminders (Android 13 and later ask; before that it's allowed).
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        send(JSONObject().put("type", "notifications").put("allowed", Reminders.allowed(this)))
    }

    // Signing in on FPL's own site to find the team (SignInActivity): the page hears the
    // team number, 0 for an account with no team yet, or nothing if the screen was closed.
    // With the sign-in kept (FplSession), FPL's answer for the team as it stands comes too, if the sign-in saw it.
    private val askSignIn = SignInActivity.Ask()
    private val signIn = registerForActivityResult(askSignIn) { entry ->
        FplSession.release()
        send(JSONObject().put("type", "signedin").put("entry", entry ?: JSONObject.NULL).put("kept", FplSession.entry(this) > 0))
        askSignIn.team?.let { send(JSONObject().put("type", "myteam").put("team", it)) }
        askSignIn.team = null
    }

    // A picture for the page (the official result screenshot kept with a report):
    // the phone's own picker, which needs no permission.
    private var picking: ValueCallback<Array<Uri>>? = null
    private val pickPicture = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        picking?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        picking = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            // Follow the phone's font size setting, up to the point the pitch still fits.
            settings.textZoom = (resources.configuration.fontScale.coerceIn(0.85f, 1.15f) * 100).toInt()
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                    picking?.onReceiveValue(null)
                    picking = callback
                    val opened = runCatching { pickPicture.launch("image/*") }.isSuccess
                    if (!opened) picking = null
                    return opened
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    assets.shouldInterceptRequest(request.url)

                override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                    pageBack.isEnabled = false
                }

                // If Android ends the page's renderer (low memory), start the
                // screen again rather than letting the whole app crash.
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    renderGone = true
                    recreate()
                    return true
                }

                // Anything that isn't the app's own page opens in the phone's browser.
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (request.url.host == APP_HOST) return false
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                    return true
                }
            }
        }

        root = FrameLayout(this).apply { addView(web) }
        showBars("system")
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            // The keyboard pushes the page up; the bars are the page's to draw under.
            view.setPadding(bars.left, 0, bars.right, ime.bottom)
            val density = resources.displayMetrics.density
            val zoom = web.settings.textZoom / 100f
            val top = (bars.top / density / zoom).toInt()
            val bottom = if (ime.bottom > 0) 0 else (bars.bottom / density / zoom).toInt()
            if (top != barTop || bottom != barBottom) {
                barTop = top
                barBottom = bottom
                send(JSONObject().put("type", "bars").put("top", top).put("bottom", bottom))
            }
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, BRIDGE_NAME, setOf(APP_ORIGIN)) { _, message, origin, isMainFrame, reply ->
                if (isMainFrame && origin == APP_ORIGIN.toUri()) onPageMessage(message, reply)
            }
            onBackPressedDispatcher.addCallback(this, pageBack)
        } else {
            // An older WebView without the bridge: always ask the page first.
            onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    web.evaluateJavascript(BACK_JS) { handled -> if (handled != "true") moveTaskToBack(true) }
                }
            })
        }

        // A theme or font change, or Android ending the app in the background,
        // rebuilds the screen: carry on with the page that was open. A widget's
        // tap opens the screen it stands for.
        if (savedInstanceState == null) shared = sharedIn(intent)
        val route = if (savedInstanceState == null) Widgets.routeIn(intent) else null
        if (route != null) web.loadUrl("$START_URL#/$route")
        else if (savedInstanceState?.let { web.restoreState(it) } == null) web.loadUrl(START_URL)
    }

    // Out of sight, the page's timers stop entirely; they resume as soon as the app is back.
    override fun onResume() {
        super.onResume()
        web.onResume()
        SelfUpdate.check(this)      // test builds only
        web.resumeTimers()
        // Back from the phone's settings: tell the page whether notifications are allowed now.
        send(JSONObject().put("type", "notifications").put("allowed", Reminders.allowed(this)))
    }

    override fun onPause() {
        web.onPause()
        web.pauseTimers()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (!renderGone) web.saveState(outState)
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    // The app is in front and can be typed into: the page may want what was just copied (set-up only).
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus) return
        if (clipWhenFocused) { clipWhenFocused = false; clip(true) } else send(JSONObject().put("type", "front"))
    }

    // Text sent to Sidekick from another app's share sheet (never when reopened from the recent apps list).
    private fun sharedIn(intent: Intent?): String? = intent
        ?.takeIf { it.action == Intent.ACTION_SEND && it.type == "text/plain" && it.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0 }
        ?.getStringExtra(Intent.EXTRA_TEXT)?.take(600)?.takeIf { it.isNotBlank() }

    /**
     * The clipboard, for set-up's box. Asked for by a tap on Paste, it is read as it is.
     * [quiet] is the page looking for itself on its first screen: then the clipboard is
     * only read when Android says it holds a link (Android 12 and later tell the person
     * each time an app reads it), each copy once, and only an FPL or invite link is
     * passed on. Anything else never reaches the page.
     */
    private fun clip(quiet: Boolean) {
        if (quiet && !hasWindowFocus()) { clipWhenFocused = true; return }   // Android only lets the app in front read it
        val board = getSystemService(ClipboardManager::class.java) ?: return
        val about = runCatching { board.primaryClipDescription }.getOrNull()
        var text = ""
        if (about != null && TEXT_KINDS.any { about.hasMimeType(it) }) {
            if (quiet) {
                if (about.timestamp == clipSeen) return
                if (Build.VERSION.SDK_INT >= 31 &&
                    !(about.classificationStatus == ClipDescription.CLASSIFICATION_COMPLETE && about.getConfidenceScore(TextClassifier.TYPE_URL) >= 0.5f)
                ) return
                clipSeen = about.timestamp
            }
            text = runCatching { board.primaryClip?.getItemAt(0)?.coerceToText(this)?.toString() }.getOrNull().orEmpty()
        }
        if (quiet && !LINK.containsMatchIn(text)) return
        send(JSONObject().put("type", "clip").put("text", text.take(600)).put("quiet", quiet))
    }

    // A widget tapped, or something shared to the app, while it is running, in front or behind.
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        sharedIn(intent)?.let { if (page != null) send(JSONObject().put("type", "shared").put("text", it)) else shared = it }
        Widgets.routeIn(intent)?.takeIf { ROUTE.matches(it) }?.let { web.evaluateJavascript("location.hash = '#/$it'", null) }
    }

    private fun onPageMessage(message: WebMessageCompat, reply: JavaScriptReplyProxy) {
        val msg = runCatching { JSONObject(message.data ?: return) }.getOrNull() ?: return
        when (msg.optString("type")) {
            "hello" -> {
                page = reply
                send(
                    JSONObject().put("type", "info").put("version", BuildConfig.VERSION_NAME)
                        .put("top", barTop).put("bottom", barBottom)
                        .put("notifications", Reminders.allowed(this))
                        .put("signin", SignInActivity.possible())
                        .put("kept", FplSession.entry(this))
                        .put("pictures", true),
                )
                shared?.let { send(JSONObject().put("type", "shared").put("text", it)) }
                shared = null
            }
            "back" -> pageBack.isEnabled = msg.optBoolean("enabled")
            "clip" -> clip(msg.optBoolean("quiet"))
            "signin" -> if (SignInActivity.possible()) FplSession.hold { runCatching { signIn.launch(Unit) }.onFailure { FplSession.release() } }
            // The person's own team as it stands, through the kept sign-in (FplSession).
            "myteam" -> FplSession.team(this) { result ->
                send(if (result.startsWith("{")) JSONObject().put("type", "myteam").put("team", result) else JSONObject().put("type", "myteam").put("error", result))
            }
            "signout" -> { FplSession.forget(this); send(JSONObject().put("type", "signedout")) }
            "theme" -> showBars(msg.optString("mode"))
            // System touch feedback; Android skips it if touch feedback is off.
            "haptic" -> web.performHapticFeedback(
                if (msg.optString("kind") == "tick") HapticFeedbackConstants.CLOCK_TICK else HapticFeedbackConstants.VIRTUAL_KEY,
            )
            "askNotifications" -> if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                askNotifications.launch(android.Manifest.permission.POST_NOTIFICATIONS)
            } else {
                send(JSONObject().put("type", "notifications").put("allowed", Reminders.allowed(this)))
            }
            "openSettings" -> runCatching {
                startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
            }
            "notify" -> Reminders.replace(this, msg.optJSONArray("items") ?: JSONArray())
            "prices" -> Prices.keep(this, msg)
            "widget" -> Widgets.save(this, msg)
            "livekit" -> { LiveScore.keep(this, msg); LiveScore.offer(this) }
            // The invite link, to whichever app they pick.
            "share" -> runCatching {
                val picture = msg.optString("image").takeIf { it.startsWith("data:image/png;base64,") }?.let { picture(it) }
                val send = Intent(Intent.ACTION_SEND)
                    .setType(if (picture != null) "image/png" else "text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, msg.optString("title"))
                if (picture != null) {
                    send.putExtra(Intent.EXTRA_STREAM, picture).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    send.clipData = ClipData.newRawUri(null, picture)
                } else send.putExtra(Intent.EXTRA_TEXT, msg.optString("text").take(600))
                startActivity(Intent.createChooser(send, null))
            }
        }
    }

    // A picture the page drew (the report), written to the app's cache for the share sheet to read.
    private fun picture(dataUrl: String): Uri? = runCatching {
        val bytes = Base64.decode(dataUrl.substringAfter(','), Base64.DEFAULT)
        if (bytes.size > 8 * 1024 * 1024) return null
        val dir = File(cacheDir, "share").apply { mkdirs() }
        val file = File(dir, "report.png").apply { writeBytes(bytes) }
        FileProvider.getUriForFile(this, "$packageName.share", file)
    }.getOrNull()

    // Only reachable when WEB_MESSAGE_LISTENER is supported: [page] is set by a bridge message.
    @SuppressLint("RequiresFeature")
    private fun send(json: JSONObject) {
        runCatching { page?.postMessage(json.toString()) }
    }
}
