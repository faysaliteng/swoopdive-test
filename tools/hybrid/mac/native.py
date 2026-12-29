#!/usr/bin/env python3
"""Offline Mac build for the Rust/Tauri desktop. Pass a new output directory."""
from pathlib import Path
import hashlib, json, os, platform, plistlib, re, shutil, subprocess, sys, tempfile, time

TITLE, ID = "SwoopDive", "org.glintmotion.lab.native"
SOURCE = Path(__file__).resolve().parents[3]
def check(ok, what):
    if not ok:
        raise ValueError(what)

def check_worker(root,exe):
    # A cached build must contain the actual JS sources selected by Rust.
    text = (root/'tiny/crates/speech/src/worker.rs').read_text('utf8')
    parts = re.findall(r'include_str!\("\.\./\.\./\.\./\.\./([a-z0-9_/-]+\.js)"\)',text)
    check('app/lib/ears.js' in parts and 'app/lib/voice-worker.js' in parts and len(parts)>=16,
          'Speech worker source manifest unavailable')
    body = exe.read_bytes()
    for part in parts:
        source = (root/part).read_bytes()
        check(len(source)>0 and source in body,'Mismatched speech worker source '+part)

def build_detector(root):
    """Construct the native worker from the pre-fetched, pinned CPU archive."""
    cache=Path(os.environ.get('GLINT_ORT_CACHE',SOURCE.parent/'ort-cache')).resolve()
    out=root/'build/glint-vision'
    script=SOURCE/'tools/hybrid/vision/build.py'
    subprocess.run([sys.executable,'-B',script,'--cache',cache,'--out',out],
                   check=True,stdin=subprocess.DEVNULL,timeout=420)
    binaries=list((out/'bin').iterdir())
    check(len(binaries)==2 and all(b.is_file() and not b.is_symlink() for b in binaries),'Unexpected CPU files')
    return out

def check_detector(folder):
    exe=folder/'bin'/('glint-vision.exe' if sys.platform=='win32' else 'glint-vision')
    report=json.loads((folder/'licenses/onnxruntime-release.json').read_text())
    check(set(report['unsigned_sha256'])=={p.name for p in (folder/'bin').iterdir()},'Unexpected detector files')
    check((folder/'licenses/onnxruntime-LICENSE').stat().st_size>1000,'Missing detector license')
    subprocess.run([sys.executable,'-B',SOURCE/'tools/hybrid/vision/check.py',exe],
                   check=True,stdin=subprocess.DEVNULL,timeout=180)

