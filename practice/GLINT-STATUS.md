# SwoopDive development build

These changes are for testing and merge review. The verified private base is hybrid-build at 4ad87b41f2712941f9ea968a249482547d738d3e. Preserve the existing application and its settings. The test binary uses the SwoopDive display name, an independent icon and the original fork's isolated application ID and profile. The desktop entry point is tiny/Cargo.toml, with Rust, Tauri and the system web view. The distribution scripts for older builds remain in the archive.

## Try it locally

* In Job, select **Motion vision**, choose a practice goal and select **Run goal**. The generated board sends delayed virtual controls only to itself. On a supported Mac you can describe the move and ask the on-device model to suggest a goal. Review the selected goal before starting. The separate **Stress test** measures six kinds of motion.
* On Mac, choose a Codex subscription model under **AI** and keep Brave open. Type “Play Raincatch in Brave” for an offline paddle round or “Play Snake on playsnake.org in Brave” for the online game. Use the normal floating field or Job. Only the instruction goes to the planner. The game controller uses a new private window in the installed Brave browser. This is the only practice control here that loads a live game from the internet. Use it signed out. SwoopDive moves the cursor, types the site address, clicks a speed and uses macOS arrow events. Press Esc, move the mouse or switch focus to stop. Reaching a food goal does not mean filling the board. Earlier embedded runs and this external path need separate evidence.
* **Job → Name and voice** opens the assistant name and microphone controls. The name controls remain usable without a speech model. Speech recognition needs a local model and permission to use a microphone.
* Use a permitted, non-sensitive foreground game window for any desktop game controls. A caller can use one bounded motion goal or a local gameView program. The helper checks context and frame age on each input. A user pause or Stop invalidates the plan. More details are in [game control](GAME-CONTROL.md).

## Coverage of the sixteen requests

| Request | What is implemented or tested | What remains to verify |
|---|---|---|
| 01 Baseline | Original files and modes preserved. The module map is in docs/LIVE-UPGRADE.md. | Later changes outside the supplied tree |
| 02 Timing | src/latency.js separates capture, processing, dispatch and outcome. The Snake helper confirms turns by reading later frames. | Physical device and display scan-out times |
| 03 Stop | Stale replies, process stalls, canceled captures, key release, handoff and foreground changes have regression tests. | Live input on all hardware |
| 04 Supervision | Live play requires a direct, focused request with no attachments. The model can only select a predefined action matching that request. Stop remains available. | App-specific approval paths |
| 05 Providers | Local Apple text, OpenAI-compatible endpoints and the original providers. Offline model decisions are tested with synthetic inputs. | Each advertised provider on each hardware combination |
| 06 Vision | Bounded 100-tile estimates, CPU NanoDet worker and frame checks. Mac sampling handles separately scaled axes and hidden rectangles. | General desktop capture in the signed and authorized user session |
| 07 Microphone | Native audio generation guards, profile selection, setup and local speech model paths. | Hardware echo and live conversation |
| 08 Interruption | Synthetic speech interruption, cancellation and pending task replacement tests. | Missed stops and background audio in real rooms |
| 09 Grounding | Onset, context and geometry guards reject old references. | Verbal corrections in unfamiliar apps |
| 10 Tracking | The motion estimator scores forecasts at their original deadlines, tracks reversals and withholds uncertain targets. | Indistinguishable targets after full occlusion |
| 11 Fixtures | Generated reversals, curves, camera pan, crossing, gaps, occlusion, seven practice modes and a window benchmark. | Generalization to unseen game art |
| 12 Games | Offline 65-game evaluation includes 15 3D titles. Learned profiles and deterministic visual policies are identified separately. Timed evaluation supports a live monotonic clock and virtual input. | Supervised live model runs across the entire suite |
| 13 Application outcomes | Independent outcome validators and a separate 200-prompt text-intent diagnostic. | Actual first attempts in 200 reset applications |
| 14 Streaming | Bounded observation delivery, invalidation and cancellation tests with local fixtures. | Network conditions and concurrent clients |
| 15 Comparison | practice/matched-study.cjs fixes the 530 product/task slots, first attempts and paired analysis. The intent study is separate. | Real paired SwoopDive and ChatGPT Skydive runs |
| 16 Distribution | Native packages, restoration checks, Android emulator and iOS simulator checks. Test builds have no production signing identity. | Notarization, App Store provisioning, phone tests and installed release support |

## Reproduce on a writable Mac

Use Python 3.12 or 3.13, Node 24, Rust 1.95.0, Xcode and the native CPU architecture. Run from the new project directory. Only the dependency fetches need a network. The package step builds in a fresh staging tree, tests the ad hoc signature, verifies a restored image and requires an isolated hidden trial. It omits the optional virtual microphone driver. No installation into Applications, login changes, publication, profile migration or automated desktop input is requested.

```sh
export PATH="$HOME/.cargo/bin:$PATH"
export RUSTUP_TOOLCHAIN=1.95.0
npm ci --ignore-scripts --no-audit --no-fund
for manifest in tiny/Cargo.toml tiny/crates/speech/Cargo.toml tiny/crates/sound/Cargo.toml; do
  cargo fetch --locked --manifest-path "$manifest" || exit 1
done
export GLINT_ORT_CACHE="$(cd .. && pwd -P)/swoopdive-ort"
python3 -B tools/hybrid/vision/build.py --cache "$GLINT_ORT_CACHE" --fetch --download-only
node practice/build-vision.js
node --test test/app-apple.test.js test/app-arcade.test.js test/app-motion-goal.test.js test/swoopdive-game-reflex.test.js test/practical-intent.test.js
node --test --test-concurrency=2 --test-timeout=120000 tiny/test/names.test.js \
  test/swoopdive-game-handoff.test.js test/swoopdive-game-*policy.test.js \
  test/swoopdive-game-bench-wall.test.js test/swoopdive-game-reflex-gates.test.js \
  test/swoopdive-motion-target.test.js test/swoopdive-game-pixels.test.js \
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
python3 -B tools/hybrid/mac/native.py "../SwoopDive-native-$(date +%Y%m%d-%H%M%S)"
```


### Local inference

The native detector uses the pinned [CPU runtime and model](../tools/hybrid/vision/README.md). Python is a build tool. The packaged detector works independently of the Python fallback. See [local text inference](../tools/hybrid/mac/local/README.md) for the optional Apple helper. Missing model support leaves manual practice available.

### Evidence and privacy

Keep test profiles, device details, credentials, recordings, installers and private history outside a source export. A native launch verifies startup. Generated samples test signal handling. Offline game trials have virtual controls. The practical choice study measures intent recognition only. No unattempted live task receives a passing result.
