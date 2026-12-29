# iPhone development target

The SwoopDive motion test is an independent SwiftUI app for iOS 17 or later. It tracks one dominant region of camera motion using 100 tiles of luminance, weighted connected components and a 50 ms velocity projection. Keep the phone upright and steady. The camera preview stays local. The speech button listens for US English status, stop or pause on compatible devices. Stop and pause both end capture. Other languages and continuous conversation are unfinished.

The optional model panel sends one JPEG and your question to an HTTPS chat-completions-compatible endpoint, only when you tap Send one frame. Check the provider and its privacy policies first. Credentials stay in app memory and are cleared on stop. Returned text has no control privileges. This path cannot play games across other apps.

## Build on a Mac

With Xcode, its iOS platform and simulator installed, plus XcodeGen and Python 3, run the following from the repo root.

    bash tools/hybrid/ios/build.sh "$TMPDIR/glint-ios-new" --upstream

The default build restores both ZIPs, compares their files, verifies the simulator signature and launches the restored app. A Mac with the iOS SDKs but no simulator runtime can use `--build-only` in addition to `--upstream`. That option records the skipped launch in `results.txt`. The hosted workflow always requires a real simulator launch. Run `shasum -a 256 -c SHA256SUMS` from the output directory to check both ZIPs.

The Mac and simulator both run 12 checks through the same Swift/C tracker using generated pixels. These cover direction changes, disappearance, timestamp and consent checks, geometry changes and capture gaps. The simulator additionally calls Stop while idle and verifies that the in-memory token and answer were cleared. The hosted job compares `host-checks.json` with `simulator-checks.json` before accepting the launch. Neither test starts a camera, microphone or network request.

The second argument imports only the reviewed ScreenPacing type from JuanQuenga/skydive-ios. A SHA-256 match of the normalized source is required. A changed upstream type fails closed. See NOTICE and LICENSE for this Apache-2.0 component. The offline alternative omits --upstream and uses the local implementation with the same timing tests. The imported type gates outgoing UI updates, never the local motion samples. The CI smoke test creates and removes a new simulator and checks launch in the idle state. It does not test real camera, audio or a provider. The unsigned device ZIP is for inspection.

For a physical phone, open this folder and run xcodegen generate. Open SwoopDive.xcodeproj, set a unique bundle ID and your Apple development team, select your iPhone and run. This local project defaults to the independent frame pacer. Keep team settings, secrets, device IDs and recordings out of Git. Verify camera consent, movement and reversal, no-motion idle, status and stop, backgrounding, denial of microphone access, cancellation and a test request to a trusted provider. Never put provider keys in this repository.

The full unofficial upstream phone-control app needs its own account, device pairing and development environment. This client does not embed that tunnel, private session, brand artwork or system-wide touch control. Source reference <https://github.com/JuanQuenga/skydive-ios>.
