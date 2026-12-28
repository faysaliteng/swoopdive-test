# Glint Motion Lab, desktop experiment 02

Historical baseline. For the updated Windows installer, local models and current measurements, see [release r3](RELEASE-R3.md).

The independent fork builds on faysaliteng/swoopdive at 753187cc92010db3688a2e4e2fefda9c9dd91ddb. The distributed development builds use a new name, profile and icon in accordance with TRADEMARKS.md. Internal code and wake phrases retain compatibility. This is a local snapshot, with no remote push or published release. See [the full ledger](LIVE-UPGRADE.md), [desktop build recipes](../practice/desktop-build/README.md) and [the original briefs](../practice/development-prompts.txt).

## Use it

1. On Debian or Ubuntu x64, review the unsigned package and install with `sudo apt install ./glint-motion-lab_0.14.1-2_amd64.deb`. Open Glint Motion Lab under a normal account with a graphical session. Leave Chromium sandboxing enabled. On Windows x64, extract the entire portable folder before opening the executable. The macOS path requires a native build.
2. Under Job choose Motion vision and Start practice. A white ring follows the visible circle while a gold dot shows the prediction. Change the delay and watch coverage. The practice controller cannot send keystrokes or move the physical pointer.
3. Choose window requests a user-selected video source, without system sound. Selecting and confirming the source is required in Electron. Leave this page, press Escape or use Stop vision to stop the preview. Use a non-sensitive window for a first test. Avoid sharing the monitor displaying the preview to prevent recursive capture.
4. Local tracking works without a model. A compatible active realtime job accepts one numeric sample on demand or an opt-in feed lasting up to 30 seconds, at most one automatic sample per second. The feed is pinned to that run. Job providers may retain data, and a normal desktop job has a separate screenshot path that may include the preview itself. Do not use an unrelated job to send private observations. Use Stop vision to end this feed and the job stop control to end the separate job.
5. In Look and voice, install a voice model separately, begin with Quick and Balanced and try a reversible offline task. A one-word Start heard during an active voice command stops the job because Quick sometimes misrecognized Stop. Give a full phrase to request starting something. Keep the manual stop available. Changing a microphone, withdrawing permission and interrupting playback should be checked on hardware before relying on the app.

Remove the Linux package with `sudo apt remove glint-motion-lab`. This leaves the application profile in place. A Windows portable copy can be removed after exit. Back up the new profile before any version change. Native upgrades and rollback have not been tested.

## Local API

The package exports two synchronous constructors. Call them once per independent stream. Mask private pixels before submission. Supply packed RGBA with a monotonic timestamp, in milliseconds. The application uses a 320 by 180 preview. The API accepts other sizes within its documented code limits. A separate screen, crop, session or playback seek requires a reset. A timestamp is local to a stream.

```js
const {createMotionEye,createMotionCoach} = require('./index');
const {observation} = require('./src/motion-coach');
const eye = createMotionEye({horizonMs:80,maxTracks:16});
const coach = createMotionCoach();
function onFrame(rgba,width,height,at,estimatedDelayMs) {
  const start = performance.now();
  const scene = eye.update({data:rgba,width,height,at});
  const packet = coach.update(scene,{
    delayMs:estimatedDelayMs,computeMs:performance.now()-start
  });
  return observation(packet);
}
function disconnect() {
  eye.reset();
  coach.reset();
}
```

A missing observation returns null. Keep at most the newest unsent packet and discard stale ones. The numeric schema contains preview dimensions, horizonMs, and up to eight tracks. x and y are current center coordinates. px and py are forecasts. vx and vy are preview pixels per second. The radius is a heuristic error in pixels. IDs are local to one stream. Never map forecasts directly into desktop inputs. Screen scale, cropping, window location, control identity, user takeover and input authorization are separate checks.

