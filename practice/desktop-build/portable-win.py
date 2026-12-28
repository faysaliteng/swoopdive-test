#!/usr/bin/env python3
"""Verify Linux-hosted Windows x64 stage and create an install-free ZIP.
Only validates package contents. Execute verify.cjs on a native Windows runner separately.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ELECTRON_SHA256 = '995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3'
FOLDER = 'Glint-Motion-Lab-win-x64'
HELP = """Glint Motion Lab for Windows x64
Independent development build based on SwoopDive 0.14.1

Extract the entire folder first. Keep the resources and DLLs beside
glint-motion-lab.exe. Launch glint-motion-lab.exe from the extracted
folder as your normal user. Neither installation nor elevation is needed.

This unsigned development archive was checked on Linux. It has not
been run on Windows. The original Electron executable has not been
modified. The helper uses Windows PowerShell and C# at runtime.
If your organization's policy blocks the helper, leave the policy in place.

Select Motion vision, then Start practice. To share real screen
content, choose the source in the app and review its permissions.
Voice models are downloaded separately. Review what your AI provider
can see before sharing content or enabling desktop actions.

The application may save settings, models and history in your Windows
profile. Removing the extracted directory leaves profile data intact.
Desktop updates require a new archive. See resources/app/LICENSE.md,
resources/app/TRADEMARKS.md and resources/app/app/licenses for notices.
"""


def check(condition, why):
    if not condition:
        raise SystemExit(why)


def digest(stream):
    h = hashlib.sha256()
    for part in iter(lambda: stream.read(1024 * 1024), b''):
        h.update(part)
    return h.hexdigest()


def sha(path):
    with path.open('rb') as f:
        return digest(f)


def official_runtime(stage, release):
    check(sha(release) == ELECTRON_SHA256, 'Electron archive checksum does not match 45.8.2 win32 x64')
    with ZipFile(release) as z:
        for entry in z.infolist():
            if entry.is_dir() or entry.filename == 'resources/default_app.asar':
                continue
            target = stage / ('glint-motion-lab.exe' if entry.filename == 'electron.exe' else entry.filename)
            with z.open(entry) as f:
                check(digest(f) == sha(target), f'Runtime mismatch: {entry.filename}')


def windows_imports(binary):
    info = subprocess.check_output(['objdump', '-p', binary], text=True, errors='replace',
                                   env={**os.environ, 'LC_ALL': 'C'})
    check('file format pei-x86-64' in info, f'Expected Windows x64 binary: {binary}')
    libs = set(re.findall(r'dll name:\s+(\S+)', info.lower()))
    check(libs, f'No imports identified for {binary}')
    return libs


def verify_stage(root, electron_archive):
    files = sorted(root.rglob('*'))
    check(not any(p.is_symlink() for p in files), 'Unexpected symlink')
    files = [f for f in files if f.is_file()]
    names = [f.relative_to(root).as_posix().casefold() for f in files]
    check(len(set(names)) == len(names), 'Windows filename collision')
    check('resources/default_app.asar' not in names and 'resources/app.asar' not in names, 'Conflicting Electron entry point')
    official_runtime(root, electron_archive)
    app = root / 'resources/app'
    package = json.loads((app / 'package.json').read_text(encoding='utf-8'))
    check(package['name'] == 'glint-motion-lab' and package['main'] == 'app/main.js', 'Unexpected entry point')
    for rel in ['app/main.js', 'app/preload.js', 'app/lib/display-share.js', 'app/ui/index.html',
                'app/ui/vision-api.js', 'app/ui/motion.js', 'app/ui/motion.css', 'src/motion-eye.js',
                'src/assignment.js', 'native/computer-helper-win/AkronUiaHelper.ps1',
                'native/computer-helper-win/AkronWinHelper.cs', 'app/licenses/sherpa-onnx.txt',
                'app/licenses/onnxruntime.txt', 'LICENSE.md', 'TRADEMARKS.md']:
        check((app / rel).is_file(), 'Missing app asset ' + rel)
    for page in (app / 'app/ui').glob('*.html'):
        for rel in re.findall(r"""<(?:script|link)\b[^>]*\b(?:src|href)=["']([^"'?#]+)""", page.read_text(encoding='utf-8'), re.I):
            check((page.parent / rel).is_file(), f'Missing local dependency of {page.name}: {rel}')
    imports = {f.name.lower(): windows_imports(f) for f in files if f.suffix.lower() in ('.dll', '.exe', '.node')}
    check('sherpa-onnx-c-api.dll' in imports['sherpa-onnx.node'] and
          'onnxruntime.dll' in imports['sherpa-onnx-c-api.dll'] and 'onnxruntime.dll' in imports,
          'Native speech imports are incomplete')
    print('Verified Electron files, app layout and', len(imports), 'Windows x64 PE import tables', flush=True)
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', type=Path)
    parser.add_argument('electron_archive', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    root, out = args.stage.resolve(), args.output.resolve()
    check(root not in out.parents and out.suffix == '.zip', 'Place the ZIP outside the stage')
    files = verify_stage(root, args.electron_archive)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as temp:
        path = Path(temp) / out.name
        with ZipFile(path, mode='w', compression=ZIP_DEFLATED, compresslevel=6) as archive:
            archive.writestr(FOLDER + '/START-HERE.txt', HELP.replace('\n', '\r\n'))
            for f in files:
                archive.write(f, FOLDER + '/' + f.relative_to(root).as_posix())
        with ZipFile(path) as archive:
            check(len(archive.namelist()) == len(files) + 1 and archive.testzip() is None, 'Archive CRC failure')
        path.replace(out)
    print(sha(out), out, out.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
