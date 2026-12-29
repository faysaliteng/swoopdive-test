"""Offline checks of the staging and report gates. No compilation, rendering or device use."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET

import android_build as b


SOURCE = b.HERE.parents[2] / "android"
if len(sys.argv) == 2:
    SOURCE = Path(sys.argv.pop()).resolve()


class Gates(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(dir=b.HERE)
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.staged = self.root / "project"
        b.stage(SOURCE, self.staged)

    def test_production_sources_and_notices_unchanged(self):
        for path in (SOURCE / "app/src").rglob("*"):
            if path.is_file() and path.relative_to(SOURCE / "app/src").parts[0] in {"main", "test"}:
                original = path.read_bytes()
                copied = (self.staged / path.relative_to(SOURCE)).read_bytes()
                if path.name in {"ic_launcher_front.xml", "ic_launcher_back.xml", "ic_logo.xml", "ic_notice.xml"}:
                    self.assertNotEqual(original, copied)
                    self.assertEqual((b.HERE / "icons" / path.name).read_bytes(), copied)
                    ET.fromstring(copied)
                else:
                    self.assertEqual(original, copied)
        test = self.staged / "app/src/test/kotlin/com/swoopdive/app/phone/PhoneTest.kt"
        self.assertEqual("SwoopDive", b.BRAND)
        self.assertNotEqual(b.NS + ".debug", b.APP)
        self.assertEqual("SwoopDive-android-debug.apk", b.APK)
        self.assertIn(b.APK, (b.HERE / "smoke.sh").read_text())
        self.assertIn('press("Send to SwoopDive")', test.read_text())
        gradle = (self.staged / "app/build.gradle.kts").read_text()
        self.assertIn(f'applicationId = "{b.BASE}"', gradle)
        self.assertIn(f'testInstrumentationRunner = "{b.RUNNER}"', gradle)
        self.assertIn('applicationIdSuffix = ".debug"', gradle)
        for file in ["app/src/debug", "keystore.properties", "local.properties", "device-test.sh"]:
            self.assertFalse((self.staged / file).exists())

    def test_symlinks_and_wrapper_changes_rejected(self):
        # Start from an independent input copy. Keep the checkout read-only.
        script = self.staged / "gradlew"
        script.write_text("changed")
        with self.assertRaisesRegex(ValueError, "wrapper"):
            b.stage(self.staged, self.root / "bad")
        script.unlink()
        script.symlink_to(SOURCE / "gradlew")
        with self.assertRaisesRegex(ValueError, "Unsafe input"):
            b.stage(self.staged, self.root / "linked")

    def test_isolated_https_mirror_covers_plugin_dependencies_and_robolectric(self):
        settings = (self.staged / "settings.gradle.kts").read_text()
        gradle = (self.staged / "app/build.gradle.kts").read_text()
        for block in settings.split("dependencyResolutionManagement"):
            self.assertEqual(1, block.count(b.CENTRAL_MIRROR))
            self.assertLess(block.index(b.CENTRAL_MIRROR), block.index("mavenCentral()"))
            self.assertLess(block.index("google"), block.index(b.CENTRAL_MIRROR))
            self.assertIn('gradleProperty("glintCentralMirror")', block)
        self.assertIn(f'"robolectric.dependency.repo.url", "{b.CENTRAL_MIRROR}"', gradle)
        self.assertNotIn("http://", settings)
        self.assertIn("RepositoriesMode.FAIL_ON_PROJECT_REPOS", settings)
        self.assertIn("distributionSha256Sum=", (self.staged / "gradle/wrapper/gradle-wrapper.properties").read_text())

    def test_manifest_gate(self):
        # Assemble only a verifier input fixture from the real uncompiled manifest.
        root = ET.parse(self.staged / "app/src/main/AndroidManifest.xml").getroot()
        root.set("package", b.APP)
        ET.SubElement(root, "uses-sdk", {b.XML + "minSdkVersion": "30", b.XML + "targetSdkVersion": "36"})
        app = root.find("application")
        app.set(b.XML + "debuggable", "true")
        for child in app:
            child.set(b.XML + "name", b.NS + child.get(b.XML + "name"))
        b.check_manifest(root)
        provider = ET.SubElement(app, "provider")
        with self.assertRaises(ValueError):
            b.check_manifest(root)
        app.remove(provider)
        extra = ET.SubElement(root, "uses-permission", {b.XML + "name": "android.permission.CAMERA"})
        with self.assertRaises(ValueError):
            b.check_manifest(root)
        root.remove(extra)
        app.find("service").set(b.XML + "permission", "")
        with self.assertRaisesRegex(ValueError, "binding protection"):
            b.check_manifest(root)

    def test_missing_tests_rejected(self):
        with self.assertRaisesRegex(ValueError, "Missing Android unit tests"):
            b.results(self.root)

    def test_gates_fail_before_sdk_or_device_access(self):
        for script in ["build.sh", "smoke.sh"]:
            subprocess.run(["bash", "-n", b.HERE / script], check=True)
            run = subprocess.run(["bash", b.HERE / script, self.root / "out"],
                                 capture_output=True, env={"PATH": "/bin:/usr/bin"})
            self.assertNotEqual(run.returncode, 0)
            self.assertFalse((self.root / "out").exists())


if __name__ == "__main__":
    unittest.main()
