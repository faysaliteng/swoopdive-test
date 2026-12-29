# iPhone development target

The SwoopDive motion test is an independent SwiftUI app for iOS 17 or later. It tracks one dominant region of camera motion with a 50 ms velocity projection. Keep the phone upright and steady. The camera preview stays local. The speech button listens for US English status, stop or pause on compatible devices. Stop and pause both end capture. Other languages and continuous conversation are unfinished.

Each of the 100 tiles contributes 16 luminance samples. After four quiet observations at a sample, the tracker can distinguish a moving foreground from the texture it uncovers. It locates the foreground inside the tiles, adjusts velocity smoothing to the sample interval and responds more quickly to reversals. Large changes can suppress a prediction. Low contrast, camera shake, overlapping objects, and a subject already stationary at startup can still cause misses or false detections. The tracker keeps its small sample history in memory and clears it on Stop.

The preview queues only the newest pending reading. The first loss of a visible target withdraws the ring immediately from the reporting queue. A motion reading expires 125 ms after the sample timestamp. Rendering and disappearance still depend on the main thread and display. Stop cancels the expiry timer and prevents callbacks from an old capture session from updating the view. Control stays inside this app.

The optional model panel sends one JPEG and your question to an HTTPS chat-completions-compatible endpoint, only when you tap Send one frame. Check the provider and its privacy policies first. Credentials stay in app memory and are cleared on stop. Returned text has no control privileges. This path cannot play games across other apps.

## Build on a Mac

With Xcode, its iOS platform and simulator installed, plus XcodeGen and Python 3, run the following from the repo root.

    bash tools/hybrid/ios/build.sh "$TMPDIR/glint-ios-new" --upstream

The default build restores both ZIPs, compares their files, verifies the simulator signature and launches the restored app. A Mac with the iOS SDKs but no simulator runtime can use `--build-only` in addition to `--upstream`. That option records the skipped launch in `results.txt`. The hosted workflow always requires a real simulator launch. Run `shasum -a 256 -c SHA256SUMS` from the output directory to check both ZIPs.

The Mac and simulator both run 20 checks through the same Swift/C tracker using generated pixels. These cover direction changes, sub-tile centers, disappearance on a patterned background, timestamp and consent checks, geometry changes, capture gaps, display pacing, marker expiry and pending updates. The simulator also calls Stop while idle and while a test preview is pending. It verifies that the token, answer and pending marker are cleared. The hosted job compares `host-checks.json` with `simulator-checks.json` before accepting the launch. Neither test starts a camera, microphone or network request.

The second argument imports only the reviewed ScreenPacing type from JuanQuenga/skydive-ios. A SHA-256 match of the normalized source is required. A changed upstream type fails closed. See NOTICE and LICENSE for this Apache-2.0 component. The offline alternative omits --upstream and uses the local implementation with the same timing tests. The imported type gates routine UI updates. A withdrawal can bypass that interval. The local tracker still sees every accepted sample. The CI smoke test creates and removes a new simulator and checks launch in the idle state. It does not test real camera, audio or a provider. The unsigned device ZIP is for inspection.

For a physical phone, open this folder and run xcodegen generate. Open SwoopDive.xcodeproj, set a unique bundle ID and your Apple development team, select your iPhone and run. This local project defaults to the independent frame pacer. Keep team settings, secrets, device IDs and recordings out of Git. Verify camera consent, movement and reversal, no-motion idle, status and stop, backgrounding, denial of microphone access, cancellation and a test request to a trusted provider. Never put provider keys in this repository.

The full unofficial upstream phone-control app needs its own account, device pairing and development environment. This client does not embed that tunnel, private session, brand artwork or system-wide touch control. Source reference <https://github.com/JuanQuenga/skydive-ios>.
