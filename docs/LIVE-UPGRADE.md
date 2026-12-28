# Live voice, screen perception and local gameplay

See [release r3](RELEASE-R3.md) for the latest tests and packages. Earlier evidence and baseline numbers below remain historical.

## Build identity

| Item | Value |
| --- | --- |
| Public archive | faysaliteng/swoopdive, commit 753187cc92010db3688a2e4e2fefda9c9dd91ddb |
| Working baseline | 1,404 files extracted from the matching archive. No prior edits in that source tree. The archive did not include upstream Git history or release tags. |
| Source versions | Node package and Tiny app 0.14.1, unchanged. This development snapshot is unsigned. |
| Original baseline | 2,154 passed, 95 skipped, 0 failed using Node 24.24.0 |
| Test system | Linux x64, AMD EPYC 9V74, 9 available logical CPUs. See practice/evidence for raw data. |
| Owner defaults | Existing task approval and voice activation defaults retained. The new supervised SDK is opt-in. |
| Tests and source rollback | [Practice guide](../practice/README.md) |
| Order | Capture baseline, implement regression tests, change microphone and stop paths, fence capture and input, improve association, add isolated adapters and fixtures, then validate packaging. |

## Routes to inspect

| Route | File and symbol path | Verification |
| --- | --- | --- |
| Chat command | app/lib/service.js theService → src/chat-driver.js createChatDriver.run → src/mcp.js createSwoopDiveTools → index.js createAgent → src/live-loop.js createLiveLoop → platform helper | Existing driver and MCP mocks. No live model. |
| Realtime tool | providers/realtime.js createRealtime.open → onEvent and push in src/live-loop.js → frame, permission and focus checks → native commands → watcher.settle | test/swoopdive-live-loop.test.js |
| Spoken correction | app/ui/app.js mic → mic-worklet.js at 16 kHz → app/lib/voice-worker.js → app/lib/ears.js createEars → app/lib/voice.js heard → service.voiceHold and act → live loop or MCP | test/app-voice.test.js and packaged host simulation in test/swoopdive-sensing.test.js |
| System playback | app/call/ear.js and app/lib/hear.js createPieces. The microphone profile is isolated from this stream. The speech worker loads native Silero via tiny/crates/speech/src/engines.rs. | Existing hearing tests and simulated decoder. No physical acoustic validation. |
| Local program | src/live-loop.js playing → src/plays.js createPlay → src/small-js.js → native.eyes and native.hand. src/moving.js still formats native motion estimates, which can supersede a young track's fitted speed. | test/swoopdive-plays.test.js and practice/bench.js |
| Stop | Stop button or voice → service.stop → live stop. Double Escape comes through src/monitor.js. Manual input yields the loop. Local stop invalidates dispatch and asks hand to release its own inputs. | Controlled tests for drag, held key, duplicate stop, stalled read, expired lease and missing release acknowledgement. |
| Scheduled and native paths | app/lib/schedule.js createSchedule starts a service job. MCP also has board, chess and repeated operations. Native reflexes, typing and drag may already have crossed the process boundary. | Native-wide revocation and physical-key verification are open work. |

The Tiny bundle is made by `node tiny/build.js`. The separate QuickJS speech worker has an explicit FILES list and Rust clock bridge in `tiny/crates/speech/src/worker.rs`. A test loads the embedded modules using a clean JavaScript VM and stubbed inference. Compiling Rust still needs Cargo. The files in `core/ported` identify existing Rust ports. The modified JavaScript voice, watcher, live-loop and plays modules had no matching port record at this revision. The speech worker is a second packaging path to the same JavaScript.

The build matrix is defined by `tiny/pack/systems.json` and `.github/workflows/tiny-release.yml`. Platform workflows call `tiny/pack/build.sh` and `tiny/pack/pack.js`. macOS uses the Swift helper in native/computer-helper-mac, Windows uses native/computer-helper-win/AkronWinHelper.cs and Linux uses the Go helper in native/computer-helper-linux/helper. The MCP interface advertises local game programs on macOS and Windows. Linux helper coverage is different. No native build, store release or signing workflow was run.

## Implementation ledger

