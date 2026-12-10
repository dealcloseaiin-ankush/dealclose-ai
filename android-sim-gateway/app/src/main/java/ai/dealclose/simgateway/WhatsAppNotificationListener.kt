package ai.dealclose.simgateway

import android.app.Notification
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * 🤖 WHATSAPP BUSINESS APP NOTIFICATION AUTO-REPLIER
 * ============================================================================
 * Listens to incoming chat notifications from WhatsApp Business (com.whatsapp.w4b)
 * / WhatsApp (com.whatsapp), fetches the matching branch's Flow/AI reply from
 * DealClose backend (/api/gateway/wa-app-autoreply), and replies natively via RemoteInput.
 * Only replies when a workspace explicitly has whatsappBusinessAppAutoReply enabled.
 */
class WhatsAppNotificationListener : NotificationListenerService() {

    private val TAG = "WAAppAutoReply"
    private val supportedPackages = setOf("com.whatsapp.w4b", "com.whatsapp")
    private val recentHandled = ConcurrentHashMap<String, Long>()
    private val executor = Executors.newFixedThreadPool(2)
    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (!supportedPackages.contains(pkg)) return

        val notification = sbn.notification ?: return
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
        if ((notification.flags and Notification.FLAG_ONGOING_EVENT) != 0) return

        val extras = notification.extras ?: return
        if (extras.getBoolean("android.isGroupConversation", false)) return

        val senderName = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val messageText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        if (senderName.isBlank() || messageText.isBlank()) return

        // Skip WhatsApp summary / system / outgoing hints
        val lowerMsg = messageText.lowercase()
        if (
            lowerMsg.startsWith("you:") ||
            lowerMsg.contains("new messages") && lowerMsg.matches(Regex("^\\d+\\s+new messages.*")) ||
            lowerMsg == "checking for new messages" ||
            lowerMsg == "deleting messages…"
        ) {
            return
        }

        // Find a Notification Action containing RemoteInput (Inline Reply)
        val replyAction = notification.actions?.firstOrNull { action ->
            action.remoteInputs != null && action.remoteInputs.isNotEmpty() && action.actionIntent != null
        } ?: return

        // Deduplicate notifications fired multiple times during stack updates
        val now = System.currentTimeMillis()
        val dedupeKey = "$pkg|$senderName|$messageText"
        val prevTs = recentHandled[dedupeKey]
        if (prevTs != null && (now - prevTs) < 20_000L) {
            return
        }
        recentHandled[dedupeKey] = now
        if (recentHandled.size > 100) {
            recentHandled.entries.removeIf { (now - it.value) > 60_000L }
        }

        val prefs = applicationContext.getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
        val pairingCode = prefs.getString("pairing_code", "")?.trim().orEmpty()
        val deviceId = Build.MODEL + "_" + (
            Settings.Secure.getString(contentResolver, Settings.Secure.ANDROID_ID) ?: "UNKNOWN_ID"
        )

        if (pairingCode.isBlank() && deviceId.isBlank()) return

        val configuredHost = prefs.getString("active_server_url", "https://dealcloseai.in")?.trimEnd('/')
            ?: "https://dealcloseai.in"

        executor.execute {
            try {
                val payload = JSONObject().apply {
                    put("deviceId", deviceId)
                    put("pairingCode", pairingCode)
                    put("senderName", senderName)
                    put("messageText", messageText)
                    put("packageName", pkg)
                }

                val hostsToTry = listOf(configuredHost, "https://dealclose-ai.onrender.com").distinct()
                var replyText: String? = null

                for (host in hostsToTry) {
                    try {
                        val req = Request.Builder()
                            .url("$host/api/gateway/wa-app-autoreply")
                            .post(payload.toString().toRequestBody("application/json".toMediaType()))
                            .build()
                        client.newCall(req).execute().use { resp ->
                            val raw = resp.body?.string().orEmpty()
                            if (resp.isSuccessful && raw.isNotBlank()) {
                                val json = JSONObject(raw)
                                if (json.optBoolean("success", false)) {
                                    replyText = json.optString("replyText", "").trim()
                                    if (host != configuredHost) {
                                        prefs.edit().putString("active_server_url", host).apply()
                                    }
                                    return@use
                                }
                            }
                        }
                        if (!replyText.isNullOrBlank()) break
                    } catch (netErr: Throwable) {
                        Log.w(TAG, "Host $host failed: ${netErr.message}")
                    }
                }

                if (!replyText.isNullOrBlank()) {
                    val remoteInputs = replyAction.remoteInputs ?: return@execute
                    val replyIntent = Intent()
                    val bundle = Bundle()
                    for (ri in remoteInputs) {
                        bundle.putCharSequence(ri.resultKey, replyText)
                    }
                    RemoteInput.addResultsToIntent(remoteInputs, replyIntent, bundle)
                    replyAction.actionIntent.send(applicationContext, 0, replyIntent)
                    Log.i(TAG, "Replied to $senderName ($pkg) cleanly.")
                }
            } catch (e: Throwable) {
                Log.e(TAG, "Auto-reply error: ${e.message}")
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        executor.shutdownNow()
    }
}
