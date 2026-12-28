#!/usr/bin/env python3
"""Stage a separate development application using an unpacked Electron distribution.
No signing, downloads, installation, system configuration or account migration.
"""
import argparse
import hashlib
import json
import os
import plistlib
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TITLE = 'Glint Motion Lab'
SLUG = 'glint-motion-lab'
IDENT = 'org.glintmotion.lab'
ELECTRON = '45.8.2'


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def copy(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.is_dir():
        shutil.copytree(src, dst, dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns('node_modules', '__pycache__', '*.log', '.env*', '.DS_Store'))
    else:
        if dst.is_file():
            dst.unlink()
        shutil.copy2(src, dst)


def edit(file, search, replacement, count=1):
    text = file.read_text(encoding='utf-8')
    require(text.count(search) == count, f"Expected {count} instances of {search!r} in {file}, review updated source")
    file.write_text(text.replace(search, replacement), encoding='utf-8')


def branding(app):
    main = app / 'main.js'
    # Never import credentials, history, or the update channel of the original distribution.
    # Electron now guards every screen property until the ready event, including extension probes.
    edit(main, 'quiet: screen.near && !mouse ? unasked : null,', 'quiet: null,')
    edit(main, "const sealedAs = testFile ? '' : require('./lib/moved').takeAlong(app.getPath('userData'));",
         "const sealedAs = '';")
    for file in (main, app / 'lib/mac-app.js'):
        edit(file, "com.akronlogic.swoopdive", IDENT, 2 if file == main else 1)
    edit(app / 'lib/linux.js', 'swoopdive.desktop', SLUG + '.desktop')
    upkeep = app / 'lib/upkeep.js'
    edit(upkeep, 'const packed = app.isPackaged;', 'const packed = false;')
    edit(upkeep, 'op(op, p) {', "op(op, p) { if (op !== 'repair') return { ...updates.state(), on: false, error: 'Use a new Glint Motion Lab installer for updates.' };")
    edit(upkeep, 'updates.begin();', '/* Independent development distribution. */')
    # Retain the original wake phrase, product compatibility text and programmatic identifiers.
    for file in [main, app / 'lib/linux.js', *list((app / 'ui').glob('*.html'))]:
        text = file.read_text(encoding='utf-8')
        text = re.sub(r'(?<!Hey )(?<![\w.])SwoopDive(?![\w.])', TITLE, text)
        file.write_text(text, encoding='utf-8')
    icon = app / 'ui/motion-logo.svg'
    copy(icon, app / 'ui/logo.svg')
    inkscape = shutil.which('inkscape')
    require(inkscape, 'Install Inkscape to render the application logo.')
    for name, size in [('icons/icon.png', 256), ('ui/tray.png', 32), ('ui/trayTemplate.png', 16), ('ui/trayTemplate@2x.png', 32)]:
        dst = app / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run([inkscape, str(icon), f'--export-width={size}', f'--export-filename={dst}'], check=True)


def source_digests(root):
    """Pin the engine, including JSON models, and the deployed Windows helper."""
    paths = [root / 'index.js', root / 'native/computer-helper-win/AkronWinHelper.cs',
             root / 'native/computer-helper-win/AkronUiaHelper.ps1']
    for folder in ['src', 'providers']:
        for item in sorted((root / folder).rglob('*')):
            parts = item.relative_to(root).parts
            if any(p in ('node_modules', '__pycache__') or p.startswith('.env') for p in parts):
                continue
            if item.is_file() and item.suffix.lower() in ('.js', '.json'):
                paths.append(item)
    result = {}
    for item in paths:
        require(item.is_file() and not item.is_symlink(), 'Missing or linked source ' + str(item))
        if item.suffix.lower() == '.json':
            json.loads(item.read_text(encoding='utf-8-sig'))
        result[item.relative_to(root).as_posix()] = hashlib.sha256(item.read_bytes()).hexdigest()
    return result


def windows_diagnostics(dest):
    # Diagnostics are explicit, local and independent of the normal app profile.
    checks = dest / 'practice'
    here = Path(__file__).resolve().parent
    for name in ['verify.cjs', 'check-window.cjs', 'check-decision.cjs', 'check-compile.ps1', 'check-helper.cjs', 'check-renderer.js', 'check-vision.cjs', 'verify-windows.ps1']:
        copy(here / name, checks / name)
    digests = source_digests(ROOT)
    require(digests == source_digests(dest), 'Windows stage source differs from the checkout')
    (checks / 'source-digests.json').write_text(json.dumps(digests, indent=2) + '\n', encoding='utf-8')
    for name in ['voice-bench.js', 'voice-native.js', 'voice-native-audit.js', 'video-model.js', 'arena-pilot.js', 'windows-microphone.html']:
        copy(ROOT / 'practice' / name, checks / name)
    page = (dest / 'app/ui/index.html').read_text(encoding='utf-8')
    body = page.split('<section id="motion" hidden>', 1)[1].split('</section>', 1)[0]
    require('id="eye-play"' in body, 'Missing practice renderer')
    (checks / 'window-check.html').write_text("""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:">
<title>Glint Motion Lab | Renderer diagnostics</title>
<link rel="stylesheet" href="../app/ui/style.css"><link rel="stylesheet" href="../app/ui/motion.css">
</head><body><main inert><section id="motion">""" + body + """</section></main>
<script src="check-renderer.js"></script><script src="../app/ui/vision-api.js"></script>
<script src="../app/ui/motion.js"></script></body></html>""", encoding='utf-8')
    main = dest / 'app/main.js'
    edit(main, "const fs = require('fs');", """if (process.argv.includes('--glint-verify-window')) {
  require('../practice/check-window.cjs');
  return;
}
if (process.argv.includes('--glint-verify-decision')) {
  require('../practice/check-decision.cjs').launch();
  return;
}
const fs = require('fs');
const glintProfile = require('node:path').join(app.getPath('appData'), 'GlintMotionLab-r6');
fs.mkdirSync(glintProfile, { recursive: true });
app.setPath('userData', glintProfile);
app.setPath('sessionData', glintProfile);""")
    edit(main, IDENT, IDENT + '.r6', 2)


def linux(args, dest):
    helper = args.helper
    with helper.open('rb') as stream:
        elf = stream.read(20)
    require(elf[:6] == b'\x7fELF\x02\x01' and int.from_bytes(elf[18:20], 'little') ==
            {'x64': 62, 'arm64': 183}[args.arch], 'Wrong Linux helper binary for target')
    slot = dest / 'build/computer-helper-linux' / args.arch / 'akron-linux-helper'
    copy(helper, slot)
    slot.chmod(0o755)
    rel = 'native/computer-helper-linux/akron_atspi.py'
    copy(ROOT / rel, dest / rel)
    notice = dest / 'app/licenses'
    copy(args.go_root / 'LICENSE', notice / 'go.txt')
    go_mod = ROOT / 'native/computer-helper-linux/helper/go.mod'
    for module, version in re.findall(r'^\s*([\w.\-/]+) (v\S+)', go_mod.read_text(), re.M):
        copy(args.go_cache / (module + '@' + version) / 'LICENSE',
             notice / (module.replace('/', '-') + '-' + version + '.txt'))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--stage', type=Path, required=True, help='Unpacked Electron directory outside this checkout')
    p.add_argument('--target', choices=('linux', 'win32', 'darwin'), required=True)
    p.add_argument('--arch', choices=('x64', 'arm64'), required=True)
    p.add_argument('--helper', type=Path)
    p.add_argument('--go-root', type=Path)
    p.add_argument('--go-cache', type=Path)
    args = p.parse_args()
    stage = args.stage.resolve()
    require(ROOT not in [stage, *stage.parents] and stage not in ROOT.parents, 'Use a separate scratch directory.')
    require((stage / 'version').read_text().strip().lstrip('v') == ELECTRON, 'Unexpected Electron version')
    mac = args.target == 'darwin'
    resources = stage / ('Electron.app/Contents/Resources' if mac else 'resources')
    dest = resources / 'app'
    require(resources.resolve() == resources and not dest.is_symlink(), 'Use a real directory')
    modules = dest / 'node_modules'
    platform = 'win' if args.target == 'win32' else args.target
    dep = 'sherpa-onnx-' + platform + '-' + args.arch
    for node in ['sherpa-onnx-node', dep]:
        meta = json.loads((modules / node / 'package.json').read_text())
        lock = json.loads((ROOT / 'app/package-lock.json').read_text())
        require(meta['version'] == lock['packages']['node_modules/' + node]['version'], 'Incorrect dependency ' + node)
    require(not any(x.is_symlink() for x in dest.rglob('*')), 'Stage must not contain symlinked application files')
    require(not (resources / 'app.asar').exists(), 'Refuse to overwrite an existing Electron app')
    if args.target != 'win32':
        require(args.helper and args.helper.is_file(), 'Provide --helper for this target')
    if args.target == 'linux':
        require(args.go_root and args.go_cache, 'Specify --go-root and --go-cache to include native license notices.')
    # Keep the upstream repo layout: the main process and the worker processes resolve ../../src.
    for rel in ['index.js', 'src', 'providers', 'guides', 'bin', 'LICENSE.md', 'TRADEMARKS.md',
                'app/main.js', 'app/preload.js', 'app/call', 'app/lib', 'app/ui', 'app/licenses',
                'node_modules/pngjs', 'node_modules/ws']:
        copy(ROOT / rel, dest / rel)
    package = json.loads((ROOT / 'app/package.json').read_text())
    package.update(name=SLUG, productName=TITLE, main='app/main.js', desktopName=SLUG + '.desktop',
                   author='Independent development build', description='Desktop assistant and motion practice lab')
    package.pop('homepage', None)
    package['dependencies'].update(json.loads((ROOT / 'package.json').read_text())['dependencies'])
    (dest / 'package.json').write_text(json.dumps(package, indent=2) + '\n', encoding='utf-8')
    (dest / 'package-lock.json').unlink(missing_ok=True)
    branding(dest / 'app')
    if args.target == 'linux':
        linux(args, dest)
    if args.target == 'win32':
        copy(ROOT / 'native/computer-helper-win', dest / 'native/computer-helper-win')
        windows_diagnostics(dest)
    if mac:
        copy(args.helper, dest / 'build/computer-helper/akron-computer-helper')
        path = resources.parent / 'Info.plist'
        plist = plistlib.loads(path.read_bytes())
        plist.update(CFBundleName=TITLE, CFBundleDisplayName=TITLE, CFBundleIdentifier=IDENT,
                     CFBundleShortVersionString=package['version'], CFBundleVersion=package['version'],
                     NSMicrophoneUsageDescription='Use your microphone for voice commands when enabled.',
                     NSCameraUsageDescription='Use your camera when you opt into camera input.',
                     NSAppleEventsUsageDescription='Interact with applications for approved tasks.')
        path.write_bytes(plistlib.dumps(plist))
    else:
        ext = '.exe' if args.target == 'win32' else ''
        exe = stage / ('electron' + ext)
        final = stage / (SLUG + ext)
        if exe.is_file():
            require(not final.exists(), 'Conflicting executable paths')
            exe.rename(final)
        require(final.is_file(), 'Missing Electron executable')
    (resources / 'default_app.asar').unlink(missing_ok=True)
    print(f'{TITLE} {package["version"]} {args.target}/{args.arch} in {stage}')


if __name__ == '__main__':
    main()
