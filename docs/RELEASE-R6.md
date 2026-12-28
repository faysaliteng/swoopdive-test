# SwoopDive · Glint Motion Lab r6

This is an independent development build based on commit 753187cc92010db3688a2e4e2fefda9c9dd91ddb. The unsigned x64 installer has its own r6 profile. It was assembled and inspected on Linux. There is no Windows execution, connected cloud model, live voice or physical input result for this release.

## Using the new features

Connect a supported live AI provider in the Windows app. Use a supervised local practice game where automation is permitted. Keep notifications and private windows off the display. Approve only the intended game. Windows captures what is visible, so an overlay can still appear inside the selected board. A suggested first request is below.

> Observe my active practice game for two seconds. Identify the game and its controls. Use gameView on the board and tell me how consistently you can track movement. Do not move the pointer or press any keys.

For a local game you have authorized, try a single round.

> Play one practice round of Air Hockey in this window. Use gameView on the visible table with the Air Hockey adviser. Check the blue mallet and puck against the current image before acting. Keep control inside the table, release controls if the view changes, and stop at the end of the round. Tell me the score you can see. Do not submit a score.

The connected AI decides whether to use a program and which suggestions to follow. The adviser cannot operate the desktop on its own. Automatic local advice is experimental, limited by the training views, and sometimes absent. If the board shape or visual theme changes, use fresh screen observations and recalibrate.

## Changes

- Windows game samples must fit within the foreground client rectangle. The native helper validates the client geometry and window before and after capture. The existing checks for a stale view, user takeover, masked regions and input focus still apply.
- The camera-motion estimator tracks strong image features across a pyramid of frame sizes. It models camera translation and apparent expansion, then exposes local deviations. A camera pan should no longer look like every object moved independently. Poor texture, a large foreground object and motion blur can break the estimate. This cannot measure metric distance.
- An optional set of learned local advisers covers the 65 task names. The deployed profiles use frozen model data. Fruit Storm uses a trained pixel classifier and fitted drag endpoints. Air Hockey uses a fitted position and velocity controller. Other games use local action values from image features and training outcomes. Some tasks have no successful training examples and return a hold. The agent can still use the main model for reasoning.
- A rectangular board reader exposes cell centers, color, contrast and changes. An unchanged board after an attempted move gives the AI evidence to reconsider its move.
- The native trial launcher requires an actual interactive Windows environment, a connected provider, a supervised local browser document and confirmation. Each run records provider activity and the operator's outcome separately. No automatic leaderboards or score uploads are included.

## Program interface

The [earlier gameView reference](RELEASE-R5.md) covers frame sampling, six explicit selections, automatic motion, up to 16 color regions and input expiry. The compatible r6 signature is gameView(left, top, right, bottom, seeds, delayMs, regions, profile, grid). The last two arguments are optional. The game rectangle is inclusive. Use the exact game title to request a profile. Use an empty string to skip it. The ninth argument is [columns,rows], up to 20 per side, with four samples per cell axis at minimum.

- flow contains dx and dy over intervalMs, fractional expansion, confidence and up to 24 local cells in the model's frame coordinates. At adequate confidence, rx and ry are the residual motions after compensating for camera movement. No flow propagates across gaps beyond 160 ms.
- advice can be absent, a hold with a reason, or a suggestion. A suggestion describes an action with kind, keys, time in ms, rest, and the relevant pointer coordinates. Model values are relative scores. A tentative suggestion needs separate visual confirmation. Keep requesting new samples during a long press or drag. Discard old targets and reobserve after a pause.
- board.cells is in row-major order. Each item has col, row, x, y, rgb, contrast and change. board.changes lists indices and board.stableMs measures time since the last significant change. The board reader does not decode chess rules, text or tile identities.

## Results and verification

On fresh seed 9107 the local advisers acted in 32 of 65 rendered environments. They won six, made partial progress in 18 and produced no progress in eight. In 33 they issued no input. Three of 15 3D games were won. There are 59 games without a win on this evaluation. These trials used gameView with local learned action selection, simulated physics time and direct benchmark input. No provider messages were supplied. They cannot establish success with the full Windows desktop agent.

See [the study and reproduction commands](../practice/game-bench/LEARNING-R6.md), [raw profile records](../practice/evidence/game-profiles-r6.json), [the separate kernel study](../practice/evidence/game-learning-r6.json), [verification logs](../practice/evidence/checks-r6.txt), [Windows installation diagnostics](../practice/desktop-build/README.md) and [the supervised Windows test procedure](../practice/game-bench/WINDOWS-LIVE.md).

The source patch applies to the upstream commit above and includes the previous development work. It should be applied on a clean checkout of that commit.
