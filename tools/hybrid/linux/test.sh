#!/bin/bash
# Open a new local X server with no shared clipboard, windows or hardware.
set -euo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd -P)"
bin="$(realpath "$1")"
[[ -x "$bin" && "$(uname -s)" = Linux && "$(id -u)" -ne 0 ]]
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
node="$(command -v node)"
export HOME="$scratch"
export XDG_RUNTIME_DIR="$scratch/runtime"
mkdir -m 700 "$XDG_RUNTIME_DIR"
timeout 80 env -i HOME="$HOME" LANG=C.UTF-8 XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR" PATH=/usr/bin:/bin \
  SWOOPDIVE_LAB=private-xvfb XDG_SESSION_TYPE=x11 \
  xvfb-run -a -s '-screen 0 1024x640x24 -nolisten tcp -noreset' \
  dbus-run-session -- "$node" "$here/window.cjs" "$bin"
