# Glint Motion Lab

Independent development fork of SwoopDive. This source snapshot uses the Rust/Tauri desktop under [tiny](tiny), the system web view, a local motion engine and separate Android and iOS helpers. The active [hybrid workflow](.github/workflows/hybrid.yml) builds development artifacts for Windows, Linux, both Mac architectures, Android and iOS. Read the run and test logs before using a build.

## Desktop

Use Rust 1.95, Node 24 and Python 3.12 or 3.13 with the host SDK. Run `npm ci --ignore-scripts` and use the locked Cargo manifests in the hybrid workflow. On a Mac use `python3 -B tools/hybrid/mac/native.py /absolute/new/output` after fetching dependencies for `tiny`, `tiny/crates/speech` and `tiny/crates/sound`. The Mac build is ad hoc signed for development. It runs a hidden trial in a separate profile. The native Windows output is portable and requires WebView2. Linux uses WebKitGTK and a Go helper.

Use a clean, non-sensitive test window. Grant permissions only for a chosen test. Review each provider's data sharing settings. No external provider or real screen sharing is needed for the offline tests. Desktop vision can use an explicitly selected Python 3.13 environment with NumPy 2.5.5 and ONNX Runtime 1.32.0. The model and its notices are in [vision-model](app/lib/vision-model).

## Testing and limits

The [test plan](practice/GLINT-STATUS.md) distinguishes fixtures, model inference, native launch and supervised tests. [Game setup](practice/game-bench/WINDOWS-LIVE.md) is separate. Generated observations, archived releases and CI runs cannot establish live task success. The public source intentionally omits personal history, the transfer kit, recordings, local measurements and installers. Some archived development and reporting tools require the private material. No upstream release jobs are enabled.

See [license](LICENSE.md), [trademarks](TRADEMARKS.md) and the included third-party notices. This independent fork has no affiliation with the original authors or any AI provider.
