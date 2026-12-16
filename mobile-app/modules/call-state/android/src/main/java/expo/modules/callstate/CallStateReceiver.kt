package expo.modules.callstate

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.CallLog
import android.telephony.TelephonyManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Registered in the manifest, so it also runs when the app is closed.
 * Flow: ringing/offhook -> remember a call happened -> idle (call ended) ->
 * read the latest call-log row -> post "Add Order" notification.
 */
class CallStateReceiver : BroadcastReceiver() {

  companion object {
    const val PREFS = "call_state_prefs"
    const val KEY_ENABLED = "enabled"
    private const val KEY_IN_CALL = "in_call"
    private const val CHANNEL_ID = "call_assistant_channel"
    private const val URL_SCHEME = "messagesorders"

    fun prefs(context: Context): SharedPreferences =
      context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  }

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
    val prefs = prefs(context)
    if (!prefs.getBoolean(KEY_ENABLED, false)) return

    when (intent.getStringExtra(TelephonyManager.EXTRA_STATE)) {
      TelephonyManager.EXTRA_STATE_RINGING,
      TelephonyManager.EXTRA_STATE_OFFHOOK -> {
        prefs.edit().putBoolean(KEY_IN_CALL, true).apply()
      }
      TelephonyManager.EXTRA_STATE_IDLE -> {
        // Android may send IDLE twice; only the first one after a call counts.
        if (!prefs.getBoolean(KEY_IN_CALL, false)) return
        prefs.edit().putBoolean(KEY_IN_CALL, false).apply()

        val pending = goAsync()
        val appContext = context.applicationContext
        // Give Android a moment to write the finished call into the call log.
        Handler(Looper.getMainLooper()).postDelayed({
          try {
            handleCallEnded(appContext)
          } catch (_: Exception) {
          } finally {
            pending.finish()
          }
        }, 2000)
      }
    }
  }

  private fun handleCallEnded(context: Context) {
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG)
      != PackageManager.PERMISSION_GRANTED
    ) return

    val cursor = context.contentResolver.query(
      CallLog.Calls.CONTENT_URI,
      arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.TYPE, CallLog.Calls.DURATION, CallLog.Calls.DATE),
      null,
      null,
      "${CallLog.Calls.DATE} DESC"
    ) ?: return

    var number: String? = null
    cursor.use {
      if (it.moveToFirst()) {
        val n = it.getString(0)
        val type = it.getInt(1)
        val duration = it.getLong(2)
        val date = it.getLong(3)
        val recent = System.currentTimeMillis() - date < 5 * 60 * 1000
        val connected = type == CallLog.Calls.INCOMING_TYPE || type == CallLog.Calls.OUTGOING_TYPE
        // Only answered / connected calls (duration > 0), not missed or rejected ones.
        if (recent && connected && duration > 0 && !n.isNullOrBlank()) number = n
      }
    }
    number?.let { showNotification(context, it) }
  }

  private fun showNotification(context: Context, number: String) {
    if (Build.VERSION.SDK_INT >= 33 &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
      != PackageManager.PERMISSION_GRANTED
    ) return

    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(
        CHANNEL_ID, "Call Assistant", NotificationManager.IMPORTANCE_HIGH
      ).apply { description = "Add order after a customer call" }
      manager.createNotificationChannel(channel)
    }

    val uri = Uri.parse("$URL_SCHEME://create-order?phone=${Uri.encode(number)}")
    val open = Intent(Intent.ACTION_VIEW, uri).apply {
      setPackage(context.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or
      (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
    val pendingIntent = PendingIntent.getActivity(context, number.hashCode(), open, flags)

    val iconRes = context.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.sym_action_call
    val notification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(iconRes)
      .setContentTitle("Add Order")
      .setContentText("Call ended with $number. Tap to create an order.")
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setAutoCancel(true)
      .setContentIntent(pendingIntent)
      .addAction(0, "Add Order", pendingIntent)
      .build()

    manager.notify(number.hashCode(), notification)
  }
}

