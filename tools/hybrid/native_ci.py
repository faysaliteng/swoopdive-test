#!/usr/bin/env python3
"""Package the Rust desktop in a private workspace on a Windows or Linux runner."""
from pathlib import Path
import os, sys, shutil, subprocess, tempfile, hashlib
from mac.native import SOURCE, ID, TITLE, prepare, tree, check, build_detector, check_detector, check_worker

def prepare_ci(root):
    def edit(name, old, new):
        f=root/name
        text=f.read_text('utf8')
        check(text.count(old)==1, 'Review '+name)
        f.write_text(text.replace(old,new),'utf8',newline='\n')
    edit('tiny/src/main.rs','std::env::var_os("HOME").map(PathBuf::from).filter(|p|p.is_absolute()).expect("Missing home").join("Library/Application Support/Glint Motion Lab Native")',
         'let base=if cfg!(windows) { std::env::var_os("APPDATA").map(PathBuf::from) } else { std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).filter(|p|p.is_absolute()).or_else(||std::env::var_os("HOME").map(|h|PathBuf::from(h).join(".config"))) }; base.filter(|p|p.is_absolute()).expect("Missing config root").join("Glint Motion Lab Native")')
    edit('tiny/src/main.rs','before_start(hidden || script().is_some())','before_start(true)')
    edit('tiny/src/windows.rs','com.akronlogic.swoopdive',ID)
    edit('app/lib/linux.js','swoopdive.desktop','swoopdive-motion-test.desktop')
    edit('tiny/crates/seal/src/linux.rs','"Chromium Keys";','"Glint Motion Lab Keys";')
    edit('tiny/crates/seal/src/linux.rs','"Chromium Safe Storage";','"Glint Motion Lab Safe Storage";')
    script='tiny/pack/build.sh'
    edit(script,'[[ -z "$EXE" ]] || one "$ROOT/tiny/crates/update" bin swoopdive-setup swoopdive-setup --no-default-features','')
    edit(script,'ls "$(rustc --print target-libdir --target "$TRIPLE")"/libstd-*.rlib >/dev/null','rustc --version')
    edit(script,'one "$ROOT/tiny" bin swoopdive "$TO" --features "$F"','(cd "$ROOT/tiny" && cargo test --locked --release --target "$TRIPLE" --bin swoopdive --features "$F")\n    one "$ROOT/tiny" bin swoopdive "$TO" --features "$F"')
    linux='tiny/pack/linux.js'
    edit(linux,"['postinst', 'postrm']","[]")
    edit(linux,"['Homepage', 'https://github.com/faysaliteng/swoopdive'], ","")
    edit(linux,"'AkronLogic'","'Independent motion test build <build@localhost.invalid>'")
    edit(linux,'[16, 24, 32, 48, 64, 128, 256, 512]','[256]')
    edit(linux,"'libxtst6'","'libxtst6', 'libxdo3', 'libasound2t64 | libasound2'")
    shutil.copyfile(root/'tools/hybrid/mac/icons/icon.png',root/'app/icons/linux/256x256.png')
    for f in (root/linux,root/'tiny/pack/linux/swoopdive.desktop'):
        # Keep the desktop label, isolate package name, icon and installation path.
        s=f.read_text().replace('swoopdive-app','swoopdive').replace('swoopdive','swoopdive-motion-test')
        s=s.replace('opt/SwoopDive','opt/swoopdive-motion-test')
        f.write_text(s,'utf8',newline='\n')
    (root/'tiny/pack/linux/swoopdive.desktop').rename(root/'tiny/pack/linux/swoopdive-motion-test.desktop')

PORTABLE = """
const p=require('./tiny/pack/parts'),l=require('./tiny/pack/lib'),linux=require('./tiny/pack/linux');
const win=process.platform==='win32', b='tiny/built/x64/', e=win?'.exe':'';
const x={version:l.version(),arch:'x64',program:b+'SwoopDive'+e,beside:[b+'swoopdive-speech'+e],out:'art'};
p.complete(x); if(l.forTests(x.program)) throw Error('Trial binary');
if(win) require('./tiny/pack/windows').tree(x);
else linux.deb(x,linux.debTree(x));
"""

def ci(bash,out):
    win=sys.platform=='win32'
    check(win or sys.platform=='linux','Expected Windows or Linux')
    out.mkdir()
    # Use the runner workspace, never the user's TEMP (which may be an 8.3 alias).
    with tempfile.TemporaryDirectory(prefix='glint-native-',dir=out.parent.resolve()) as tmp:
        root=Path(tmp)/'src'
        prepare(SOURCE,root)
        prepare_ci(root)
        build_detector(root)
        env=os.environ.copy()
        if win:
            env['GLINT_WIN_SOURCE']=str(root.resolve(strict=True))
            env['GLINT_WIN_CARGO']=str(Path(env.get('CARGO_HOME', Path.home()/'.cargo')).resolve(strict=True))
        def run(*cmd):
            subprocess.run(cmd,cwd=root,check=True,env=env,stdin=subprocess.DEVNULL)
        if win:
            run('node','-e',"require('./tiny/pack/windows').ico(['tools/hybrid/mac/icons/icon.png'],'tiny/icons/icon.ico')")
        else:
            run(bash,'scripts/build-helper-linux.sh','x64')
            run(bash,str(SOURCE/'tools/hybrid/linux/test.sh'),'build/computer-helper-linux/x64/akron-linux-helper')
        run('node','practice/build-vision.js')
        run('cargo','test','--locked','--manifest-path','tiny/crates/sound/Cargo.toml','--test','wire')
        run(bash,'tiny/pack/build.sh','app','x64')
        run('node','--check','tiny/dist/engine.js')
        run('node','-e',PORTABLE)
        if win:
            import zipfile
            file=Path(shutil.make_archive(str(out/'SwoopDive-test-win-x64'),'zip',root/'art/app'))
            with zipfile.ZipFile(file) as archive:
                check(archive.testzip() is None,'ZIP integrity')
                archive.extractall(root/'restore')
            check(tree(root/'restore')==tree(root/'art/app'),'ZIP restore')
            check_detector(root/'restore/resources/app/glint-vision')
            check_worker(root,root/'restore/swoopdive-speech.exe')
        else:
            built,=(root/'art').glob('*.deb')
            file=out/'swoopdive-motion-test-amd64.deb'
            shutil.copyfile(built,file)
            run('dpkg-deb','--info',file)
            run('dpkg-deb','--extract',file,'restore')
            check(tree(root/'restore/opt')==tree(root/'art/deb/opt'),'DEB restore')
            check_detector(root/'restore/opt/swoopdive-motion-test/resources/app/glint-vision')
            check_worker(root,root/'restore/opt/swoopdive-motion-test/swoopdive-speech')
        with file.open('rb') as f:
            (out/'SHA256SUMS').write_text(hashlib.file_digest(f,'sha256').hexdigest()+'  '+file.name+'\n',newline='\n')

if __name__=='__main__':
    ci(sys.argv[1],Path(sys.argv[2]).absolute())
