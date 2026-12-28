#!/usr/bin/env python3
"""Offline r6 macOS development packaging. No publishing or account access."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
TITLE = 'Glint Motion Lab'
BUNDLE = 'org.glintmotion.lab.r6'
VERSION = '45.8.2'
# Electron v45.8.2 SHASUMS256.txt, unpacked Electron distribution (not MAS).
PIN = {
    'arm64': '4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e',
    'x64': '5f24b6b10fdc4c40ca1ff4927cc4f7f29a3743f63230a4970d10c282f5b8ab2f',
}
MODEL = '4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186'
LOGO = '242cc594ba5f0bda2a0868c9ae67c26ba676ea6533ae8656698da80994f83c76'
NATIVE = 'build/computer-helper/akron-computer-helper'
RECIPES = Path('practice/desktop-build')


def check(ok, message):
    if not ok:
        raise ValueError(message)


def digest(p):
    h = hashlib.sha256()
    with Path(p).open('rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def run(*args, cwd=None, env=None, capture=False, timeout=900):
    result = subprocess.run([str(x) for x in args], cwd=cwd, check=True, text=True,
                            stdout=subprocess.PIPE if capture else None,
                            stdin=subprocess.DEVNULL, env=env, timeout=timeout)
    return result.stdout.strip() if capture else None


def pin(archive, arch, claimed=None):
    check(arch in PIN, 'Unsupported Electron architecture')
    if claimed is not None:
        check(claimed.lower() == PIN[arch], 'Provided SHA-256 differs from pinned Electron release')
    check(digest(archive) == PIN[arch], 'Wrong Electron archive or architecture')


def links(root):
    result = {}
    for p in root.rglob('*'):
        if p.is_symlink():
            target = os.readlink(p)
            check(not os.path.isabs(target) and p.resolve(strict=True).is_relative_to(root.resolve()),
                  'External or absolute link ' + str(p))
            result[p.relative_to(root).as_posix()] = target
    return result


def copy_checked(src, dst):
    check(not src.is_symlink(), 'Refusing linked input ' + str(src))
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.is_dir():
        shutil.copytree(src, dst, symlinks=True, ignore=shutil.ignore_patterns(
            '.git', '.env*', 'node_modules', '__pycache__', '.DS_Store', '*.log'))
        check(not any(p.is_symlink() for p in dst.rglob('*')), 'Linked source in ' + str(src))
    else:
        shutil.copy2(src, dst)


def replace(path, before, after):
    text = path.read_text(encoding='utf8')
    check(text.count(before) == 1, 'r6 source changed, review ' + str(path))
    path.write_text(text.replace(before, after), encoding='utf8')


def snapshot(repo, dst):
    # The original checkout, scripts and dependencies remain untouched.
    for name in ('index.js', 'package.json', 'package-lock.json', 'app', 'src', 'providers',
                 'guides', 'bin', 'LICENSE.md', 'TRADEMARKS.md', RECIPES,
                 'native/computer-helper-mac', 'scripts/build-helper.sh', 'scripts/mac-sign.js'):
        copy_checked(repo / name, dst / name)
    check(digest(dst / 'app/ui/motion-logo.svg') == LOGO, 'Re-render the changed r6 logo')
    copy_checked(HERE / 'icons', dst / 'offline-icons')
    script = dst / RECIPES / 'stage.py'
    replace(script, "IDENT = 'org.glintmotion.lab'", "IDENT = '" + BUNDLE + "'")
    # Keep the upstream staging and branding code. Supply already rendered
    # icons in the scratch copy instead of depending on a GUI Inkscape install.
    replace(script, "    inkscape = shutil.which('inkscape')\n    require(inkscape, 'Install Inkscape to render the application logo.')",
            "    icons = ROOT / 'offline-icons'")
    replace(script, "        subprocess.run([inkscape, str(icon), f'--export-width={size}', f'--export-filename={dst}'], check=True)",
            '        shutil.copy2(icons / dst.name, dst)')
    replace(dst / 'app/main.js', "const path = require('path');", """const path = require('path');
