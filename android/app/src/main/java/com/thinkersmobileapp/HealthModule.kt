package com.thinkersmobileapp

import android.app.ActivityManager
import android.app.Application
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

// Only allow fixed counters. Neither Throwable values nor request details are serialized.
internal object Health {
  private val screens = setOf("startup","login","home","search","create","messages","notifications",
      "profile","profileEdit","profilePosts","profileCollection","video","media","blog","settings","help","post")
  private val events = setOf("feed","network","request","write","media","javascript","crash","native","anr")
  private lateinit var app: Application
  private val prefs get() = app.getSharedPreferences("build_health", Context.MODE_PRIVATE)
  @Volatile private var screen = "startup"
  private val version get() = BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")"

  fun install(application: Application) {
    app = application
    val previous = Thread.getDefaultUncaughtExceptionHandler() ?: return
    Thread.setDefaultUncaughtExceptionHandler { thread, cause ->
      try {
        // Preserve the existing crash handler. Never retain a message, stack or arguments.
        record(if (cause.javaClass.simpleName == "JavascriptException") "javascript" else "crash", 0, screen, true)
      } catch (_: Throwable) {
        // A reporter failure must never swallow the original crash.
      } finally {
        previous.uncaughtException(thread, cause)
      }
    }
  }

  @Synchronized fun route(value: String) {
    if (value !in screens) return
    screen = value
    prefs.edit().putString("last", value).apply()
  }

  // Android's exit history also covers native signals and app-not-responding exits.
  // Only consider the preceding process from this build. Do not read its trace or description.
  @Synchronized fun startSession() {
    val last = prefs.getString("last", "startup") ?: "startup"
    val since = prefs.getLong("since", 0L)
    if (Build.VERSION.SDK_INT >= 30 && since > 0 && prefs.getString("build", "") == version) {
      try {
        val manager = app.getSystemService(ActivityManager::class.java)
        val exit = manager.getHistoricalProcessExitReasons(app.packageName, 0, 1).firstOrNull()
        if (exit != null && exit.timestamp >= since) {
          when (exit.reason) {
            ApplicationExitInfo.REASON_CRASH_NATIVE -> record("native", 0, last)
            ApplicationExitInfo.REASON_ANR -> record("anr", 0, last)
          }
        }
      } catch (_: Exception) { /* Some Android distributions restrict exit history. */ }
    }
    prefs.edit().putString("build", version).putLong("since", System.currentTimeMillis())
        .putString("last", "startup").apply()
  }

  @Synchronized fun record(event:String, value:Int, route:String, fatal:Boolean=false) {
    if (event !in events || route !in screens) return
    val id = "$version|$route|$event"
    val count = prefs.getInt(id,0)
    val edit = prefs.edit().putInt(id, if (count == Int.MAX_VALUE) count else count+1)
    if (event == "feed" || event == "network") {
      val elapsed = value.coerceIn(0,1800000)
      edit.putLong("total|$id",prefs.getLong("total|$id",0)+elapsed)
          .putInt("max|$id",maxOf(prefs.getInt("max|$id",0),elapsed))
    }
    if (fatal) edit.commit() else edit.apply()
  }

  @Synchronized fun report() = Arguments.createMap().apply {
    putString("build", version)
    val rows = Arguments.createArray()
    for ((key,number) in prefs.all.toSortedMap()) {
      val parts = key.split('|')
      if (parts.size != 3 || parts[1] !in screens || parts[2] !in events || number !is Int || number <= 0) continue
      rows.pushMap(Arguments.createMap().apply {
        putString("build",parts[0])
        putString("route",parts[1])
        putString("event",parts[2])
        putInt("count",number)
        putInt("average",(prefs.getLong("total|$key",0)/number).toInt())
        putInt("peak",prefs.getInt("max|$key",0))
      })
    }
    putArray("rows",rows)
  }

  @Synchronized fun clear() {
    prefs.edit().clear().putString("build",version).putString("last",screen)
        .putLong("since",System.currentTimeMillis()).apply()
  }
}

class HealthModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "ThinkerHealth"
  @ReactMethod fun route(screen: String) = Health.route(screen)
  @ReactMethod fun metric(event: String, duration: Double, screen: String) =
      Health.record(event, duration.toInt(),screen)
  @ReactMethod fun report(promise: Promise) {
    try { promise.resolve(Health.report()) }
    catch (_: Exception) { promise.reject("report","Could not read diagnostic counts.") }
  }
  @ReactMethod fun clear(promise: Promise) {
    Health.clear()
    promise.resolve(true)
  }
}

class HealthPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
      listOf(HealthModule(reactContext))
  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
