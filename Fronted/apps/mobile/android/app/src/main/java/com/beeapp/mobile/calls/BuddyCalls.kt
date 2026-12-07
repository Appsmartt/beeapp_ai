package com.beeapp.mobile.calls

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.Keep
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import com.beeapp.mobile.MainActivity
import com.beeapp.mobile.R
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import com.onesignal.notifications.INotificationReceivedEvent
import com.onesignal.notifications.INotificationServiceExtension
import org.json.JSONObject
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

private const val CHANNEL = "incoming-calls-v2"
private const val ACTIVE_CHANNEL = "ongoing-calls"
private const val EXTRA = "com.beeapp.mobile.CALL_DATA"
private const val EVENT = "com.beeapp.mobile.CALL_ACTION"
private const val NOTIFICATION_ID = 321
private const val ACTIVE_ID = 322

internal object BuddyCallEvents {
    private val pending = mutableListOf<JSONObject>()
    private var bridge: ReactApplicationContext? = null
    private var listeners = 0
    @Volatile var mainVisible = false
    @Volatile var showOnLockScreen = false

    fun applyLockScreenFlags(activity: Activity, enabled: Boolean) {
        if (Build.VERSION.SDK_INT >= 27) {
            activity.setShowWhenLocked(enabled)
            activity.setTurnScreenOn(enabled)
        } else {
            val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            if (enabled) activity.window.addFlags(flags)
            else activity.window.clearFlags(flags)
        }
    }

    @Synchronized
    fun attach(context: ReactApplicationContext) {
        bridge = context
        listeners = 0
    }

    @Synchronized
    fun listen(delta: Int) {
        listeners = (listeners + delta).coerceAtLeast(0)
    }

    @Synchronized
    fun emit(action: String, incoming: JSONObject) {
        val event = JSONObject(incoming.toString()).put("action", action)
        val context = bridge
        if (context != null && listeners > 0 && context.hasActiveReactInstance()) {
            context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("BuddyCallEvent", map(event))
        } else {
            pending.add(event)
            while (pending.size > 12) pending.removeAt(0)
        }
    }

    @Synchronized
    fun takePending() = Arguments.createArray().also { result ->
        pending.forEach { result.pushMap(map(it)) }
        pending.clear()
    }

    fun receiveIntent(context: Context, intent: Intent?) {
        val payload = intent?.getStringExtra(EXTRA) ?: return
        val action = intent.getStringExtra(EVENT) ?: return
        intent.removeExtra(EXTRA)
        intent.removeExtra(EVENT)
        val data = runCatching { JSONObject(payload) }.getOrNull() ?: return
        if (action != "answer" || data.optString("call_ticket").isBlank()
            || !CallAlerts.belongsToSession(context, data) || CallAlerts.remaining(data) <= 0) return
        showOnLockScreen = true
        emit(action, data)
    }

    private fun map(data: JSONObject) = Arguments.createMap().apply {
        data.keys().forEach { key -> if (!data.isNull(key)) putString(key, data.getString(key)) }
    }
}

internal object CallAlerts {
    private val recentlyClosed = ConcurrentHashMap<String, Long>()
    private val activeAlerts = ConcurrentHashMap.newKeySet<String>()
    private val main = Handler(Looper.getMainLooper())
    private var tone: MediaPlayer? = null
    private var ringingId: String? = null

    fun settings(context: Context) = context.getSharedPreferences("beeapp_call_registration", Context.MODE_PRIVATE)

    fun initializeChannels(context: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val manager = context.getSystemService(NotificationManager::class.java)
        val incoming = NotificationChannel(CHANNEL, "Llamadas entrantes", NotificationManager.IMPORTANCE_HIGH)
        incoming.enableVibration(true)
        incoming.vibrationPattern = longArrayOf(0, 600, 400, 600, 400, 600)
        incoming.lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        incoming.setSound(
            Uri.parse("android.resource://" + context.packageName + "/raw/incoming_call"),
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(),
        )
        manager.createNotificationChannel(incoming)
        val ongoing = NotificationChannel(ACTIVE_CHANNEL, "Llamada en curso", NotificationManager.IMPORTANCE_LOW)
        ongoing.setSound(null, null)
        manager.createNotificationChannel(ongoing)
    }

    fun validId(data: JSONObject): String? =
        runCatching { UUID.fromString(data.optString("call_id")).toString() }.getOrNull()

