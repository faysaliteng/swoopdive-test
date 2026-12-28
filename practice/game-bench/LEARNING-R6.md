# Local gameplay models and evaluation

## Scope

The r6 performance records use actual learned model inference. No scripted language-model response or remote API session was part of those games. The inputs came from a local renderer, and the outputs were delivered as benchmark game events. The Windows desktop, physical keyboard, latency of a real display, human interruptions and provider decisions are outside this measurement. Regression tests with isolated fixtures are separate.

Game sources are the public [Game Bench revision](https://github.com/waple0820/skydive-game-bench/tree/52fce09099b378ed5ebcbd4b4293054c3a9d7d76) whose source files are pinned in pinned.json. The games, music and third-party renderer are excluded from this distribution. No external score was submitted. The task is selected explicitly by title. There is no claim of zero-shot generalization or automated recognition of all games.

## Study design

1. Controls were calibrated by examining the visible game and the instructions. The action sets constrain legal keys, gesture endpoints, durations and coordinates. They contain no answer sequence. This is a substantial prior. New screen layouts, unknown controls and different game rules can invalidate it.
2. A kernel model represents each 300 × 160 observation by channel means in 12 × 8 cells. For each action it combines an empirical mean with nearby image examples. For pixel RMS distance d the local weight is exp(−d²/24). During training the clipped reward is 10 times the progress increment minus 0.25 per miss and 0.4 per invalid input. A five-step eligibility trace decays by 0.65 per step. Long gestures receive only immediate credit. The most informative observations are retained in a bounded memory. Exploration uses uncertainty bonuses and sampling noise. The untrained control keeps the same action vocabulary with zero learned statistics.
3. Training reads the game's progress, mistakes and terminal status for reward, with no internal game-state access in the inference functions. Each trial begins afresh. Evaluation freezes the weights. The harness advances the game physics at 120 Hz with simulated time between actions. Some games count survival or motion as progress even without commands. The report awards no progress credit on rows without input.
4. The generic kernel experiment used training seed 31 and evaluation seed 103, with additional training seeds 32–36 for Free Kick. The time caps are the benchmark's own limits. Its five wins were Meteor Belt, Tower Defense, Dark Maze, Claw Machine and Free Kick. This unrestricted sampler can choose weak actions even if there is insufficient evidence for the desktop adviser to recommend them. The separate game-learning-r6.json records these trials. No generic wins are added to the release totals.
5. The shipped advisers withhold automatic suggestions when the view is unfamiliar or there are no positive examples. Where there is evidence of success but average return is poor, the fallback samples nearby successful actions relative to their cost. A tentative label warns the main AI to recheck. The fallback caps pixel RMS distance at 24. The camera and rectangular grid measurements are available to the main AI. The kernel itself uses RGB block features. It does not use a language model or the camera estimate to plan.
6. The two specialist models override the generic advisers for Air Hockey and Fruit Storm. The hockey model uses a color detector and six fitted affine coefficients for puck position and velocity. Its training used seeds 601–630 and selection used 631–634. The fruit model uses a quantized kernel color classifier, connected components and a regression for swipe endpoints. Labeled training images came from seeds 19–20, and six timing settings were assessed on seeds 21–26. Each timing used a different seed, so seed and timing effects are confounded.
7. Earlier trials revealed that the 3D renderer automatically reduces drawing resolution after prolonged slow frames. Sampling the old rectangle included empty margins. The corrected bridge reads the active surface dimensions at the start of the draw and scales back to the input geometry. Affected measurements were discarded and rerun. The full-screen and reduced-resolution paths have corner tests. Programs can still fail because of occlusion, missing cues or sparse rewards.
8. The integrated evaluation samples the actual gameView, then delivers its inert suggestions directly to the local game. It skips unsupported titles after observing that there is no positive training example. Other holds advance the simulated clock and capture the next image. The same-seed before and after test on 8301 guided fallback development. A separate seed 9107 was then used for the release results. Seeds control pseudo-randomness and may yield similar scenes. All performance tests used local simulation. Full desktop execution remains unmeasured.

The camera-only validation on three 3D games had 23 consecutive frame pairs each. The stationary view showed no positive expansion, and both moving views showed positive expansion on all pairs. This small controlled test checks motion direction. It provides no guarantee of accuracy in other views or under a real camera.

## Reproduction

Use an isolated workspace, Node 24, @napi-rs/canvas 1.2.1 and node-gles-webgl2 0.5.2 with ANGLE. Use a trusted LF checkout of the pinned source, no private documents and no network. Set BENCH to the checkout path, set NODE_PATH to your local dependencies and set LP_NUM_THREADS=1. Every 3D trial needs its own process. The renderer and CPU speed can affect results. From the repository root, the following runs the frozen release and renders the included saved report.

    node practice/game-bench/profile-test-r6.cjs "$BENCH" fresh 9107
    python3 practice/game-bench/report-r6.py report.html

The profile command produces one JSON record per game under fresh. The HTML generator reads the archived study, not this new output. Each row of the archive contains the trial seed, number of observations and suggestions, holds, commands, progress, win state and timing. No-input cases include only one observation when positive examples are missing. The initial comparison data are a historical snapshot and are not recomputed by the current source.

Training commands below write weights into scratch directories. Run the final packaging command only in a disposable copy because it replaces the generic model data and its study records.

    node practice/game-bench/learn-r6.cjs "$BENCH" flat 1-50 31 103 600
    node practice/game-bench/learn-r6.cjs "$BENCH" world 51-58,60-65 31 103 300
    node practice/game-bench/learn-r6.cjs "$BENCH" kick 59 31,32,33,34,35,36 103 240
    node practice/game-bench/evaluate-r6.cjs "$BENCH" more kick/59.json 59 211,212,213,214 trained
    node practice/game-bench/evaluate-r6.cjs "$BENCH" more kick/59.json 59 211,212,213,214 untrained
    node practice/game-bench/pack-r6.cjs more flat world kick

Additional model checks can use evaluate-r6.cjs with the installed generic JSON, an ID list and a disjoint seed list. The hockey and fruit training commands are documented in the headers of hockey-r6.cjs and fruit-r6.cjs. Their frozen trial records and the unchanged hockey control are included with the integrated evidence. For a connected desktop provider, use [the separate Windows procedure](WINDOWS-LIVE.md).
