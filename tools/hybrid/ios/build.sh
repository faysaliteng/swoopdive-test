#!/bin/bash
set -euo pipefail
[[ "$(uname -s)" == Darwin && "$#" -ge 1 ]] || { echo "Use macOS with Xcode. Pass an absolute output directory." >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd -P)"
out="$1"
shift
upstream=no
smoke=yes
for flag in "$@"; do
  case "$flag" in
    --upstream) upstream=yes ;;
    --build-only) smoke=no ;;
    *) echo "Unknown iOS build option $flag" >&2; exit 1 ;;
  esac
done
[[ "$out" == /* && ! -e "$out" ]] || { echo "Choose a new absolute output path."; exit 1; }
mkdir "$out"
work="$(mktemp -d)"
device=''
cleanup() {
  if [[ -n "$device" ]]; then
    xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
    xcrun simctl delete "$device" || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT
cp -R "$here"/. "$work/"
cd "$work"
cc -std=c11 -Wall -Wextra -Werror -O2 App/Motion.c tests/motion.c -lm -o "$work/motion"
"$work/motion"
cc -std=c11 -Wall -Wextra -Werror -O2 -c App/Motion.c -o "$work/Motion.o"
check_preview() {
  swiftc -parse-as-library -D DEBUG -D GLINT_HOST_CHECK -import-objc-header App/Motion.h \
    "$@" App/Pacing.swift App/PreviewGate.swift App/SimulationCheck.swift \
    "$work/Motion.o" -o "$work/simulation-check"
  "$work/simulation-check"
}
check_preview > "$out/host-checks.json"
swiftc -parse-as-library App/Pacing.swift tests/PacingTest.swift -o "$work/pace"
"$work/pace"
defines='DEBUG'
if [[ "$upstream" == yes ]]; then
  python3 -B prepare.py App/Imported.swift
  swiftc -parse-as-library -D USE_UPSTREAM_PACE App/Pacing.swift App/Imported.swift tests/PacingTest.swift -o "$work/imported"
  "$work/imported"
  check_preview -D USE_UPSTREAM_PACE App/Imported.swift > "$work/imported-checks.json"
  cmp "$out/host-checks.json" "$work/imported-checks.json"
  defines='DEBUG USE_UPSTREAM_PACE'
fi
xcodegen generate --spec project.yml
build() {
  xcodebuild -project SwoopDive.xcodeproj -scheme SwoopDive -configuration Debug \
    -destination "generic/platform=$1" -derivedDataPath "$work/Derived" \
    "SWIFT_ACTIVE_COMPILATION_CONDITIONS=$defines" CODE_SIGNING_ALLOWED=NO build
}
build iOS
build 'iOS Simulator'
product="$work/Derived/Build/Products"
app="$product/Debug-iphonesimulator/SwoopDive.app"
id=org.glintmotion.lab.iosdev
for platform in iphoneos iphonesimulator; do
  bundle="$product/Debug-$platform/SwoopDive.app"
  test -x "$bundle/SwoopDive"
  plutil -lint "$bundle/Info.plist"
  [[ "$(plutil -extract CFBundleIdentifier raw -o - "$bundle/Info.plist")" == "$id" ]]
  [[ "$(plutil -extract DTPlatformName raw -o - "$bundle/Info.plist")" == "$platform" ]]
  cmp LICENSE "$bundle/LICENSE"
  cmp NOTICE "$bundle/NOTICE"
  for permission in Camera Microphone SpeechRecognition; do
    plutil -extract "NS${permission}UsageDescription" raw -o - "$bundle/Info.plist"
  done
done
for library in "$app"/*.dylib; do
  if [[ -f "$library" ]]; then codesign --force --sign - --timestamp=none "$library"; fi
done
codesign --force --sign - --timestamp=none "$app"
package() {
  local bundle="$1" name="$2" target="$work/restore/$2"
  mkdir -p "$target"
  ditto -c -k --norsrc --keepParent "$bundle" "$out/$name.zip"
  ditto -x -k "$out/$name.zip" "$target"
  test -x "$target/SwoopDive.app/SwoopDive"
  diff -qr "$bundle" "$target/SwoopDive.app"
}
package "$app" SwoopDive-simulator
package "$product/Debug-iphoneos/SwoopDive.app" SwoopDive-device-unsigned
app="$work/restore/SwoopDive-simulator/SwoopDive.app"
codesign --verify --strict --deep --all-architectures "$app"
(cd "$out" && shasum -a 256 *.zip > SHA256SUMS && shasum -a 256 -c SHA256SUMS)
if [[ "$smoke" == no ]]; then
  printf 'Both iOS bundles built and restored\nSimulator launch skipped (--build-only)\nFlags %s\nNo device, camera, mic or model test\n' "$defines" | tee "$out/results.txt"
  exit 0
fi
runtime=$(xcrun simctl list runtimes -j | python3 -c 'import json,sys
r=[x for x in json.load(sys.stdin)["runtimes"] if x["isAvailable"] and ".iOS-" in x["identifier"] and int(x["version"].split(".")[0])>=17]
if not r: raise SystemExit("Simulator launch requires an installed iOS 17 or newer simulator runtime.")
print(max(r,key=lambda x:tuple(map(int,x["version"].split("."))))["identifier"])')
device=$(xcrun simctl create "SwoopDiveSmoke-$$" com.apple.CoreSimulator.SimDeviceType.iPhone-15 "$runtime")
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
xcrun simctl launch "$device" "$id" --smoke
container=$(xcrun simctl get_app_container "$device" "$id" data)
for attempt in {1..30}; do
  [[ -f "$container/tmp/glint-launch-ok" ]] && break
  sleep 1
done
grep -qx 'idle' "$container/tmp/glint-launch-ok"
python3 -B - "$out/host-checks.json" "$container/tmp/glint-checks.json" "$out/simulator-checks.json" <<'PY'
import json, sys
from pathlib import Path
host, simulator, output = map(Path, sys.argv[1:])
expected = json.loads(host.read_text())
actual = json.loads(simulator.read_text())
if (len(expected) != 20 or actual != dict(expected, idleStop=True, previewStop=True)
        or not all(v is True for v in actual.values())):
    raise SystemExit("Simulator and host motion checks disagree or Stop failed")
output.write_text(json.dumps(actual, indent=2, sort_keys=True) + "\n")
print("Verified 20 Swift/C fixture checks and idle and preview Stop in the simulator")
PY
xcrun simctl io "$device" screenshot "$out/SwoopDive-simulator.png"
printf 'Simulator launch passed\nRuntime %s\nFlags %s\n20 synthetic checks and both Stop checks passed\nNo device, camera, mic or model test\n' "$runtime" "$defines" > "$out/results.txt"
