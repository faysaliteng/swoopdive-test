# Fixed-frame native CPU detector

The executable runs the checked-in NanoDet model through the ONNX Runtime C API. It needs no Python installation, Node runtime or network access at run time. The trusted desktop host owns screen permission, cropping, cancellation, rate limits and tracking. This worker handles only one fixed-size frame at a time.

## Build and stage

Run from the repository root with Python 3.9 or newer. Keep the download cache and output outside the source tree. The first command downloads the pinned archive for the build machine. The second runs offline and requires a new output directory.

```sh
python3 -B tools/hybrid/vision/build.py --cache ../ort-cache --fetch --download-only
python3 -B tools/hybrid/vision/build.py --cache ../ort-cache --out ../detector
python3 -B tools/hybrid/vision/check.py ../detector/bin/glint-vision
node tools/hybrid/vision/bench.cjs ../detector/bin/glint-vision
```

On Windows use a matching Visual Studio 2022 developer shell, `python` and the `.exe` suffix. On Linux install a C++17 compiler and OpenSSL development headers with libcrypto. macOS requires Xcode command line tools. The download step uses curl over HTTPS. A missing or altered local archive fails the build. The script validates byte count and SHA-256, copies only named regular members and never runs downloaded installers.

Use `--target` on both commands to choose a different target. Cross-compiling between Mac architectures is supported. Build other targets natively.

| Target | Microsoft CPU release | Files to keep together in bin |
| --- | --- | --- |
| osx-arm64 | [1.32.0](https://github.com/microsoft/onnxruntime/releases/tag/v1.32.0) | glint-vision and libonnxruntime.1.dylib |
| osx-x86_64 | [1.23.2](https://github.com/microsoft/onnxruntime/releases/tag/v1.23.2) | glint-vision and libonnxruntime.1.23.2.dylib |
| linux-x64, linux-aarch64 | 1.32.0 | glint-vision and libonnxruntime.so.1 |
| win-x64, win-arm64 | 1.32.0 | glint-vision.exe and onnxruntime.dll |

For Mac apps copy both files to `Contents/MacOS` before signing nested code, then sign the bundle. The official runtime libraries require macOS 14.0 on Arm and 13.4 on Intel. The worker inherits these minimum versions. On older systems disable this detector or use an explicitly configured alternative. The staging script never changes app signatures.

Ship all three files from `licenses/` in a distinct resource directory. They contain Microsoft's license, third-party notices and the exact archive URL and digests before signing. Keep the existing NanoDet model and accompanying licenses under `app/lib/vision-model/`.

## Pipe contract

Launch the absolute executable with exactly one argument, the trusted model path. Clear the child environment except for SystemRoot on Windows. Do not expose paths or worker selection to web content. Verify the app's signature and installation integrity before launch. The worker accepts only the 3,800,954-byte pinned regular file, hashes the exact bytes used for inference, verifies runtime version and checks tensor types and shapes. Model bytes cannot select a different runtime provider. The worker registers no optional execution providers, disables telemetry, uses two CPU threads for a single sequential inference and stops thread spinning between runs.

Each request contains exactly 230,400 bytes of uncompressed 320 by 180 RGBA pixels in row order. Alpha is ignored. The response is a 4-byte little-endian length and an ASCII JSON array of at most 24 detections. Each row is `[classIndex, confidence, x, y, width, height]`. The decoder follows `tiny/src/vision_cpu.py` and `app/lib/native-vision.js`. It uses center-aligned RGB interpolation, a 416 by 416 letterbox, a 0.35 score threshold and class-specific overlap suppression at 0.5. Input, normalized tensor and output arrays are explicitly cleared between frames. The runtime manages its own intermediate buffers.

Send the next frame only after validating the preceding response. Clean EOF terminates successfully. Truncation, invalid weights and runtime errors exit nonzero without diagnostic content. On cancellation terminate and reap the process, discard any pending response and require a new session. Keep the host's read bound of 65,536 bytes.

## Compare the same synthetic workload

`check.py` tests the real executable with empty input, malformed frames, repeated frames and altered models. `bench.cjs` uses the project's original generated clock corpus, tracker and row validator. It excludes eight warm-ups before each of the 300- and 400-frame passes. Its response digest covers the parsed rows from all 716 requests, including warm-ups. Detector timings include the pipe and row validation. The first response time includes process startup.

For a matching pipe benchmark run `node tools/hybrid/vision/bench.cjs /absolute/path/to/python3 --python` using the pinned Python environment from `tiny/src/vision_cpu.py`. Also run the original `python3 -I -B practice/native-vision-bench.py` in that environment. Compare timing distributions, matched targets, held tracks and identity changes. Synthetic clock results do not measure screen capture quality, physical input latency, game performance or general object recognition.
