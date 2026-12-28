# Glint Motion Lab desktop build

This is an independent development build of SwoopDive 0.14.1. The stage script uses a distinct application ID, display name, user profile and icons. It disables migration from earlier profiles and the upstream desktop updater. It preserves internal protocol names and voice phrases for compatibility. The standard Electron runtime lacks the optional native pointer extension, so this edition uses the upstream fallback. Reinstall for future updates.

## Build on Debian Linux x86-64

Use a fresh source checkout and a separate build directory. Install Node and npm, Go 1.26.12, Python 3.10+, Inkscape, curl, unzip, and dpkg 1.21.17+. Review the release checksums and run the following from the repository root. Dependency downloads require network access. No administrator privileges are needed to package the application.

```sh
set -eu
node practice/build-vision.js
build=$(mktemp -d)
stage=$build/electron
url=https://github.com/electron/electron/releases/download/v45.8.2
curl -fL "$url/electron-v45.8.2-linux-x64.zip" -o "$build/electron.zip"
echo "fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3  $build/electron.zip" | sha256sum -c -
unzip -q "$build/electron.zip" -d "$stage"
npm ci --ignore-scripts --no-audit --no-fund
mkdir -p "$stage/resources/app"
cp app/package.json app/package-lock.json "$stage/resources/app/"
(cd "$stage/resources/app" && npm ci --ignore-scripts --no-audit --no-fund)
bash scripts/build-helper-linux.sh x64
npm ci --prefix practice/desktop-build/vision --ignore-scripts --no-audit --no-fund
python3 practice/desktop-build/stage.py --target linux --arch x64 --stage "$stage" \
  --helper build/computer-helper-linux/x64/akron-linux-helper \
  --go-root "$(go env GOROOT)" --go-cache "$(go env GOMODCACHE)"
python3 practice/desktop-build/vision/install.py "$stage/resources/app" practice/desktop-build/vision/node_modules linux
ELECTRON_RUN_AS_NODE=1 "$stage/glint-motion-lab" practice/desktop-build/verify.cjs "$stage/resources/app"
sh practice/desktop-build/deb.sh "$stage" "$build/glint-motion-lab_0.14.1-2_amd64.deb"
dpkg-deb --info "$build/glint-motion-lab_0.14.1-2_amd64.deb"
```

The package includes Electron, its Chromium notices, JS runtime dependencies, Go helper and notices, and native Sherpa ONNX bindings. Speech recognition and synthesis models are separate downloads. The unsigned development package contains no installation scripts. Inspect its files with `dpkg-deb --contents`. Install using your distribution's package manager and open Glint Motion Lab from the desktop menu or run `glint-motion-lab` as a normal user. To uninstall use `sudo apt remove glint-motion-lab`. Application data remains in your user profile.

The verification script checks module loading, helper placement and local renderer dependencies. It does not prove a graphical launch, speech recognition, desktop permissions, or a working model connection. Test manually on a graphical desktop with Chromium sandbox support. Check a denied microphone request, grant and revoke access, verify the device indicator turns off, then inspect a moving test scene and pause it. Leave the sandbox enabled. A host denying local sockets or unprivileged user namespaces may block launch.

## Windows x64 ZIP from a Linux host

Use the Linux prerequisites above, npm 11 and GNU binutils. The build targets Windows by selecting the corresponding prebuilt native dependencies from the npm lockfile. No Windows executable is run during this process. Use a new scratch directory for each build.

```sh
set -eu
node practice/build-vision.js
npm ci --ignore-scripts --no-audit --no-fund
build=$(mktemp -d)
stage=$build/windows
url=https://github.com/electron/electron/releases/download/v45.8.2
curl -fL "$url/electron-v45.8.2-win32-x64.zip" -o "$build/electron.zip"
echo "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3  $build/electron.zip" | sha256sum -c -
unzip -q "$build/electron.zip" -d "$stage"
mkdir -p "$stage/resources/app"
cp app/package.json app/package-lock.json "$stage/resources/app/"
(cd "$stage/resources/app" && npm ci --os=win32 --cpu=x64 --ignore-scripts --no-fund --no-audit)
python3 practice/desktop-build/stage.py --stage "$stage" --target win32 --arch x64
npm ci --prefix practice/desktop-build/vision --ignore-scripts --no-audit --no-fund
python3 practice/desktop-build/vision/install.py "$stage/resources/app" practice/desktop-build/vision/node_modules win32
python3 practice/desktop-build/portable-win.py "$stage" "$build/electron.zip" "$build/Glint-Motion-Lab-win-x64.zip"
```

