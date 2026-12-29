# Live movement in SwoopDive

## What the model does

The model chooses a goal from the permitted user's task and a current picture. It can revise or stop the goal. Local code handles sampling, motion estimates, key transitions and release. A slow model call still affects the time until a new strategy starts. The local loop avoids a provider round trip for every frame.

The game program tool is offered to vision-capable chat and realtime sessions on macOS and Windows. A single completed `swoopdive_step` can describe a goal with no source code. The example below is for a generated 320 × 180 practice board.

```json
{
  "action": "react",
  "when": "program",
  "ms": 8000,
  "intent": {
    "mode": "catch-x",
    "area": [0, 0, 319, 179],
    "target": [255, 183, 63],
    "player": [68, 224, 205],
    "tolerance": 16,
    "leadMs": 30
  }
}
```

For three approaching disks, set `"incoming": true` inside the same intent. Only catch and dodge accept this field as true. Both colors may also be names such as `"gold"` and `"cyan"`. The color and player identify the controlled part of the picture. They do not tell the model the game rules.

A realtime `react` call takes the same fields except `action` and includes the current `frame_id`. The chat tool supplies its current picture. The goal has a duration of 200–30000 ms and defaults to 8000 ms. Never copy coordinates across displays or different games. Keep menus, other apps and personal information outside the selected area. Use a single offline game window under your control. Stop and recheck when the scene, goal, player, rules or colors change.

| Mode | Virtual or native control | Required visible evidence |
|---|---|---|
| observe | No controls | A visible rectangle on the approved board |
| follow | Move pointer | One moving solid target or a unique moving patch |
| tap | Click once | One consistently moving target, short lead and agreement |
| catch-x or catch-y | Move horizontally or vertically with arrows | One moving patch and a named player color, or distinct target and player colors |
| dodge-x or dodge-y | Move clear of an approaching object | Relative motion toward the player |
| jump | Press Space for an approaching obstacle | Vertical overlap and time to contact |

## Using a short movement instruction

Chat providers that use the line driver can return one complete command after they receive a current picture of the permitted game. For example, a model looking at a 320 × 180 board could request the following action.

```text
motion catch-x 0 0 319 179 motion cyan group
```

The first word chooses the local controller. The goal and inclusive rectangle come next. Use a target color or `motion`, then the player color for an arrow or jump goal. Add `group` only when similar objects are approaching together. The optional final duration looks like `3500ms`. A partial answer, additional action, unexpected termination or intervening user instruction cannot start that movement. The provider has to see the picture used to authorize the request. This command syntax is for the model. In the app, describe the task in ordinary language.

Send `motion status` or the typed field `goes=true` to read the latest progress while tracking continues. When a measurement is fresh the reply includes its age and up to three measured positions, velocities and projections. A late observation omits coordinates. Checking progress does not wait for another movement, send input or extend the control period. Use `motion stop` or `off=true` to stop.

## Inspect movement without sending controls

Request `motion observe 0 0 319 179` for a 320 × 180 board. Substitute the current rectangle from a permitted picture. In a structured call use `"intent":{"mode":"observe","area":[0,0,319,179]}`. Give no other goal fields. The local program reads seven distinct frames under a one-second ceiling. A changed viewport, scene cut, missing frame or user takeover cancels measurement. A status request on an active goal is quicker and leaves that controller running. Starting a survey replaces it and releases its controls.

The result gives elapsed capture time, estimated visible centers, sizes and velocities in picture coordinates per second. Positive y is down. A question mark means the recent samples do not establish a reliable velocity. Object numbers are temporary, scoped to this observation. A missing component, ambiguous match or merged group discards its motion history. Background shift, when supported, is screen motion. The reported velocities still include camera movement. Only a new approved goal on a fresh view can move anything. No visual command is accepted from a truncated or interrupted CLI turn.

On a supported Mac, select a catch or dodge goal in practice and choose **Let AI choose the controls**. Apple Intelligence gets a text measurement and the objective. The game keeps moving during the choice. A new measured paddle, object group and goal must agree before the first event. A wrong or unavailable choice ends the trial with no input. The first input time includes the observations and model wait. The per-event latency distribution starts at capture and excludes the initial model call. Scores include the opportunities during that call. The native test sends events only to the generated AppKit view.

## Selected Linux practice window

