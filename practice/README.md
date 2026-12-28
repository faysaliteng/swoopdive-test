# SwoopDive live development build

This tree starts from [faysaliteng/swoopdive at 753187c](https://github.com/faysaliteng/swoopdive/tree/753187cc92010db3688a2e4e2fefda9c9dd91ddb). It is a local development snapshot of 0.14.1. It has no new release tag, signing identity or published installer. The upstream MIT notice remains in LICENSE.md.

## Try the changes

Once the desktop app has been built on your platform, open **Look and voice → Microphone profile**. Leave Balanced selected for the first test. Soft speech lowers the detection threshold and keeps a longer pre-roll. Noisy room raises the threshold. Headset asks the browser to turn off echo cancellation, so use headphones. Reopen the microphone after changing profiles. Hardware and drivers may ignore processing requests. The Linux native microphone path can differ from browser capture.

Use an offline sample window with spelling and transcript review enabled first. The normal settings for allowing actions remain unchanged. Check each test on a disposable local document.

1. Say “Make the heading blue, no, green.” Watch for the revised transcript. Only the final transcript can submit a command. Interpreting the final request still depends on the connected model.
2. While a task is active, hold push-to-talk and say “Wait.” Confirm that new input freezes while you speak. Say “Continue” to resume. A standalone final “Do not send” cancels an active job in automatic mode, outside dictation. It cannot recall a request that has already left the machine.
3. Try “Select the second one” with two labeled controls. The local reference handler is used when the model emits the supported literal reference as a control name. The job must have observed the window before speech. It checks the current hit again. Missing evidence, ambiguous location and outdated observations should lead to a question.
4. During a local practice task, use the visible Stop button or press Escape twice. Verify with a key-state viewer in the disposable test app that no program key remains down. Never rely on speech recognition as the only stop control.

## Run without a desktop or model

Use the repository root as the working directory. The only Node dependencies are the two upstream packages pinned in package-lock.json. Use Node 20 or later. On this build, Node 24 was used. The Python checks use Python 3 with openpyxl, python-docx, python-pptx and Pillow. FFmpeg is needed for the media check. Initial dependency installation requires cached packages or registry access.

```sh
npm ci --ignore-scripts --no-audit --no-fund
node tiny/build.js
node --check tiny/dist/engine.js
node --test test/swoopdive-practice.test.js test/swoopdive-sensing.test.js test/swoopdive-profiles.test.js test/swoopdive-study.test.js practice/release.test.js
node --test --test-name-pattern="live upgrade" test/app-voice.test.js test/swoopdive-plays.test.js test/swoopdive-live-loop.test.js
node practice/bench.js
python3 practice/outcomes.py
node practice/study.js
node practice/release.js
```

On Linux with libseccomp, `python3 practice/offline-tests.py` runs the broad restricted test set in an isolated temporary home. It refuses to start if its network filter cannot be installed. The six excluded test files are listed at startup. Four more tests use local HTTP mock servers. The restricted runner omits them because they need TCP. To reproduce just those four checks with Node connections limited to IPv4 loopback, run the command below from the repository root in a POSIX shell.

```sh
NODE_OPTIONS="--require=$PWD/practice/loopback-only.cjs" node --test --test-name-pattern='^(files on the command line|any AI: the command line|bench: both pages|bench: the pages come)' test/files-drivers.test.js test/swoopdive-any-ai.test.js test/swoopdive-bench.test.js
```

The original full package command is `npm test`. It includes optional provider and service tests and is not the restricted verification command. The release check with `--strict` exits with code 2 until there is physical-device and release evidence. Do not substitute the simulator output for those checks.

The JavaScript bundle is an intermediate build. A desktop build needs the platform dependencies, Rust toolchain and native helpers in the upstream README and tiny/pack documentation. `npm run app` starts the local desktop development build after those prerequisites are installed. The source zip contains no node_modules, generated bundle, model weights or preinstalled compiler.

## Evidence and limits

- `development-prompts.txt` holds the complete 16 development briefs. [Implementation notes](../docs/LIVE-UPGRADE.md) map them to the changes and remaining work.
- `scenarios.json` holds the 200 earlier prompts, checks and source references. These are suggested phrasings from the research material. They have not been independently reverified during implementation. `arena.json` contains the 13 task names. No official evaluation assets are included.
- `evidence/preflight.jsonl` records blocked rows. The command `node practice/study.js new-run.jsonl` creates a new file exclusively and refuses to overwrite an existing run. No real application is launched. Run a reviewed adapter only on an isolated application. The API expects a version, a model version, reset(task) and try(task). Leave the official protocol separate. The reporting code counts an abort as a failed attempt and excludes blocked entries from the denominator.
- `evidence/replay-initial.json` preserves the first tracker experiment. `evidence/replay.json` is the later replay, including the 32 additional cases per motion pattern. Values for the same original seeds are practiced results. The extra tests contain no private data. `evidence/outcomes.json` records six file checks. A related ID identifies a similar skill and never credits an entire scenario.
- The steering simulation uses unit speed and bounded heading change. The four-step planner considers three steering choices per step. The grid policy uses breadth-first search over position and time and a flood fill to break ties. Only simulated actions are returned. No live game, operating system or hidden player information is used.
- The reported synthetic voice times use a sample clock and substitute decoder. The times are useful for comparing how often the code requests a partial. They cannot predict latency or accuracy on a real microphone.

## Apply and undo the changes

Extract the full archive into a new directory, or use the accompanying patch on a clean copy of the upstream revision. Keep local edits and user settings backed up separately. The patch path in these commands assumes it is one directory above the checkout.

```sh
git apply --check ../SwoopDive-live.patch
git apply ../SwoopDive-live.patch
git apply --reverse --check ../SwoopDive-live.patch
```

To undo the patch in that same otherwise untouched checkout, close the app and run `git apply --reverse ../SwoopDive-live.patch`. If later edits conflict, return to a separate clean checkout. This procedure restores source files only. A settings migration or a signed installer rollback requires a separate platform test.\n