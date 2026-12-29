# SwoopDive for Android

This helper builds an internal SwoopDive test package for Android 11 or newer. The launcher name, onboarding and settings match the original SwoopDive strings. Look for the eye and gold spark icon to distinguish this build on the launcher. The development package `org.glintmotionlab.hybrid.debug` has its own installation and data. The build retains the upstream Kotlin namespace and the AkronLogic copyright, MIT licence and Kotlin notices. Review [the naming guidance](../../../TRADEMARKS.md) before any distribution.

The Android source includes a consent screen, accessibility-based controls, an overlay, optional screenshots for a configured AI service and on-device speech recognition when available on Android 12 or newer. These scripts do not port the Windows motion controller or measure speech, gameplay, model latency or real phone behavior.

During a job, a standalone “Stop” from the input field or a final on-device transcript cancels the job locally. Other corrections can wake a timed wait. Screenshot handling checks the screen size, foreground windows and accessibility policy before and after capture. It drops a frame if the context changes or the accessibility traversal reaches its depth or node limit. A cancelled capture releases its late bitmap. Android can still finish a gesture that was already dispatched.

## Build after migration

Use a clean Ubuntu 24.04 runner with JDK 21, Python 3, Android command-line tools under `$ANDROID_HOME/cmdline-tools/latest`, Android platform 36, build tools 36.0.0 and platform tools. Gradle 9.1.0, Android Gradle Plugin 9.0.1 and the test dependencies need download access on a fresh runner. Use a reviewed checkout without secrets or a release signing key.

```bash
python3 -B tools/hybrid/android/test_helper.py
out="$RUNNER_TEMP/glint-android"
bash tools/hybrid/android/build.sh "$out"
```

The output directory must be new. The helper copies production sources and JVM tests unchanged and verifies the pinned wrapper hashes. It excludes local properties, owner signing files, the upstream debug script provider and its assets. Only the disposable project receives the test icon, separate installation ID, instrumentation runner and dependency settings. Build failures stop the run.

The staged project uses the [Google Cloud Maven Central mirror](https://docs.cloud.google.com/docs/buildpacks/java) for plugin dependencies, test dependencies and Robolectric. A transient download failure can retry once against Maven Central, reusing the job's private cache. Gradle uses at most two workers. On macOS, the helper verifies a space-free volume alias for the same private Robolectric directory when needed. If the SDK path has spaces, the verifier invokes the SDK's APK Analyzer Java class directly.

The build runs Robolectric and JVM tests and Android lint. The optional RealAiTest cases are deliberately skipped by removing the provider environment variables. The helper checks actual XML test results, manifest identities, service binding, permissions, launcher, notices, ZIP alignment, both signatures and the APK digest. Development signing is temporary. An APK from another run may have a different signing key and cannot be assumed to update a prior installation.

## Optional smoke test

A GitHub-hosted Linux x64 runner must have KVM access, the Android emulator and the `system-images;android-35;google_apis;x86_64` SDK image. Run this in the same job as the build.

```bash
bash tools/hybrid/android/smoke.sh "$RUNNER_TEMP/glint-android"
```

The helper rejects any existing ADB device, boots a fresh disposable read-only emulator and checks its requested AVD name, API level and emulator identity before each installation and the test. A separate instrumentation APK launches the real activity and checks the disclosure and both first-run choices. It checks for denied microphone and notification permissions and disabled app accessibility before and after launch. It never accepts consent, enables services, sends an AI request, changes device settings or runs the upstream device-test script.

## Evidence

Keep only the `public/` outputs for distribution after successful checks.

- `SwoopDive-android-debug.apk` is a debuggable test build. It is unsuitable for production use.
- `SHA256SUMS` covers the app APK. Run `sha256sum -c SHA256SUMS` from this directory.
- `verification.json` records the package, signer's certificate hash, APK hashes, JVM results, skips and lint warning count.
- `smoke.json` is written only after the separate instrumentation passes. Its APK digest must match the build report. Without this file, no emulator launch is established.

Keep `instrumentation.apk` outside the distribution. Offline helper tests validate staging and failure handling only. They establish no Android build or runtime result.
