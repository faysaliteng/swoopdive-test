#!/usr/bin/env bash
# From the transferred clone only. All Gradle work is in a private copy.
set -euo pipefail
umask 077
[[ $# == 1 && "$1" == /* && ! -e "$1" && ! -L "$1" ]] || {
  echo "Pass a fresh absolute output directory" >&2
  exit 2
}
here=$(cd "$(dirname "$0")" && pwd -P)
root=$(cd "$here/../../.." && pwd -P)
sdk=${ANDROID_HOME:?Set ANDROID_HOME}
[[ -f "$sdk/platforms/android-36/android.jar" && -x "$sdk/cmdline-tools/latest/bin/apkanalyzer" &&
   -x "$sdk/build-tools/36.0.0/apksigner" ]] || { echo "SDK 36, build tools 36.0.0 and cmdline-tools/latest required" >&2; exit 2; }
command -v javac >/dev/null || { echo "Install JDK 21" >&2; exit 2; }
mkdir -- "$1"
out=$(cd "$1" && pwd -P)
tmp=$(mktemp -d "$out/.build.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
python3 -B "$here/android_build.py" stage "$root/android" "$tmp/project"
# Neither the owner key nor an existing user Gradle init script or debug signing key is used.
export ANDROID_USER_HOME="$tmp/android" GRADLE_USER_HOME="$tmp/gradle" HOME="$tmp/home"
mkdir -p "$ANDROID_USER_HOME" "$GRADLE_USER_HOME" "$HOME"
unset SWOOPDIVE_TEST_URL SWOOPDIVE_TEST_MODEL SWOOPDIVE_TEST_KEY
(
  cd "$tmp/project"
  bash ./gradlew --no-daemon --no-build-cache --console=plain \
    :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest
)
python3 -B "$here/android_build.py" verify "$tmp/project" "$sdk" "$out"
(cd "$out/public"; sha256sum --check SHA256SUMS)
