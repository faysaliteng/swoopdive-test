# Visual control in Brave on Mac

Use a test session with no other private Brave windows, sensitive tabs or active jobs. Open the installed Brave Browser in Applications. The current menu matcher expects the English **New Private Window** command. Start SwoopDive, enable Device Control and Screen Recording for the exact build, then choose **Job → Play Snake → Start in Brave**. This sends a real navigation to playsnake.org. Private browsing does not hide network traffic from the site.

SwoopDive brings Brave forward, selects the private window command, verifies that a new window appeared and resizes only that window. The pointer clicks its location field. The helper types the fixed address, validates the completed text before pressing Return, then requires the exact HTTPS root of playsnake.org or www.playsnake.org. A model cannot select another link or send arbitrary keys through this adapter. Earlier desktop tests with a separate web view exercised different software.

The screen stream uses one window and a crop around the game. It captures no microphone, audio or cursor. Neither DOM state nor browser debugging interfaces supply the game state. Retained work is limited to one waiting picture, a picture under analysis and the system capture queue. The calibration module rejects clipped and ambiguous boards. The Rust pilot checks the menu and grid again. The helper sends a macOS key-down and key-up pair to the selected browser process. A change of focus, an expired frame or an unexpected turn can stop a run. Brave dispatch targets a process, so the final focus check and OS delivery are separate events. Moving the mouse, using the keyboard or switching applications takes over. The private window stays open for inspection.

**Run details** shows only selected counters and timing summaries. Capture time starts at the display timestamp. Capture to key ends when the key events are posted. Next change includes the game's tick interval and ends when the next observed movement confirms a turn. A key post alone is never evidence of a correct turn. A target result is a food count, not a claim that the game ended in victory.

Run the following checks offline from the project root.

```sh
node --test test/app-arcade.test.js
rustc --edition 2021 --test tools/hybrid/mac/arcade/pilot.rs -o "$TMPDIR/swoopdive-grid-test"
"$TMPDIR/swoopdive-grid-test"
```

The packaged helper also accepts `--check` for the Rust ABI and blank-image rejection tests. These checks do not start Brave or exercise a real desktop. Apple silicon and Intel packaging on the public runners uses temporary signatures. Keep local signing identities, permissions, browser material and recordings off the runners.