The ZIP builder verifies that the Electron files match the official runtime, inspects 64-bit PE import tables, checks the speech DLL chain and renderer dependencies, and validates each archive entry with CRC. The ZIP is unsigned. Extract it before launching glint-motion-lab.exe. Settings and models can persist in the Windows user profile. On Windows test launch, native voice model loading, helper compilation and capture permissions before considering distribution.

## Native runner staging

These are unsigned development directories. Use native runners and a separate, checksum-verified Electron 45.8.2 archive for each OS and architecture. Extract to an empty stage directory, preserving macOS symlinks. Install the core dependencies at the repo root. Install the locked app dependencies with npm in the corresponding application directory.

| System | Application directory relative to stage | Arguments after stage.py |
| --- | --- | --- |
| Windows | resources/app | --stage STAGE --target win32 --arch x64 |
| macOS | Electron.app/Contents/Resources/app | --stage STAGE --target darwin --arch arm64 --helper build/computer-helper/akron-computer-helper |

On macOS run `bash scripts/build-helper.sh --release` first. App bundle edits invalidate prior signatures. Use your own Apple Developer identity and entitlements to sign nested components and the main application and complete notarization before distribution. The optional upstream macOS call audio driver is omitted. Windows uses the provided PowerShell and C# helper sources. Native signing and installer creation are separate. For either system, also check camera and microphone privacy prompts, desktop capture permissions, model downloads, shortcut handling and app exit before release.

## Windows x64 per-user installer

Prepare the Windows stage as described above, including any extra local vision dependencies. Use a fresh target directory whenever the dependency list changes. The ZIP step is optional for the installer. On Linux install NSIS 3.11 with the standard Unicode stubs and headers, ImageMagick 7, GNU binutils, and a full 7-Zip build that reads NSIS. Use a build path with simple filenames. Use the shell variables from the Windows build example.

```sh
python3 practice/desktop-build/setup-win.py "$stage" "$build/electron.zip" "$build/Glint-Motion-Lab-Setup-0.14.1-r6-x64.exe"
```

The installer includes all JavaScript and JSON files under src and providers, including local model data. The stage records SHA-256 digests for this code, index.js, the C# helper and its PowerShell launcher in practice/source-digests.json. The builder compares them with the checkout immediately before packaging. Restage after any source change. The installed runtime verifies the files against that manifest. Verify the installer's separately distributed SHA-256 before installing, since the embedded manifest alone cannot authenticate the publisher.

The compiler and inspector commands are makensis and 7z. Set SEVENZIP to the path of the 7z executable if necessary. The builder checks the official Electron archive and the app layout, compares installed files with the extracted installer payload by SHA-256, and checks the presence of the uninstaller and current-user manifest. Stock makensis requires writable temporary storage. When this workspace had no /tmp, the host-side compiler was built from NSIS 3.11 source using a temporary file in the writable build directory. The Windows installer stubs come from the Debian NSIS package. The bootstrapper is a 32-bit Unicode NSIS process installing a 64-bit application on AMD64 Windows.

Run Setup from a regular Windows account. The unsigned experimental build uses %LOCALAPPDATA%\Programs\GlintMotionLab-r6, adds Glint Motion Lab (r6) to Start and registers an entry in Settings → Apps → Installed apps. Exit the app from the tray before uninstalling. The uninstaller deletes the installed files by name and only removes empty directories. Profile files, models and files added by the user remain. Setup refuses to overwrite an existing installation. Uninstall r6 before installing a replacement. Never remove an unrelated folder to force an installation.

On a disposable native Windows x64 machine, verify cancellation, normal installation without elevation, Start launch, offline practice, microphone permission denial and grant, screen source confirmation, reinstallation refusal, uninstall with a locked executable, clean uninstall and a second installation. Confirm that a user-created file added under the installation directory survives uninstall. Compare methods on the actual target before treating this as a release build. Cross-building and archive inspection alone cannot verify those runtime behaviors.

## Diagnostics on native x64 Windows

Use standard 64-bit PowerShell 5.1+ in a disposable Windows account. Keep the account's normal execution policy, SmartScreen and endpoint controls in place. If the unsigned software is blocked, record that outcome. Neither administrator rights nor a policy change are required by the diagnostics. The script opens the ordinary installer only when you explicitly specify Setup and the expected SHA-256. It refuses an existing r6 installation, shortcut or destination in this mode. It never uninstalls software.

From the source root, use a trusted checksum from the accompanying checksums file and review the installer before proceeding. When the application is already installed, omit both Setup and ExpectedSha256.

