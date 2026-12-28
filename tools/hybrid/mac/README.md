# Glint Motion Lab r6 for macOS

Use these commands from the repository root after the external copy has been verified and the helper has been placed in `tools/hybrid/mac`. This is a local development ZIP. It is ad-hoc signed with no signing identity, notarization, credentials or store upload. A downloaded ZIP can be blocked by macOS. Respect policy and record that outcome. Distribute to other users only after a separate reviewed Developer ID signing and notarization process.

## Native runner

On a GitHub `macos-15` ARM64 runner or a local Apple silicon Mac use a native Node 24 installation with npm, Python 3.11 or later, and Xcode command line tools with Swift, lipo, iconutil, sips, codesign and ditto. The helper also accepts `--arch x64` on a native Intel Mac. The installed profile is isolated under `~/Library/Application Support/GlintMotionLab-r6`.

Before an offline build, provision the matching Electron 45.8.2 distribution and the npm cache for all three lockfiles. The expected SHA-256 values come from the release checksums. The builder checks its own copy of these values before extracting Electron.

| CPU | Original archive | SHA-256 |
| --- | --- | --- |
| Apple silicon | electron-v45.8.2-darwin-arm64.zip | 4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e |
| Intel | electron-v45.8.2-darwin-x64.zip | 5f24b6b10fdc4c40ca1ff4927cc4f7f29a3743f63230a4970d10c282f5b8ab2f |

A trusted, already connected provisioning job can populate the npm cache using a disposable checkout of the same revision on the target CPU. The following commands replace node_modules only in that disposable checkout. Retain the npm cache for the offline job, keyed by CPU, OS and all three lockfiles. If an offline build reports a missing cached package, provision it in this separate step.

```sh
for folder in . app practice/desktop-build/vision
do
  npm ci --prefix "$folder" --ignore-scripts --no-bin-links --include=optional --no-audit --no-fund
done
```

## Offline build and verification

With the trusted Apple silicon Electron archive already at `$RUNNER_TEMP/electron.zip`, run the following in the native job. For local use set RUNNER_TEMP to a private scratch directory. A different cache location can be selected with the npm_config_cache environment variable.

```sh
set -eu
python3 -B tools/hybrid/mac/test_package.py
python3 -B tools/hybrid/mac/package.py --arch arm64 \
  --electron "$RUNNER_TEMP/electron.zip" --out "$RUNNER_TEMP/mac-artifacts"
```

The builder copies selected sources to scratch, runs locked npm installs with offline mode and lifecycle scripts disabled, and uses r6's staging and Swift recipes there. It retains the existing brand, includes the Swift helper, and omits the separate virtual audio driver. The small icons in this directory were rendered offline from app/ui/motion-logo.svg at 16, 32, 256 and 1024 pixels. A different source logo requires new renders. The Mac stage uses matching Darwin Sherpa and ONNX Runtime 1.22.0 binaries. The r6 vision installer handles Linux and Windows x64, so this helper stages the native Mac files directly.

Code signing runs from the innermost native modules and frameworks out to the application. The builder verifies the signature, packages and extracts with ditto, compares framework symlinks, verifies signatures again and checks the restored source digests. It runs the helper's version command, imports the speech binding, and runs a blank-frame NanoDet check in a separate process. The build checks require no live microphone, screen or input permissions. These tests do not establish live capture, GUI launch, AI provider access or voice recognition quality.

Successful output consists of three files.

- Glint-Motion-Lab-r6-macos-arm64.zip
- Glint-Motion-Lab-r6-macos-arm64.zip.sha256
- Glint-Motion-Lab-r6-macos-arm64.verification.json

The helper refuses existing output names and never installs the bundle or uploads files. Use a fresh output directory when rerunning. A runner artifact should collect the entire mac-artifacts directory.

## Check a transferred ZIP on Linux, Windows or macOS

Obtain the expected hash from a trusted copy of the successful build report. Supply that value independently from the ZIP being checked.

```sh
python3 -B tools/hybrid/mac/package.py \
  --inspect Glint-Motion-Lab-r6-macos-arm64.zip --sha256 "$EXPECTED_SHA256"
```

This operation reads the archive directly. It checks SHA-256, CRC, bundle identity, executable permissions, matching native dependency paths, and model integrity. It does not authenticate a signer, execute the program or extract it. On a Mac, use the native ditto and codesign tools for an additional check in an empty folder.

```sh
dest=$(mktemp -d)
ditto -x -k Glint-Motion-Lab-r6-macos-arm64.zip "$dest"
codesign --verify --deep --strict --all-architectures "$dest/Glint Motion Lab.app"
```

For a manual smoke test on an authorized Mac, use a disposable desktop. Confirm launch and ordinary quit, deny microphone access first and verify no recording, then test a permitted recording and revoke permission. Select a harmless practice window, confirm the selected source and verify that stopping releases it. Keep private windows closed.
