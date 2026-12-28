"""Synthetic speech callbacks. No devices, microphone, or network."""
import subprocess
import tempfile
from pathlib import Path

SOURCE = Path('android/app/src/main/kotlin/com/swoopdive/app/phone/Voice.kt').resolve(strict=True)
STUBS = {
'Manifest.kt': '''package android
object Manifest { object permission { const val RECORD_AUDIO = "android.permission.RECORD_AUDIO" } }''',
'PM.kt': '''package android.content.pm
object PackageManager { const val PERMISSION_GRANTED = 0 }''',
'Context.kt': '''@file:Suppress("UNUSED_PARAMETER")
package android.content
class Context { var granted = true; fun checkSelfPermission(name:String)=if(granted) 0 else -1 }
class Intent(val action:String) { fun putExtra(key:String,value:Any) = this }''',
'System.kt': '''@file:Suppress("UNUSED_PARAMETER")
package android.os
object Build { object VERSION { const val SDK_INT = 36 } }
class Bundle(val v:String) { fun getStringArrayList(k:String):ArrayList<String>? = arrayListOf(v) }''',
'Speech.kt': '''@file:Suppress("UNUSED_PARAMETER")
package android.speech
import android.os.Bundle
import android.content.Context
import android.content.Intent
interface RecognitionListener {
 fun onPartialResults(b: Bundle?)
 fun onResults(b: Bundle?)
 fun onError(e: Int)
 fun onReadyForSpeech(b: Bundle?)
 fun onBeginningOfSpeech()
 fun onRmsChanged(v: Float)
 fun onBufferReceived(b: ByteArray?)
 fun onEndOfSpeech()
 fun onEvent(t: Int,b: Bundle?)
}
object RecognizerIntent {
 const val ACTION_RECOGNIZE_SPEECH="action"
 const val EXTRA_LANGUAGE_MODEL="languageModel"
 const val LANGUAGE_MODEL_FREE_FORM="free"
 const val EXTRA_PARTIAL_RESULTS="partial"
 const val EXTRA_LANGUAGE="language"
 const val EXTRA_PREFER_OFFLINE="offline"
}
class SpeechRecognizer{
 companion object {
  const val RESULTS_RECOGNITION="results"
  const val ERROR_NO_MATCH=7
  const val ERROR_INSUFFICIENT_PERMISSIONS=9
  const val ERROR_CLIENT=5
  lateinit var latest: SpeechRecognizer
  fun createOnDeviceSpeechRecognizer(c:Context)=SpeechRecognizer().also{latest=it}
  fun isOnDeviceRecognitionAvailable(c:Context)=true
  var denyStart=false
 }
 lateinit var listener:RecognitionListener
 var destroyed=0
 var errorOnDestroy=false
 fun setRecognitionListener(l:RecognitionListener) {listener=l}
 fun startListening(intent:Intent) {if(denyStart)throw SecurityException("denied")}
 fun destroy(){destroyed++;if(errorOnDestroy){errorOnDestroy=false;listener.onError(6)}}
}''',
'Check.kt': '''import android.content.Context
import android.os.Bundle
import android.speech.SpeechRecognizer as SR
import com.swoopdive.app.phone.Voice
fun main() {
    val ctx=Context()
    val events=mutableListOf<String>()
    val v=Voice(ctx,{events+="p$it"},{events+="f$it"},{events+="e$it"})
    fun start(): SR { v.start(); return SR.latest }
    fun expect(vararg e:String) {
        check(events==e.toList() && !v.listening) { "unexpected callbacks $events" }
        events.clear()
    }
    val old=start()
    val fresh=start()
    old.listener.onPartialResults(Bundle("late"))
    old.listener.onResults(Bundle("late"))
    old.listener.onError(6)
    fresh.listener.onPartialResults(Bundle("new"))
    fresh.listener.onResults(Bundle("new"))
    expect("pnew","e0","fnew")
    check(old.destroyed==1 && fresh.destroyed==1)
    val active=start()
    repeat(3){active.listener.onResults(Bundle("ready"))}
    expect("e0","fready")
    val stopped=start()
    stopped.errorOnDestroy=true
    v.stop()
    v.stop()
    stopped.listener.onResults(Bundle("late"))
    stopped.listener.onError(9)
    check(stopped.destroyed==1)
    expect()
    start().listener.onResults(Bundle(" "))
    expect("e7")
    for(partial in listOf(true,false)){
        val listener=start().listener
        ctx.granted=false
        if(partial) listener.onPartialResults(Bundle("blocked"))
        else listener.onResults(Bundle("blocked"))
        listener.onError(9)
        expect("e9")
        ctx.granted=true
    }
    ctx.granted=false
    v.start()
    expect("e9")
    ctx.granted=true
    SR.denyStart=true
    try {v.start()} finally {SR.denyStart=false}
    expect("e9")
    println("8 synthetic recognizer checks passed")
}''',
}

if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='glint-voice-') as directory:
        root = Path(directory)
        for name, body in STUBS.items():
            (root / name).write_text(body, encoding='utf-8')
        jar = root / 'checks.jar'
        subprocess.run(['kotlinc', SOURCE, *sorted(root.glob('*.kt')), '-include-runtime', '-d', jar], check=True)
        subprocess.run(['java', '-jar', jar], check=True)