const glintProfile = path.join(app.getPath('appData'), 'GlintMotionLab-r6');
fs.mkdirSync(glintProfile, { recursive: true });
app.setPath('userData', glintProfile);
app.setPath('sessionData', glintProfile);""")
    # Build the actual Swift helper in isolation, without the optional audio driver.
    helper = dst / 'scripts/build-helper.sh'
    body, marker, _ = helper.read_text().partition('# The microphone for calls lies beside it')
    check(marker and 'swiftc ' in body and 'codesign --force --sign -' in body, 'Review Swift recipe')
    helper.write_text(body)
    plist = dst / 'native/computer-helper-mac/Info.plist'
    plist.write_bytes(plistlib.dumps(dict(plistlib.loads(plist.read_bytes()),
                                        CFBundleIdentifier=BUNDLE + '.computer', CFBundleName=TITLE)))
    return script


def dependencies(repo):
    for prefix in [repo, repo / 'app', repo / RECIPES / 'vision']:
        run('npm', 'ci', '--offline', '--ignore-scripts', '--no-bin-links', '--include=optional',
            '--no-audit', '--no-fund', '--update-notifier=false', cwd=prefix)


def install_vision(app, modules, arch):
    check(arch in PIN, 'Unsupported platform')
    check(digest(app / 'app/lib/vision-model/nanodet.onnx') == MODEL, 'NanoDet weights do not match r6')
    sub = Path('bin/napi-v6/darwin') / arch
    for name in ('onnxruntime-common', 'onnxruntime-node'):
        src, dst = modules / name, app / 'node_modules' / name
        check(not src.is_symlink() and not dst.exists(), 'Invalid ONNX input or destination')
        check(json.loads((src / 'package.json').read_text())['version'] == '1.22.0', 'Use locked ORT 1.22.0')
        for rel in ['dist', 'package.json'] + ([sub] if name.endswith('-node') else []):
            copy_checked(src / rel, dst / rel)
    runtime = app / 'node_modules/onnxruntime-node' / sub
    for name in ['onnxruntime_binding.node', 'libonnxruntime.1.22.0.dylib']:
        check((runtime / name).is_file(), 'Missing Darwin ORT binary ' + name)


def update_bundle(bundle, title, identifier):
    plist = bundle / 'Contents/Info.plist'
    meta = plistlib.loads(plist.read_bytes())
    exe = meta['CFBundleExecutable']
    check(Path(exe).name == exe and Path(title).name == title, 'Invalid executable name')
    binary = bundle / 'Contents/MacOS' / exe
    check(binary.is_file() and not binary.is_symlink(), 'No executable for ' + str(bundle))
    if title != exe:
        check(not (binary.parent / title).exists(), 'Existing renamed binary')
        binary.rename(binary.parent / title)
    meta.update(CFBundleName=title, CFBundleDisplayName=title, CFBundleIdentifier=identifier,
                CFBundleExecutable=title)
    if identifier == BUNDLE:
        meta.update(CFBundleIconFile='Glint.icns', NSHighResolutionCapable=True)
        meta.pop('CFBundleIconName', None)
    plist.write_bytes(plistlib.dumps(meta))


def brand(stage, work):
    bundle = stage / 'Electron.app'
    nested = sorted((bundle / 'Contents/Frameworks').glob('Electron Helper*.app'))
    check(any('(Renderer)' in p.name for p in nested), 'No renderer helper')
    for helper in nested:
        suffix = helper.stem[len('Electron'):]
        ident = re.sub(r'[^a-z0-9]+', '.', suffix.lower()).strip('.')
        update_bundle(helper, TITLE + suffix, BUNDLE + '.' + ident)
        helper.rename(helper.parent / (TITLE + suffix + '.app'))
    update_bundle(bundle, TITLE, BUNDLE)
    resources = bundle / 'Contents/Resources'
    for filename in ['LICENSE', 'LICENSES.chromium.html']:
        shutil.copy2(stage / filename, resources / ('Electron-' + filename))
    iconset = work / 'Glint.iconset'
    iconset.mkdir()
    for size in (16, 32, 128, 256, 512):
        for scale in (1, 2):
            out = iconset / ('icon_%dx%d%s.png' % (size, size, '@2x' if scale == 2 else ''))
            run('/usr/bin/sips', '-z', size * scale, size * scale, HERE / 'icons/application.png',
                '--out', out, capture=True)
    run('/usr/bin/iconutil', '-c', 'icns', '-o', resources / 'Glint.icns', iconset)
    return bundle.rename(stage / (TITLE + '.app'))


def sign(bundle, repo, arch):
    # Use the checkout's Mach-O scanner, with local ad-hoc signatures only.
    code = 'const p=require(process.argv[1]).parts(process.argv[2]); console.log(JSON.stringify(p))'
    items = json.loads(run('node', '-e', code, repo / 'scripts/mac-sign.js', bundle, capture=True))
    check(items and items[-1]['rel'] == '' and items[-1]['bundle'], 'Root bundle must be signed last')
    expected = 'arm64' if arch == 'arm64' else 'x86_64'
    covered = {p['exe'] for p in items}
    for f in bundle.rglob('*'):
        if f.is_file() and not f.is_symlink() and f.suffix in ('.node', '.dylib'):
            check(f.relative_to(bundle).as_posix() in covered, 'Unrecognized native module ' + str(f))
    for p in items:
        binary = bundle / p['exe']
        check(expected in run('/usr/bin/lipo', '-archs', binary, capture=True).split(),
              'Missing ' + expected + ' slice in ' + str(binary))
        target = bundle / p['rel']
        args = ['/usr/bin/codesign', '--force', '--sign', '-', '--timestamp=none']
        if target == bundle or (p['bundle'] and target.suffix == '.app'):
            rights = 'app.plist' if target == bundle else 'helper.plist'
            args.extend(['--entitlements', repo / 'app/icons/apple' / rights])
        run(*args, target)
    run('/usr/bin/codesign', '--verify', '--strict', '--deep', '--all-architectures', bundle)
    return len(items)


def verify(bundle, repo, arch):
    contents = bundle / 'Contents'
    app = contents / 'Resources/app'
    executable = contents / 'MacOS' / TITLE
    info = plistlib.loads((contents / 'Info.plist').read_bytes())
    check(info['CFBundleIdentifier'] == BUNDLE and info['CFBundleExecutable'] == TITLE, 'Wrong bundle identity')
    check(not (contents / 'Resources/default_app.asar').exists(), 'Unexpected default app')
    check(digest(app / 'app/lib/vision-model/nanodet.onnx') == MODEL, 'Corrupted model')
    source = {}
    for parent in ('src','providers'):
        for f in (repo / parent).rglob('*'):
            if f.suffix in ('.js','.json'):
                rel = f.relative_to(repo)
                check(digest(f) == digest(app / rel), 'Source mismatch ' + str(rel))
                source[str(rel)] = digest(f)
    run('/usr/bin/codesign', '--verify', '--strict', '--deep', '--all-architectures', bundle)
    base = {**os.environ, 'ELECTRON_RUN_AS_NODE':'1'}
    report = {'platform':'darwin','arch':arch,'signature':'ad-hoc','notarized':False,
              'sources':len(source), 'swiftHelper':run(app / NATIVE, '--version', capture=True, timeout=30)}
    # Isolate the two ONNX libraries in separate processes. No model download,
    # permission prompt, live sensor, window, audio, mouse or keyboard access.
    for label, args in [('runtime', [app / 'practice/verify.cjs', app]),
                        ('vision', [app / 'practice/check-vision.cjs'])]:
        output = run(executable, *args, env=base, cwd=app, capture=True, timeout=120)
        report[label] = json.loads(output.splitlines()[-1])
    check(report['runtime']['platform'] == 'darwin' and report['runtime']['arch'] == arch and
          report['runtime']['startupImportsAndAssets'] and report['vision']['nanoDetLoaded'],
          'Incomplete runtime checks')
    return report


def inspect_archive(archive, expected):
    """Read a finished ZIP without extraction, executing code or loading native modules."""
    actual = digest(archive)
    check(expected and expected.lower() == actual, 'Artifact SHA-256 mismatch')
    base = TITLE + '.app/Contents/'
    core = base + 'Resources/app/'
    with zipfile.ZipFile(archive) as z:
        names = set(z.namelist())
        check(len(names) == len(z.infolist()), 'Duplicate names in ZIP')
        for filename in names:
            path = PurePosixPath(filename)
            check(not path.is_absolute() and '..' not in path.parts and '\\' not in filename,
                  'Invalid ZIP path')
        check(z.testzip() is None, 'ZIP checksum failure')
        for filename in [base + 'Info.plist',base + '_CodeSignature/CodeResources',
                         base + 'MacOS/' + TITLE,core + NATIVE,core + 'app/main.js',
                         core + 'src/game-view.js', core + 'src/game-fruit.json',
                         core + 'app/lib/vision-model/nanodet.onnx']:
            check(filename in names, 'Missing ZIP entry ' + filename)
        check(z.getinfo(core + NATIVE).external_attr >> 16 & 0o111, 'Helper lost executable mode')
        meta = plistlib.loads(z.read(base + 'Info.plist'))
        check(meta.get('CFBundleIdentifier') == BUNDLE and meta.get('CFBundleExecutable') == TITLE,
              'Wrong macOS application identity')
        check(hashlib.sha256(z.read(core + 'app/lib/vision-model/nanodet.onnx')).hexdigest() == MODEL,
              'Changed NanoDet weights')
        ort = core + 'node_modules/onnxruntime-node/bin/napi-v6/darwin/'
        arches = [a for a in PIN if ort + a + '/onnxruntime_binding.node' in names]
        check(len(arches) == 1, 'Expected one Darwin ONNX binding')
        arch = arches[0]
        speech = core + 'node_modules/sherpa-onnx-darwin-' + arch + '/'
        check(any(f.startswith(speech) and f.endswith('.node') for f in names),
              'Missing matching Darwin Sherpa speech binding')
        return {'archiveSHA256':actual,'files':len(names),'arch':arch,'scope':'ZIP integrity and layout only'}


def build(repo, archive, out, arch, checksum):
    check(sys.platform == 'darwin', 'Build on a native macOS runner')
    check(platform.machine() == ('arm64' if arch == 'arm64' else 'x86_64'), 'Wrong machine architecture')
    pin(archive, arch, checksum)
    for k in ('NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE','MAC_SIGN_CONFIG','AKRON_COMPUTER_HELPER'):
        os.environ.pop(k, None)
    check(run('node','-p','process.arch',capture=True) == arch, 'Use native Node')
    out.mkdir(parents=True, exist_ok=True)
    name = 'Glint-Motion-Lab-r6-macos-' + arch
    final = [out / (name + ext) for ext in ['.zip','.zip.sha256','.verification.json']]
    check(not any(p.exists() or p.is_symlink() for p in final), 'Choose a fresh output directory')
    with tempfile.TemporaryDirectory(prefix='glint-mac-') as tmp:
        work = Path(tmp).resolve()
        src, stage = work / 'source', work / 'stage'
        script = snapshot(repo, src)
        dependencies(src)
        run('/bin/bash', src / 'scripts/build-helper.sh', '--release', cwd=src)
        run('/usr/bin/ditto', '-x', '-k', archive, stage)
        bundle = stage / 'Electron.app'
        check(links(bundle), 'Missing Electron framework links')
        check((stage / 'version').read_text().strip().lstrip('v') == VERSION, 'Wrong Electron version')
        app = bundle / 'Contents/Resources/app'
        check(not app.exists() and not app.is_symlink(), 'Not a fresh Electron extraction')
        for name0 in ['sherpa-onnx-node','sherpa-onnx-darwin-' + arch]:
            copy_checked(src / 'app/node_modules' / name0, app / 'node_modules' / name0)
        run(sys.executable,script,'--stage',stage,'--target','darwin','--arch',arch,
            '--helper',src / NATIVE,cwd=src)
        install_vision(app, src / RECIPES / 'vision/node_modules', arch)
        for name0 in ('verify.cjs','check-vision.cjs'):
            copy_checked(src / RECIPES / name0, app / 'practice' / name0)
        branded = brand(stage, work)
        count = sign(branded, src, arch)
        before = links(branded)
        target = work / final[0].name
        run('/usr/bin/ditto', '-c', '-k','--keepParent', branded,target)
        inspected = inspect_archive(target,digest(target))
        check(inspected['arch'] == arch, 'Wrong architecture in restored package')
        extract = work / 'restored'
        run('/usr/bin/ditto', '-x','-k',target,extract)
        restored = extract / branded.name
        check(before == links(restored), 'The ZIP changed framework links')
        report = verify(restored,src,arch)
        report.update(electronSHA256=PIN[arch], signedParts=count, links=len(before), archiveSHA256=digest(target))
        for p in final:
            check(not p.exists(), 'Output already exists')
        shutil.copyfile(target, final[0])
        check(digest(final[0]) == report['archiveSHA256'], 'Output copy mismatch')
        final[1].write_text(report['archiveSHA256'] + '  ' + final[0].name + '\n')
        final[2].write_text(json.dumps(report,indent=2) + '\n')
        print(json.dumps(report,indent=2))


if __name__ == '__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--repo', type=Path, default=HERE.parents[2])
    mode=ap.add_mutually_exclusive_group(required=True)
    mode.add_argument('--electron', type=Path)
    mode.add_argument('--inspect', type=Path, help='Read a finished ZIP without extracting or executing it')
    ap.add_argument('--sha256', help='Expected ZIP SHA-256. Required for --inspect and optional for Electron.')
    ap.add_argument('--arch', choices=list(PIN), default='arm64' if platform.machine()=='arm64' else 'x64')
    ap.add_argument('--out', type=Path)
    args=ap.parse_args()
    if args.inspect:
        if not args.sha256: ap.error('--inspect requires --sha256')
        print(json.dumps(inspect_archive(args.inspect,args.sha256),indent=2))
    else:
        if not args.out: ap.error('--electron requires --out')
        build(args.repo.resolve(),args.electron.resolve(),args.out.resolve(),args.arch,args.sha256)
