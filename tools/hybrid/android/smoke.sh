#!/usr/bin/env bash
# Only an ephemeral, newly created GitHub-hosted emulator may receive the two APKs.
set -euo pipefail
umask 077
die() { echo "$1" >&2; exit 2; }
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted &&
   "${RUNNER_OS:-}" == Linux && "${RUNNER_ARCH:-}" == X64 ]] || die "Requires a GitHub-hosted Linux x64 runner"
[[ $# == 1 && "$1" == /* && -d "$1/public" && ! -e "$1/public/smoke.json" ]] || die "Pass a fresh build's output directory"
[[ -c /dev/kvm && -w /dev/kvm && -r /dev/kvm ]] || die "The runner must already have KVM access"
sdk=${ANDROID_HOME:?Set ANDROID_HOME}
out=$(cd "$1" && pwd -P)
app="$out/public/SwoopDive-android-debug.apk"
instrumentation="$out/instrumentation.apk"
avdmanager="$sdk/cmdline-tools/latest/bin/avdmanager"
emulator="$sdk/emulator/emulator"
adb="$sdk/platform-tools/adb"
image='system-images;android-35;google_apis;x86_64'
[[ -x "$avdmanager" && -x "$emulator" && -x "$adb" &&
   -f "$sdk/system-images/android-35/google_apis/x86_64/system.img" ]] || die "Missing Android emulator, tools or API 35 image"
python3 -B - "$out/public/verification.json" "$app" "$instrumentation" <<'PY'
import hashlib, json, pathlib, sys
p, app, test = map(pathlib.Path, sys.argv[1:])
report = json.loads(p.read_text())
if report['package'] != 'org.glintmotionlab.hybrid.debug' or report['label'] != 'SwoopDive' or report['artifact'] != app.name:
    raise SystemExit("Wrong package")
for file, key in [(app, "sha256"), (test, "testApkSha256")]:
    if file.is_symlink() or hashlib.sha256(file.read_bytes()).hexdigest() != report[key]:
        raise SystemExit("APK integrity check failed")
PY
tmp=$(mktemp -d "${RUNNER_TEMP:?}/glint-avd.XXXXXXXX")
pid=''
cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
  fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
# Use a new AVD home and an unpredictable name. Never select an existing ADB device.
unset ANDROID_SERIAL ADB_SERVER_SOCKET ANDROID_ADB_SERVER_ADDRESS ANDROID_ADB_SERVER_PORT
export ANDROID_USER_HOME="$tmp/android" ANDROID_EMULATOR_HOME="$tmp/android" ANDROID_AVD_HOME="$tmp/android/avd"
mkdir -p "$ANDROID_AVD_HOME"
name="glint_${tmp##*.}"
serial=emulator-5568
"$adb" start-server
[[ -z $("$adb" devices | awk 'NR > 1 && NF {print $1}') ]] || die "An ADB device already exists"
"$avdmanager" create avd -n "$name" -d pixel_6 -k "$image" <<<no
"$emulator" -avd "$name" -port 5568 -no-window -no-audio -no-boot-anim -gpu swiftshader \
  -no-snapshot -read-only -accel on >"$tmp/emulator.log" 2>&1 &
pid=$!
device() { timeout 90 "$adb" -s "$serial" "$@"; }
ready=no
for _ in $(seq 180); do
  kill -0 "$pid" 2>/dev/null || die "Disposable emulator exited"
  if [[ $(timeout 4 "$adb" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r') == 1 ]]; then
    ready=yes
    break
  fi
  sleep 2
done
[[ "$ready" == yes ]] || die "Emulator boot timed out"
own_emulator() {
  kill -0 "$pid" 2>/dev/null &&
    [[ $(device shell getprop ro.kernel.qemu | tr -d '\r') == 1 &&
       $(device shell getprop ro.build.version.sdk | tr -d '\r') == 35 &&
       $(device emu avd name | tr -d '\r' | sed -n '1p') == "$name" ]] ||
      die "Target is not this run's API 35 emulator"
}
own_emulator
device install "$app" | grep -x 'Success'
own_emulator
device install -t "$instrumentation" | grep -x 'Success'
own_emulator
device shell am instrument -w -r org.glintmotionlab.hybrid.debug.test/com.swoopdive.app.glint.GlintSmoke \
  | tr -d '\r' >"$tmp/result.txt"
grep -Fx 'INSTRUMENTATION_RESULT: glint=PASS' "$tmp/result.txt" &&
  grep -Fx 'INSTRUMENTATION_CODE: -1' "$tmp/result.txt" || die "First-run instrumentation failed"
python3 -B - "$out/public" <<'PY'
import json, pathlib, sys
folder = pathlib.Path(sys.argv[1])
built = json.loads((folder / "verification.json").read_text())
result = dict(sha256=built["sha256"], package=built["package"], result="PASS",
              runtime="Android 35 google_apis x86_64 disposable emulator",
              checks=["First-run disclosure and both choices rendered", "Microphone and notification permissions denied",
                      "App accessibility service disabled"],
              consentPressed=False, aiRequest=False, physicalDevice=False)
(folder / "smoke.json").write_text(json.dumps(result, indent=2) + "\n")
PY
