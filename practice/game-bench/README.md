# Game Bench 2.0 diagnostic

For r6 use [the trained-model study](LEARNING-R6.md) and [the supervised native Windows launcher](WINDOWS-LIVE.md). The r4 and r5 checks below describe older scripted diagnostics and do not contribute to the r6 results.

This optional Node harness uses the public benchmark maintained at https://github.com/waple0820/skydive-game-bench, pinned to 52fce09099b378ed5ebcbd4b4293054c3a9d7d76. The repository's games, audio and renderer are not distributed with this source. No score was submitted. The earlier r4 records refer to the general motion detector and onset cue. The user-selected tile mode, live desktop provider and play-language interception require separate evaluations.

Use a trusted local source checkout of that revision with LF line endings. Only the JavaScript source and vendor files named in pinned.json are loaded. Their SHA-256 digests are verified before executing this third-party code with the local Node process. Use an isolated development environment, no private files and no network. The test needs Node 24, @napi-rs/canvas 1.2.1, node-gles-webgl2 0.5.2 with ANGLE and suitable graphics drivers, and Tesseract English on PATH for OCR. NODE_PATH can point to separately installed dependencies. linkedom 0.18.15 is used in other renderer checks.

## Earlier r4 diagnostic

Reproduction from the SwoopDive repository root on Linux, with BENCH set to the verified checkout and a writable results folder, uses two independent batches.

    node practice/game-bench/run.cjs "$BENCH" games-2d.json 60 "$(seq -s, 1 50)"
    node practice/game-bench/run.cjs "$BENCH" games-3d.json 30 "$(seq -s, 51 65)"

The window is capped at the smaller of the requested seconds and upstream task limit. This diagnostic uses seed 1. The harness instantiates the upstream game definitions with its drawing and control contracts. It runs six fixed 120 Hz simulation ticks per observation. The policy receives English task instructions, an observation timestamp and 300 × 160 pixel arrays. Its action arrives after six ticks, or 50 simulated ms. Computation time is measured separately. The renderer omits site navigation, audio, overlays, feedback effects and browser interactions. Software rendering uses 2D canvases or Three.js with the lite stage, ANGLE and Mesa llvmpipe. A fresh child per game isolates graphics resources. Immutable repeating art patterns are cached by object identity.

The diagnostic controller in probe.cjs uses simplified input rules, local motion, forecasts, a change cue and Tesseract on tasks asking for text. It has no access to the game object, game identifier, internal map, reference answers, score or success states. The separate observer checks win flags and reads progress after each trial. Fields include frames, sampled frame changes, dispatched control callbacks, frames with observations, frames with forecasts, invalid actions, game misses, final progress and timing. No game is credited as a win for accepting input or detecting motion. Progress can go backwards. The 65 rows, in upstream order, are in ../evidence/game-diagnostics-r4.json.

Nine technical caveats matter for interpretation. The prompt is supplied as text. The clocks are simulated. Input bypasses the desktop stack. Some upstream time limits are several times longer than our trials. OCR pauses wall-clock execution. The controller is a diagnostic, not the usual provider. The game seed is fixed. The 3D graphics backend differs from native Windows. The initial run had 10 process failures and three graphics errors during renderer development. The rerun completed without harness errors after cache and context isolation fixes. No official comparison can be inferred.

The third-party Skydive record in ../evidence/skydive-public-r4.json provides a separate reference. The original lists 43 passes across two sessions and 90.43 points, rounded to 90.4 on the leaderboard. It was not run by us. A valid direct comparison requires the same browser, time limits, model settings, user permissions and independently recorded continuous runs.

## r5 desktop program replay

Use the same clean, pinned source and dependencies as above. From the repository root the final controller can be exercised with the following commands.

    node practice/game-bench/agent-run.cjs "$BENCH" r5-2d.json 60 "$(seq -s, 1 50)" 1
    node practice/game-bench/agent-run.cjs "$BENCH" r5-3d.json 30 "$(seq -s, 51 65)" 1
    for seed in 2 3 4; do
      node practice/game-bench/agent-run.cjs "$BENCH" "sample-$seed.json" 60 1,2,3,5,12,13 "$seed"
    done
    for seed in 5 6 7 8; do
      node practice/game-bench/agent-run.cjs "$BENCH" "fruit-$seed.json" 60 2 "$seed"
    done
    python3 practice/game-bench/report-r5.py r5-report.html

The last command renders the saved evidence, independent of new trial files. The driver runs the production live loop, restricted interpreter, observation projection and local decisions. It substitutes a scripted model turn, app permissions, foreground window, watcher, input transport and clock. The tool response goes back through the normal result path. The game advances six 120 Hz physics ticks per observation, before the program acts on that picture. Frames are 300 × 160, one per 50 simulated ms. Processing, rendering, OCR and inference costs do not advance that clock. Local processing time starts after rendering and simulated sample creation and ends after tracking and projection. It excludes dispatch to a physical device. Rendering differences and CPU load can change measurements.

The policy uses the visible task instructions, pixel measurements and calibrated positions and color ranges from practice images. It has no access to the game object, score or internal solution. The harness uses the game API for time, input delivery, termination and measurement. The same-step guard ends some trials early. The controller uses an automatic field of motion candidates, which may return no targets. A frame with no tile forecast can still produce a timed input, a color-region response or a motion response. Game input counts and native-style hand command counts differ because of pointer hover, release events and compound clicks. OCR for the typing game runs on a copy of the visible image.

The evidence file in ../evidence/game-agent-r5.json includes the initial 65, final 65, 22 additional final-policy trials and development experiments. Final records use the last applicable policy for each game, including regressions. We separately reran Table Tennis and the swiping policy for Fruit Slicer. We dropped the experimental Slalom steering change after it reduced progress. The first diagnostic used a scripted policy with no calibrated color ranges. The first and final passes used the same game time caps. The experiments reuse practice screens and seeds. There is no claim of a blind generalization test or an official score. The desktop application does not auto-load these benchmark scripts. Its active provider must supply the play program.
