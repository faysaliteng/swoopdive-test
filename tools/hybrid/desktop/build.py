#!/usr/bin/env python3
"""Build unsigned local r6 test artifacts from pre-provisioned dependencies.
No installation, downloads, device access, signing, publication or repository writes.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
TARGETS = {
    'linux': ('fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3',
              'glint-motion-lab_0.14.1-6_amd64.deb'),
    'win32': ('995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3',
              'Glint-Motion-Lab-Setup-0.14.1-r6-x64.exe'),
}
ICON_SOURCE = '242cc594ba5f0bda2a0868c9ae67c26ba676ea6533ae8656698da80994f83c76'


def require(condition, why):
    if not condition:
        raise RuntimeError(why)


def sha(file):
    h = hashlib.sha256()
    with file.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def run(args, *, cwd, env, capture=False, timeout=300):
    print('+', Path(args[0]).name, *[str(a) for a in args[1:3]], flush=True)
    result = subprocess.run(args, cwd=cwd, env=env, text=True, encoding='utf-8',
                            errors='replace', timeout=timeout, check=True,
                            stdout=subprocess.PIPE if capture else None)
    if capture:
        print(result.stdout.strip(), flush=True)
        return result.stdout.strip()


def prepared_stage_script(repo, tools, work):
    # Use a temporary copy of the r6 script with the render operation replaced by
    # fixed PNGs from the r6 build. Fail if the source logo changes, including on CI.
    svg = (repo / 'app/ui/motion-logo.svg').read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(svg).hexdigest() == ICON_SOURCE, 'Regenerate desktop icons from the new logo')
    code = (tools / 'stage.py').read_text(encoding='utf-8')
    start = code.index('    inkscape = shutil.which(')
    end = code.index('\ndef source_digests(', start)
    code = code[:start] + """    for name in ['icons/icon.png', 'ui/tray.png', 'ui/trayTemplate.png', 'ui/trayTemplate@2x.png']:
        copy(Path(os.environ['GLINT_ICON_DIR']) / Path(name).name, app / name)