    fun remaining(data: JSONObject) = data.optLong("ring_expires_at_ms") - System.currentTimeMillis()

    fun belongsToSession(context: Context, data: JSONObject): Boolean {
        val current = settings(context).getString("device_session", null) ?: return false
        return current == data.optString("device_session_id")
    }

    private fun activity(context: Context, data: JSONObject, action: String) =
        PendingIntent.getActivity(context, 0,
            Intent(context, IncomingCallActivity::class.java)
                .setData(Uri.parse("buddy-call://incoming/" + validId(data) + "/" + action))
                .putExtra(EXTRA, data.toString()).putExtra(EVENT, action)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun show(context: Context, id: String, data: JSONObject) {
        val now = System.currentTimeMillis()
        recentlyClosed.entries.removeAll { it.value <= now }
        val rawExpiresIn = remaining(data)
        if (recentlyClosed.containsKey(id) || rawExpiresIn <= 0 || rawExpiresIn > 300_000) return
        val expiresIn = rawExpiresIn.coerceAtMost(65_000L)
        if (BuddyCallEvents.mainVisible) {
            BuddyCallEvents.emit("incoming", data)
            return
        }
        initializeChannels(context)
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled() || !activeAlerts.add(id)) return
        val caller = data.optString("caller_name").ifBlank { "Buddy AI" }
        val title = if (data.optString("call_type") == "video") "Videollamada entrante" else "Llamada entrante"
        val open = activity(context, data, "open")
        val answer = activity(context, data, "answer")
        val decline = PendingIntent.getBroadcast(context, 0,
            Intent(context, CallActionReceiver::class.java)
                .setData(Uri.parse("buddy-call://decline/" + id)).putExtra(EXTRA, data.toString()),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val system = context.getSystemService(NotificationManager::class.java)
        val allowFullScreen = Build.VERSION.SDK_INT < 34 || system.canUseFullScreenIntent()

        fun buildBaseNotification(useCallStyle: Boolean): Notification {
            val builder = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.notification_icon)
                .setContentTitle(caller)
                .setContentText(title)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setTimeoutAfter(expiresIn)
                .setContentIntent(open)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
            if (useCallStyle) {
                builder.setStyle(NotificationCompat.CallStyle.forIncomingCall(
                    Person.Builder().setName(caller).setImportant(true).build(), decline, answer))
            } else {
                builder.addAction(0, "Rechazar", decline)
                builder.addAction(0, "Contestar", answer)
            }
            if (allowFullScreen) {
                builder.setFullScreenIntent(open, true)
            }
            if (Build.VERSION.SDK_INT < 26) {
                builder.setDefaults(Notification.DEFAULT_SOUND or Notification.DEFAULT_VIBRATE)
            }
            return builder.build().apply {
                flags = flags or Notification.FLAG_INSISTENT
            }
        }

        val posted = runCatching {
            manager.notify(id, NOTIFICATION_ID, buildBaseNotification(true))
        }.isSuccess || runCatching {
            manager.notify(id, NOTIFICATION_ID, buildBaseNotification(false))
        }.isSuccess
        if (!posted) {
            activeAlerts.remove(id)
            return
        }
        main.postDelayed({ dismiss(context, id) }, expiresIn)
    }

    fun dismiss(context: Context, id: String) {
        recentlyClosed[id] = System.currentTimeMillis() + 65_000
        activeAlerts.remove(id)
        NotificationManagerCompat.from(context).cancel(id, NOTIFICATION_ID)
        context.sendBroadcast(Intent(context.packageName + ".CLOSE_CALL").setPackage(context.packageName).putExtra("id", id))
        stopTone(context, id)
    }

    fun clearNotifications(context: Context) {
        activeAlerts.toList().forEach { dismiss(context, it) }
    }

