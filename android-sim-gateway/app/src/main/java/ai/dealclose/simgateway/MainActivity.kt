package ai.dealclose.simgateway

import android.Manifest
import android.app.Activity
import android.app.Dialog
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.ContactsContract
import android.provider.Settings
import android.speech.RecognizerIntent
import android.telecom.TelecomManager
import android.util.Log
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.WindowManager
import android.webkit.*
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * 🚀 DEALCLOSE AI - LUXURY NATIVE BUSINESS APPLICATION (v1.7.0)
 * ====================================================================
 * - Deep OLED Midnight Black shell with zero white flicker (#060608).
 * - Full Hardware Back Navigation: Modals, drawers, and tabs close smoothly
 *   in-app instead of suddenly killing the app.
 * - Double-Tap to Exit safeguard with native Toast.
 * - Native Haptic Engine: Physical vibration feel on taps.
 * - Zero overscroll stretch & hidden web scrollbars for 100% native luxury feel.
 * - Silent Background Voice/SIM Telephony Gateway.
 */
class MainActivity : AppCompatActivity() {

    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private val FILE_CHOOSER_RESULT_CODE = 1002
    private val VOICE_RECOGNITION_RESULT_CODE = 1004
    private val CONTACTS_PERMISSION_REQUEST_CODE = 1005
    private var pendingUpdateUrl: String? = null
    private var pendingUpdateVersion: String = "latest"
    @Volatile
    private var isDownloadingUpdate: Boolean = false
    private lateinit var nativeBridge: AndroidNativeBridge

    private lateinit var webViewApp: WebView
    private lateinit var loadingProgress: ProgressBar
    private var lastBackPressedTime: Long = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // 1. Hardware Accelerated & Luxury Edge-to-Edge Theme
        window.setFlags(
            WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
        )
        window.statusBarColor = Color.parseColor("#060608")
        window.navigationBarColor = Color.parseColor("#060608")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(true)
        }

        setContentView(R.layout.activity_main)

        webViewApp = findViewById(R.id.webViewApp)
        loadingProgress = findViewById(R.id.loadingProgress)

        // 2. Setup Luxury WebView Environment
        setupLuxuryWebView()

        // 3. Start Background Voice Gateway Service Silently
        autoStartGatewayWorker()

        // 4. Smart In-App Hardware Back Button Handler
        setupSmartBackNavigation()

        // 5. Check and Request Cellular & Audio Permissions for AI Voice Call Engine
        checkAndRequestVoicePermissions()
    }

    private fun checkAndRequestVoicePermissions() {
        val permissions = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.CALL_PHONE
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            permissions.add(Manifest.permission.ANSWER_PHONE_CALLS)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            permissions.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val missing = permissions.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            ActivityCompat.requestPermissions(this, missing.toTypedArray(), 101)
        }
    }

    private fun setupLuxuryWebView() {
        webViewApp.setBackgroundColor(Color.parseColor("#060608"))
        webViewApp.overScrollMode = View.OVER_SCROLL_NEVER
        webViewApp.isVerticalScrollBarEnabled = false
        webViewApp.isHorizontalScrollBarEnabled = false

        val settings = webViewApp.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.setSupportMultipleWindows(true)
        settings.cacheMode = if (isNetworkAvailable()) WebSettings.LOAD_DEFAULT else WebSettings.LOAD_CACHE_ELSE_NETWORK
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true

        try {
            val cookieManager = CookieManager.getInstance()
            cookieManager.setAcceptCookie(true)
            cookieManager.setAcceptThirdPartyCookies(webViewApp, true)
        } catch (ignored: Throwable) {}

        // Dynamic User Agent Identifier matching installed versionName
        val uaVer = try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "1.8.1"
        } catch (_: Throwable) { "1.8.1" }
        settings.userAgentString = "${settings.userAgentString} DealCloseApp/$uaVer (Android Native Luxury)"

        // Add Native JavaScript Bridge for Haptics & System Control
        nativeBridge = AndroidNativeBridge(this, webViewApp)
        webViewApp.addJavascriptInterface(nativeBridge, "AndroidBridge")

        webViewApp.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            try {
                if (url.contains(".apk", ignoreCase = true) || url.contains("download-apk", ignoreCase = true) || mimeType == "application/vnd.android.package-archive") {
                    nativeBridge.downloadAndInstallUpdate(url, "latest")
                    return@setDownloadListener
                }
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    val request = android.app.DownloadManager.Request(Uri.parse(url))
                    request.setMimeType(mimeType)
                    request.addRequestHeader("User-Agent", userAgent)
                    request.setNotificationVisibility(android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    val filename = URLUtil.guessFileName(url, contentDisposition, mimeType)
                    request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
                    dm.enqueue(request)
                    Toast.makeText(this, "Downloading $filename...", Toast.LENGTH_SHORT).show()
                }
            } catch (e: Throwable) {
                Log.e("MainActivity", "Download listener error: ${e.message}")
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    })
                } catch (ignored: Throwable) {}
            }
        }

        webViewApp.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                if (url.contains(".apk", ignoreCase = true) || url.contains("download-apk", ignoreCase = true)) {
                    nativeBridge.downloadAndInstallUpdate(url, "latest")
                    return true
                }
                val isOAuthUrl = url.contains("oauth", ignoreCase = true) ||
                    url.contains("dialog/", ignoreCase = true) ||
                    url.contains("api.instagram.com", ignoreCase = true) ||
                    url.contains("m.facebook.com/login", ignoreCase = true)
                if (url.startsWith("tel:", ignoreCase = true) ||
                    url.startsWith("mailto:", ignoreCase = true) ||
                    url.startsWith("whatsapp:", ignoreCase = true) ||
                    url.startsWith("upi:", ignoreCase = true) ||
                    url.contains("wa.me/", ignoreCase = true) ||
                    url.contains("api.whatsapp.com", ignoreCase = true) ||
                    url.contains("maps.google.", ignoreCase = true) ||
                    url.contains("maps.app.goo.gl", ignoreCase = true) ||
                    url.contains("google.com/maps", ignoreCase = true) ||
                    url.contains("goo.gl/maps", ignoreCase = true) ||
                    url.contains("search.google.com/local/writereview", ignoreCase = true) ||
                    url.contains("g.page/", ignoreCase = true) ||
                    url.contains("youtube.com", ignoreCase = true) ||
                    url.contains("youtu.be", ignoreCase = true) ||
                    (!isOAuthUrl && (
                        url.contains("instagram.com/", ignoreCase = true) ||
                        url.contains("facebook.com/", ignoreCase = true) ||
                        url.contains("fb.com/", ignoreCase = true)
                    ))
                ) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        })
                    } catch (e: Throwable) {
                        Toast.makeText(this@MainActivity, "App open nahi ho paaya", Toast.LENGTH_SHORT).show()
                    }
                    return true
                }
                if (url.startsWith("intent://", ignoreCase = true)) {
                    try {
                        val intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                    } catch (_: Throwable) {}
                    return true
                }
                return false
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                webViewApp.settings.cacheMode = if (isNetworkAvailable()) WebSettings.LOAD_DEFAULT else WebSettings.LOAD_CACHE_ELSE_NETWORK
                loadingProgress.visibility = View.VISIBLE
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                loadingProgress.visibility = View.GONE
            }

            override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
                super.onReceivedError(view, request, error)
                loadingProgress.visibility = View.GONE
                if (request?.isForMainFrame != true) return

                val failingUrl = request.url?.toString() ?: ""
                if (!isNetworkAvailable()) {
                    webViewApp.settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
                    val offlineHtml = """
                        <html><body style="background:#060608;color:#fff;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;padding:24px;text-align:center;">
                          <div style="font-size:44px;margin-bottom:12px;">📡</div>
                          <h2 style="margin:0 0 8px;">DealClose AI — Offline</h2>
                          <p style="color:#9ca3af;font-size:13px;max-width:300px;margin:0 0 20px;">Internet band hai. Pehle se open kiye hue images aur catalog cache se load karne ya dobara try karne ke liye neeche dabayein.</p>
                          <button onclick="window.location.href='https://dealcloseai.in/mobile'" style="background:#10b981;color:#000;border:none;padding:12px 24px;border-radius:12px;font-weight:bold;font-size:14px;">🔄 Retry / Open App</button>
                        </body></html>
                    """.trimIndent()
                    webViewApp.loadDataWithBaseURL("https://dealcloseai.in/mobile", offlineHtml, "text/html", "UTF-8", null)
                    return
                }

                // If main production domain fails while online, fallback to render domain
                if (failingUrl.contains("dealcloseai.in") && !failingUrl.contains("dealclose-ai.onrender.com")) {
                    webViewApp.loadUrl("https://dealclose-ai.onrender.com/mobile")
                }
            }
        }

        webViewApp.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                loadingProgress.progress = newProgress
                if (newProgress == 100) {
                    loadingProgress.visibility = View.GONE
                }
            }

            override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                try {
                    Toast.makeText(this@MainActivity, message ?: "", Toast.LENGTH_SHORT).show()
                } catch (ignored: Throwable) {}
                result?.confirm()
                return true
            }

            override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                result?.confirm()
                return true
            }

            // Support Meta / Facebook / WhatsApp OAuth popups (window.FB.login) inside Android WebView
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: android.os.Message?
            ): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val popupDialog = Dialog(this@MainActivity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
                val popupWebView = WebView(this@MainActivity)
                popupWebView.settings.javaScriptEnabled = true
                popupWebView.settings.domStorageEnabled = true
                popupWebView.settings.javaScriptCanOpenWindowsAutomatically = true
                popupWebView.settings.setSupportMultipleWindows(true)
                try {
                    val cm = CookieManager.getInstance()
                    cm.setAcceptCookie(true)
                    cm.setAcceptThirdPartyCookies(popupWebView, true)
                } catch (ignored: Throwable) {}

                popupWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView?, req: WebResourceRequest?): Boolean {
                        return false
                    }
                }
                popupWebView.webChromeClient = object : WebChromeClient() {
                    override fun onCloseWindow(window: WebView?) {
                        try {
                            popupDialog.dismiss()
                            popupWebView.destroy()
                        } catch (ignored: Throwable) {}
                    }
                }

                popupDialog.setContentView(popupWebView)
                popupDialog.setOnDismissListener {
                    try { popupWebView.destroy() } catch (ignored: Throwable) {}
                }
                popupDialog.show()
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                return true
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                runOnUiThread {
                    try {
                        val audioResources = request?.resources?.filter {
                            it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
                        }?.toTypedArray()
                        if (audioResources != null && audioResources.isNotEmpty() &&
                            ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                        ) {
                            request.grant(audioResources)
                        } else {
                            request?.deny()
                        }
                    } catch (e: Throwable) {
                        request?.deny()
                    }
                }
            }

            // Support camera and gallery uploads for product studio & video polisher
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileUploadCallback?.onReceiveValue(null)
                fileUploadCallback = filePathCallback

                val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                    type = "*/*"
                    addCategory(Intent.CATEGORY_OPENABLE)
                }
                try {
                    startActivityForResult(intent, FILE_CHOOSER_RESULT_CODE)
                } catch (e: Exception) {
                    fileUploadCallback = null
                    return false
                }
                return true
            }
        }

        // Load the DealClose Mobile App
        webViewApp.loadUrl("https://dealcloseai.in/mobile")
    }

    private fun isNetworkAvailable(): Boolean {
        return try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val net = cm.activeNetwork ?: return false
                val caps = cm.getNetworkCapabilities(net) ?: return false
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            } else {
                @Suppress("DEPRECATION")
                cm.activeNetworkInfo?.isConnected == true
            }
        } catch (e: Throwable) {
            true
        }
    }

    private fun setupSmartBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // Query JavaScript if any in-app drawer, modal, subscreen or tab needs to go back
                val script = "(function() { try { return window.handleHardwareBack ? window.handleHardwareBack() : 'exit'; } catch(e) { return 'exit'; } })()"
                webViewApp.evaluateJavascript(script) { result ->
                    val cleanResult = result?.replace("\"", "")?.trim()
                    
                    if (cleanResult == "handled") {
                        // In-app modal, subscreen, or tab was navigated back. Do not close app!
                        return@evaluateJavascript
                    }

                    // Otherwise if browser history exists, go back
                    if (webViewApp.canGoBack()) {
                        webViewApp.goBack()
                        return@evaluateJavascript
                    }

                    // At root screen: Require double-press within 2 seconds to exit
                    val currentTime = System.currentTimeMillis()
                    if (currentTime - lastBackPressedTime < 2000) {
                        isEnabled = false
                        finish()
                    } else {
                        lastBackPressedTime = currentTime
                        Toast.makeText(this@MainActivity, "Press back again to exit DealClose", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        })
    }

    private fun autoStartGatewayWorker() {
        try {
            val prefs = getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
            val savedCode = prefs.getString("pairing_code", "") ?: ""

            val serviceIntent = Intent(this, GatewayWorkerService::class.java).apply {
                if (savedCode.isNotEmpty()) {
                    putExtra("pairing_code", savedCode)
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent)
            } else {
                startService(serviceIntent)
            }
        } catch (e: Throwable) {
            Log.e("MainActivity", "Failed to start GatewayWorkerService: ${e.message}")
        }
    }

    override fun onResume() {
        super.onResume()
        val url = pendingUpdateUrl
        if (!url.isNullOrBlank()) {
            val canInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()
            if (canInstall) {
                val ver = pendingUpdateVersion
                pendingUpdateUrl = null
                webViewApp.postDelayed({
                    nativeBridge.downloadAndInstallUpdate(url, ver)
                }, 400)
            }
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == FILE_CHOOSER_RESULT_CODE) {
            if (fileUploadCallback != null) {
                val results = if (resultCode == Activity.RESULT_OK && data != null) {
                    val dataString = data.dataString
                    if (dataString != null) {
                        arrayOf(Uri.parse(dataString))
                    } else null
                } else null
                fileUploadCallback?.onReceiveValue(results)
                fileUploadCallback = null
            }
        } else if (requestCode == VOICE_RECOGNITION_RESULT_CODE) {
            if (resultCode == Activity.RESULT_OK && data != null) {
                val spokenText = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull() ?: ""
                if (spokenText.isNotBlank()) {
                    val quoted = JSONObject.quote(spokenText)
                    webViewApp.post {
                        webViewApp.evaluateJavascript("window.__onNativeVoiceResult && window.__onNativeVoiceResult($quoted);", null)
                    }
                }
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == CONTACTS_PERMISSION_REQUEST_CODE) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            webViewApp.post {
                webViewApp.evaluateJavascript("window.__onContactsPermissionResult && window.__onContactsPermissionResult($granted);", null)
            }
        }
    }

    /**
     * ⚡ Native Android Javascript Bridge
     * Gives web code access to native Android haptics, notifications, and back events.
     */
    inner class AndroidNativeBridge(private val context: Context, private val view: View) {

        @JavascriptInterface
        fun triggerHaptic() {
            runOnUiThread {
                try {
                    view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        val vibratorManager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                        val vibrator = vibratorManager?.defaultVibrator
                        vibrator?.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK))
                    } else {
                        @Suppress("DEPRECATION")
                        val vibrator = context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                        vibrator?.vibrate(25)
                    }
                } catch (ignored: Exception) {}
            }
        }

        @JavascriptInterface
        fun showToast(message: String) {
            runOnUiThread {
                Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
            }
        }

        @JavascriptInterface
        fun isNativeApp(): Boolean = true

        @JavascriptInterface
        fun getAppVersion(): String {
            return try {
                val pInfo = context.packageManager.getPackageInfo(context.packageName, 0)
                pInfo.versionName ?: "1.8.4"
            } catch (e: Throwable) {
                "1.8.4"
            }
        }

        @JavascriptInterface
        fun getAppVersionCode(): Long {
            return try {
                val pInfo = context.packageManager.getPackageInfo(context.packageName, 0)
                PackageInfoCompat.getLongVersionCode(pInfo)
            } catch (e: Throwable) {
                0L
            }
        }

        @JavascriptInterface
        fun getInstallerPackage(): String {
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    context.packageManager.getInstallSourceInfo(context.packageName).installingPackageName ?: ""
                } else {
                    @Suppress("DEPRECATION")
                    context.packageManager.getInstallerPackageName(context.packageName) ?: ""
                }
            } catch (_: Throwable) {
                ""
            }
        }

        @JavascriptInterface
        fun isStoreInstall(): Boolean {
            val pkg = getInstallerPackage().lowercase()
            if (pkg.isBlank()) return false
            return pkg.contains("phonepe") ||
                pkg.contains("indus") ||
                pkg.contains("vending") ||
                pkg.contains("amazon") ||
                pkg.contains("galaxy") ||
                pkg.contains("market") ||
                pkg.contains("appstore")
        }

        @JavascriptInterface
        fun openInExternalBrowser(url: String) {
            if (url.isBlank()) return
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                } catch (e: Throwable) {
                    Toast.makeText(context, "Browser open nahi ho paaya", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun isWhatsAppListenerEnabled(): Boolean {
            return try {
                val enabledListeners = android.provider.Settings.Secure.getString(
                    context.contentResolver,
                    "enabled_notification_listeners"
                ) ?: ""
                enabledListeners.contains(context.packageName)
            } catch (_: Throwable) {
                false
            }
        }

        @JavascriptInterface
        fun openNotificationListenerSettings() {
            runOnUiThread {
                try {
                    val intent = Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                } catch (_: Throwable) {
                    Toast.makeText(context, "Notification Settings open nahi ho paaya", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun downloadAndInstallUpdate(apkUrl: String, versionName: String) {
            if (apkUrl.isBlank()) return
            if (isStoreInstall()) {
                runOnUiThread {
                    Toast.makeText(context, "Store app updates App Store se automatic aayenge ✅", Toast.LENGTH_SHORT).show()
                }
                return
            }
            if (isDownloadingUpdate) {
                runOnUiThread {
                    Toast.makeText(context, "Download pehle se chal raha hai... thoda wait karein", Toast.LENGTH_SHORT).show()
                }
                return
            }
            runOnUiThread {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
                    pendingUpdateUrl = apkUrl
                    pendingUpdateVersion = versionName
                    webViewApp.evaluateJavascript("window.__onApkPermissionRequired && window.__onApkPermissionRequired();", null)
                    Toast.makeText(
                        context,
                        "Install permission ON karein — wapas aate hi update apne aap shuru ho jayega ✅",
                        Toast.LENGTH_LONG
                    ).show()
                    try {
                        val settingsIntent = Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:${context.packageName}")
                        ).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        context.startActivity(settingsIntent)
                    } catch (e: Throwable) {
                        openInExternalBrowser(apkUrl)
                    }
                    return@runOnUiThread
                }

                loadingProgress.visibility = View.VISIBLE
                Toast.makeText(context, "DealClose v$versionName download ho raha hai...", Toast.LENGTH_SHORT).show()
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
                return
            }

            isDownloadingUpdate = true
            runOnUiThread {
                loadingProgress.progress = 3
                webViewApp.evaluateJavascript("window.__onApkDownloadProgress && window.__onApkDownloadProgress(3);", null)
            }
            Thread {
                val candidateUrls = listOf(
                    apkUrl,
                    "https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest/download/dealclose-sim-gateway.apk",
                    "https://dealclose-ai.onrender.com/api/gateway/download-apk?direct=1",
                    "https://dealclose-ai.onrender.com/api/gateway/download-apk",
                    "https://dealcloseai.in/api/gateway/download-apk"
                ).filter { it.isNotBlank() }.distinct()

                val outDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.filesDir
                if (!outDir.exists()) outDir.mkdirs()
                val cleanVer = versionName.replace(Regex("[^a-zA-Z0-9._-]"), "").ifEmpty { "latest" }
                val apkFile = File(outDir, "dealclose-update-$cleanVer.apk")

                try {
                    val downloadClient = OkHttpClient.Builder()
                        .connectTimeout(20, java.util.concurrent.TimeUnit.SECONDS)
                        .readTimeout(90, java.util.concurrent.TimeUnit.SECONDS)
                        .writeTimeout(90, java.util.concurrent.TimeUnit.SECONDS)
                        .callTimeout(300, java.util.concurrent.TimeUnit.SECONDS)
                        .followRedirects(true)
                        .followSslRedirects(true)
                        .build()

                    var downloadedSuccessfully = false
                    var lastError: Throwable? = null

                    for (candidateUrl in candidateUrls) {
                        try {
                            if (apkFile.exists()) apkFile.delete()
                            val request = Request.Builder()
                                .url(candidateUrl)
                                .header("User-Agent", "DealCloseAndroidUpdater/1.8")
                                .build()
                            downloadClient.newCall(request).execute().use { response ->
                                if (!response.isSuccessful) {
                                    throw IllegalStateException("HTTP ${response.code}")
                                }
                                val contentType = response.header("Content-Type") ?: ""
                                if (contentType.contains("text/html", ignoreCase = true)) {
                                    throw IllegalStateException("Mirror returned HTML instead of APK")
                                }
                                val body = response.body ?: throw IllegalStateException("Empty APK body")
                                val totalBytes = body.contentLength()
                                val bodyStream = body.byteStream()

                                val buffer = ByteArray(16384)
                                var downloaded = 0L
                                var lastPct = -1
                                var lastChunkReport = 0L
                                FileOutputStream(apkFile).use { fos ->
                                    while (true) {
                                        val read = bodyStream.read(buffer)
                                        if (read <= 0) break
                                        fos.write(buffer, 0, read)
                                        downloaded += read
                                        if (totalBytes > 0) {
                                            val pct = ((downloaded * 100) / totalBytes).toInt().coerceIn(5, 100)
                                            if (pct != lastPct && (pct % 5 == 0 || pct == 100)) {
                                                lastPct = pct
                                                runOnUiThread {
                                                    loadingProgress.progress = pct
                                                    webViewApp.evaluateJavascript("window.__onApkDownloadProgress && window.__onApkDownloadProgress($pct);", null)
                                                }
                                            }
                                        } else if (downloaded - lastChunkReport >= 262_144L) {
                                            lastChunkReport = downloaded
                                            val estPct = (10 + (downloaded / 80_000L).toInt()).coerceAtMost(95)
                                            runOnUiThread {
                                                loadingProgress.progress = estPct
                                                webViewApp.evaluateJavascript("window.__onApkDownloadProgress && window.__onApkDownloadProgress($estPct);", null)
                                            }
                                        }
                                    }
                                }
                            }
                            if (apkFile.exists() && apkFile.length() > 500_000L) {
                                val header = ByteArray(2)
                                java.io.FileInputStream(apkFile).use { fis -> fis.read(header) }
                                if (header[0] == 0x50.toByte() && header[1] == 0x4B.toByte()) {
                                    downloadedSuccessfully = true
                                    break
                                }
                                throw IllegalStateException("Downloaded file is not a valid APK package")
                            }
                        } catch (attemptErr: Throwable) {
                            lastError = attemptErr
                            Log.w("AndroidUpdate", "Attempt failed for $candidateUrl: ${attemptErr.message}")
                        }
                    }

                    if (!downloadedSuccessfully) {
                        throw lastError ?: IllegalStateException("APK download failed across all mirrors")
                    }

                    val apkUri = FileProvider.getUriForFile(
                        context,
                        "${context.packageName}.fileprovider",
                        apkFile
                    )

                    val installIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(apkUri, "application/vnd.android.package-archive")
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }

                    runOnUiThread {
                        loadingProgress.visibility = View.GONE
                        webViewApp.evaluateJavascript("window.__onApkUpdateReady && window.__onApkUpdateReady();", null)
                        Toast.makeText(context, "Download complete! Install par tap karein.", Toast.LENGTH_SHORT).show()
                        context.startActivity(installIntent)
                    }
                } catch (e: Throwable) {
                    Log.e("AndroidUpdate", "APK download/install failed: ${e.message}")
                    runOnUiThread {
                        loadingProgress.visibility = View.GONE
                        webViewApp.evaluateJavascript("window.__onApkUpdateFailed && window.__onApkUpdateFailed();", null)
                        Toast.makeText(context, "Browser se direct download open ho raha hai...", Toast.LENGTH_SHORT).show()
                        openInExternalBrowser("https://dealclose-ai.onrender.com/api/gateway/download-apk")
                    }
                } finally {
                    isDownloadingUpdate = false
                }
            }.start()
        }

        @JavascriptInterface
        fun requestDefaultDialerRole() {
            runOnUiThread {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        val roleManager = context.getSystemService(RoleManager::class.java)
                        if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_DIALER)) {
                            if (!roleManager.isRoleHeld(RoleManager.ROLE_DIALER)) {
                                val intent = roleManager.createRequestRoleIntent(RoleManager.ROLE_DIALER)
                                (context as? Activity)?.startActivityForResult(intent, 1003)
                            } else {
                                Toast.makeText(context, "DealClose is already your Default Calling App! ✅", Toast.LENGTH_SHORT).show()
                            }
                        }
                    } else {
                        val telecomManager = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                        if (telecomManager != null && telecomManager.defaultDialerPackage != context.packageName) {
                            val intent = Intent(TelecomManager.ACTION_CHANGE_DEFAULT_DIALER).apply {
                                putExtra(TelecomManager.EXTRA_CHANGE_DEFAULT_DIALER_PACKAGE_NAME, context.packageName)
                            }
                            (context as? Activity)?.startActivity(intent)
                        } else {
                            Toast.makeText(context, "DealClose is already your Default Calling App! ✅", Toast.LENGTH_SHORT).show()
                        }
                    }
                } catch (e: Exception) {
                    Toast.makeText(context, "Please set DealClose as Default Phone App in Android Settings", Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun isDefaultDialer(): Boolean {
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val roleManager = context.getSystemService(RoleManager::class.java)
                    roleManager?.isRoleHeld(RoleManager.ROLE_DIALER) ?: false
                } else {
                    val telecomManager = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                    telecomManager?.defaultDialerPackage == context.packageName
                }
            } catch (e: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun setAiSimSlot(slot: Int) {
            runOnUiThread {
                try {
                    val prefs = context.getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
                    prefs.edit().putInt("ai_sim_slot", slot).apply()
                    val label = when(slot) {
                        0 -> "SIM 1"
                        1 -> "SIM 2"
                        else -> "All Active SIMs / Single SIM"
                    }
                    showToast("AI Dedicated Calling Slot set to: $label")
                } catch (e: Throwable) {
                    Log.e("AndroidBridge", "setAiSimSlot error: ${e.message}")
                }
            }
        }

        @JavascriptInterface
        fun getAiSimSlot(): Int {
            return try {
                val prefs = context.getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
                prefs.getInt("ai_sim_slot", -1)
            } catch (e: Throwable) {
                -1
            }
        }

        @JavascriptInterface
        fun setAudioSource(source: String) {
            runOnUiThread {
                try {
                    val cleanSource = if (source.equals("VOICE_RECOGNITION", ignoreCase = true)) "VOICE_RECOGNITION" else "VOICE_COMMUNICATION"
                    val prefs = context.getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
                    prefs.edit().putString("audio_source_type", cleanSource).apply()
                    showToast("Audio Source set to: $cleanSource ✅")
                    Log.i("AndroidBridge", "Audio source preference updated to: $cleanSource")
                } catch (e: Throwable) {
                    Log.e("AndroidBridge", "setAudioSource error: ${e.message}")
                }
            }
        }

        @JavascriptInterface
        fun getAudioSource(): String {
            return try {
                val prefs = context.getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
                prefs.getString("audio_source_type", "VOICE_COMMUNICATION") ?: "VOICE_COMMUNICATION"
            } catch (e: Throwable) {
                "VOICE_COMMUNICATION"
            }
        }

        @JavascriptInterface
        fun setPairingCode(code: String) {
            runOnUiThread {
                try {
                    val prefs = context.getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
                    prefs.edit().putString("pairing_code", code).apply()
                    try {
                        autoStartGatewayWorker()
                    } catch (serviceErr: Throwable) {
                        Log.e("AndroidBridge", "Could not start gateway service: ${serviceErr.message}")
                    }
                    showToast("Pairing Code: $code linked! ✅")
                } catch (e: Throwable) {
                    Log.e("AndroidBridge", "setPairingCode error: ${e.message}")
                }
            }
        }

        @JavascriptInterface
        fun getDeviceId(): String {
            return try {
                android.os.Build.MODEL + "_" + SettingsSecureId(context)
            } catch (e: Throwable) {
                "AndroidPhone_" + android.os.Build.MODEL
            }
        }

        @JavascriptInterface
        fun getPairingCode(): String {
            return try {
                val prefs = context.getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
                prefs.getString("pairing_code", "") ?: ""
            } catch (e: Throwable) {
                ""
            }
        }

        @JavascriptInterface
        fun startVoiceRecognition() {
            runOnUiThread {
                try {
                    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        putExtra(RecognizerIntent.EXTRA_LANGUAGE, "hi-IN")
                        putExtra(RecognizerIntent.EXTRA_PROMPT, "Apna target ya command boliye...")
                    }
                    (context as? Activity)?.startActivityForResult(intent, VOICE_RECOGNITION_RESULT_CODE)
                } catch (e: Throwable) {
                    Toast.makeText(context, "Voice input device par available nahi hai", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun hasContactsPermission(): Boolean {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
        }

        @JavascriptInterface
        fun requestContactsPermission() {
            runOnUiThread {
                val act = context as? Activity ?: return@runOnUiThread
                ActivityCompat.requestPermissions(
                    act,
                    arrayOf(Manifest.permission.READ_CONTACTS),
                    CONTACTS_PERMISSION_REQUEST_CODE
                )
            }
        }

        @JavascriptInterface
        fun getPhoneContactsJson(): String {
            return try {
                if (!hasContactsPermission()) {
                    return JSONObject().apply { put("needsPermission", true) }.toString()
                }
                val list = JSONArray()
                val seen = HashSet<String>()
                val cursor = context.contentResolver.query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    arrayOf(
                        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                        ContactsContract.CommonDataKinds.Phone.NUMBER
                    ),
                    null,
                    null,
                    "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
                )
                cursor?.use { c ->
                    val nameIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                    val numIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                    while (c.moveToNext() && list.length() < 1500) {
                        val name = if (nameIdx >= 0) (c.getString(nameIdx) ?: "").trim() else ""
                        val rawNum = if (numIdx >= 0) (c.getString(numIdx) ?: "").trim() else ""
                        val digits = rawNum.filter { it.isDigit() }
                        val clean10 = if (digits.length >= 10) digits.takeLast(10) else continue
                        if (seen.add(clean10)) {
                            list.put(JSONObject().apply {
                                put("name", name)
                                put("phone", clean10)
                            })
                        }
                    }
                }
                JSONObject().apply {
                    put("success", true)
                    put("contacts", list)
                }.toString()
            } catch (e: Throwable) {
                JSONObject().apply {
                    put("success", false)
                    put("error", e.message ?: "Contacts read error")
                }.toString()
            }
        }

        @JavascriptInterface
        fun saveContactToPhone(
            name: String?,
            phone: String?,
            email: String?,
            org: String?,
            note: String?,
            websiteUrl: String?
        ) {
            runOnUiThread {
                try {
                    val intent = Intent(ContactsContract.Intents.Insert.ACTION).apply {
                        type = ContactsContract.RawContacts.CONTENT_TYPE
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        if (!name.isNullOrBlank()) putExtra(ContactsContract.Intents.Insert.NAME, name.trim())
                        if (!phone.isNullOrBlank()) putExtra(ContactsContract.Intents.Insert.PHONE, phone.trim())
                        if (!email.isNullOrBlank()) putExtra(ContactsContract.Intents.Insert.EMAIL, email.trim())
                        if (!org.isNullOrBlank()) putExtra(ContactsContract.Intents.Insert.COMPANY, org.trim())
                        val combinedNotes = listOfNotNull(
                            websiteUrl?.takeIf { it.isNotBlank() }?.let { "Mini Website: $it" },
                            note?.takeIf { it.isNotBlank() }
                        ).joinToString("\n")
                        if (combinedNotes.isNotBlank()) {
                            putExtra(ContactsContract.Intents.Insert.NOTES, combinedNotes)
                        }
                    }
                    context.startActivity(intent)
                } catch (e: Throwable) {
                    Toast.makeText(context, "Contacts app open nahi ho paaya", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    companion object {
        fun SettingsSecureId(context: Context): String {
            return try {
                android.provider.Settings.Secure.getString(
                    context.contentResolver,
                    android.provider.Settings.Secure.ANDROID_ID
                ) ?: "UNKNOWN_ID"
            } catch (e: Throwable) {
                "UNKNOWN_ID"
            }
        }
    }
}
