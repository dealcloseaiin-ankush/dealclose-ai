package ai.dealclose.simgateway

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.telecom.TelecomManager
import android.telephony.SubscriptionManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.Timer
import java.util.TimerTask
import java.util.concurrent.TimeUnit

/**
 * 🛰️ GATEWAY WORKER SERVICE
 * ====================================================================
 * Runs 24/7 in background even when phone is locked.
 * Sends battery & signal heartbeat to server every 45s.
 * Listens for remote calling commands triggered by DealClose Cloud / Local server.
 */
class GatewayWorkerService : Service() {

    private val CHANNEL_ID = "DealCloseSIMChannel"
    private val client = OkHttpClient.Builder().connectTimeout(5, TimeUnit.SECONDS).readTimeout(8, TimeUnit.SECONDS).build()
    private var heartbeatTimer: Timer? = null
    @Volatile
    private var lastHandledCallId: String = ""

    companion object {
        private val ackClient = OkHttpClient.Builder().connectTimeout(5, TimeUnit.SECONDS).build()

        fun notifyCallEndedAsync(context: Context) {
            Thread {
                try {
                    val prefs = context.getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
                    val host = prefs.getString("active_server_url", "https://dealcloseai.in") ?: "https://dealcloseai.in"
                    val activeCallId = prefs.getString("active_remote_call_id", "") ?: ""
                    if (activeCallId.isBlank()) return@Thread

                    val deviceId = android.os.Build.MODEL + "_" + (
                        android.provider.Settings.Secure.getString(
                            context.contentResolver,
                            android.provider.Settings.Secure.ANDROID_ID
                        ) ?: "UNKNOWN_ID"
                    )
                    val body = JSONObject().apply {
                        put("deviceId", deviceId)
                        put("callId", activeCallId)
                        put("status", "idle")
                    }
                    val req = Request.Builder()
                        .url("$host/api/gateway/call-ack")
                        .post(body.toString().toRequestBody("application/json".toMediaType()))
                        .build()
                    ackClient.newCall(req).execute().close()
                    prefs.edit().remove("active_remote_call_id").apply()
                } catch (e: Throwable) {
                    Log.w("GatewayWorker", "notifyCallEndedAsync warning: ${e.message}")
                }
            }.start()
        }
    }