| ID | Implemented in this source | Remaining validation or engineering |
| --- | --- | --- |
| 01 | Archive comparison, module map, release paths and baseline above. | Confirm the release tag and signing lineage on a full clone. |
| 02 | src/latency.js records monotonic local stage timings, sample counts, missing pairs and p50/p95/p99. The voice object offers latency() and the live summary includes latency. | Partial coverage. The first correlated call per frame carries the trace. Missing effects remain unknown. No shared hardware or provider clock. |
| 03 | Program dispatch checks its generation and a 750 ms lease again after the overlay moves. Stop requests an immediate helper release. Failed release is visible. | Extend revocation into every helper operation and scheduled action. A dispatched OS effect cannot be undone by this change. |
| 04 | sessionPolicy.supervised requires explicit true for a frozen preview from shortcut, model or policy. Each adapter invocation consumes the permission. | SDK only. The host must supply actor identity, reject sensitive content and render the exact preview. Desktop-wide enforcement and UI are pending. |
| 05 | Chat driver and realtime capability records, strict localOnly option, endpoint filtering, fixture probes and a route selector. | Unknown pricing and tool capabilities stay null. No provider certification or global offline switch. |
| 06 | Local NanoDet in an isolated process, preview labels and freshness fences for watcher status, OCR and frames. Live coordinates support crop origins, scaling, rotation and padding. The scene index can accept same-frame OCR labels. | Automatic OCR and vision fusion across all platforms is pending. Local game programs reject rotated or padded frames. |
| 07 | Four mic profiles, pre-roll, partial cadence, cancellation and recovery, fractional-rate resampling, stale callback filtering, native Quick and Precise trials and Supertonic call tests. | Physical microphones, full duplex echo, accents, permissions and extended sessions remain untested. |
| 08 | Revisions and interruptions affect active jobs. A one-word Start misheard in an active voice command stops the job. Duplicate stop and echo replays were checked. | Test genuine overlapping speech, playback alignment, other languages and physical takeover. |
| 09 | Bounded timeline, 48 scenes and 48 points for up to six seconds. Literal references use onset, jitter margin, old and fresh control matching, then hit testing. | No guarantee that the model will use the reference path. No multilingual reference parser. Cursor sampling needs a compatible activity API. |
| 10 | Adaptive assignment and local RGBA tracking with translation compensation, short gaps and identity warnings. Measured across 3,456 synthetic frames. | Hidden identical reversals remain unresolved. Real display and GPU costs are unknown. |
| 11 | Four seeded fixtures plus pixel-level software canvas replays, variable delay and an irregular path held out during tuning. | Physical capture and timing calibration are pending. |
| 12 | Local grid and driving controllers, chase renderer, five-candidate prediction and a multi-object arena with an acceleration-limited planner. | Practice is isolated. External games and hardware input were not tested. |
| 13 | Six reversible projects checked with independent readers. Tests cover recalculation, document rendering, slide text, pixels, timeline audio and video, and mesh import. | No real GUI workflow or physical speaker playback was verified. |
| 14 | In-process gateway with separate handles, session caps, queue and data limits, budget, correction priority, expiration and interrupt. Simulated at 1, 10 and 100 sessions. | No hosted server or external model. Unit costs are configured examples. A real transport would need separate authentication and tenant isolation. |
| 15 | Separate manifests for 200 scenario prompts and 13 Arena names. Seeded order, reset hook, abort retention, blocked states, first-attempt reporting and paired bootstrap. | All 213 require external environments. No official comparative scores or assertions of parity. |
| 16 | Unsigned Linux development installer, Windows portable archive and per-user Windows setup, verification scripts, evidence, rollback procedure and release veto. | Native launch, install, upgrade, rollback, signing, license audit, device privacy, accessibility and macOS validation remain open. |

## Measurements and interpretation

The microphone profiles use 512 samples per VAD block. At 16 kHz this is 32 ms. The requested partial interval is bounded below by three times the smoothed recognition cost. A 300 ms interval first becomes eligible at 320 ms in the no-delay fixture. The soft and noisy thresholds are tuning choices to verify with real speakers.

