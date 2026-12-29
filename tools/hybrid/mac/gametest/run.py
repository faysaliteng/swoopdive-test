#!/usr/bin/env python3
"""Build a test-only Mac game helper. No capture, active apps or event posting."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[3]
NATIVE = PROJECT / 'native/computer-helper-mac'
# Only compile reviewed production fragments. Reinspect changes before updating.
REVIEWED = '7947c0f1d9f752c986451f3535e806309f26a8b8eb927c800a4d490d3716716a'


def digest(data):
    return hashlib.sha256(data.encode()).hexdigest()


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def sources():
    helper = (NATIVE / 'AkronComputerHelper.swift').read_text()
    window = (NATIVE / 'GameWindow.swift').read_text()
    frame = (NATIVE / 'GameFrame.swift').read_text()

    def block(start):
        # The reviewed Swift uses the outer declaration's indentation on
        # its closing line. Every selected block is also hash-checked below.
        matches = list(re.finditer(r'(?m)^(' + ('    ' if start.startswith('static ') else '') + ')' + re.escape(start) + r'.*$', helper))
        require(len(matches) == 1, 'Unexpected declaration ' + start)
        m = matches[0]
        if m[0].rstrip().endswith(('}', '}()')) or '{' not in m[0]:
            return m[0]
        return helper[m.start():helper.index('\n' + m[1] + '}', m.end()) + len(m[1]) + 2]

    player = block('final class Player {')
    posted = block('func postEvent(')
    mouse = block('func postMouse(')
    key = block('func postKey(')
    shared = '\n'.join(block(name) for name in (
        'struct HelperError:', 'func bad(', 'func num(', 'func text(', 'func sleepMs(',
        'func point(', 'struct Stroke ', 'struct ScreenWindow ', 'struct Aim ',
        'func wanted(', 'func masked(', 'func elsewhere(', 'func requireTrust(',
        'func quickClick(', 'let SIGN_NAMES:', 'let acting = NSRecursiveLock()'))
    named = helper[helper.index('let NAMED:'):helper.index('\n]', helper.index('let NAMED:'))+2]
    reflex = '\n'.join(block(name) for name in (
        'static let tick: Double =', 'static func off(_ a: (Int, Int, Int)',
        'static func mean(_ p: UnsafePointer<UInt8>'))
    shade = block('static func shade(_ c: (Int, Int, Int)')
    gates = '\n'.join(block(name) for name in ('static func stops(_ click:', 'static func bars(_ t:'))
    parts = dict(GameFrame=frame, GameWindow=window, Player=player, events=posted+mouse+key,
                 shared=shared+named, helpers=reflex+shade+gates)
    receipt = {k: digest(v) for k, v in parts.items()}
    reviewed = digest(json.dumps(receipt, sort_keys=True))
    if sys.argv[1:] == ['--fingerprint']:
        print(json.dumps(dict(parts=receipt, combined=reviewed), indent=2))
        sys.exit(0)
    require(reviewed == REVIEWED, 'Reviewed Swift fragments changed. Inspect --fingerprint first.')
    imports = 'import AppKit\nimport ApplicationServices\nimport Carbon'
    require(window.count(imports) == 1, 'Unexpected GameWindow imports')
    window = window.replace(imports, 'import Foundation')
    # Never compile the real event constructors or either posting branch.
    # Keep both production last-gate checks directly above the in-memory sink.
    front = posted.split('    if playPosted != nil')[0]
    require(front.count('Asker.bars') == 1 and front.count('k.mayPost') == 1, 'Missing gates')
    events = (front + '    record(e)\n}\n' + mouse + '\n' + key).replace('CGEvent(', 'RecordedEvent(')
    events = events.replace('_ e: CGEvent)', '_ e: RecordedEvent)')
    require(events.count('RecordedEvent(') == 2, 'Unexpected event constructors')
    stubs = (HERE / 'Interfaces.swift').read_text()
    for label, code in [('REFLEX', reflex), ('SHADE', shade), ('GATES', gates)]:
        marker = '// PRODUCTION_' + label
        require(stubs.count(marker) == 1, 'Expected one ' + marker)
        stubs = stubs.replace(marker, code)
    main = '\n'.join(['#if !GAME_NATIVE_FIXTURE\n#error("Isolated test only")\n#endif',
                      'import Foundation', shared, named, stubs, events, player,
                      (HERE / 'Cases.swift').read_text()])
    units = {'GameFrame.swift': frame, 'GameWindow.swift': window, 'main.swift': main}
    # Fail closed for imports, constructors and calls reaching the real device.
    code = '\n'.join(units.values())
    require(set(re.findall(r'(?m)^import (.*)$', code)) == {'Foundation', 'CoreGraphics'},
            'Unexpected framework')
    unsafe = r'\bCGEvent\b|CGEventPost|CGEventSource|CGWindow|CGDisplay|CGWarp|CGRequest|CGPreflight|\.post(?:ToPid)?\s*\(|NSApplication|NSRunningApplication|NSEvent|SCShareable|SCStream|AVCapture|dlopen|dlsym|@_silgen_name'
    require(not re.search(unsafe, code), 'Unexpected device interface in generated sources')
    return units, dict(production=receipt, combined=reviewed, generated={k:digest(v) for k,v in units.items()})


def main():
    units, receipt = sources()
    require(sys.platform == 'darwin', 'Requires macOS')
    require(len(sys.argv) == 2, 'Expected an unused private output directory')
    out = Path(sys.argv[1]).absolute()
    require(out.parent.resolve() != out.resolve(), 'Output must be a new directory')
    out.mkdir(mode=0o700, exist_ok=False)
    out = out.resolve()
    for sub in ('home', 'tmp', 'modules'):
        (out/sub).mkdir(mode=0o700)
    for name, code in units.items():
        (out/name).write_text(code)
    (out/'sources.json').write_text(json.dumps(receipt, indent=2)+'\n')
    env = dict(PATH='/usr/bin:/bin:/usr/sbin:/sbin', HOME=str(out/'home'),
               CFFIXED_USER_HOME=str(out/'home'), TMPDIR=str(out/'tmp'), LANG='en_US.UTF-8',
               CLANG_MODULE_CACHE_PATH=str(out/'modules'), SWIFT_MODULECACHE_PATH=str(out/'modules'))

    def run(name, *args, timeout=90):
        cmd = subprocess.run(args, cwd=out, env=env, stdin=subprocess.DEVNULL,
                             capture_output=True, timeout=timeout)
        (out/name).write_bytes(cmd.stdout)
        (out/(name+'.err')).write_bytes(cmd.stderr)
        require(cmd.returncode == 0, name+' failed, see private logs')
        return cmd.stdout.decode()

    run('swift.log','/usr/bin/xcrun','swiftc','--version')
    run('build.log','/usr/bin/xcrun','swiftc','-swift-version','5','-O',
        '-D','GAME_NATIVE_FIXTURE','-module-cache-path',str(out/'modules'),
        *units.keys(),'-o','fixture')
    defined = run('symbols.log','/usr/bin/nm','-u','fixture')
    require(not re.search(r'_(?:CGEvent|CGWindow|CGDisplay|CGWarp|CGRequest|CGPreflight|AX[A-Z]|TIS[A-Z]|IsSecureEventInput|NSWorkspace|NSApplication|NSEvent|SCShareable|SCStream|AVCapture)|_dlopen|_dlsym', defined),
            'Unexpected external symbol')
    links = run('frameworks.log','/usr/bin/otool','-L','fixture')
    require(not re.search('AppKit|ApplicationServices|ScreenCaptureKit|Carbon.framework|AVFoundation', links),
            'Unexpected linked framework')
    # Even a successful program has no reason to write files or use sockets.
    policy = '(version 1)(allow default)(deny network*)(deny file-write*)(deny process-exec* (require-not (literal (param "BIN"))))'
    result = run('result.json','/usr/bin/sandbox-exec','-D','BIN='+str(out/'fixture'),
                 '-p',policy,str(out/'fixture'),timeout=15)
    data = json.loads(result)
    require(data['trials'] == len(data['checks']) and len(data['checks']) >= 50,
            'Incomplete scenario coverage')
    require(data['systemInput'] is False and data['systemCapture'] is False,
            'Unexpected external device mode')
    print(json.dumps({k:v for k,v in data.items() if k != 'checks'}, indent=2))
    require(data['failed'] == 0, 'Fixture found failures')


if __name__ == '__main__':
    os.umask(0o077)
    main()
