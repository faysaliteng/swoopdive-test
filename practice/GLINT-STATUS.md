# Glint Motion Lab • Rust desktop development snapshot

The verified base is hybrid-build at 4ad87b41f2712941f9ea968a249482547d738d3e. The private archive has 1,658 matching files. Apply the patch only to a fresh local restoration of that tree. Keep this archive and the existing installed application. The desktop product in this patch uses tiny/Cargo.toml, Tauri and the system web view. The old distribution scripts are retained for history. Use the native build entry points below.

## Coverage of the sixteen requests

| Request | What can be checked here | What remains unverified |
|---|---|---|
| 01 Baseline | The rescue bundle, file contents and modes were checked against the supplied source. See docs/LIVE-UPGRADE.md for the existing module map. | Signed release provenance, any later work outside the archive |
| 02 Timing | src/latency.js and practice/motion-stages.cjs separate observation, inference, decision, dispatch and effect. Missing pairs stay missing. | Capture hardware and actual displayed response |
| 03 Stop | The JS helper, session and Windows input path cancel obsolete work, require release acknowledgement and check the active game window. | Native OS input, hung native processes, physical takeover |
| 04 Supervision | Preserve the existing supervised one-action control and permission checks. New preview handling ties messages to the top settings window. | Full UI review of every external action |
| 05 Providers | Cloud and local routes retain explicit keys. A local or custom endpoint no longer inherits a cloud key accidentally. | Live LLM, tool calls, interruption and billing |
| 06 Vision | The local 100-cell tracker and separate NanoDet path use bounded frames. The native bridge validates the worker, fixed frame, model hash and session. | Native share picker, camera and actual screen |
| 07 Microphone | Native audio commands and events have generations. Late callbacks, duplicate starts, device loss and handoffs have JS regression tests. | Real devices, Rust audio wire tests and weights |
| 08 Interruption | Stop cancels stale playback, ducking, partial commands and startup replies. Synthetic onset tests span four profiles and three sample rates. | Acoustic echo, speech recognition, real speech latency |
| 09 Grounding | Existing onset/timeline support plus scene, focus and viewport invalidation. Tests cover stale references. | Spoken references during an unfamiliar task |
| 10 Tracking | Bound ambiguous identity, check reversals and use trajectory evidence after occlusion. See practice/occlusion-stress.cjs. | Indistinguishable hidden paths remain unresolved |
| 11 Fixtures | Drawn model inputs, crossing, occlusion, panning, dropped frames and software readback. | Human or device timings |
| 12 Games | 65 adviser profiles with a supervised 3D subset. Existing frozen policy files kept. No new policy training is claimed. | All authorized live games, including the 15 3D tasks |
| 13 Application outcomes | Existing reversible work and independent validators remain in the project. | Real first attempts with resets in each application |
| 14 Streaming | Existing bounded gateway and cancellation tests exercised with local fixtures. | Real multi-client traffic, network and service run |
| 15 Comparison | practice/matched-study.cjs fixes the task hashes, randomized order, seeds, first-attempt records and paired analysis. | Neither product has run the new matched study |
| 16 Distribution | tools/hybrid/mac/native.py and tools/hybrid/native_ci.py stage a separate profile, local packages, checksums and restore checks. The active hybrid workflow uses Rust only for desktop. | Actual app, DMG, portable ZIP, DEB, APK, iOS simulator and GitHub runs |

## Reproduce on a writable Mac

Use Python 3.12 or 3.13, Node 24, Rust 1.95.0, Xcode and the native CPU architecture. Run from the new project directory. Only the dependency fetches need a network. The package step builds in a fresh staging tree, tests the ad hoc signature, verifies a restored image and requires an isolated hidden trial. It omits the optional virtual microphone driver. No installation into Applications, login changes, publication, profile migration or automated desktop input is requested.

```sh
export PATH="$HOME/.cargo/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.95.0
npm ci --ignore-scripts --no-audit --no-fund
for manifest in tiny/Cargo.toml tiny/crates/speech/Cargo.toml tiny/crates/sound/Cargo.toml; do
  cargo fetch --locked --manifest-path "$manifest" || exit 1
done
node --test --test-timeout=120000 tiny/test/names.test.js \
  test/app-native-vision.test.js \
  test/swoopdive-game-guard.test.js \
  test/game-input-release.test.js \
  test/app-voice-playback.test.js \
  test/swoopdive-matched-study.test.js \
  test/swoopdive-providers.test.js \
  test/swoopdive-game-session.test.js \
  test/app-game-viewport.test.js \
  test/app-voice-live-paths.test.js \
  test/app-voice-button.test.js \
  test/app-voice-native-guard.test.js \
  test/swoopdive-live-loop.test.js \
  test/swoopdive-plays.test.js \
  test/app-audio-handoff.test.js \
  test/app-linux-mic.test.js \
  test/app-local-vision.test.js \
  test/swoopdive-motion-deadlines.test.js \
  test/swoopdive-tile-eye.test.js \
  test/swoopdive-game-vision.test.js
node practice/voice-interruption-bench.js
node practice/occlusion-stress.cjs
node practice/motion-stages.cjs
node practice/game-bench/offline-ledger.cjs
node practice/matched-study.cjs
python3 -B tools/hybrid/mac/native.py "../Glint-native-$(date +%Y%m%d-%H%M%S)"
```

### Local model

The optional CPU worker requires an isolated Python 3.13 with numpy 2.5.5 and onnxruntime 1.32.0. Set GLINT_VISION_PYTHON in the launching environment to the absolute trusted interpreter path. The Rust host does not accept a renderer-provided executable or automatically install packages. The model is distributed with its notices. Run that interpreter with -I -B practice/native-vision-bench.py to exercise inference and JS tracking on drawn targets without the native host. Before real capture, get explicit consent for the exact window or microphone and choose a local or remote provider deliberately. Use the visible Stop control and verify release on a disposable test window first.

### Hybrid and privacy

Use a clean, reviewed source-only snapshot in the verified personal account. Keep private history, recordings, local evidence, device metadata, archives, credentials and installers off public runners. Do not run the previous public uploader against the private bundle. The desktop matrix targets Ubuntu, Windows, Apple Silicon and Intel. Android uses the isolated debug build and emulator. iOS is a separate simulator app. The Android and iOS helpers operate within platform permissions. Never infer system-wide control from helper tests. Review practice/game-bench/WINDOWS-LIVE.md before any isolated Windows session. The public workflow is for builds and local fixtures only.

### Evidence boundary

The verified local exercises used an in-memory source tree on an arm64 Mac. Node tests used a virtual file system with isolated home, transport and device fixtures. JavaScriptCore evaluated motion frames. An actual ONNX CPU session evaluated generated images only. No signed distribution, real screen or microphone trial, physical mobile session, provider conversation, live game, GitHub job or head-to-head score resulted from those checks. Treat live rates, costs and timings as unknown. Record failures, aborts and interventions on first attempts and retain all evidence outside a public repo.