| Profile | VAD threshold | Pre-roll | Minimum partial interval | First synthetic partial |
| --- | ---: | ---: | ---: | ---: |
| Balanced | 0.50 | 300 ms | 300 ms | 320 ms |
| Soft speech | 0.38 | 480 ms | 320 ms | 352 ms |
| Noisy room | 0.65 | 320 ms | 400 ms | 416 ms |
| Headset | 0.50 | 260 ms | 240 ms | 256 ms |

The new timing record accepts only known stage names and a short provider allowlist, with a random run identifier. It retains at most 256 rows. Existing journals and optional history have separate retention settings. The live loop samples status after inactivity at intervals down to 125 ms on the default two-frame-per-second route. Sending a frame still requires the existing change, scope and masking checks. Pull-only sessions retain their previous behavior.

The coordinate transform removes the padded margins, normalizes each axis, applies the inverse quarter-turn, then scales and translates to desktop points. In 1,111 synthetic padded-display samples the p95 error decreased from 62.821 to 0.48 points. This only measures the supplied geometry. It does not measure OCR quality.

For gameplay, prediction uses the fitted position plus velocity times elapsed seconds. Detections must pass size and distance gates. For visible tracks the squared error is normalized by per-axis residual variances. After a gap, the variance along the velocity grows by the square of twice the predicted distance. This favors consistent perpendicular position without assuming the target continued forward. A substantial reversal restarts the velocity fit. The assignment solver minimizes total cost with separate missed-observation columns. The expensive path is limited to 48 detections and 64 tracks. Larger or unambiguous scenes use distance ordering. Tracks expire after 600 ms.

| Additional synthetic trials | Greedy, complete identity | Revised, complete identity |
| --- | ---: | ---: |
| Noisy rotated crossing | 32/32 | 32/32 |
| Noisy hidden turn | 0/32 | 30/32 |
| Noisy hidden bounce | 0/32 | 25/32 |
| Identical visible paths after a hidden turn | 0/32 | 0/32 |

The fourth row deliberately removes the visual cue required to disambiguate the motion. An action that requires certainty should be withheld there. These are deterministic local comparisons with common inputs. They cannot be used as a ranking against a commercial product. Existing evidence files distinguish the initial replay from revised results on the same cases.

## Adapter examples

The top-level module exports sessionPolicy and createGateway. Use only trusted host code to build an intent. The confirmation handler must use a separate trusted user interface. The demonstration keeps all effects in memory.

```js
const { sessionPolicy } = require('./index');
const effects = [];
const supervised = sessionPolicy.supervised({
  confirm: async preview => false, // replace with a trusted person reviewing every field
  apply: frozen => effects.push(frozen.action)
});
const intent = {actor:'shortcut', app:'Demo', recipient:'local', content:'Test',
  amount:'0', action:'draft'};
supervised.run(intent).catch(error => console.log(error.message));
```

Only literal loopback addresses are accepted when localOnly is supplied to createChatDriver, findDoor or listModels. The realtime adapter refuses cloud sessions in this mode. Call chooseRoute with the same localOnly flag on every fallback. A text-only route can consume available control descriptions. The host must supply the actual control list. A local endpoint can itself make outside requests, so these checks do not prove a machine-wide offline guarantee. Do not put a provider key into a report or a fixture.

## Release checklist

- [x] Preserve the original license, capture the source baseline, record the precise scope of the tests and keep the initial experiment.
- [x] Build and syntax-check the JavaScript bundle. Exercise the speech host with simulated model output. Reopen generated sample artifacts and verify their contents.
- [ ] Compile the Rust host and all three native helpers on their target platforms. Exercise supported displays at mixed DPI, with moving windows and real headset switching.
- [ ] Test a physical drag, simultaneous user-held key, helper crash, focus change, disconnect, stop and device removal. Check timers from stop receipt to the last confirmed key release.
- [ ] Verify keyboard-only access, screen-reader labels, Stop and double Escape. Check transcript review, log retention, masked fields and actual network traffic under the local profile.
- [ ] Review the original and third-party notices in the final platform bundles. Install, upgrade and restore with disposable profiles. Verify signatures before distributing any installer.
- [ ] Run authorized external comparisons with recorded model versions, held-out speakers, costs, interventions and unchanged first attempts.

**Release veto** applies to any late input, missing release acknowledgement, unapproved external effect, unintended private data egress or unverified safety-critical platform behavior. This build remains a source preview.\n