def prepare(src, root):
    root.mkdir(mode=0o700)
    skip = shutil.ignore_patterns('.git','.env*','.DS_Store','DS_Store','._*','node_modules','__pycache__','*.log','target','built','dist','*.key','*.pem')
    for name in ('app src tiny core core-node Cargo.toml Cargo.lock providers bin guides package.json index.js LICENSE.md TRADEMARKS.md scripts/build-helper.sh scripts/mac-sign.js native/computer-helper-mac native/computer-helper-win native/computer-helper-linux scripts/build-helper-linux.sh practice/build-vision.js tools/hybrid/mac/check_js.py tools/hybrid/mac/icons').split():
        a,b = src/name,root/name
        check(not a.is_symlink(), name)
        b.parent.mkdir(parents=True, exist_ok=True)
        if a.is_dir():
            shutil.copytree(a,b,symlinks=True,ignore=skip)
        else:
            shutil.copy2(a,b)
    check(not any(f.is_symlink() for f in root.rglob('*')), 'Linked native input')
    def rep(file, old, new, n=1):
        f = root/file
        s = f.read_text('utf8')
        check(s.count(old)==n, 'Updated source, inspect '+file+' near '+old[:34])
        f.write_text(s.replace(old,new),'utf8',newline='\n')
    for f in ('tiny/pack/lib.js','tiny/pack/mac/Info.plist','tiny/tauri.conf.json','app/lib/mac-app.js','app/main.js'):
        rep(f,'com.akronlogic.swoopdive',ID,2 if f=='app/main.js' else 1)
    rep('native/computer-helper-mac/Info.plist','com.swoopdive.helper',ID+'.computer')
    # Keep the original application name for the development handoff.
    # Preserve the isolated app ID, profile and icon so installing a test
    # never migrates or takes over the user's existing application data.
    rep('tiny/pack/parts.js',"name: 'swoopdive-app', productName: 'SwoopDive'","name: 'swoopdive-motion-test', productName: 'SwoopDive'")
    rep('app/main.js',"const sealedAs = testFile ? '' : require('./lib/moved').takeAlong(app.getPath('userData'));","const sealedAs = '';")
    rep('app/main.js',"if (s.openAtLogin !== before.openAtLogin && app.isPackaged && linux)", "if (s.openAtLogin !== before.openAtLogin) return {error:'Login disabled for this local build'}; if (s.openAtLogin !== before.openAtLogin && app.isPackaged && linux)")
    icon = root/'tools/hybrid/mac/icons'
    (root/'assets').mkdir()
    for f in ('app/icons/icon.png','tiny/icons/icon.png','assets/logo.png'):
        shutil.copyfile(icon/'application.png',root/f)
    for f in icon.glob('tray*.png'):
        shutil.copyfile(f,root/'app/ui'/f.name)
    shutil.copyfile(root/'app/ui/motion-logo.svg',root/'app/ui/logo.svg')
    # Omit the optional system-wide virtual microphone.
    helper = root/'scripts/build-helper.sh'
    body,mark,_ = helper.read_text().partition('# The microphone for calls lies beside it')
    check(mark and 'swiftc ' in body and 'codesign --force' in body, 'Swift recipe')
    helper.write_text(body,newline='\n')
    voice, = [s for s in (root/'tiny/pack/parts.js').read_text().splitlines() if 'build/voice-mac/' in s]
    rep('tiny/pack/parts.js',voice,'')
    if sys.platform=='darwin':
        rep('tiny/pack/parts.js',"const BESIDE = ['swoopdive-speech'];",
            "const BESIDE = ['swoopdive-speech','glint-apple','swoopdive-play','swoopdive-range'];")
    rep('tiny/pack/parts.js',"{ part: 'vision', from: 'app/lib/vision-model'",
        "{ part: 'vision', from: 'build/glint-vision', to: 'app/glint-vision' },\n  { part: 'vision', from: 'app/lib/vision-model'")
    # Only the isolated detector and speech worker load bundled third-party
    # libraries signed ad hoc. The main process keeps full library validation.
    rep('tiny/pack/mac/sign.config.js',"entitlements: [",
        r"entitlements: [[/^Contents\/Resources\/app\/glint-vision\/bin\/glint-vision$/, 'tiny/pack/mac/speech.plist'], ")
    rep('tiny/pack/mac.js',"fs.copyFileSync(path.join(__dirname, 'mac', 'DS_Store'), path.join(box, '.DS_Store'));",'')
    rep('tiny/pack/build.sh','rustup target list --installed 2>/dev/null | grep -qx "$TRIPLE" || rustup target add "$TRIPLE"','ls "$(rustc --print target-libdir --target "$TRIPLE")"/libstd-*.rlib >/dev/null')
    main = 'tiny/src/main.rs'
    old, = [l for l in (root/main).read_text().splitlines() if 'with_file_name("SwoopDive App")' in l]
    rep(main,old,'    if cfg!(feature="trial") { return std::env::var_os("SWOOPDIVE_APP_DATA").map(PathBuf::from).expect("Missing trial profile"); } std::env::var_os("HOME").map(PathBuf::from).filter(|p|p.is_absolute()).expect("Missing home").join("Library/Application Support/Glint Motion Lab Native")')
    rep(main,'take_over(); stage::faults','stage::faults')
    rep(main,'stage::begin(data);','stage::begin(data); let d=data(); for (k,v) in [("AUTOBOT_HOME",d.join("autobot")),("SWOOPDIVE_HOME",d.join("cli")),("SWOOPDIVE_CLAUDE_CONFIG",d.join("claude.json"))] { std::env::set_var(k,v); }')
    rep(main,'("seal", n) if place().packaged => seal::call(n, a, body),','("seal", n) if place().packaged && matches!(n,"kind"|"there"|"state"|"unlock"|"open"|"close") => seal::call(n,&json!({"dir":data(),"name":"Glint Motion Lab Native"}),body), ("seal", _) if place().packaged => Err(Fault::new("EPERM","No migration")),')
    rep(main,'("update", n) => update::call(n, a, body),','("update", _) => Err(Fault::new("EPERM","Local build")), ("app","loginIs") => Ok((json!(false),vec![])), ("app","login") => Err(Fault::new("EPERM","Login disabled")),')
    (root/'tiny/js/updates.js').write_text("const state=()=>({on:false,available:false,error:'Local build, no updates'}); module.exports={createSwap:()=>({settle:()=>null,ready(){}}),createUpdates:()=>({state,look:async()=>({ok:false,...state()}),install:async()=>({ok:false,...state()}),stop:state,begin(){},close(){}})};\n")

