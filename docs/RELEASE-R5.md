# Glint Motion Lab r5 · SwoopDive for Windows

This independent development build is based on faysaliteng/swoopdive commit 753187cc92010db3688a2e4e2fefda9c9dd91ddb. It carries the earlier practice, speech, vision and call work forward. It uses its own local profile. The current-user Windows installer is unsigned. Only the packaging and simulated environments have been checked here. There has been no native Windows run, live provider test or microphone test for this release.

## Trying the integration

Install the x64 build in a standard Windows account if you trust its provenance. Use a clean practice environment with permission to automate. Connect your supported realtime provider in the app and allow only the relevant game window. Keep sensitive material out of view. The game itself must accept normal mouse and keyboard input. Check that pausing and stopping work before trying anything complex.

Start with a read-only request.

> Watch the active practice board for two seconds. Use a short gameView program to measure one moving object. Give me the number of frames with a reliable forecast and stop. Do not press keys, move the pointer or click.

Then try a bounded active request.

> Play one practice round in this game window. Read the visible controls and locate the board. Use a local gameView program. Track the ball, predict its next position and move the paddle. If the ball is small, measure its color in the board area. Recheck the result every few seconds. Release controls and stop on loss of focus, uncertainty or the end screen. Report the visible score and do not submit it.

The program must be requested by the model. A provider can choose ordinary individual clicks or fail to produce valid code. A program result starting with “Game vision read” confirms that the program processed samples. A generic chat response alone provides no such evidence.

The installed verifier can launch the isolated practice window, test synthetic motion and compile the packaged Windows helper. See [Windows diagnostics](../practice/desktop-build/README.md). Record the OS build, display scale, provider and model, game revision and seed, time cap, stops, visible win evidence and any interventions for live trials. Use a fresh round for each attempt. Keep these trials separate from the offline results.

## How the model drives the local loop

- The realtime session exposes the Windows react tool in both fresh and prewarmed sessions. The line driver now advertises programs for short game requests. MCP and chat expose program mode as one complete Windows step. A current frame, active job and the usual permission checks apply.
- The model selects a game rectangle, targets and control strategy from its screen observation. It submits a bounded program to the existing small-JS interpreter. The program reads fresh observations locally. The model receives progress and can stop or replace its strategy. This design avoids a model request for every frame.
- The Windows helper samples the board into at most 320 × 180 RGB values. A masked or out-of-bounds board is rejected. The program gets numeric observations. The normal desktop model still sees screen images according to the app's existing permissions and provider settings.
- Native capture and game actions check foreground process and window identity. Pointer operations are bounded to the board after gameView starts. Pauses revoke the observation. A missing frame, stale timestamp, expired decision, or change of window cancels the action. A manual selection with no eligible targets blocks new input. Key release and final input cleanup are available. A different tab within one browser window can have the same native handle. User supervision and short loops remain important.
- The 100 tiles form a 10 × 10 image grid. Up to six selected objects can share an observation. Automatic mode proposes motion candidates and trains at most two concurrent tile locks. It can miss small, occluded, similarly colored or rapidly changing targets. Automatic motion is a measurement, with no inherent understanding of a game's rules or objectives.

## Program contract

First call gameView(left, top, right, bottom, seeds, delayMs, regions) using inclusive frame coordinates. A subsequent gameView() uses the existing selection and asks for a newer frame. The default delay is 40 ms and the allowed range is 0–180. Forecasting incorporates sample age. The bridge rejects ages over 120 ms or a combined age and delay over 220 ms. These limits determine when an observation expires. Actual speed varies. In single-step MCP mode, start with gameView and use literals for the initial arguments.

Use [] for automatic selection or up to six [x,y] pairs for explicit selections. Targets have a slot and state. Only an aim has predicted px,py coordinates. In automatic mode, motion observations may have a usable forecast, cue identifies an observed change overlapping motion, and onset can also represent disappearance. Each of up to 16 optional regions is [left,top,right,bottom,minR,minG,minB,maxR,maxG,maxB]. Every matching sample contributes to count. Only nonempty regions have a centroid x,y and bounds minX,minY,maxX,maxY. Multiple objects of the same color can merge, so check the size of the result before acting.

An example for a known 300 by 160 practice board with a green target initially centered near (51,80) follows. The model must adjust the literal coordinates to the real board before use.

    let v=gameView(0,0,299,159,[[51,80]],40)
    for(let i=0;i<60;i++){
      v=gameView()
      let t=v.targets[0]
      if(t.state==="aim")move(t.px,t.py)
      else release()
    }
    return v.frame

## What passed

The final scripted replay on seed 1 won 4 of 65 games, registered partial progress on 14 and no progress on 47. Twelve stalled on unchanged screens. None of the 15 3D games was won. The full set included 59,189 observations and 2,469 frames with a tile forecast in 28 games. Many inputs relied on color ranges or motion instead. More work is needed on semantic object identification, game-specific planning, long-horizon state, stalled screens and live input latency. See [method and reproduction](../practice/game-bench/README.md), [the raw records](../practice/evidence/game-agent-r5.json) and [verification output](../practice/evidence/checks-r5.txt).

The Windows x64 payload was packaged on Linux and compared with its staged files. Its unsigned NSIS bootstrap is a 32-bit PE that installs the x64 application. Native execution remains unverified. The existing r4 and earlier measurements in this source describe their own builds.
