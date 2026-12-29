# Visual control in Brave on Mac

Use a test session with no other private Brave windows, sensitive tabs or active jobs. Open the installed Brave Browser in Applications. The current menu matcher expects the English **New Private Window** command. Enable Device Control and Screen Recording for the signed SwoopDive build, then select a signed-in Codex CLI model in **AI**. Use the ordinary floating field or the Job text box. Enter “Play Snake on playsnake.org in Brave” to navigate to the live website. “Play snake game” also chooses that site. Try “Play Raincatch in Brave” for the bundled offline falling-object round. Both routes require the model to plan from the typed instruction. Frame data stays on this Mac. The current controller checks a small set of explicit play requests. A different task may use the ordinary desktop agent with its own privacy settings. Private browsing does not hide network traffic from the site.

SwoopDive brings Brave forward, selects the private window command, verifies that a new window appeared and resizes only that window. The pointer clicks its location field. The helper types the fixed address, validates the completed text before pressing Return, then requires the exact HTTPS root of playsnake.org or www.playsnake.org. A model cannot select another link or send arbitrary keys through this adapter. Earlier desktop tests with a separate web view exercised different software.

For Raincatch the helper checks the bundled file against a fixed digest, reads the score from visible pixels, and sends the current crop to the local visual controller. It accepts a single left, right or release decision per frame. A watchdog releases held keys when fresh decisions stop arriving. A final tally requires the visible end-of-round marker.

The screen stream uses one window and a crop around the game. It captures no microphone, audio or cursor. Neither DOM state nor browser debugging interfaces supply the game state. Retained work is limited to one waiting picture, a picture under analysis and the system capture queue. The calibration module rejects clipped and ambiguous boards. The Rust pilot checks the menu and grid again. The helper sends a macOS key-down and key-up pair to the selected browser process. A change of focus, an expired frame or an unexpected turn can stop a run. Brave dispatch targets a process, so the final focus check and OS delivery are separate events. Moving the mouse, using the keyboard or switching applications takes over. The private window stays open for inspection.

**Run details** shows only selected counters and timing summaries. Capture time starts at the display timestamp. Capture to key ends when the key events are posted. Next change includes the game's tick interval and ends when the next observed movement confirms a turn. A key post alone cannot confirm a turn. A food goal measures progress only. The colored pointer follows measured board positions during keyboard play. Its movement and click counters record display activity independently from game outcomes.

Run the following checks offline from the project root.

```sh
node --test test/app-arcade.test.js test/app-motion-job.test.js test/app-paddle.test.js
xcrun swiftc -O -parse-as-library tools/hybrid/mac/brave/BraveHover.swift tools/hybrid/mac/brave/HoverTests.swift -o "$TMPDIR/swoopdive-hover-test"
"$TMPDIR/swoopdive-hover-test"
rustc --edition 2021 --test tools/hybrid/mac/arcade/pilot.rs -o "$TMPDIR/swoopdive-grid-test"
"$TMPDIR/swoopdive-grid-test"
```

The packaged helper also accepts `--check` for the Rust ABI and blank-image rejection tests. These checks do not start Brave or exercise a real desktop. Apple silicon and Intel packaging on the public runners uses temporary signatures. Keep local signing identities, permissions, browser material and recordings off the runners.
