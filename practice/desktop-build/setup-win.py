#!/usr/bin/env python3
"""Package a verified Windows x64 stage as a current-user NSIS installer on Linux."""
import argparse
import json
import os
import re
import runpy
import shutil
import subprocess
import tempfile
import struct
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
portable = runpy.run_path(str(HERE / 'portable-win.py'))
check, sha = portable['check'], portable['sha']


def generate(paths, work):
    """Generate install and removal manifests. Never recursively delete a directory."""
    ins, remove = [], []
    dirs = set()
    last = None
    for name, path in sorted(paths.items()):
        check(re.fullmatch(r'[A-Za-z0-9_. /+()@~-]+', name) and
              all(not x.endswith(('.', ' ')) for x in Path(name).parts),
              f'Unsafe source name for installer: {name}')
        check(not re.search(r'["$\r\n]', str(path)), 'Build in a simple directory')
        rel = Path(name)
        folder = str(rel.parent).replace('/', '\\')
        target = '$INSTDIR' + ('' if folder == '.' else '\\' + folder)
        if target != last:
            ins.append(f'SetOutPath "{target}"')
            last = target
        ins.append(f'File "{path}"')
        dirs.update(str(p).replace('/', '\\') for p in rel.parents if str(p) != '.')
        if name != 'glint-motion-lab.exe':
            remove.append(f'Delete "{target}\\{rel.name}"')
    remove.append('IfErrors locked')
    for folder in sorted(dirs, key=lambda s: (-s.count('\\'), s)):
        remove.append(f'RMDir "$INSTDIR\\{folder}"')
    # An unowned file can keep a directory alive. Leave such files in place.
    remove.append('ClearErrors')
    for name, lines in [('install-files', ins), ('remove-files', remove)]:
        (work / (name+'.nsh')).write_text('\n'.join(lines)+'\n', encoding='utf-8')


def verify(setup, paths, work):
    extract = work / 'extracted'
    tool = os.environ.get('SEVENZIP', '7z')
    subprocess.run([tool, 'x', '-y', '-o'+str(extract), str(setup)], check=True, stdout=subprocess.DEVNULL)
    pe = subprocess.check_output(['objdump', '-p', str(setup)], text=True, errors='replace')
    check('Windows GUI' in pe, 'No installer PE GUI header')
    with setup.open('rb') as stream:
        manifest = stream.read(2*1024*1024)
    check(b'level="asInvoker"' in manifest, 'No current-user manifest')
    missing = []
    for name, path in paths.items():
        f = extract / name
        if not f.is_file() or sha(f) != sha(path):
            missing.append(name)
    check(not missing, f'{len(missing)} missing or changed files in setup: {missing[:4]}')
    files = set(f.relative_to(extract).as_posix() for f in extract.rglob('*') if f.is_file())
    other = sorted(x for x in files - set(paths) if not x.startswith('$PLUGINSDIR/'))
    # 7-Zip omits the generated uninstaller for some NSIS Unicode streams.
    # Verify its actual embedded header and command strings independently.
    check(other in ([], ['Uninstall.exe']), f'Unexpected installer files: {other[:6]}')
    magic = bytes.fromhex('efbeadde') + b'NullsoftInst'
    with setup.open('rb') as stream:
        start = stream.read(1024*1024).find(magic) - 4
        check(start >= 0, 'Missing NSIS header')
        stream.seek(start+28)
        end = setup.stat().st_size - 4  # final CRC
        tail = b''
        while stream.tell() < end:
            length, = struct.unpack('<I', stream.read(4))
            size = length & 0x7fffffff
            check(stream.tell()+size <= end, 'Invalid NSIS block length')
            if stream.tell()+size == end:
                tail = stream.read(size)
                if length >> 31:
                    tail = zlib.decompress(tail, -15)
                break
            stream.seek(size, 1)
    pos = 0
    check(tail[4:20] == magic, 'Missing embedded NSIS uninstaller')
    flags, = struct.unpack_from('<I', tail, pos)
    size, total, encoded = struct.unpack_from('<III', tail, pos+20)
    check((flags & 1) == 1 and total <= len(tail) - pos, 'Invalid uninstaller header')
    command = tail[pos+32:pos+32+(encoded & 0x7fffffff)]
    if encoded >> 31:
        command = zlib.decompress(command, -15)
    check(len(command) == size and all(k.encode('utf-16le') in command
          for k in ['GlintMotionLab-r6', 'glint-motion-lab.exe']), 'Invalid uninstall commands')
    print(f'Verified current-user PE manifest and {len(paths)} payloads against the stage. '
          'Uninstaller present. Windows execution untested.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('stage', 'electron_archive', 'output'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    root, out = args.stage.resolve(), args.output.resolve()
    check(root not in out.parents and out.suffix == '.exe', 'Place the EXE outside the stage')
    files = portable['verify_stage'](root, args.electron_archive)
    runtime = root / 'resources/app'
    stage = runpy.run_path(str(HERE / 'stage.py'))
    pinned = json.loads((runtime / 'practice/source-digests.json').read_text(encoding='utf-8'))
    check(pinned == stage['source_digests'](stage['ROOT']) == stage['source_digests'](runtime),
          'The engine, JSON models or Windows helper changed after staging. Stage the current source again.')
    print('Verified', len(pinned), 'engine, model and Windows helper files against the checkout')
    for name in ['practice/verify-windows.ps1','practice/verify.cjs','practice/window-check.html',
                 'practice/check-vision.cjs','practice/check-window.cjs','practice/check-decision.cjs','practice/check-compile.ps1',
                 'src/tile-eye.js', 'src/visual-decision.js', 'src/game-vision.js', 'src/game-view.js',
                 'practice/check-helper.cjs', 'native/computer-helper-win/AkronUiaHelper.ps1',
                 'native/computer-helper-win/AkronWinHelper.cs', 'practice/voice-native.js',
                 'node_modules/onnxruntime-node/bin/napi-v6/win32/x64/onnxruntime_binding.node',
                 'node_modules/onnxruntime-node/bin/napi-v6/win32/x64/onnxruntime.dll']:
        check((runtime / name).is_file(), 'Missing Windows component '+name)
    check(sha(runtime / 'app/lib/vision-model/nanodet.onnx') ==
          '4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186', 'Wrong vision model')
    paths = {f.relative_to(root).as_posix(): f for f in files}
    check(not {'glint.ico', 'uninstall.exe'} & {k.lower() for k in paths}, 'Reserved installer file')
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent, prefix='.setup-build-') as tmp:
        work = Path(tmp)
        app = root / 'resources/app'
        icon = work / 'glint.ico'
        subprocess.run(['magick', app / 'app/icons/icon.png', '-define',
                        'icon:auto-resize=256,64,48,32,16', icon], check=True)
        paths['glint.ico'] = icon
        notice = '\r\n\r\n'.join((app / n).read_text(encoding='utf-8') for n in ['LICENSE.md', 'TRADEMARKS.md'])
        (work / 'notice.txt').write_text(notice, encoding='utf-8-sig')
        generate(paths, work)
        shutil.copyfile(HERE / 'glint-windows.nsi', work / 'glint-windows.nsi')
        kb = (sum(p.stat().st_size for p in paths.values()) + 1023) // 1024
        subprocess.run(['makensis', '-V3', '-WX', '-DKB='+str(kb), 'glint-windows.nsi'], cwd=work, check=True)
        result = work / 'Glint-Motion-Lab-Setup-0.14.1-r6-x64.exe'
        verify(result, paths, work)
        result.replace(out)
    print(sha(out), out, out.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
