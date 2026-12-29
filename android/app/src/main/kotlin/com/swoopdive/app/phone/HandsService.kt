package com.swoopdive.app.phone

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.accessibilityservice.GestureDescription
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import com.swoopdive.app.core.Control
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * SwoopDive's hands and eyes on the phone. Android starts this service when the person has switched it on in the accessibility settings, and only then.
 * Without a job it hears of no event and reads nothing.
 */
class HandsService : AccessibilityService() {
    private val main = Handler(Looper.getMainLooper())
    lateinit var desk: Desk private set

    /** When something on the screen changed last, on the clock that also runs in sleep. */
    @Volatile var changedAt = 0L; private set
    @Volatile var pageClass = ""; private set
    @Volatile var pagePackage = ""; private set
    // A window can change and return to the same app while Android is taking a screenshot.
    @Volatile var sceneVersion = 0L; private set

    private val screenOff = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { desk.stop() } }

    override fun onServiceConnected() {
        super.onServiceConnected()
        desk = Desk(this); live = this
        listen(false)
        // Switching the screen off is one more way to stop at once.
        registerReceiver(screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF))
        onLive?.invoke()
    }

    /** Events are only asked for while a job runs. */
    fun listen(on: Boolean) {
        val i = serviceInfo ?: return
        i.eventTypes = if (on) AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED or AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED or AccessibilityEvent.TYPE_WINDOWS_CHANGED or AccessibilityEvent.TYPE_VIEW_SCROLLED else 0
        i.flags = AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS or AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS or AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS or
            (if (on && Build.VERSION.SDK_INT >= 33) AccessibilityServiceInfo.FLAG_INPUT_METHOD_EDITOR else 0)
        i.notificationTimeout = 30
        serviceInfo = i
        if (!on) { pageClass = ""; pagePackage = "" }
    }

    override fun onAccessibilityEvent(e: AccessibilityEvent) {
        if (e.packageName?.toString() == packageName) return // its own box and pointer
        changedAt = SystemClock.uptimeMillis()
        if (e.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED ||
            e.eventType == AccessibilityEvent.TYPE_WINDOWS_CHANGED &&
            e.windowChanges and (AccessibilityEvent.WINDOWS_CHANGE_ACTIVE or AccessibilityEvent.WINDOWS_CHANGE_FOCUSED) != 0
        ) sceneVersion++
        if (e.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) { val c = e.className?.toString() ?: ""; if (c.contains('.') && !c.startsWith("android.widget.") && !c.startsWith("android.view.")) { pageClass = c; pagePackage = e.packageName?.toString() ?: "" } }
    }
    override fun onInterrupt() { if (::desk.isInitialized) desk.stop() }

    override fun onUnbind(intent: Intent?): Boolean { gone(); return super.onUnbind(intent) }
    override fun onDestroy() { gone(); super.onDestroy() }
    private fun gone() {
        if (live !== this) return
        live = null; try { unregisterReceiver(screenOff) } catch (_: IllegalArgumentException) {}
        desk.close(); onLive?.invoke()
    }

    /** Carries out the gesture and waits for its end. false: Android broke it off. */
    fun gesture(g: GestureDescription, mostMs: Long): Boolean {
        val end = CountDownLatch(1); var ok = false
        val told = dispatchGesture(g, object : GestureResultCallback() {
            override fun onCompleted(d: GestureDescription?) { ok = true; end.countDown() }
            override fun onCancelled(d: GestureDescription?) { end.countDown() }
        }, main)
        return told && end.await(mostMs, TimeUnit.MILLISECONDS) && ok
    }

    /** Where pictures come from: this phone's screen. The tests on a computer put their own screen here. */
    internal var camera: (Control) -> Bitmap? = ::shot

    /** Android can still deliver a frame after Stop or a timeout. Exactly one side owns the bitmap. */
    internal class Capture {
        private val ready = CountDownLatch(1)
        private var closed = false
        private var frame: Bitmap? = null
        var retry = false; private set

        @Synchronized fun finish(image: Bitmap?, again: Boolean = false) {
            if (closed || ready.count == 0L) { image?.recycle(); return }
            frame = image
            retry = again
            ready.countDown()
        }

        fun take(control: Control): Bitmap? {
            try {
                val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(4)
                while (!ready.await(40, TimeUnit.MILLISECONDS)) {
                    control.check()
                    if (System.nanoTime() >= deadline) return null
                }
                control.check()
                return synchronized(this) { frame.also { frame = null } }
            } finally {
                synchronized(this) { closed = true; frame?.recycle(); frame = null }
            }
        }
    }

    /** A picture of the whole screen, or null. Android allows only a few in a second. */
    private fun shot(control: Control): Bitmap? {
        for (i in 1..4) {
            control.check()
            val capture = Capture()
            takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor, object : TakeScreenshotCallback {
                override fun onSuccess(r: ScreenshotResult) {
                    var image: Bitmap? = null
                    try {
                        r.hardwareBuffer.use { b ->
                            if (!control.isStopped) Bitmap.wrapHardwareBuffer(b, r.colorSpace)?.let { hard ->
                                try { image = hard.copy(Bitmap.Config.ARGB_8888, true) } finally { hard.recycle() }
                            }
                        }
                    } catch (_: RuntimeException) { image?.recycle(); image = null }
                    finally { capture.finish(image) }
                }
                override fun onFailure(code: Int) { capture.finish(null, code == ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT) }
            })
            val out = capture.take(control)
            if (out != null || !capture.retry || i == 4) return out
            control.nap(400)
        }
        return null
    }

    companion object {
        /** The running service, when the person has switched it on. */
        @Volatile var live: HandsService? = null; private set
        var onLive: (() -> Unit)? = null
        /** Has the person switched it on in the settings? It may still not run, for example after an update. */
        fun switchedOn(c: Context): Boolean {
            val me = ComponentName(c, HandsService::class.java)
            return (Settings.Secure.getString(c.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: "").split(':').any { ComponentName.unflattenFromString(it) == me }
        }
    }
}
