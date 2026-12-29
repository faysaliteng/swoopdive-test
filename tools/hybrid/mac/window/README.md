# Generated-window tracking benchmark

This local macOS diagnostic opens a small 320 by 180 point AppKit panel for about 4.5 seconds per seed. The borderless panel ignores mouse events, cannot become key or main and exits if the application becomes active. It never posts input. Run it in a graphical Mac session with Xcode 16 or newer, macOS 14.4 or newer and Node 20 or newer.

```sh
out="$(mktemp -d)"
xcrun swiftc -swift-version 5 -parse-as-library -O -target "$(uname -m)-apple-macosx14.4" tools/hybrid/mac/window/WindowMotion.swift -o "$out/glint-window"
node tools/hybrid/mac/window/run.cjs "$out/glint-window" 36919 100045 294351 > "$out/trials.json"
node tools/hybrid/mac/window/verify.cjs "$out/trials.json" "$out/glint-window"
```

The driver accepts one to five unsigned 32-bit seeds. It outputs JSON with source digests, one summary per trial, separate groups for each readback method and synthetic scoring records. It stores no images or screenshots. The companion process requires the driver's private pipes.

The offline verifier checks source hashes, frame counts, timings and scoring from recorded proposals and render times. Passing the optional executable path also checks the binary digest. Timings and positions in the event table are rounded to four decimal places, so results exactly on a cutoff can require manual inspection.

## Privacy boundary

The only screen permission call is a preflight check. The tool never requests authorization. With an existing grant, it uses the current-process ScreenCaptureKit query, verifies the exact panel ID and process ID, and creates a desktop-independent filter for just that window. Audio, microphone, cursor, clicks, child windows and menu bar are disabled. The stream never targets a display. No user windows, screen pixels or pointer positions are used as fallback.

If preflight fails, identification fails or an initial own-window probe fails, the whole trial uses the AppKit view's bitmap cache. Results marked `appkit-view-cache` measure live AppKit rendering and readback. They cannot establish compositor capture latency, screen scan-out time, physical monitor visibility or access to other applications. Results marked `sck-own-window` measure the single-window screenshot path. The driver reports those separately.

## Measurements

The renderer draws a seeded moving disk, other moving colors, a smaller same-color distractor, abrupt and smooth velocity changes, wall reflections, two complete occlusions and a same-size duplicate at the end. Three scheduled slots are deliberately skipped. Additional timer misses, stale images and unreadable sequence markers are counted separately.

The tracker receives only packed RGBA pixels and monotonic frame time. It uses a fixed initial selection at (64, 90), the production `src/tile-eye.js` and `src/visual-decision.js`. An image sequence mark is removed before tracking. The Swift process sends ground truth over a separate pipe after hiding the panel. The Node process estimates the clock offset from the fastest of 24 round trips.

- Detection counts a center error up to 4 pixels as a hit on a unique visible target. Occluded and duplicate frames have separate abstention counts.
- Each proposed aim is scored against the last actual submitted scene at the decision timestamp plus a hypothetical 50 ms delay. No action is executed. The score allows 7 pixels of error and compares the same aimed frames with simply keeping the last observed position. Eligible frames with no proposal are counted separately. Deadline comparisons require a unique visible target at both endpoints.
- Reversal latency starts at the first displayed direction change in a visible run and ends at the first aim with matching horizontal velocity over 25 pixels per second. Events end at another reversal, occlusion or duplication. Recovery after occlusion starts with the first visible frame and ends at the next accurate observation.
- All latencies include warm-up. Submission-to-decision spans drawing, readback, pixel conversion, transport, tracking and prediction. It excludes hypothetical action time. Percentiles use nearest ranks. High background load can cause both missed submissions and long latency tails.

This diagnostic evaluates generated targets on the local Mac. It cannot measure application task success, gameplay or physical input accuracy.
