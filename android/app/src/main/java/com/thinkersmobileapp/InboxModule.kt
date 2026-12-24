package com.thinkersmobileapp

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.common.LifecycleState
import com.facebook.react.uimanager.ViewManager

class InboxPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
      listOf(InboxModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
      emptyList()
}

internal const val INBOX_JOB = 4138
private const val CHANNEL = "social_updates"

internal fun Context.inboxPrefs() = getSharedPreferences("inbox_alerts", Context.MODE_PRIVATE)

class InboxModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
  override fun getName() = "ThinkerInbox"

  private val manager get() = context.getSystemService(NotificationManager::class.java)
  private val scheduler get() = context.getSystemService(JobScheduler::class.java)
  private val prefs get() = context.inboxPrefs()

  private fun allowed(): Boolean {
    if (Build.VERSION.SDK_INT >= 33 &&
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
      return false
    if (Build.VERSION.SDK_INT >= 26 &&
        manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE)
      return false
    return manager.areNotificationsEnabled()
  }

  private fun schedule() {
    if (scheduler.getPendingJob(INBOX_JOB) != null) return
    val job = JobInfo.Builder(INBOX_JOB, ComponentName(context, InboxJob::class.java))
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setPeriodic(15L * 60L * 1000L)
        .build()
    check(scheduler.schedule(job) == JobScheduler.RESULT_SUCCESS)
  }

  private fun clear() {
    scheduler.cancel(INBOX_JOB)
    manager.cancel(INBOX_JOB)
    manager.cancel(INBOX_JOB + 1)
    prefs.edit().clear().apply()
  }

  @ReactMethod
  fun enabled(owner: String, promise: Promise) {
    try {
      val saved = prefs.getString("owner", null)
      if (saved != null && (saved != owner || !allowed())) clear()
      val enabled = prefs.getString("owner", null) == owner
      if (enabled) schedule()
      promise.resolve(enabled)
    } catch (error: Exception) {
      promise.reject("inbox", "Could not check Android alerts.", error)
    }
  }

  @ReactMethod
  fun configure(owner: String, enabled: Boolean, promise: Promise) {
    try {
      if (!enabled) {
        if (prefs.getString("owner", null) == owner) clear()
        promise.resolve(false)
        return
      }
      if (Build.VERSION.SDK_INT >= 26) {
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Messages and activity",
            NotificationManager.IMPORTANCE_DEFAULT))
      }
      if (!allowed()) {
        promise.resolve(false)
        return
      }
      clear()
      prefs.edit().putString("owner", owner).apply()
      schedule()
      promise.resolve(true)
    } catch (error: Exception) {
      clear()
      promise.reject("inbox", "Could not configure Android alerts.", error)
    }
  }

  // Keep only counters and a notification cursor. No access token or message body is copied.
  @ReactMethod
  fun update(owner: String, chat: Int, count: Int, latest: String, background: Boolean) {
    if (prefs.getString("owner", null) != owner) return
    val notify = background && context.lifecycleState != LifecycleState.RESUMED
    if (background && !notify) return
    if (chat >= 0) {
      if (!notify || chat == 0) manager.cancel(INBOX_JOB)
      else if (chat > prefs.getInt("chat", 0)) show(INBOX_JOB, "messages", "You have unread messages")
      prefs.edit().putInt("chat", chat).apply()
    }
    if (count >= 0) {
      if (!notify || count == 0) manager.cancel(INBOX_JOB + 1)
      else if (latest.isNotEmpty() && latest != prefs.getString("latest", ""))
        show(INBOX_JOB + 1, "notifications", "You have new activity")
      prefs.edit().putString("latest", latest).apply()
    }
  }

  private fun show(id: Int, path: String, text: String) {
    if (!allowed()) return
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("thinkersocial-inbox://$path"), context,
        MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    val tap = PendingIntent.getActivity(context, id, intent,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val alert = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_inbox)
        .setContentTitle("ThinkerSocial")
        .setContentText(text)
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setAutoCancel(true)
        .setContentIntent(tap)
        .build()
    try {
      manager.notify(id, alert)
    } catch (_: SecurityException) {
      // Permission may be revoked while a background check is finishing.
    }
  }
}