On a local X11 display, an operator can set `SWOOPDIVE_X11_GAME` to the process ID and numeric X11 window ID of one permitted test application, both decimal and separated by a colon, before launching the program. Leave it unset to keep this feature disabled. Wayland, forwarded displays, arbitrary game code, protected regions, covered windows, child controls and changes of focus or geometry are excluded. The process must own the visible X11 client according to the X-Resource extension. Only single-surface practice apps that accept owner-directed events can work. A successful X11 request does not prove that the game acted. Check the subsequent frames.

The Linux test creates an independent Xvfb display, a moving board and a second window. It tests stale frames, ownership, overlays, focus, replay and release, then measures direct events with the same controller. See [the fixture](../tools/hybrid/linux/README.md).

## How pictures become actions

1. The host checks the current job, approval, picture, foreground app and display transform. A preset is validated as bounded arrays and numeric values. The controller accepts a fixed list of operations. It cannot run an arbitrary system command.
2. The helper supplies one RGB sample of at most 320 × 180 pixels. Screen masks apply to the entire chosen game rectangle. Native Mac sampling uses the two display scales independently. A later request must name the same window and produce a newer frame.
3. The general game tracker uses up to six selected targets or two automatic slots. A 10 × 10 tile map narrows visual search. The motion estimator scores alternative trajectories against later observations at their original deadlines. Game flow estimates camera displacement and expansion. A color goal also checks a connected pixel component for size, density and continuity. A single-object goal pauses on multiple matches. An explicitly requested incoming group accepts up to twelve separate components, with a unique player.
4. The forecast horizon includes capture age plus the requested input delay. Input ages over 120 ms and total horizons over 220 ms are rejected. The interpreter checks again after awaited work. A scene cut ends the program. The Mac player verifies window geometry, foreground control, process identity, masks and monotonic display age immediately before sending. A watchdog requests release when a held control stops receiving fresh game observations for 150 ms. Scheduling and OS permissions can affect the actual time.
5. The next frame is the evidence for a visible effect. A dispatched event or the model's answer alone does not count as a successful play. A model should request a fresh view when uncertain. `off=true` ends a running program. Takeover and explicit Stop have priority.

## Correcting a moving goal

The first action or the sixteenth observation returns a short progress message while tracking continues. A valid replacement of a motion goal cancels the previous loop without waiting for the object to change direction. The helper must first confirm that it released its inputs. The host checks for an interruption and rechecks the foreground view before a new program begins. No movement from the old trajectory carries over. An invalid replacement is rejected before canceling the old task. The explicit stop remains available even if a capture stalls.

## Tracking without a color hint

For a single compact textured object, use `"target": "motion"`. Choose a region at least 24 × 24. Omit tolerance and incoming. Use follow without a player to move the pointer. For catch, dodge or jump, give a distinct named player color such as `"player": "cyan"`. The controller excludes the player from the moving target and drops the lock if the player disappears or has a duplicate. Tap always requires an explicit color. To try it locally, choose a single moving target and select movement in the target selector. The generated subject has stripes, changes shade and can briefly disappear.

A matching pointer proposal that expires just before dispatch can be discarded within 180 ms of capture if nothing is held or in flight. Its 120 ms input limit stays in force. The loop clears the estimate and needs new movement evidence before another command. The scene and frame gap checks remain active. Clicks and key commands that expire before dispatch stop the program.

A steering loop that receives a late sample may request one fresh capture after a confirmed release, provided the last accepted observation was within 180 ms. The discarded sample cannot trigger an action. Its pixels can still reveal a scene change. A second late frame, a reversal of the clock, a loss of focus or a long gap ends the loop.

When the tracker has measured a stable silhouette, it can use two consecutive visible matches to resume catching after a brief interruption. It checks which side the target is on and whether the gap is closing. This early steering path cannot authorize a jump, click or an action while the target is hidden.

The tracker compares the current patch with earlier observations aligned for a moving background. It waits for fresh change and a consistent shape before freezing a small palette of measured colors. This lets it recognize the same surface when it reverses over its own trail. It checks recent pointer positions for a high-contrast ring. Only a short line of verified pointer ink can bridge two portions of the same visible surface. Pointer pixels never count as target pixels. A hold clears the movement estimate. A reset erases the cropped history and appearance data.

An unmarked target must be visually distinct. A similar stationary object can block the decision. A new lookalike after a disappearance could still be confused with the original. A game with multiple players, menus or several moving items may require a tighter region or a different goal. A rapidly changing camera or very low contrast may prevent a lock. A model should check a fresh view and stop if focus, game rules or identity become unclear.