""" + code[end:]
    for old, new in [("ROOT = Path(__file__).resolve().parents[2]", 'ROOT = Path(os.environ["GLINT_REPO"])'),
                     ("here = Path(__file__).resolve().parent", 'here = ROOT / "practice/desktop-build"')]:
        require(code.count(old) == 1, 'Upstream stage script changed. Review the runner integration.')
        code = code.replace(old, new)
    path = work / 'stage-r6.py'
    path.write_text(code, encoding='utf-8')
    return path


def go_helper(repo, work, env):
    helper = repo / 'native/computer-helper-linux/helper'
    g = {**env, 'CGO_ENABLED': '0', 'GOTOOLCHAIN': 'local', 'GOPROXY': 'off',
         'GOWORK': 'off', 'GOVCS': '*:off'}
    info = json.loads(run(['go','env','-json','GOROOT','GOMODCACHE','GOVERSION'], cwd=helper, env=g, capture=True))
    run(['go','mod','verify'], cwd=helper, env=g)
    run(['go','test','-mod=readonly','-count=1','-timeout=150s','./...'], cwd=helper, env=g)
    out = work / 'akron-linux-helper'
    run(['go','build','-mod=readonly','-trimpath','-buildvcs=false','-ldflags','-s -w -buildid=',
         '-o', out, '.'], cwd=helper, env=g)
    return ['--helper',out,'--go-root',info['GOROOT'],'--go-cache',info['GOMODCACHE']]


def extract(runtime, stage, target):
    require(sha(runtime) == TARGETS[target][0], 'Unexpected Electron version, platform or archive hash')
    with ZipFile(runtime) as z:
        for entry in z.infolist():
            if entry.is_dir():
                continue
            file = Path(z.extract(entry, stage))
            # Python ZIP extraction does not preserve execute bits. Never set elevated modes.
            if target == 'linux':
                file.chmod(0o755 if (entry.external_attr >> 16) & 0o111 else 0o644)


def stage_app(repo, work, stage, target, env, helper):
    tools = repo / 'practice/desktop-build'
    app = stage / 'resources/app'
    module_root = repo / 'app/node_modules'
    for module in ['sherpa-onnx-node','sherpa-onnx-' + ('win' if target == 'win32' else 'linux') + '-x64']:
        shutil.copytree(module_root / module, app / 'node_modules' / module)
    run([sys.executable,prepared_stage_script(repo,tools,work),'--stage',stage,
         '--target',target,'--arch','x64',*helper],cwd=repo,env=env)
    run([sys.executable,tools / 'vision/install.py',app,tools / 'vision/node_modules',target],
        cwd=repo,env=env)
    # Write the generated bundle in the temporary stage only.
    run(['node','-e',"require('node:fs').writeFileSync(process.argv[2], require(process.argv[1]).bundle())",
         repo / 'practice/build-vision.js',app / 'app/ui/vision-api.js'],cwd=repo,env=env)
    if target == 'linux':
        (app / 'practice').mkdir(exist_ok=True)
        shutil.copy2(tools / 'check-decision.cjs',app / 'practice/check-decision.cjs')
    return app


def test_stage(repo, stage, target, env):
    app = stage / 'resources/app'
    exe = stage / ('glint-motion-lab.exe' if target == 'win32' else 'glint-motion-lab')
    checks = app / 'practice' if target == 'win32' else repo / 'practice/desktop-build'
    node = {**env,'ELECTRON_RUN_AS_NODE':'1'}
    report = {}
    for name, args in [('startup',[checks / 'verify.cjs',app]), ('vision',[HERE / 'probe.cjs',app])]:
        line = run([exe,*args],cwd=app,env=node,capture=True,timeout=100)
        report[name] = json.loads(line.splitlines()[-1])
    if target == 'win32':
        ps = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
        run([ps,'-NoLogo','-NonInteractive','-NoProfile','-File',checks / 'check-compile.ps1'],cwd=app,env=env)
        line = run([exe,checks / 'check-helper.cjs'],cwd=app,env=node,capture=True,timeout=90)
        report['windowsHelper'] = json.loads(line.splitlines()[-1])
    return report


def package(repo, stage, runtime, out, work, target, env):
    tools = repo / 'practice/desktop-build'
    if target == 'win32':
        # Includes verification of every unpacked NSIS payload against this stage.
        run([sys.executable,tools / 'setup-win.py',stage,runtime,out],
            cwd=repo,env=env,timeout=900)
    else:
        text = (tools / 'deb.sh').read_text(encoding='utf-8')
        require(text.count('version=0.14.1-2') == 1, 'Review Debian revision for this checkout')
        package_script = work / 'deb-r6.sh'
        package_script.write_text(text.replace('version=0.14.1-2','version=0.14.1-6'),encoding='utf-8')
        run(['sh',package_script,stage,out],cwd=repo,env=env,timeout=900)
        fields = run(['dpkg-deb','--field',out,'Package','Version','Architecture'],cwd=repo,env=env,capture=True)
        require(all(t in fields.splitlines() for t in ['Package: glint-motion-lab','Version: 0.14.1-6','Architecture: amd64']),
                'Unexpected Debian package metadata')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--electron', type=Path, required=True)
    args = parser.parse_args()
    repo, target = REPO, sys.platform
    require(target in TARGETS and platform.machine().lower() in ['amd64','x86_64'], 'Native x64 Linux or Windows required')
    runtime, output = args.electron.resolve(),args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    out = output / TARGETS[target][1]
    summary = output / 'desktop-checks.json'
    require(not out.exists() and not summary.exists(), 'Use a fresh artifact directory')
    env = dict(os.environ)
    for key in ['NODE_PATH','NODE_OPTIONS','ELECTRON_RUN_AS_NODE','AKRON_COMPUTER_HELPER']:
        env.pop(key,None)
    env.update(GLINT_REPO=str(repo),GLINT_ICON_DIR=str(HERE / 'icons'),PYTHONDONTWRITEBYTECODE='1',
               PYTHONUTF8='1',npm_config_offline='true',LC_ALL='C')
    report = {'release':'0.14.1-r6','os':target,'architecture':'x64','status':'incomplete',
              'limitations':['Unsigned local build','No install, GUI, physical device, provider or game access']}
    try:
        with tempfile.TemporaryDirectory(prefix='g6-') as temp:
            work = Path(temp).resolve()
            stage = work / 'stage'
            env.update(TEMP=str(work),TMP=str(work),TMPDIR=str(work))
            extract(runtime,stage,target)
            report['electronSha256'] = TARGETS[target][0]
            helper = go_helper(repo,work,env) if target == 'linux' else []
            if helper:
                report['goHelperTests'] = 'passed'
            stage_app(repo,work,stage,target,env,helper)
            report.update(test_stage(repo,stage,target,env))
            run(['node','--test','test/app-voice-r4.test.js','test/swoopdive-motion-eye.test.js',
                 'test/app-local-vision.test.js'],cwd=repo,env=env)
            report['voiceAndMotionFixtures'] = 'passed'
            package(repo,stage,runtime,out,work,target,env)
            report.update(status='passed',artifact=out.name,sha256=sha(out),bytes=out.stat().st_size)
    finally:
        summary.write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    print(summary)


if __name__ == '__main__':
    main()