A custom model can consume these packets locally without running a model call on every frame. For a compatible realtime agent use agent.observeMotion(packet) to send a numeric projection into a running session. The desktop feed is separately user-initiated and rate-limited. Observations carry no image, free-form window title, speech transcript or command. For background, read [Towards Streaming Perception](https://arxiv.org/abs/2005.10420), [OC-SORT](https://arxiv.org/abs/2203.14360), [ByteTrack](https://arxiv.org/abs/2110.06864) and [Blom and Bar-Shalom](https://research.tudelft.nl/en/publications/the-interacting-multiple-model-algorithm-for-systems-with-markovi/). The forecast selection is an experimental combination of tracking and prediction ideas. It is not a reconstruction of any private server.

## Why deadline scoring matters

A frame can arrive late enough for the object to leave its last location. The tracker estimates scene translation and uses minimum-cost association. Visible, recent, confident tracks generate alternative locations for the requested deadline. The first four candidates are stationary, velocity, filtered acceleration and acceleration using two short consecutive intervals. Only a reflecting practice world enables the fifth candidate. It unfolds boundary crossings, fits a line and one harmonic per axis using regularized least squares over a bounded recent history, then folds its projected position back inside the arena.

Each prediction is scored against later measurements interpolated at its deadline. A 0.21 update weight, 80-pixel loss cap and a history of up to twelve recent errors limit how long old evidence dominates. The method uses local estimates, so an incorrect stable track can fool the scorer. If an identity is ambiguous, absent or stale, no control proposal is made. A pure appearance tracker cannot decide whether indistinguishable objects reversed direction behind a complete occlusion. Motion estimates can also fail with abrupt scrolling, stationary targets, camera rotation, translucent content and tiny sprites. The vision path runs synchronously in the renderer and may drop frames on slower systems.

## Reproduce the measurements

Run from the source root. Use a fresh environment for any device or provider test. The Linux offline suite uses libseccomp, skips local server fixtures and excludes six files with network or external effects. The controller and native decoder checks use no remote AI account.

```sh
node practice/build-vision.js
node tiny/build.js
node --check tiny/dist/engine.js
node --test test/swoopdive-motion-eye.test.js test/swoopdive-motion-coach.test.js test/app-display-share.test.js
python3 practice/offline-tests.py
node practice/motion-bench.js
node practice/pursuit.js
node practice/pursuit.js --holdout
node practice/voice-bench.js
node practice/voice-stop-audit.js practice/evidence/quick.json
python3 test/practice_outcomes.py
node practice/release.js
python3 practice/lab-report.py Glint-Motion-Lab.html
```

The browser bundle is tracked. Run the first command after changing assignment, motion-eye or motion-coach. A test verifies byte equality. To run the software canvas replay separately, install the two development-only packages outside the checkout.

```sh
deps=$(mktemp -d)
npm install --prefix "$deps" --ignore-scripts --no-audit --no-fund linkedom@0.18.15 @napi-rs/canvas@1.2.1
NODE_PATH="$deps/node_modules" node practice/canvas-replay.js
```

To run the real speech decoder, install the app dependencies for the target and make the approved Quick and Silero model files available as described by app/lib/models.js. Set MODEL_DIR to the parent of quick/swoopdive-quick-1 and silero_vad.int8.onnx. A local FFmpeg build with Flite is required. The voice files are separate downloads. Ensure the worker can resolve the native sherpa-onnx-node package from the app or set NODE_PATH to the staged node_modules.

```sh
node practice/live-speech.js "$MODEL_DIR" > quick-local.json
node practice/voice-stop-audit.js quick-local.json
```

For independently rendered test documents and media use python3 practice/outcomes.py --independent in a disposable copy. This regenerates practice/evidence/outcomes.json. It requires the document, audio, image and 3D tools described by practice/independent_readers.py.

## Evidence and remaining work

All raw measurements are in practice/evidence. Read verification.json for host, exclusions and release limits. motion.json contains 48 pixel sequences at 30 Hz simulated timestamps. pursuit-initial.json preserves the early failed sharp-turn trials. pursuit-four.json adds the short-interval candidate and revises the practice gate. pursuit.json adds the periodic candidate. Those development passes include timing under different loads, so do not compare their runtime estimates as a controlled speed test. pursuit-holdout.json tests a later irregular path with the final code. Each replay uses common eligible observations for the three compared policies. A miss or withheld frame counts against the score. The arena example and canvas.json use a different trajectory and include the actual renderer and simulated delay queue.

quick.json and quick-extracted.json contain native decoder trials with synthetic speech, first from the source worker and then the extracted package. voice-safety.json gives dispatcher decisions for the recorded finals with a simulated service. voice-bench.json uses synthetic audio and a scripted recognizer to exercise routing profiles only. The interactive lab reports the first decoder trial. Physical microphones, speakers, Bluetooth, OS permissions, GPU timing, live provider costs and the native GUI still need testing. Hardware test procedures and scope for each of the 16 briefs appear in LIVE-UPGRADE.md. Passing the offline tests does not lift the release veto. The 200 prompts and 13 Arena labels are a test inventory with no completed external comparisons.

For a clean source checkout at the baseline, apply the supplied patch with git apply --check followed by git apply. Do not apply the patch on top of the updated source archive. A fresh archive comparison verified forward application and reverse application against the original tree. Keep any unrelated work backed up and verify the matching revision before a reverse apply.
