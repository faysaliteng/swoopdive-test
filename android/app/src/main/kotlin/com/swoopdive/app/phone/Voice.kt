package com.swoopdive.app.phone

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import java.util.Locale

/** What is said becomes text on the phone itself, by Android's own on-device recognition. Where the phone has none, there is no voice: the sound goes nowhere else. */
class Voice(private val c: Context, private val piece: (String) -> Unit, private val whole: (String) -> Unit, private val ends: (Int) -> Unit) {
    private var r: SpeechRecognizer? = null
    val listening get() = r != null
    fun start() {
        stop()
        if (!allowed(c)) return ends(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS)
        try { listen() }
        catch (_: SecurityException) { stop(); ends(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) }
        catch (_: RuntimeException) { stop(); ends(SpeechRecognizer.ERROR_CLIENT) }
    }
    private fun listen() {
        if (Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(c)) return ends(NO_RECOGNITION)
        val x = SpeechRecognizer.createOnDeviceSpeechRecognizer(c); r = x
        x.setRecognitionListener(object : RecognitionListener {
            private fun best(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
            private fun current(): Boolean {
                if (r !== x) return false
                if (allowed(c)) return true
                onError(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS)
                return false
            }
            override fun onPartialResults(b: Bundle?) {
                if (current()) best(b).takeIf { it.isNotBlank() }?.let(piece)
            }
            override fun onResults(b: Bundle?) {
                if (!current()) return
                val t = best(b)
                stop()
                if (t.isBlank()) return ends(SpeechRecognizer.ERROR_NO_MATCH)
                ends(0)
                whole(t)
            }
            override fun onError(e: Int) { if (r === x) { stop(); ends(e) } }
            override fun onReadyForSpeech(b: Bundle?) {} override fun onBeginningOfSpeech() {} override fun onRmsChanged(v: Float) {} override fun onBufferReceived(b: ByteArray?) {} override fun onEndOfSpeech() {} override fun onEvent(t: Int, b: Bundle?) {}
        })
        x.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true).putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag()).putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true))
    }
    fun stop() {
        val old = r ?: return
        r = null // Reject callbacks before destroy, including synchronous errors.
        try { old.destroy() } catch (_: RuntimeException) { }
    }

    companion object {
        const val NO_RECOGNITION = -1
        fun allowed(c: Context) = c.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        fun there(c: Context) = Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(c)
    }
}