PACK = """
const path=require('path'),p=require('./tiny/pack/parts'),l=require('./tiny/pack/lib'),m=require('./tiny/pack/mac');
const [arch,mode,out]=process.argv.slice(1), apart=mode==='apart', bin=path.resolve('tiny/built',arch);
const program=path.join(bin,apart?'SwoopDive-apart':'SwoopDive');
if(l.forTests(program)!==apart) throw Error('Build type mismatch');
const x={arch,program,apart,out,version:l.version(),beside:[path.join(bin,'swoopdive-speech'),path.resolve('build/glint-apple'),path.resolve('build/swoopdive-play'),path.resolve('build/swoopdive-range')]};
p.complete(x); const {app}=m.make(x); if(!apart) m.disk(app,out);
"""
SMOKE = """
exports.unseen=true;
exports.access={list:()=>[],open(){throw Error("Unexpected permission request")}};
exports.reader={look:async()=>'',on:()=>''};
exports.start=async({app,win,bar,service})=>{
  try {
    for(const w of [win,bar]) if(w.webContents.isLoading()) await new Promise(resolve=>w.webContents.once('did-finish-load',resolve));
    const res=await win.webContents.executeJavaScript("(async()=>({text:document.body.innerText.length,motion:typeof document.querySelector('#eye-play')?.onclick==='function'&&typeof window.SwoopMotion?.createMotionEye==='function',ipc:(await window.swoopdive.call('practiceCancel')).ok===true}))()");
    res.barBlocked=(await bar.webContents.executeJavaScript("window.swoopdive.call('practiceCancel')")).ok===false;
    if(app.isPackaged || win.isVisible() || res.text<=100 || !res.ipc || !res.motion || !res.barBlocked ||
        app.getPath('userData')!==process.env.SWOOPDIVE_APP_DATA ||
        process.resourcesPath!==process.env.GLINT_RES || process.env.AUTOBOT_HOME!==process.env.GLINT_AUTO || process.env.SWOOPDIVE_CLAUDE_CONFIG!==process.env.SWOOPDIVE_APP_DATA+'/claude.json') throw Error('Trial isolation or window failed');
    await service.close();
    require('fs').writeFileSync(process.env.GLINT_PROOF,JSON.stringify(res));
    app.exit(0);
  } catch(e) { console.error(e); app.exit(1); }
};
"""

def tree(app):
    result={}
    for p in app.rglob('*'):
        check(not p.is_symlink(),'Unexpected app link')
        if p.is_file():
            with p.open('rb') as f:
                result[p.relative_to(app)]=(hashlib.file_digest(f,'sha256').hexdigest(),p.stat().st_mode & 0o111)
    return result

