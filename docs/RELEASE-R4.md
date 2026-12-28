# Glint Motion Lab r4 · SwoopDive development fork

This is an experimental fork of faysaliteng/swoopdive at 753187cc92010db3688a2e4e2fefda9c9dd91ddb. Its separate app name, icon and profile respect upstream trademark guidance. Upstream release links install a different build. No change was pushed or published.

## First run

The unsigned x64 setup targets one Windows account. It includes the Windows Electron runtime, the native speech bindings, NanoDet and ONNX Runtime. Speech models and provider accounts are separate. If your organization permits unsigned development builds, use a standard account. Keep Windows security controls enabled. Remove an earlier build of this same r4 installer before reinstalling it. The previous r3 application uses a separate install directory. Back up profiles before experimenting.

1. Open Glint Motion Lab (r4) from Start, then Job → Motion vision → Try 100 tiles. The simulation shows a high-contrast disk, a forecast in gold and a delayed white ring. Change the delay and compare coverage.
2. To select a real target, choose a window you can share, then click inside a compact, contrasting object in the preview. The tracker learns its appearance from pixels. Very large, low-contrast, translucent or textured targets can fail. A change of identity may require another click.
3. For broader recognition, enable NanoDet, select “Select a blue AI box instead” and click inside one unambiguous blue box. This is a separate, slower mode. A low score, missing track or late result can cause a hold. Clear target returns to the ordinary preview. Stop vision, Escape or leaving this page ends the preview.
4. For voice, install Quick or Precise in Look and voice. In practice, use Speak a game command and try “speed up”, “slow down”, “tell me the score” or “stop”. The practice controls act after final transcription. Keep manual Stop available. The general assistant can route other tasks to a configured model and can use local speech synthesis. The practice test did not exercise live calls. The dedicated call-microphone installer is macOS-only.
5. Start sharing only with an active compatible realtime job. Target mode can send a small numeric advisory when the last forecast diverges from the current path or needs refreshing. The renderer limits cadence and permits one in-flight update, and the host checks freshness and the job link. Sharing ends at 30 updates or 30 seconds. The preview does not send pixels through that route. A desktop job can independently share screenshots, including a visible preview. Provider retention, cost and speed vary. Avoid sensitive content.

The preview controls only its own ring. To use prediction in an existing model-authored play program, the play language supports intercept(area, x, y, speed, delayMs, horizonMs). The first argument must come from the current observed areas, and x and y are the origin of motion in the same coordinate system. Speed is in coordinate units per second. The result is either null or an object with x, y, ms and travelMs. It never sends input on its own. A normal game job still needs its own policy, permission checks, focus and valid inputs. Use only software where automation is permitted.

## Verification

Read [the mathematics and limits](DECISION-R4.md), [desktop packaging and Windows checks](../practice/desktop-build/README.md), [the game protocol](../practice/game-bench/README.md) and [the earlier 16-brief ledger](LIVE-UPGRADE.md). Run python3 practice/compare-r4.py to regenerate the illustrated HTML report one directory above the repository. It includes a local demo, a comparison, 65 game records and 200 suggested prompts. The references for those prompts are inherited research leads, not 200 verified trials.

Run node practice/build-vision.js after changing the renderer modules. The app loads the generated app/ui/vision-api.js. Running node tiny/build.js produces an engine bundle only. It does not build a native Tiny executable.

Development checks on Linux used Node 24, Python 3, FFmpeg, Tesseract, the optional native models and dependencies described in practice. Commands from the repository root include the following.

    python3 practice/offline-tests.py
    node practice/tile-study.js --holdout
    node practice/tile-renderer.js
    node practice/box-decisions.js /path/to/vtest.avi
    node practice/combined.js /path/to/models /path/to/vtest.avi quick --phrases
    node practice/combined.js /path/to/models /path/to/vtest.avi precise --phrases

The renderer replay uses linkedom and @napi-rs/canvas 1.2.1. The model replay uses onnxruntime-node 1.22.0 and the hash-checked OpenCV samples/data/vtest.avi. See practice/VOICE-NATIVE.md for speech fixtures. The Windows package has an optional local test at resources/app/practice/verify-windows.ps1. The windows-microphone.html file in the same folder is a separate manual, browser-permission-based input meter and local playback check. It does not verify ASR or a call. No native Windows, physical microphone, live service, hardware screen capture or call was available for this build.

## What remains

The main unresolved problem is reliable visual interpretation under clutter, weak detections, partly hidden objects and abrupt motion. The 65-game diagnostic passed two short tasks. The controller has no general puzzle solver, long-horizon planner, 3D navigation system or verified desktop game score. Local compute times cannot predict remote reasoning speed. For a release, record per-device capture, inference, input and visible-effect timestamps under simultaneous speech, and run the actual desktop agent and comparator against matched tasks.
