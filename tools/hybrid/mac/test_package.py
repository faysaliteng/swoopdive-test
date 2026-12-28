"""No network, platform emulation, Swift build, application launch or signing."""
import json
import os
from pathlib import Path
import plistlib
import sys
import tempfile
import unittest
import zipfile
from unittest import mock
sys.dont_write_bytecode = True
import package as mac

REPO = Path(os.getenv('GLINT_R6_SOURCE', Path.cwd())).resolve()


class TestPackaging(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=mac.HERE)
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)

    def test_pin_rejects_wrong_runtime(self):
        path = self.tmp / 'fake.zip'
        path.write_bytes(b'not an electron distribution')
        with self.assertRaisesRegex(ValueError,'Wrong Electron'):
            mac.pin(path,'arm64')
        with self.assertRaisesRegex(ValueError,'differs'):
            mac.pin(path,'x64',mac.PIN['arm64'])
        with self.assertRaisesRegex(ValueError,'architecture'):
            mac.pin(path,'ppc')

    def test_links_stay_inside_bundle(self):
        folder = self.tmp / 'Contents'
        version = folder / 'Versions' / 'A'
        version.mkdir(parents=True)
        (version.parent / 'Current').symlink_to('A')
        self.assertEqual(mac.links(folder),{'Versions/Current':'A'})
        (folder / 'outside').symlink_to('..')
        with self.assertRaises(ValueError):
            mac.links(folder)

    def test_offline_zip_layout_only(self):
        archive = self.tmp / 'test.zip'
        base = mac.TITLE + '.app/Contents/'
        app = base + 'Resources/app/'
        with zipfile.ZipFile(archive,'w') as z:
            z.writestr(base + 'Info.plist',plistlib.dumps(dict(CFBundleExecutable=mac.TITLE,
                                                               CFBundleIdentifier=mac.BUNDLE)))
            z.writestr(base + 'MacOS/' + mac.TITLE,b'fixture')
            z.writestr(base + '_CodeSignature/CodeResources',b'fixture')
            helper = zipfile.ZipInfo(app + mac.NATIVE)
            helper.external_attr = 0o100755 << 16
            z.writestr(helper,b'fixture')
            for name in ['app/main.js','src/game-fruit.json','src/game-view.js',
                         'node_modules/onnxruntime-node/bin/napi-v6/darwin/arm64/onnxruntime_binding.node',
                         'node_modules/sherpa-onnx-darwin-arm64/sherpa-onnx.node']:
                z.writestr(app + name,b'fixture')
            z.writestr(app + 'app/lib/vision-model/nanodet.onnx',b'fixture')
        with mock.patch.object(mac,'MODEL',mac.hashlib.sha256(b'fixture').hexdigest()):
            self.assertEqual(mac.inspect_archive(archive,mac.digest(archive))['arch'],'arm64')
        with self.assertRaisesRegex(ValueError,'SHA-256'):
            mac.inspect_archive(archive,'0' * 64)
        with self.assertRaisesRegex(ValueError,'NanoDet'):
            mac.inspect_archive(archive,mac.digest(archive))

    def test_copy_refuses_linked_inputs(self):
        source = self.tmp / 'source'
        source.mkdir()
        (source / 'link').symlink_to('../other')
        with self.assertRaises(ValueError):
            mac.copy_checked(source,self.tmp / 'copy')

    def test_branded_bundle_preserves_executable_mode(self):
        contents = self.tmp / 'Contents'
        info = contents / 'Info.plist'
        binary = contents / 'MacOS/Electron'
        binary.parent.mkdir(parents=True)
        binary.write_bytes(b'stub')
        binary.chmod(0o755)
        info.write_bytes(plistlib.dumps({'CFBundleExecutable':'Electron'}))
        mac.update_bundle(self.tmp, mac.TITLE, mac.BUNDLE)
        self.assertFalse(binary.exists())
        self.assertTrue((binary.parent / mac.TITLE).stat().st_mode & 0o111)
        plist = plistlib.loads(info.read_bytes())
        self.assertEqual(plist['CFBundleIdentifier'],mac.BUNDLE)
        self.assertEqual(plist['CFBundleExecutable'],mac.TITLE)
        self.assertEqual(plist['CFBundleIconFile'],'Glint.icns')

    def test_offline_dependency_contract(self):
        with mock.patch.object(mac,'run') as command:
            mac.dependencies(self.tmp)
            self.assertEqual(command.call_count,3)
            for args, options in command.call_args_list:
                self.assertTrue(options['cwd'].is_relative_to(self.tmp))
                self.assertEqual(args[:2],('npm','ci'))
                self.assertIn('--offline',args)
                self.assertIn('--ignore-scripts',args)

    def test_select_native_architecture_and_model(self):
        app = self.tmp / 'app'
        model = app / 'app/lib/vision-model/nanodet.onnx'
        model.parent.mkdir(parents=True)
        model.write_bytes(b'artificial fixture')
        modules = self.tmp / 'modules'
        with self.assertRaisesRegex(ValueError,'weights'):
            mac.install_vision(app,modules,'arm64')
        for name in ['onnxruntime-common','onnxruntime-node']:
            base = modules / name
            (base / 'dist').mkdir(parents=True)
            (base / 'package.json').write_text('{"version":"1.22.0"}')
        for arch in ['arm64','x64']:
            sub = modules / 'onnxruntime-node/bin/napi-v6/darwin' / arch
            sub.mkdir(parents=True)
            for f in ['libonnxruntime.1.22.0.dylib','onnxruntime_binding.node']:
                (sub / f).write_text(arch)
        with mock.patch.object(mac,'MODEL',mac.digest(model)):
            mac.install_vision(app,modules,'arm64')
        target = app / 'node_modules/onnxruntime-node/bin/napi-v6/darwin'
        self.assertFalse((target / 'x64').exists())
        self.assertEqual((target / 'arm64/onnxruntime_binding.node').read_text(),'arm64')

    def test_real_r6_staging_with_stubs(self):
        # Run the exact r6 file staging logic with empty fixture binaries. It
        # never calls a shell, compiles Swift or executes a packaged application.
        source = self.tmp / 'checkout'
        script = mac.snapshot(REPO, source)
        self.assertNotIn('voice-mac/build.sh',(source / 'scripts/build-helper.sh').read_text())
        self.assertEqual(mac.digest(source / 'app/lib/vision-model/nanodet.onnx'),mac.MODEL)
        stage = self.tmp / 'stage'
        app = stage / 'Electron.app/Contents/Resources/app'
        for dep in ['sherpa-onnx-node','sherpa-onnx-darwin-arm64']:
            (app / 'node_modules' / dep).mkdir(parents=True)
            (app / 'node_modules' / dep / 'package.json').write_text('{"version":"2.0.4"}')
        for dep in ['pngjs','ws']:
            (source / 'node_modules' / dep).mkdir(parents=True)
        (app.parent.parent / 'Info.plist').write_bytes(plistlib.dumps({'CFBundleExecutable':'Electron'}))
        (stage / 'version').write_text(mac.VERSION)
        (source / mac.NATIVE).parent.mkdir(parents=True)
        (source / mac.NATIVE).write_bytes(b'helper fixture')
        mac.run(sys.executable,script,'--stage',stage,'--target','darwin','--arch','arm64',
                '--helper',source / mac.NATIVE,cwd=source)
        meta = plistlib.loads((app.parent.parent / 'Info.plist').read_bytes())
        self.assertEqual(meta['CFBundleIdentifier'],mac.BUNDLE)
        self.assertEqual(json.loads((app / 'package.json').read_text())['main'],'app/main.js')
        self.assertEqual((app / mac.NATIVE).read_bytes(),b'helper fixture')
        self.assertIn(mac.BUNDLE,(app / 'app/main.js').read_text())
        self.assertIn('GlintMotionLab-r6',(app / 'app/main.js').read_text())
        for rel in ('src/game-fruit.json','src/game-view.js','src/game-policies.json'):
            self.assertEqual(mac.digest(app / rel),mac.digest(REPO / rel))


if __name__ == '__main__':
    unittest.main(verbosity=2)