    fun startTone(context: Context, id: String) {
        main.post {
            if (ringingId == id) return@post
            stopToneNow(context)
            val manager = context.getSystemService(NotificationManager::class.java)
            if (manager.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL) return@post
            val channel = if (Build.VERSION.SDK_INT >= 26) manager.getNotificationChannel(CHANNEL) else null
            if (channel?.importance == NotificationManager.IMPORTANCE_NONE) return@post
            val audio = context.getSystemService(AudioManager::class.java)
            ringingId = id
            if (audio.ringerMode == AudioManager.RINGER_MODE_VIBRATE && (channel?.shouldVibrate() != false)) {
                val vibrator = context.getSystemService(Vibrator::class.java)
                val pattern = longArrayOf(0, 600, 400, 600, 400, 600, 1500)
                if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0))
                else @Suppress("DEPRECATION") vibrator.vibrate(pattern, 0)
            } else if (audio.ringerMode == AudioManager.RINGER_MODE_NORMAL) {
                val sound = if (Build.VERSION.SDK_INT >= 26) channel?.sound
                    else Uri.parse("android.resource://" + context.packageName + "/raw/incoming_call")
                if (sound != null) runCatching {
                    tone = MediaPlayer().apply {
                        setAudioAttributes(AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build())
                        setDataSource(context, sound)
                        isLooping = true
                        setOnPreparedListener { if (ringingId == id) it.start() }
                        prepareAsync()
                    }
                }
            }
        }
    }

    fun stopTone(context: Context, id: String) {
        main.post { if (id == ringingId) stopToneNow(context) }
    }

    private fun stopToneNow(context: Context) {
        ringingId = null
        tone?.release()
        tone = null
        context.getSystemService(Vibrator::class.java).cancel()
    }

    fun reject(context: Context, data: JSONObject) {
        val ticket = data.optString("call_ticket")
        val base = settings(context).getString("server", null)
        if (ticket.isBlank() || base.isNullOrBlank()) return
        val request = URL(base.trimEnd('/') + "/functions/v1/call-device-action").openConnection()
            as java.net.HttpURLConnection
        try {
            request.requestMethod = "POST"
            request.connectTimeout = 3500
            request.readTimeout = 3500
            request.doOutput = true
            request.setRequestProperty("Authorization", "Bearer " + ticket)
            request.setRequestProperty("Content-Type", "application/json")
            request.outputStream.use { it.write("""{"action":"decline"}""".toByteArray()) }
            request.responseCode
        } finally {
            request.disconnect()
        }
    }
}

@Keep
class CallNotificationExtension : INotificationServiceExtension {
    override fun onNotificationReceived(event: INotificationReceivedEvent) {
        val data = event.notification.additionalData ?: return
        if (data.optString("module") != "calls") return
        val type = data.optString("type")
        if (type !in listOf("incoming_call", "call_closed")) return
        val id = CallAlerts.validId(data) ?: return
        if (!data.has("device_session_id")) return
        event.preventDefault()
        val context = event.context.applicationContext
        if (!CallAlerts.belongsToSession(context, data)) return
        if (type == "call_closed") CallAlerts.dismiss(context, id)
        else CallAlerts.show(context, id, data)
    }
}

class CallActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val payload = intent.getStringExtra(EXTRA) ?: return
        val data = runCatching { JSONObject(payload) }.getOrNull() ?: return
        if (!CallAlerts.belongsToSession(context, data)) return
        val id = CallAlerts.validId(data) ?: return
        CallAlerts.dismiss(context, id)
        val pending = goAsync()
        thread {
            try { CallAlerts.reject(context, data) } catch (_: Exception) { }
            finally { pending.finish() }
        }
    }
}

