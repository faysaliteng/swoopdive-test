#!/bin/sh
# Package an already staged application. No root, network, post-install scripts or privilege changes.
set -eu
umask 022
if [ "$#" -ne 2 ]; then
  echo "Usage: sh deb.sh electron-stage output.deb" >&2
  exit 2
fi
stage=$(realpath "$1")
out=$(realpath -m "$2")
name=glint-motion-lab
version=0.14.1-2
app="$stage/resources/app"
test -x "$stage/$name"
test -x "$app/build/computer-helper-linux/x64/akron-linux-helper"
test -f "$app/node_modules/sherpa-onnx-linux-x64/sherpa-onnx.node"
test -f "$app/app/icons/icon.png"
test -f "$app/app/ui/index.html"
test -f "$app/src/motion-eye.js"
test -f "$app/src/assignment.js"
test -f "$app/app/licenses/go.txt"
test -f "$app/LICENSE.md"
test ! -e "$stage/resources/default_app.asar"
test "$(cat "$stage/version")" = 45.8.2
grep -q '"version": "0.14.1"' "$app/package.json"
test -z "$(find "$stage" ! -type d ! -type f -print -quit)"
test -z "$(find "$stage" -perm /6000 -print -quit)"
case "$out" in
  "$stage"/*) echo 'Output must be outside stage' >&2; exit 2;;
  *.deb) ;;
  *) echo 'Specify a .deb destination' >&2; exit 2;;
esac
mkdir -p "$(dirname "$out")"
work=$(mktemp -d "$(dirname "$out")/.glint-build-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
payload=$work/root
opt="$payload/opt/$name"
mkdir -p "$payload/DEBIAN" "$opt" "$payload/usr/bin" "$payload/usr/share/applications"
cp -a "$stage/." "$opt/"
find "$opt" -type d -exec chmod 0755 {} +
find "$opt" -type f -perm /111 -exec chmod 0755 {} +
find "$opt" -type f ! -perm /111 -exec chmod 0644 {} +
# Use Chromium's built-in OS sandbox on systems that permit unprivileged user namespaces.
# Never install a setuid helper or disable Chromium's sandbox.
cat > "$payload/usr/bin/$name" <<'EOF'
#!/bin/sh
exec /opt/glint-motion-lab/glint-motion-lab "$@"
EOF
chmod 0755 "$payload/usr/bin/$name"
cat > "$payload/usr/share/applications/$name.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Version=1.0
Name=Glint Motion Lab
GenericName=Desktop Assistant
Comment=Practice moving object tracking and use a desktop assistant with voice input
Exec=/usr/bin/glint-motion-lab
TryExec=/usr/bin/glint-motion-lab
Icon=glint-motion-lab
Terminal=false
Categories=Utility;Accessibility;
StartupNotify=true
EOF
install -Dm644 "$app/app/icons/icon.png" "$payload/usr/share/icons/hicolor/256x256/apps/$name.png"
install -Dm644 "$app/LICENSE.md" "$payload/usr/share/doc/$name/copyright"
install -Dm644 "$app/TRADEMARKS.md" "$payload/usr/share/doc/$name/TRADEMARKS.md"
cat > "$payload/DEBIAN/control" <<EOF
Package: $name
Version: $version
Section: utils
Priority: optional
Architecture: amd64
Maintainer: Glint Motion Lab development build <build@example.invalid>
Installed-Size: $(du -sk "$payload/opt" "$payload/usr" | awk '{s += $1} END {print s}')
Depends: libc6 (>= 2.28), libgcc-s1, libstdc++6, libasound2t64 | libasound2, libatk-bridge2.0-0t64 | libatk-bridge2.0-0, libatk1.0-0t64 | libatk1.0-0, libatspi2.0-0t64 | libatspi2.0-0, libatomic1, libcairo2, libcups2t64 | libcups2, libdbus-1-3, libexpat1, libgbm1, libglib2.0-0t64 | libglib2.0-0, libgtk-3-0t64 | libgtk-3-0, libnspr4, libnss3, libpango-1.0-0, libudev1, libx11-6, libxcb1, libxcomposite1, libxdamage1, libxext6, libxfixes3, libxkbcommon0, libxrandr2
Recommends: xdg-utils, libnotify4, libsecret-1-0, python3, python3-pyatspi, tesseract-ocr, xwayland
Description: Independent desktop assistant and motion practice lab
 Built on SwoopDive. Includes Electron, a Linux helper and the local
 speech runtime. Voice models download separately. Requires a graphical
 desktop with Chromium sandbox support and a normal non-root account.
EOF
dpkg-deb --root-owner-group -Zxz -z4 --threads-max=2 --build "$payload" "$work/package.deb"
dpkg-deb --field "$work/package.deb" Package Version Architecture Installed-Size
mv -f -- "$work/package.deb" "$out"
sha256sum "$out"
