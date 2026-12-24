package com.thinkersmobileapp

import android.app.job.JobParameters
import android.app.job.JobService
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.common.LifecycleState
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener

// Android owns the wake lock and scheduling. Use the app's existing protected
// login for one bounded read instead of running a permanent background socket.
class InboxJob : JobService(), HeadlessJsTaskEventListener, ReactInstanceEventListener {
  private val host get() = (application as ReactApplication).reactHost!!
  private val handler = Handler(Looper.getMainLooper())
  private var params: JobParameters? = null
  private var tasks: HeadlessJsTaskContext? = null
  private var activeId = -1

  override fun onStartJob(job: JobParameters): Boolean {
    if (!inboxPrefs().contains("owner")) return false
    params = job
    handler.postDelayed({ finish() }, 65000L)
    handler.post {
      if (params != job) return@post
      val context = host.currentReactContext
      if (context != null) onReactContextInitialized(context)
      else {
        host.addReactInstanceEventListener(this)
        host.start()
      }
    }
    return true
  }

  override fun onReactContextInitialized(context: ReactContext) {
    if (params == null || tasks != null) return
    if (context.lifecycleState == LifecycleState.RESUMED) {
      finish()
      return
    }
    val runner = HeadlessJsTaskContext.getInstance(context)
    tasks = runner
    runner.addTaskEventListener(this)
    activeId = runner.startTask(HeadlessJsTaskConfig("InboxCheck", Arguments.createMap(), 55000L, true))
  }

  override fun onHeadlessJsTaskStart(taskId: Int) = Unit
  override fun onHeadlessJsTaskFinish(taskId: Int) {
    if (taskId == activeId) finish()
  }
  override fun onStopJob(job: JobParameters): Boolean {
    cleanup()
    return false
  }
  private fun finish() {
    val job = params ?: return
    cleanup()
    jobFinished(job, false)
  }
  private fun cleanup() {
    handler.removeCallbacksAndMessages(null)
    host.removeReactInstanceEventListener(this)
    tasks?.removeTaskEventListener(this)
    tasks = null
    activeId = -1
    params = null
  }
}
