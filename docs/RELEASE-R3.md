# Glint Motion Lab r3

An experimental, unsigned Windows x64 build based on faysaliteng/swoopdive at 753187cc92010db3688a2e4e2fefda9c9dd91ddb. The new name, separate profile and icon follow the upstream trademark guidance. The original controls, job types and wake phrases remain in the source. No change was pushed to GitHub. Upstream release links in the original README do not install this fork.

## Getting started

Run the supplied Windows installer as a standard user only if your device permits unsigned development software. It creates a per-user application folder, a Start menu shortcut and a Windows Settings uninstall entry. Uninstall any earlier r3 before installing it again. Existing profiles and downloaded models survive removal. Windows installation, elevation prompts, startup, upgrade, removal, hardware permissions and call devices require a native validation run.

1. Open Job → Motion vision. Start practice follows a bouncing disk. Practice sharp turns adds an irregular path. Play obstacle arena starts a local game. The white ring gains 10 points on a target and loses 5 on any square hazard, including red, pink and orange. The game guide says red, so use shape to identify all hazards. Adjust Action delay to change the timing. This setting simulates latency and cannot change network speed.
2. For real video, select Choose window and confirm a non-sensitive video window. The preview uses local pixel tracking and optional NanoDet boxes. No audio is requested from the window. Stop vision, Escape or leaving the page stops this preview. The native capture picker requires separate OS authorization.
3. Install Quick or Precise under Look and voice. While practicing, press Speak a game command and try “speed up”, “tell me the score”, “slow down” or “stop”. These controls use a limited local vocabulary. They change the simulated action delay or the practice display. They cannot launch another application. The one-shot listener rejects a concurrent desktop job. Use the visible stop or Escape if a word is missed. Stop-like speech can also stop practice unintentionally.
4. Outside practice, the normal voice assistant supports general language via the configured provider. Speech recognition and Supertonic voice files are separate downloads. If you use the ordinary desktop job and call functions, review their permissions first. Live provider sessions and real calls were not tested in this workspace.
5. The local model runs at most one inference at a time. The separate AI sharing buttons allow numeric forecast packets to an active compatible realtime job on demand or for up to 30 seconds. These packets omit image pixels and local model labels. A normal desktop job can independently send screenshots to the provider. Avoid unrelated private content.

## Measured engineering changes

The pixel engine now reads packed RGBA on suitable hosts and flood-fills connected spans. The projection bank reuses 123 precomputed drift and varying-frequency fits. Forecasts are scored as later observations reach their original deadline. Practice now rounds waits to the next action tick. An identity loss or scene change invalidates scheduled commands. The score counts withheld predictions as misses. Synthetic reversals of indistinguishable objects still defeat identity assignment.

The paired CPU test alternated the two versions in both orders on 2,000 frames after warmup. Median combined pixel and forecast cost dropped from 1.301 to 0.849 ms and p95 from 2.468 to 1.419 ms. This excludes rendering, screen capture, neural labels, external model calls and device response. The earlier irregular development trajectory at 60 Hz and 150 ms improved from 39 to 200 of 300. On independent mixed speed and turn changes at nominal 70 ms, 893 of 1,920 improved to 1,025. Speed-only at 150 ms regressed from 948 to 928. Independent random impulses resulted in complete abstention. Early samples and these failures are retained.

The arena combines observation, a short-horizon planner, delayed actions and bounded speed and acceleration. For each frame it evaluates 17 candidate controls over six projected 30 ms intervals. Color, motion observations and the ring's own state drive the controller. Simulator truth is used only for rendering and scoring. Across four seeds per delay, scores were 420, 375 and 335 at 0, 70 and 150 ms. The idle baseline scored −5. This is one original game, with no commercial game or external leaderboard result.

## What actually ran

