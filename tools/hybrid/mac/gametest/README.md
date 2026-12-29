# Isolated macOS game helper test

Run this from the source checkout on a Mac with Swift and the command-line tools installed. Supply a new private output path for each run.

```sh
python3 -B tools/hybrid/mac/gametest/run.py "$RUNNER_TEMP/game-native-$GITHUB_RUN_ATTEMPT"
```

For a local run use a new directory under a private temporary path, such as `"$TMPDIR/game-native-$(date +%s)"`. The output contains `result.json`, reviewed input hashes, generated Swift, compiler diagnostics and the native symbol and framework audits. There is no signing, installation or publishing step. No system permissions are requested.

The runner compiles the complete production `Player` class and `GameFrame.swift`. It substitutes Foundation for the three device-framework imports in `GameWindow.swift` so its existing focus, overlap, lease and permission checks operate on in-process fixtures. It extracts the existing last-gate rules and key and mouse helpers. Both event constructors are replaced with plain values and the posting branches are removed at compile time. No capture service, accessibility service, window server query or OS input transport is invoked.

The native tests use generated moving BGRA buffers and synthetic foreground, window, layout, mask, cancellation and authorization state. They exercise real sample and input logic, real deadlines and the production watchdog. Timing starts at the native eyes request and ends at an in-memory sink. It excludes screen capture, model inference, OS delivery, display and controller transport. It cannot certify live desktop performance.

The source fingerprint protects the exact reviewed production fragments. If these fragments change, inspect the new input and output boundaries before updating `REVIEWED` in `run.py`. The command below only calculates the fingerprints.

```sh
python3 -B tools/hybrid/mac/gametest/run.py --fingerprint
```

The runner rejects unexpected source imports, external device symbols and linked frameworks before invoking the fixture. The executable runs inside a sandbox with network and file writes disabled. The fixture Swift files are for this test build only.
