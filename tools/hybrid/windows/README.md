# Windows motion practice

Run from the repository root with Node 24 on Windows x64. Pick a fresh work directory outside the checkout. The runner compiles with Windows' installed .NET Framework 4 compiler. No extra packages or profile settings are required.

~~~powershell
$work = Join-Path $env:TEMP ("win-motion-" + [guid]::NewGuid())
node tools/hybrid/windows/run.cjs --winforms "$work"
node tools/hybrid/windows/check.cjs --winforms "$work/proof.json"
~~~

The Windows build requires a never-shown WinForms window on its own STA thread. It checks creation of its handle, invisibility, paint callbacks and the full decoded first frame. DrawToBitmap renders only this generated client into its own in-memory bitmap. Programmatic OnMouse and OnKey methods call the form's event handlers directly. The board advances by elapsed stopwatch time on draws and events. It has a moving gold square, reversals, speed changes, temporary occlusion and a cyan marker or paddle. No screen, global input, other application, microphone, remote service or trained model participates.

## Production coverage

The runner uses createWinNative, createHelperClient with an explicit fixture-only child, compileIntent, createPlay, gameView, the color reflex and timing code. The child speaks JSON over pipes. A read worker may stall while the hand remains available. The C# fixture inserts unchanged, reviewed portions of AkronWinHelper.cs. The SHA-256 pin and line ranges in extract.cjs exclude the desktop launcher, P/Invoke and external capture and input. Re-audit every selected range before changing that digest.

- Actual sampled Eyes checks the requested region and client before and after capture, applies masks and produces packed rows. The controller reads the resulting pixels. Grading coordinates are available separately in the test receipt.
- Actual Hand checks identity, frame, epoch, age and placement. It calls the real release, repayment and 40 ms hold watchdog code. Generated flags supply process, foreground, client bounds, pointer, lock, prompt and cancellation state. The fixture accepts only two arrow keys and local primary button events. Frame pacing uses a 17 ms sleep in place of compositor synchronization.
- A new game action needs a sample at most 120 ms old. A held key or button expires 150 ms after the most recent validated capture. Matching unmasked samples can renew that deadline. Duplicate commands cannot. The timer checks focus at most 40 ms apart when scheduled promptly. The receipt includes measured release times, which can run late under scheduler pressure.
- Tests cover idle holds, blocked capture, focus and geometry changes, renewed holds, scheduled actions and delayed key-up repayment. A separate stop trial requires key-up while capture remains blocked and rejects the delayed result. An ordinary key and button must stay held beyond the game timeout until explicitly released.
- The run fails on mismatched pixels, missing events, unexpected acceptance, stranded input or wrong backend. Expect a refused masked program and a canceled takeover trial. Neither is counted as a gameplay success.

## Interpreting proof.json

All attempts run once. Follow accuracy uses distance at event receipt within seven pixels of the moving center. Hidden moves remain in the denominator. The paddle succeeds within 23 horizontal pixels at each 900 ms crossing. Visible feedback requires a subsequent decoded cyan change in the requested direction or at the sent position.

C# event times share one monotonic stopwatch. Sample time starts just after the helper acquires the generated bitmap. Dispatch, event receipt and handler return are measured within this process. The JS pipeline separately reports capture, analysis, decision, helper round trip and visible feedback intervals. Capture includes frame pacing. Each metric retains its sample count and missing values. Cancel to release uses JS monotonic times through acknowledgement. These measurements do not establish physical display, Windows desktop input, AI provider or end-user latency.

The fixture brackets one helper Stopwatch reading with two JS monotonic times just before the trials. The early end of that interval maps each actual native capture time into JS. This charges clock uncertainty against the 120 ms age budget. It never uses message arrival as the capture time, repeats a capture, resets the clock or changes an input deadline. The helper's UTC sample and JS wall time remain in each receipt. The console reports future, repeated, reversed or late UTC values and prints the final two samples of an unsuccessful trial. A gross wall discrepancy cannot qualify an otherwise fresh sample. The native lease and event times still come directly from the helper's Stopwatch.

The verifier checks the clock bracket, original capture stamps, event linkage, mode, selected sources, refusal counts, takeover, event timing distributions and outcomes. Compare the printed SHA-256 against the retained run log. The compiler source and executable are temporary test files and do not belong in the app.

## Portable development check

On a non-Windows 64-bit machine with a pre-existing compatible PowerShell 7, set SWOOPDIVE_TEST_PWSH to its absolute pwsh executable path. Use a fresh directory.

~~~sh
node tools/hybrid/windows/run.cjs --portable "$work"
node tools/hybrid/windows/check.cjs --portable "$work/proof.json"
~~~

This explicit backend paints managed arrays and uses direct managed callbacks. It cannot run on Windows or pass the Windows receipt check. Only a separate Windows run verifies WinForms and its compiler.