class IncomingCallActivity : Activity() {
    private var callId: String? = null
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.getStringExtra("id") == callId) finish()
        }
    }
    private var registered = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val data = runCatching { JSONObject(intent.getStringExtra(EXTRA) ?: "") }.getOrNull()
        val id = data?.let { CallAlerts.validId(it) }
        if (data == null || id == null || !CallAlerts.belongsToSession(this, data) || CallAlerts.remaining(data) <= 0) {
            finish()
            return
        }
        callId = id
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }

        val close = android.content.IntentFilter(packageName + ".CLOSE_CALL")
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(receiver, close, Context.RECEIVER_NOT_EXPORTED)
        else @Suppress("UnspecifiedRegisterReceiverFlag") registerReceiver(receiver, close)
        registered = true

        if (intent.getStringExtra(EVENT) == "answer") {
            answer(data, id)
            return
        }
        val density = resources.displayMetrics.density
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            val padding = (24 * density).toInt()
            setPadding(padding, padding, padding, padding)
            setBackgroundColor(0xff5144ad.toInt())
            addView(TextView(context).apply {
                text = if (data.optString("call_type") == "video") "Videollamada entrante" else "Llamada entrante"
                textSize = 21f
                setTextColor(0xffffffff.toInt())
                gravity = Gravity.CENTER
            })
            addView(TextView(context).apply {
                text = data.optString("caller_name").ifBlank { "Buddy AI" }
                textSize = 32f
                setTextColor(0xffffffff.toInt())
                gravity = Gravity.CENTER
                setPadding(0, padding, 0, padding)
            })
            addView(Button(context).apply {
                text = "Contestar"
                setOnClickListener { answer(data, id) }
            })
            addView(Button(context).apply {
                text = "Rechazar"
                setOnClickListener {
                    sendBroadcast(Intent(context, CallActionReceiver::class.java).putExtra(EXTRA, data.toString()))
                    finish()
                }
            })
        }
        setContentView(content)
        content.postDelayed({ if (!isFinishing) finish() }, CallAlerts.remaining(data).coerceIn(0L, 65_000L))
    }

    private fun answer(data: JSONObject, id: String) {
        if (CallAlerts.remaining(data) > 0) {
            CallAlerts.dismiss(this, id)
            BuddyCallEvents.showOnLockScreen = true
            startActivity(Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(EXTRA, data.toString()).putExtra(EVENT, "answer"))
        }
        finish()
    }

    override fun onDestroy() {
        if (registered) unregisterReceiver(receiver)
        super.onDestroy()
    }
}

class OngoingCallService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        CallAlerts.initializeChannels(this)
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP), PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(this, ACTIVE_CHANNEL)
            .setSmallIcon(R.drawable.notification_icon)
            .setContentText("Llamada de Buddy AI en curso")
            .setContentIntent(open)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setOngoing(true)
            .build()
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(ACTIVE_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            else startForeground(ACTIVE_ID, notification)
        } catch (_: SecurityException) {
            stopSelf()
        }
        return START_NOT_STICKY
    }
}

class BuddyCallsPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(BuddyCallsModule(context))
    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class BuddyCallsModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private var ongoingCallId: String? = null
    init { BuddyCallEvents.attach(context) }
    override fun getName() = "BuddyCalls"

    @ReactMethod fun addListener(eventName: String) { if (eventName == "BuddyCallEvent") BuddyCallEvents.listen(1) }
    @ReactMethod fun removeListeners(count: Int) { BuddyCallEvents.listen(-count) }
    @ReactMethod fun takePendingEvents(promise: Promise) { promise.resolve(BuddyCallEvents.takePending()) }

    @ReactMethod
    fun setDeviceSession(id: String?, server: String?) {
        val registration = CallAlerts.settings(context)
        if (registration.getString("device_session", null) != id) CallAlerts.clearNotifications(context)
        registration.edit().putString("device_session", id).putString("server", server).apply()
    }

    @ReactMethod fun dismissIncomingCall(id: String) { CallAlerts.dismiss(context, id) }
    @ReactMethod fun startRinging(id: String) {
        NotificationManagerCompat.from(context).cancel(id, NOTIFICATION_ID)
        CallAlerts.initializeChannels(context)
        CallAlerts.startTone(context, id)
    }
    @ReactMethod fun stopRinging(id: String) { CallAlerts.stopTone(context, id) }

    @ReactMethod
    fun needsFullScreenPermission(promise: Promise) {
        promise.resolve(Build.VERSION.SDK_INT >= 34 &&
            !context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent())
    }

    @ReactMethod
    fun openFullScreenSettings(promise: Promise) {
        if (Build.VERSION.SDK_INT >= 34) {
            runCatching {
                currentActivity?.startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                    Uri.parse("package:" + context.packageName)))
            }
        }
        promise.resolve(null)
    }

    @ReactMethod
    fun startOngoingCall(id: String) {
        if (!BuddyCallEvents.mainVisible) return
        runCatching {
            val intent = Intent(context, OngoingCallService::class.java)
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
            ongoingCallId = id
        }
    }

    @ReactMethod fun stopOngoingCall(id: String) {
        if (ongoingCallId != id) return
        ongoingCallId = null
        context.stopService(Intent(context, OngoingCallService::class.java))
    }

    @ReactMethod
    fun setShowWhenLocked(enabled: Boolean) {
        BuddyCallEvents.showOnLockScreen = enabled
        val activity = currentActivity ?: return
        activity.runOnUiThread {
            BuddyCallEvents.applyLockScreenFlags(activity, enabled)
        }
    }
}
