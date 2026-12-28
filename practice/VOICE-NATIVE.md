# Local speech inference tests

These CPU tests exercise real model inference in a Node worker adapted to the app's utility-process message format. They use the same 48 kHz microphone worklet, Silero detector, ASR engine, endpoint logic and command dispatcher as the app. The input is generated FFmpeg Flite speech. A recording service replaces job execution. The test sends no audio to a server.

Run from the project root with a native Sherpa ONNX dependency installed for the host and FFmpeg with Flite. Use the app's downloaded speech directory as MODEL_DIR. Keep silero_vad.int8.onnx at the root and the extracted named model subfolders inside quick/ or precise/. The code validates file sizes. The tested archives matched the SHA-256 digests in app/lib/models.js.

    node practice/voice-native.js "$MODEL_DIR" quick > quick-local.json
    node practice/voice-native.js "$MODEL_DIR" precise > precise-local.json
    node --test test/app-voice-native-guard.test.js

If running with a separately staged desktop runtime, set NODE_PATH to the staged resources/app/node_modules folder on the same operating system.

The first ten trials are tap commands. They include a long utterance, three synthetic English voices and two seeded noise mixes. The last three simulate playback by signaling its text to the worker. A playback-only trial should produce zero commands. The next two attempt a spoken interruption. The exact field compares transcript text after case and punctuation normalization. Empty or missing text in the playback-only trial may be the desired outcome. Compare the effects array separately. A routed command does not guarantee the intended downstream action.

The firstPartialMs and finalMs fields start at the Silero speech event. The action and hush times start at the beginning of the generated audio stream after a fixed 320 ms lead-in, which can include silence inside Flite's waveform. Cadence uses a wall-clock scheduler. These are single runs subject to CPU load and timer jitter. No physical microphone, acoustic loopback, hardware noise suppression, speaker, model training or external API are involved.

Evidence files ending in -initial record the inherited build. The -guard intermediate run suppresses job commands on a revised echo but can still hush playback. The final run waits for enough evidence before opening an unsolicited follow-up while the app speaks. Stop detection and explicit wake names remain immediate. On a busy job, an isolated “Start” or “Tart” in automatic command mode can stop work because the quick model produced those transcripts when asked to hear “Stop”. This conservative policy also stops genuine standalone uses of those words. Use a complete instruction. Literal tap dictation and transcript-only mode preserve them. Never depend on speech alone to stop a job.

Score each run independently after inference with the command below. A missed stop, extra job action, false playback hush or missed interruption exits nonzero. Speech accuracy is a separate measure from the recorded route or stop decision.

    node practice/voice-native-audit.js quick-local.json precise-local.json

The Quick run ending in -pre-reset preserves one missed interruption after an echo trial. The voice activity detector now resets after a completed playback segment, as it does after a finished user turn. The final evidence files are voice-quick.json and voice-precise.json. These tests exercise the same scenarios used to find the defects. They are regression checks, not estimates of accuracy in other rooms or with other speakers.

## Natural voice call loopback

Use the same MODEL_DIR with the downloaded Supertonic 3 model folder inside talk/. The package archive SHA-256 was checked against TALK.sha256 before extraction. The tests use the app's standard brief English phrases, three synthetic speaker settings and no imitation or personal recordings.

    node practice/call-loopback.js "$MODEL_DIR" quick > call-quick.json
    node practice/call-loopback.js "$MODEL_DIR" precise > call-precise.json
    node --test test/app-call-cancel.test.js test/app-call-line.test.js test/app-call-out.test.js test/app-calls.test.js

The actual talk worker generates audio at 44.1 kHz. The call speaker and call line encode it as signed 16-bit PCM. A simulated in-memory transport unpacks the audio and replays it through the app worklet, call listener, speech detector and local decoder. The first phrase is additionally played once with the own-voice gate active. That extra pass should not be transcribed. The remaining two cases exercise only the normal path. Exact transcript scores ignore punctuation and case.

Compare call-initial.json with call-quick.json and call-precise.json. After the fix, cancellation resolves while playback is still deliberately blocked. cancelCheckMs measures the scheduler checkpoint, not physical mute latency. The call speaker waits for the first chunk and prefetches the next. Canceling revokes outstanding waits, prevents stale line retries and disallows late speaker fallback. This cannot retract already delivered sound. When the call uses a separate direct voice line, sustained other-party speech can now interrupt after a 650 ms threshold, down from 900 ms. The check polls at 50 ms intervals. Calls without a direct voice line still use the pre-existing half-duplex behavior.

The test uses the native speech models but never dials, changes microphone settings, accesses a real calling program or plays through physical devices. It does not measure remote transport, echo cancellation in a real room, or dialogue reasoning.