    // Multiple Candidate Server URLs for automatic network discovery
    private val candidateHosts = listOf(
        "https://dealcloseai.in",
        "https://dealclose-ai.onrender.com"
    )

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            createNotificationChannel()
            val notification = createForegroundNotification()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    101,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE or ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    101,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
                )
            } else {
                startForeground(101, notification)
            }
        } catch (fgsErr: Throwable) {
            Log.e("GatewayWorker", "Safe catch: startForeground error: ${fgsErr.message}")
        }

        try {
            val pairingCode = intent?.getStringExtra("pairing_code") ?: ""
            if (pairingCode.isNotEmpty()) {
                registerWithServer(pairingCode)
            }
            startHeartbeatLoop()
        } catch (e: Throwable) {
            Log.e("GatewayWorker", "onStartCommand error: ${e.message}")
        }

        return START_STICKY
    }

    private fun registerWithServer(code: String) {
        Thread {
            try {
                val batteryManager = getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
                val batteryLevel = try {
                    batteryManager?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: 100
                } catch (e: Throwable) {
                    100
                }

                val body = JSONObject().apply {
                    put("pairingCode", code)
                    put("deviceId", Build.MODEL + "_" + SettingsSecureId(this@GatewayWorkerService))
                    put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL} (SIM Gateway)")
                    put("batteryLevel", batteryLevel)
                    put("isDefaultDialer", isDefaultDialer())
                }

                val prefs = getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)

                // Try each candidate URL until registration succeeds
                for (host in candidateHosts) {
                    try {
                        val url = "$host/api/gateway/register"
                        Log.d("GatewayWorker", "Trying to register with server at: $url")

                        val req = Request.Builder()
                            .url(url)
                            .post(body.toString().toRequestBody("application/json".toMediaType()))
                            .build()

                        val resp = client.newCall(req).execute()
                        val respBody = resp.body?.string() ?: ""
                        Log.d("GatewayWorker", "Server Response ($url): HTTP ${resp.code} => $respBody")

                        if (resp.isSuccessful) {
                            prefs.edit()
                                .putString("active_server_url", host)
                                .putBoolean("is_paired", true)
                                .apply()
                            Log.d("GatewayWorker", "✅ Successfully Registered with $host!")
                            break
                        }
                    } catch (e: Throwable) {
                        Log.w("GatewayWorker", "Failed to connect to $host: ${e.message}")
                    }
                }
            } catch (threadErr: Throwable) {
                Log.e("GatewayWorker", "registerWithServer thread caught error: ${threadErr.message}")
            }
        }.start()
    }

    private fun startHeartbeatLoop() {
        heartbeatTimer?.cancel()
        heartbeatTimer = Timer()
        heartbeatTimer?.scheduleAtFixedRate(object : TimerTask() {
            override fun run() {
                try {
                    val prefs = getSharedPreferences("DealClosePrefs", Context.MODE_PRIVATE)
                    val host = prefs.getString("active_server_url", candidateHosts[0]) ?: candidateHosts[0]

                    val batteryManager = getSystemService(Context.BATTERY_SERVICE) as BatteryManager
                    val batteryLevel = batteryManager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)

                    val body = JSONObject().apply {
                        put("deviceId", Build.MODEL + "_" + SettingsSecureId(this@GatewayWorkerService))
                        put("batteryLevel", batteryLevel)
                        put("isDefaultDialer", isDefaultDialer())
                    }

                    val req = Request.Builder()
                        .url("$host/api/gateway/heartbeat")
                        .post(body.toString().toRequestBody("application/json".toMediaType()))
                        .build()

                    val resp = client.newCall(req).execute()
                    val respStr = resp.body?.string() ?: ""
                    Log.d("GatewayWorker", "Heartbeat ACK: $respStr")

                    if (resp.isSuccessful && respStr.isNotBlank()) {
                        val json = JSONObject(respStr)
                        val pendingCall = json.optJSONObject("pendingCall")
                        if (pendingCall != null) {
                            handlePendingRemoteCall(host, prefs, pendingCall)
                        }
                    }
                } catch (e: Exception) {
                    Log.w("GatewayWorker", "Heartbeat Ping Failed: ${e.message}")
                }
            }
        }, 3000, 5000) // Poll every 5 seconds for fast Remote SIM Dial dispatch
    }

    private fun handlePendingRemoteCall(
        host: String,
        prefs: android.content.SharedPreferences,
        pendingCall: JSONObject
    ) {
        val callId = pendingCall.optString("callId", "")
        val phoneNumber = pendingCall.optString("phoneNumber", "").trim()
        val simSlot = pendingCall.optInt("simSlot", 1)
        val roleId = pendingCall.optString("roleId", "")
        val customGoal = pendingCall.optString("customGoal", "")
        val userId = pendingCall.optString("userId", "")

        if (phoneNumber.isEmpty()) return
        if (callId.isNotEmpty() && callId == lastHandledCallId) return
        lastHandledCallId = callId

        // 1. Acknowledge immediately so next heartbeat never double-dials
        try {
            val deviceId = Build.MODEL + "_" + SettingsSecureId(this@GatewayWorkerService)
            val ackBody = JSONObject().apply {
                put("deviceId", deviceId)
                put("callId", callId)
                put("status", "connected")
            }
            val ackReq = Request.Builder()
                .url("$host/api/gateway/call-ack")
                .post(ackBody.toString().toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(ackReq).execute().close()
        } catch (ackErr: Throwable) {
            Log.w("GatewayWorker", "Call ACK error: ${ackErr.message}")
        }

        // 2. Store target context for AudioBridgeManager & DealCloseInCallService
        prefs.edit()
            .putString("active_remote_call_id", callId)
            .putString("pending_call_phone", phoneNumber)
            .putString("pending_call_role_id", roleId)
            .putString("pending_call_goal", customGoal)
            .putString("pending_call_user_id", userId)
            .putLong("pending_call_ts", System.currentTimeMillis())
            .apply()

        // 3. Place cellular call on selected SIM slot
        placeRemoteSimCall(phoneNumber, simSlot - 1)
    }

    private fun placeRemoteSimCall(phoneNumber: String, simSlotIndex: Int) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
            Log.e("GatewayWorker", "❌ CALL_PHONE permission not granted. Cannot place remote call.")
            return
        }
        val uri = Uri.fromParts("tel", phoneNumber, null)
        try {
            val telecomManager = getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
            if (telecomManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val extras = Bundle()
                val accounts = telecomManager.callCapablePhoneAccounts
                if (accounts.isNotEmpty()) {
                    val chosenAccount = findPhoneAccountForSlot(telecomManager, accounts, simSlotIndex)
                    if (chosenAccount != null) {
                        extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, chosenAccount)
                    }
                }
                telecomManager.placeCall(uri, extras)
                Log.d("GatewayWorker", "📞 Placed remote SIM call via TelecomManager to $phoneNumber (slot=$simSlotIndex)")
                return
            }
        } catch (tErr: Throwable) {
            Log.w("GatewayWorker", "TelecomManager.placeCall fallback to ACTION_CALL: ${tErr.message}")
        }

        try {
            val callIntent = Intent(Intent.ACTION_CALL, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(callIntent)
            Log.d("GatewayWorker", "📞 Placed remote SIM call via ACTION_CALL to $phoneNumber")
        } catch (e: Throwable) {
            Log.e("GatewayWorker", "❌ Failed to place ACTION_CALL: ${e.message}")
        }
    }

    private fun findPhoneAccountForSlot(
        telecomManager: TelecomManager,
        accounts: List<android.telecom.PhoneAccountHandle>,
        slotIndex: Int
    ): android.telecom.PhoneAccountHandle? {
        if (slotIndex < 0 || accounts.isEmpty()) return accounts.firstOrNull()
        try {
            val subManager = getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
            val subList = subManager?.activeSubscriptionInfoList
            val targetSub = subList?.firstOrNull { it.simSlotIndex == slotIndex }
            if (targetSub != null) {
                val subIdStr = targetSub.subscriptionId.toString()
                val iccId = targetSub.iccId ?: ""
                val matched = accounts.firstOrNull { acc ->
                    acc.id.contains(subIdStr) || (iccId.isNotEmpty() && acc.id.contains(iccId))
                }
                if (matched != null) return matched
            }
        } catch (ignored: Throwable) {}
        return accounts.getOrNull(slotIndex) ?: accounts.firstOrNull()
    }

    private fun isDefaultDialer(): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = getSystemService(RoleManager::class.java)
                roleManager?.isRoleHeld(RoleManager.ROLE_DIALER) ?: false
            } else {
                val telecomManager = getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                telecomManager?.defaultDialerPackage == packageName
            }
        } catch (e: Throwable) {
            false
        }
    }

    private fun SettingsSecureId(context: Context): String {
        return android.provider.Settings.Secure.getString(
            context.contentResolver,
            android.provider.Settings.Secure.ANDROID_ID
        ) ?: "UNKNOWN_ID"
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "DealClose SIM Gateway",
                NotificationManager.IMPORTANCE_LOW
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
        }
    }

    private fun createForegroundNotification(): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("DealClose SIM Gateway Active")
            .setContentText("Connected to Cloud Server. Ready for automated voice calls.")
            .setSmallIcon(android.R.drawable.sym_call_outgoing)
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        heartbeatTimer?.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
