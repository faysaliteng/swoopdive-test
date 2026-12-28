# Run a supervised game trial on Windows

This launcher uses the SwoopDive source, its Windows desktop helper and a live OpenAI Realtime or Gemini Live session. The provider sees a cropped browser document and chooses a game program from the visible rules. The launcher has no built-in game solution. An operator chooses each board and judges its outcome.

**Running this spends API quota and can move the real mouse or press keys.** Use an isolated Windows test desktop, with no sensitive material or notifications. Stay present. Double-tap Escape to stop an active agent. If the terminal has focus, Ctrl+C also requests a stop.

To prioritize the 15 three-dimensional tasks, select `--game 3d` first. Use `--game 2d` for the remaining 50. The per-game operator approval and stop rules still apply. Record the seed from the isolated benchmark separately. Leave the seed unknown if the benchmark cannot expose it.

## Prepare the session

1. Use Windows 10 or 11 with Windows PowerShell 5.1, .NET Framework, Node.js 24 and an interactive desktop. Unzip the complete source and open PowerShell in the directory containing the root package.json.
2. Run the dependency and guard checks below.
3. Prepare a permitted local copy of [Skydive Game Bench](https://github.com/waple0820/skydive-game-bench) separately. The catalog follows revision 52fce09099b378ed5ebcbd4b4293054c3a9d7d76. Follow that project's instructions to serve the board on a loopback HTTP or HTTPS origin. Use localhost, 127.0.0.1 or IPv6 loopback. Open the game yourself. The launcher does not fetch, serve, navigate or submit the game.
4. Use a clean Chrome, Edge or Firefox profile with one browser window and one tab. Place the entire document on one display. Keep the goal, controls and playfield visible. Before selection, give the game canvas keyboard focus. Leave browser controls, search boxes and editable fields unfocused. Avoid sensitive fields, other applications on top, zoom changes and browser extensions. If Windows cannot identify one visible local document through UI Automation, the trial stops before sharing.
5. Configure OPENAI_API_KEY or GEMINI_API_KEY through your usual private environment or secret manager in this terminal. The launcher reads the selected key from the environment. Never put a key in command arguments or a report. The provider must support the default model specified in providers/realtime.js.

    npm ci --ignore-scripts
    node --test test/swoopdive-windows-live.test.js

## Start with one game

    node practice/game-bench/windows-live.cjs --provider openai --game 1

To use Gemini Live and choose a results folder, run the following command.

    node practice/game-bench/windows-live.cjs --provider gemini --game 51 --out .\live-gemini

The prompt names the game and its time limit. Type **start** only after opening that game on the local site. Once the helper is ready, the terminal announces a seven-second window to put the game in front. Confirm the selected origin, requested model and game in the Windows dialog. Authorize input only if the selected window is correct. Further agent permission dialogs can appear. Denying permission stops the trial.

Keep your hands off the controls during play. Close or stop the game yourself when needed. When control returns, look at the board and enter **won**, **lost**, **unfinished** or **unknown**. A provider declaring success never selects the operator outcome. With no submitted game input and images the recorded outcome stays unknown. Capture setup and provider startup consume part of the launcher's time budget. The board's own timer may have started earlier.

## How the AI uses the selected game

The launcher tells the provider the exact catalog title. The model chooses its own rectangle from the visible board. The eighth argument to `gameView` can request a local advisory profile. For example, `gameView(l,t,r,b,[],40,[],"Free Kick")` uses the Free Kick profile with a 40 ms action delay. A later `gameView()` requests fresh observations. A suggestion identifies the pertinent keys, pointer positions or drag endpoints and timing. A hold asks the model to wait for better evidence. The provider decides whether a suggestion agrees with the visible rules.

The model can also request a rectangular grid with the optional ninth argument `[cols,rows]`, up to 20 in each direction. The response includes cells in row order and indices of cells that changed. For moving scenes the model receives estimated camera displacement and expansion. Where confidence is at least 0.3, motion cells also report movement remaining after camera compensation.

## Cover all 65 games

    node practice/game-bench/windows-live.cjs --provider openai --game all --out .\live-openai

Each prompt is independent. Switch games yourself. Type **start**, **skip** or **quit** at each prompt. Approval is requested again for every started trial. After a stop or denial, rerun individual IDs or use **skip** to resume. Each started trial has a distinct filename. Keep failed attempts and record the browser version, board revision, display scale, language, seed and hardware separately when comparing runs.

## What the evidence means

A local JSON file contains the catalog ID, provider and configured model, timestamps, approval and connection flags, stop category, provider image and tool counters, requested programs, completed game observations, usable targets, peak sample age, input and release counters, and the operator outcome. The default folder is windows-live-results. The file excludes screenshots, raw screen coordinates, keys, program source, prompts, provider replies, window titles and credentials. Use a local directory outside cloud sync.

    node practice/game-bench/windows-live.cjs --verify .\windows-live-results\YOUR-FILE.json

Verification checks the field allowlist, counter consistency and a SHA-256 checksum. A checksum can detect an accidental edit. It cannot authenticate a run or prove a win. Image counts are provider-client send attempts. Tool counts come from incoming model calls. Accepted hand commands are helper acknowledgments. A mouse move or acknowledged key alone cannot prove a visible effect. Skips create no result. This tool does not upload reports, contact a leaderboard or produce official scores.

## Limits and troubleshooting

- **scope-lost** means the selected local document, foreground process, window, crop, or native sample could no longer be confirmed. Check the browser has exposed the local page to Windows accessibility. Use one unobstructed window with no other browser windows or pop-ups.
- **provider-failed** can mean a rejected key, unsupported model, quota problem or network failure. Check the account privately.
- **input-refused** or **tool-refused** means the requested operation fell outside the trial controls. The model can use the restricted game program, look, wait, ask or finish. Allowed controls include in-bounds mouse operations, arrows and Space. Falling Notes uses D, F, J and K. Typing Defense accepts one plain A–Z letter per press. Other titles permit W, A, S, D, Z and X. Keyboard input requires a fresh focus check inside the approved game document. Shortcuts, editable fields and other browser controls are refused. Losing focus can stop a run.
- **agent-done** is a model completion signal. The outcome field carries the separate human judgment.
- Windows captures visible screen pixels within a fixed document rectangle. Another window covering that rectangle might appear in a frame. The launcher checks the selected window, visible document address, title and local origin around image capture and binds game input to its foreground process and window. These checks cannot guarantee pixel isolation or detect every tab change on the same origin. Keep only the approved board open.
- Real provider sessions transmit images, task text and tool results to the selected service. Only local evidence files are restricted to numeric counts and fixed labels. Provider retention and charges depend on the account. No voice or microphone session is started.