```powershell
$Check = '.\practice\desktop-build\verify-windows.ps1'
$Setup = '.\Glint-Motion-Lab-Setup-0.14.1-r6-x64.exe'
$Digest = Read-Host 'Enter the expected SHA-256 for this setup'
& $Check -Setup $Setup -ExpectedSha256 $Digest -CompileHelper -HelperStartup
```

The installer also places the same checker under its practice folder. From an existing installation use the following command.

```powershell
$Check = Join-Path $env:LOCALAPPDATA 'Programs\GlintMotionLab-r6\resources\app\practice\verify-windows.ps1'
& $Check -CompileHelper -HelperStartup
```

With no options the checker verifies the current-user registration, installed paths, source digests, startup imports, native Sherpa binding and local UI assets. It does not run a model, play a game, open a practice window or start the Windows helper by default.

The optional HelperStartup check runs the installed AkronUiaHelper.ps1 through Windows PowerShell with the helper's version-only argument. This exercises real compilation, assembly loading and the C# entry point under the current script policy. The result in helper-startup.json includes the version and elapsed milliseconds. The helper must return the version from the installed source and exit within 60 seconds. This does not start its command server or test live capture, focus or permissions. If policy blocks loading a script, retain the error for review. Do not weaken policy to pass a check.

The optional VisionModel switch runs NanoDet on a synthetic blank frame. Arena runs offline practice trials. The Launch option also opens a temporary isolated practice window, verifies that the packaged renderer updates its rate and score for about three seconds, then stops it. The diagnostic window uses a dedicated temporary profile and has no preload bridge, microphone, camera, screen sharing, provider connection or ability to send desktop input. This checks the real installed Electron renderer in isolation. It does not exercise normal startup, device permissions or the task UI. Normal r6 launches use a separate profile in %APPDATA%\GlintMotionLab-r6. A reinstallation reuses that profile. Use a disposable account for manual launch tests.

The optional VisualDecision check generates ten square-target frames, encodes and decodes them through Electron's native PNG support and supplies packed RGB to the installed gameView interpreter. It verifies rightward tracking, an on-screen prediction for a simulated 40 ms delay, and the rejection of a separate 500 ms old sample. Actions go to a test callback. The results in decision-result.json describe a simulated clock and synthetic frames. This check cannot measure capture or input latency on the desktop.

The optional CompileHelper check uses the installed Windows PowerShell 5.1 compiler and the same references and compiler options as the Windows helper. It compiles the packaged source to a temporary library, checks compiler errors and removes that library without loading or executing it. It does not test a real capture or grant device permissions.

### Manual checks on an authorized Windows desktop

Use an empty practice window and a second harmless window. Close private content first. Full-display capture can include visible content outside the game window even when input is restricted to the foreground game. Keep the assistant controls visible and use a normal account with no elevated programs. Record the app release, helper version, Windows build, display scale, provider and exact result of each check.

1. Open Glint Motion Lab (r6) from Start. Confirm the profile is separate from earlier releases. Decline capture permission once, verify no input occurs and end that job.
2. For an intentional live test, approve only the practice window. Request observation of a visible moving object for a short interval with no clicking, typing or key presses. Confirm the tracked position follows it. Repeat after the voice session is already open.
3. If pointer testing is authorized, request only a short pointer follow inside the practice window with no clicks. Switch focus to the second harmless window. The action should stop without moving the pointer into the new window. Repeat with two windows of the same process and then minimize the target. Verify that focus alone does not restart a stopped program.
4. Repeat with a scaled display and a secondary monitor. If motion continues after focus loss, stop the job immediately, close the app and record the failure. A successful version or compile check cannot validate real focus handling.

### Optional recorded media

For optional recorded media tests, use a trusted local FFmpeg with Flite on PATH, the matching OpenCV vtest.avi sample and a prepared speech folder with Quick or Precise files plus Silero VAD. The video script verifies its expected file hash before decoding. The voice script uses generated speech, the installed recognizer and a recording service that replaces desktop effects. It reports errors separately from the recognition and dispatch audit. Missing media is never downloaded automatically.

```powershell
& $Check -Video 'C:\TestMedia\vtest.avi' -VoiceDirectory 'C:\TestMedia\voice' -VoiceModel quick
& $Check -VoiceDirectory 'C:\TestMedia\voice' -VoiceModel precise
```

A fresh folder under Windows temporary storage holds summary.json and per-test logs. Only requested checks can pass. If a check fails, the summary stays incomplete and preserves results obtained up to that point. Review diagnostic paths and logs before sharing them. The diagnostic helper was syntax-checked under PowerShell on Linux and its subprocess I/O was tested with a Linux Electron fixture. Windows behavior still requires a native run.