def build(w,out):
    root=w/'source'
    prepare(SOURCE,root)
    machine=platform.machine()
    arch={'arm64':'arm64','x86_64':'x64'}[machine]
    env={k:os.environ[k] for k in 'PATH HOME LANG CARGO_HOME RUSTUP_HOME RUSTUP_TOOLCHAIN SDKROOT DEVELOPER_DIR'.split() if k in os.environ}
    cargo_bin=Path.home()/'.cargo/bin'
    if cargo_bin.is_dir(): env['PATH']=str(cargo_bin)+os.pathsep+env.get('PATH',os.defpath)
    # Newer Apple loaders reject stripped host-side Rust proc macros.
    # Sound has its own Cargo profile, independently of the desktop crate.
    for phase in ('DEV','TEST','RELEASE'):
        env['CARGO_PROFILE_'+phase+'_BUILD_OVERRIDE_STRIP']='none'
    env.update(CARGO_PROFILE_DEV_STRIP='none',CARGO_PROFILE_TEST_STRIP='none',CARGO_BUILD_JOBS='5')
    env.update(RUSTUP_AUTO_INSTALL='0',CARGO_NET_OFFLINE='true',CARGO_TARGET_DIR=str(root/'tiny/target'),MACOSX_DEPLOYMENT_TARGET='13.3')
    def run(*args, child=env, timeout=3600):
        subprocess.run(args,check=True,cwd=root,env=child,timeout=timeout,stdin=subprocess.DEVNULL)
    def verify(app,trial):
        c=app/'Contents'
        info=plistlib.loads((c/'Info.plist').read_bytes())
        check(info['CFBundleIdentifier']==ID+('.trial' if trial else '') and info['CFBundleExecutable']==TITLE and info['LSMinimumSystemVersion']=='13.3','Incorrect bundle')
        for name in (TITLE,'swoopdive-speech','glint-apple','swoopdive-play','swoopdive-range'):
            run('/usr/bin/lipo',c/'MacOS'/name,'-verify_arch',machine)
        check_worker(root,c/'MacOS/swoopdive-speech')
        r=c/'Resources/app'
        for name in ('engine.js','LICENSE.md','TRADEMARKS.md','licenses-rust.txt','licenses-js.txt','app/ui/index.html','app/lib/vision-model/NOTICE.md'):
            check((r/name).stat().st_size>0,name)
        model = r/'app/lib/vision-model/nanodet.onnx'
        check(hashlib.sha256(model.read_bytes()).hexdigest()=='4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186','Incorrect NanoDet model')
        # LLVM lipo accepts one -verify_arch argument per invocation.
        for required in ('arm64','x86_64'):
            run('/usr/bin/lipo',r/'build/computer-helper/akron-computer-helper','-verify_arch',required)
        run('/usr/bin/codesign','--verify','--deep','--strict','--all-architectures',app)
        run('node','scripts/mac-sign.js','check',app,'--adhoc',child=dict(env,MAC_SIGN_CONFIG='tiny/pack/mac/sign.config.js'))
    build_detector(root)
    swift=SOURCE/'tools/hybrid/mac/local'
    run('xcrun','swiftc','-swift-version','5','-O','-parse-as-library','-target',
        machine+'-apple-macosx13.3',swift/'GlintApple.swift','-o',root/'build/glint-apple')
    arcade=SOURCE/'tools/hybrid/mac/arcade'
    run('xcrun','swiftc','-swift-version','5','-O','-parse-as-library',
        root/'native/computer-helper-mac/GameFrame.swift',arcade/'FrameTest.swift',
        '-o',root/'build/test-game-frame')
    run(root/'build/test-game-frame')
    run('node',SOURCE/'tools/hybrid/mac/arena/wire.cjs',root/'build/test-game-frame')
    archive=root/'build/libgrid.a'
    run('rustc','--edition=2021','-O','-C','panic=abort','-C','strip=debuginfo',
        '--crate-type','staticlib','--crate-name','swoopdive_grid',
        '--remap-path-prefix',str(SOURCE)+'=src',arcade/'pilot.rs','-o',archive)
    brave=SOURCE/'tools/hybrid/mac/brave'
    run('xcrun','swiftc','-swift-version','5','-O','-parse-as-library',
        brave/'BraveHover.swift',brave/'HoverTests.swift','-o',root/'build/test-brave-hover')
    run(root/'build/test-brave-hover')
    run('xcrun','swiftc','-swift-version','5','-O','-parse-as-library','-target',
        machine+'-apple-macosx13.3',brave/'BraveWindow.swift',brave/'BraveCamera.swift',
        brave/'BravePilot.swift',brave/'BraveRain.swift',brave/'BravePaddle.swift',
        brave/'BraveGuide.swift',brave/'BraveHover.swift',
        brave/'BraveRainScore.swift',brave/'BoardCalibration.swift',archive,'-o',root/'build/swoopdive-play')
    run('xcrun','swiftc','-swift-version','5','-O','-parse-as-library','-target',
        machine+'-apple-macosx13.3',root/'native/computer-helper-mac/GameFrame.swift',
        SOURCE/'tools/hybrid/mac/arena/Range.swift','-o',root/'build/swoopdive-range')
    # Static Rust archives carry host paths in Mach-O debug symbols.
    for helper in ('swoopdive-play','glint-apple','swoopdive-range'):
        run('xcrun','strip','-S','-x',root/'build'/helper)
        run('/usr/bin/codesign','--force','--sign','-','--timestamp=none',root/'build'/helper)
    run(root/'build/swoopdive-play','--check')
    run(root/'build/swoopdive-range','--check')
    run('node','practice/build-vision.js')
    run('bash','scripts/build-helper.sh','--release')
    run('node','tiny/build.js')
    run(sys.executable,'-B','tools/hybrid/mac/check_js.py')
    run('cargo','test','--locked','--manifest-path','tiny/crates/sound/Cargo.toml','--test','wire')
    run('cargo','test','--locked','--release','--manifest-path','tiny/Cargo.toml','--bin','swoopdive')
    for mode in ('app','apart'):
        d=w/mode
        d.mkdir()
        run('bash','tiny/pack/build.sh',mode,arch)
        run('node','--check','tiny/dist/engine.js')
        run('node','-e',PACK,arch,mode,d)
        verify(d/(TITLE+'.app'),mode=='apart')
    original=w/'app'/(TITLE+'.app')
    dmg,=(w/'app').glob('*.dmg')
    mounted=Path(tempfile.mkdtemp(prefix='glint-restore-'))
    restored=w/'restored.app'
    run('/usr/bin/hdiutil','attach',dmg,'-readonly','-nobrowse','-noautoopen','-mountpoint',mounted)
    try:
        app,=mounted.glob('*.app')
        check(app.name==original.name and not app.is_symlink(),'Unexpected image')
        run('/usr/bin/ditto',app,restored)
    finally:
        run('/usr/bin/hdiutil','detach',mounted)
        mounted.rmdir()
    verify(restored,False)
    check(tree(original)==tree(restored),'Restored bytes or modes differ')
    trial=w/'apart'/(TITLE+'.app')/'Contents'
    home=w/'home'
    data=home/'profile'
    data.mkdir(parents=True)
    test=w/'smoke.js'
    test.write_text(SMOKE)
    proof=w/'proof.json'
    child=dict(PATH='/usr/bin:/bin:/usr/sbin:/sbin',HOME=str(home),CFFIXED_USER_HOME=str(home),TMPDIR=str(home),SWOOPDIVE_APP_DATA=str(data),SWOOPDIVE_UNSEEN='1',SWOOPDIVE_APP_TEST=str(test),GLINT_RES=str(trial/'Resources'),GLINT_AUTO=str(data/'autobot'),GLINT_PROOF=str(proof))
    start=time.monotonic()
    run(trial/'MacOS'/TITLE,child=child,timeout=100)
    elapsed=time.monotonic()-start
    result=json.loads(proof.read_text())
    check_detector(restored/'Contents/Resources/app/glint-vision')
    run(sys.executable,'-B',swift/'check.py',restored/'Contents/MacOS/glint-apple')
    run(restored/'Contents/MacOS/swoopdive-play','--check',timeout=10)
    run(restored/'Contents/MacOS/swoopdive-range','--check',timeout=10)
    check(result.get('motion') is True and result.get('barBlocked') is True and result['ipc'] is True and result['text']>100,'Trial proof missing')
    result.update(variant='isolated trial',start_to_exit_ms=round(1000*elapsed,1))
    run('/usr/bin/ditto',restored,out/original.name)
    verify(out/original.name,False)
    target=out/dmg.name
    shutil.copyfile(dmg,target)
    run('/usr/bin/hdiutil','verify',target)
    with target.open('rb') as stream:
        digest=hashlib.file_digest(stream,'sha256').hexdigest()
    (out/(dmg.name+'.sha256')).write_text(digest+'  '+dmg.name+'\n')
    (out/'trial.json').write_text(json.dumps(result,indent=2)+'\n')
    print(result)

if __name__=='__main__':
    check(sys.platform=='darwin' and len(sys.argv)==2,'Requires macOS and a new output directory')
    out=Path(sys.argv[1]).absolute()
    out.mkdir(mode=0o700)
    with tempfile.TemporaryDirectory(prefix='glint-native-') as w:
        build(Path(w).resolve(),out)