Use `node practice/motion-pattern-study.cjs validation --plan` to print the fixed generated test cases. Replace `--plan` with `motion` or `automatic` for the two trackers. Record both hits per eligible frame and hits per proposal, together with all hidden and duplicate proposals. The cursor and input delays in this experiment are simulated.

## Intercepting several objects

The loop estimates travel time from the gap along the approach axis divided by the closing speed relative to the player. It estimates lateral velocity over a short history, checks matches in both directions and rejects unmatched hazards near the player. For catching, it integrates recent direction changes over the anticipated input delay. It may use the side of the paddle that reduces travel to the next object. For dodging, it compares reachable paths against approaching objects near the player. These estimates can be wrong near a turn. In particular, two visually identical objects merging can remove the evidence needed to decide. No prediction can trigger a key on a missing frame.

For a set of similar striped objects use `"incoming": true` together with `"target": "motion"` and a named player color. Before accepting a group the tracker looks for several visible patches of similar size and texture moving toward the player on consecutive samples. After a drop it waits for enough evidence before choosing a direction. The mode cannot click. Distinct enemies, targets at different scales and abrupt camera cuts can still prevent tracking.

In the motion practice panel, select a catch or dodge goal and choose three moving targets. Run the generated board, or the separate native practice window on macOS. Escape stops the trial. The native window draws its own board and gets events directly. Neither mode controls another app.

Run `node practice/incoming-study.cjs validation --plan` to print the protocol. Omit `--plan` to run 72 generated trials with three targets, input delays of 0, 45 and 90 milliseconds, jitter, skipped observations and a 150 ms interruption. The program checks which target was due next only after the decision. A correct target choice can still lead to a miss. An idle frame or a discarded command does not earn a hit.

## 3D practice timing

The Rail Runner adviser scans each track for cab windows, train sides and barriers. Its automatic profile requires the same visible cap, shirt and pack in the same lane on two consecutive views. A lane change is followed by a new observation to distinguish the camera movement from the runner landing. A suggested pair of keys cannot authorize either independent key. Manually selected targets still need their own lock.

After a hold on this title, the offline driver advances four physics ticks per observation at 120 Hz. Elapsed trials budget about 33 ms between capture starts including processing, skipping any missed reads. The standard rest for other profiles remains 100 ms. Each exported row records the chosen hold interval in ticks. A faster sampling interval is a change to the controller and must be disclosed in comparisons.

### Observations during a rest

For research on 3D camera turns, pass `{observeTicks: 4}` to the offline JavaScript evaluator to request an intermediate sample every four physics ticks in long idle periods. Zero is the default. The release completes first. The additional observations use the same motion and scene checks, revoke the last decision and never invoke the adviser. Each later action needs a new full decision. In elapsed runs the original time limit includes this work. Missed observations never accumulate. The exported record separates passive reads, decision frames and refusals. Extra renders can change nondeterministic particle effects.

## Practice and limitations

The practice board runs in the app on generated pixels with virtual inputs. It uses the same component and prediction code as a motion intent. It records readback, decision and delayed virtual input timings separately. It omits host IPC, native screen capture and operating system input. The six-phase stress test separately scores turns, curves, camera motion, occlusion, dropped observations and crossings.

On Mac, open Brave, select your Codex subscription model in SwoopDive, then type “Play Snake on playsnake.org in Brave” in the normal floating field or Job. “Play snake game” selects the same online site. “Play Raincatch in Brave” opens the packaged offline paddle challenge. The model receives the instruction text only. For Snake, SwoopDive requests a new private window, moves the system pointer, types the fixed game address into the address bar, checks the HTTPS page, selects the requested speed and steers with arrow keys. This takes over the foreground until you interrupt or the run ends. Only consenting, signed-out use is intended. Close any other private Brave windows beforehand if you want a fresh private browser session.

ScreenCaptureKit supplies a bounded crop of the selected window. The Swift adapter checks the window and focused page, the Rust pilot identifies board cells and selects a direction, and a later frame must show the expected motion. The old embedded adapter remains in source for historical comparisons. Current Mac packaging links the Brave adapter. A food goal checks a specific amount of progress. It does not certify a win or predict performance in another game. See [the adapter notes](../tools/hybrid/mac/brave/README.md) for limits.

Use [Windows live trials](game-bench/WINDOWS-LIVE.md) only under supervised conditions. The 65-game offline benchmark uses its own renderer, decision policies and virtual controls. The optional `--wall-seconds=45` budget measures elapsed time. The original fixed-mode scores use virtual time. Neither establishes parity with another product.