- The desktop includes NanoDet-Plus 416 and a dedicated ONNX Runtime CPU worker. A 10-second excerpt of OpenCV vtest.avi ran at the recorded cadence of 10 frames per second, with manually estimated centers for one walking object at ten sample times. Loading the model is measured separately. The standalone video harness uses Node workers. The app runs a separate Electron utility process. In a preliminary teardown test an in-process worker terminated during native inference caused a Node abort. The renderer integration fixture now uses a separate child to match the app's isolation and passed three cancellation runs. Real Electron window capture remains unverified.
- The simultaneous tests scheduled the arena at 60 Hz on a real clock with generated 48 kHz speech passed through the actual resampler, Silero, Quick or Precise, and an independent NanoDet process. The games sustained 58.6 and 58.9 software updates per second. Video processed 91 and 92 frames of 100. The initial track number was within eight pixels at nine and ten sampled instants respectively. There was no physical display or input. These results include concurrent build and test load. Do not infer display frame rate or guaranteed latency.
- Both full voice replays routed 13 of 13 cases as intended. Each recognized nine of ten push-to-talk utterances exactly after normalization. The separate practice grammar was developed after the recognizers misheard short commands. The final phrase replays passed five routing cases each, including rejection of an unrelated desktop command. They are regression tests. Earlier misses, including “Stuck the game” and “Struck the game”, are preserved.
- Supertonic 3 generated 44.1 kHz audio for the call path. The in-memory PCM transport recovered three of three sentences with each ASR engine. Physical echo, remote callers, Bluetooth, carrier delay, network services and conversation quality in other languages were not measured. A 480 ms interruption setting proved too sensitive in a repeat test. The direct-line threshold is now 650 ms with a 50 ms polling interval, compared with 900 ms upstream. Explicit cancellation revokes pending waits separately.
- The [directory review](SUPERSKYDIVE-REVIEW.md) inventories 729 public cards and 14 documentation comparisons. No competing application was executed. Read the [task ledger](LIVE-UPGRADE.md) for the 16 briefs. The 200 prompt scenarios and 13 Arena names are test plans. No head-to-head ranking, perfect tracking, worldwide novelty or zero latency is established.

## Reproducing the checks

Start with the [desktop stages and Windows Setup recipe](../practice/desktop-build/README.md) and [voice instructions](../practice/VOICE-NATIVE.md). Use the 0.14.1 r2 source folder as PREVIOUS and supply the approved local model directory as MODELS. The OpenCV sample is not bundled. Obtain samples/data/vtest.avi from the OpenCV 4.x repository and pass its path as CLIP. The video fixture verifies its SHA-256. Software canvas tests need linkedom 0.18.15 and @napi-rs/canvas 1.2.1. NODE_PATH should include the correct host-native staged application node_modules and the software canvas dependencies.

    node practice/build-vision.js
    node tiny/build.js
    node --check tiny/dist/engine.js
    python3 practice/offline-tests.py
    node practice/motion-bench.js
    node practice/speed-pair.js "$PREVIOUS"
    node practice/pursuit.js --holdout
    node practice/novel-motion.js "$PREVIOUS/src/motion-coach.js"
    node practice/arena-pilot.js
    node practice/canvas-replay.js
    node practice/desktop-replay.js "$CLIP" "$LINUX_STAGE/resources/app"
    node practice/video-model.js "$CLIP"
    node practice/combined.js "$MODELS" "$CLIP" quick --phrases
    node practice/combined.js "$MODELS" "$CLIP" precise --phrases
    node practice/voice-native-audit.js practice/evidence/voice-quick.json practice/evidence/voice-precise.json
    python3 practice/lab-report.py Glint-Motion-Lab-r3.html
    node practice/release.js

The raw measurements are under practice/evidence, with the combined runs and speed measurements under r3. Existing r2 files are historical baselines. The offline suite omits six files involving network or external effects and skips tests with unavailable prerequisites. Production release remains blocked by the outstanding native, third-party, privacy, upgrade, accessibility and signing checks.
