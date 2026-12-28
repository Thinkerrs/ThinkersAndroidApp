package com.thinkersmobileapp

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.net.URL
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

class VideoPreviewModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName() = "ThinkerVideoPreview"

    private val workers = ThreadPoolExecutor(2, 2, 20, TimeUnit.SECONDS, ArrayBlockingQueue(16))
        .apply { allowCoreThreadTimeOut(true) }
    private val jobs = ConcurrentHashMap<String, Preview>()

    private inner class Preview(val id: String, val source: VideoFrameSource, val promise: Promise) : Runnable {
        override fun run() {
            val frame = try {
                source.frame()
            } catch (_: Exception) {
                null // Unsupported codec, insufficient partial data, or interrupted request.
            } finally {
                source.close()
            }
            if (jobs.remove(id, this)) {
                if (source.wasDenied()) promise.reject("ACCESS", "Preview access expired.")
                else promise.resolve(frame)
            }
        }
    }

    @ReactMethod fun preview(id: String, uri: String, promise: Promise) {
        val source = try {
            VideoFrameSource(URL(uri))
        } catch (_: Exception) {
            promise.resolve(null)
            return
        }
        val task = Preview(id, source, promise)
        if (jobs.putIfAbsent(id, task) != null) {
            promise.resolve(null)
            return
        }
        try {
            workers.execute(task)
        } catch (_: RejectedExecutionException) {
            cancel(id)
        }
    }

    @ReactMethod fun cancel(id: String) {
        val task = jobs.remove(id) ?: return
        workers.remove(task)
        task.source.close()
        task.promise.resolve(null)
    }

    override fun invalidate() {
        jobs.keys.forEach { cancel(it) }
        workers.shutdownNow()
        super.invalidate()
    }
}

class VideoPreviewPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(VideoPreviewModule(context))
    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
