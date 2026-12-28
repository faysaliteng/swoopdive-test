"""Prepare a disposable copy of Glint's Android target and check actual build outputs."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
BRAND = "Glint Motion Lab Dev"
BASE = "org.glintmotionlab.hybrid"
APP = BASE + ".debug"
NS = "com.swoopdive.app"
RUNNER = NS + ".glint.GlintSmoke"
APK = "Glint-Motion-Lab-android-debug.apk"
XML = "{http://schemas.android.com/apk/res/android}"
# https://docs.cloud.google.com/docs/buildpacks/java#google_cloud_hosted_maven_central_mirror
CENTRAL_MIRROR = "https://maven-central.storage-download.googleapis.com/maven2"
PERMISSIONS = {"android.permission." + x for x in ("INTERNET", "POST_NOTIFICATIONS", "RECORD_AUDIO")}
WRAPPER = {
    "gradlew": "fb68debc1b1acf8ec55dc0d5e5495e1dedd0bd6b61f304bee61613eeb2bd9b92",
    "gradle/wrapper/gradle-wrapper.jar": "76805e32c009c0cf0dd5d206bddc9fb22ea42e84db904b764f3047de095493f3",
    "gradle/wrapper/gradle-wrapper.properties": "182807858dbaf4ea85f9a9c885f6793076691ddac02ff50dd99d692454cd8ea7",
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def change(path, before, after):
    text = path.read_text(encoding="utf-8")
    require(text.count(before) == 1, f"Review changed source in {path.name}")
    path.write_text(text.replace(before, after), encoding="utf-8")


def stage(src, dest):
    """Only production inputs and upstream JVM tests, never owner keys or the debug shell provider."""
    require(src.is_dir() and not src.is_symlink(), "Android source root missing or linked")
    dest.mkdir()
    def copy(rel):
        path = src / rel
        require(path.resolve() == src.resolve() / rel and path.is_file(), f"Unsafe input {rel}")
        target = dest / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
    for rel in [*WRAPPER, "build.gradle.kts", "settings.gradle.kts", "gradle.properties",
                "app/build.gradle.kts"]:
        copy(rel)
    for rel, expected in WRAPPER.items():
        require(sha(dest / rel) == expected, f"Review changed Gradle wrapper {rel}")
    for subtree in ("main", "test"):
        root = src / "app/src" / subtree
        require(root.is_dir() and not root.is_symlink(), f"Missing {subtree} tree")
        for path in root.rglob("*"):
            require(not path.is_symlink(), f"Unexpected symlink {path.name}")
            if not path.is_dir():
                require(path.suffix in {".kt", ".xml", ".txt"}, f"Review unexpected input {path.name}")
                copy(path.relative_to(src))

    gradle = dest / "app/build.gradle.kts"
    # Scope the alternate Maven Central endpoint to this disposable project. The Android
    # plugin, its classpath, the test dependencies and Robolectric's own resolver all need it.
    settings = dest / "settings.gradle.kts"
    mirror = ('if (providers.gradleProperty("glintCentralMirror").isPresent) '
              f'maven {{ url = uri("{CENTRAL_MIRROR}/") }}')
    change(settings, '        mavenCentral()', f'        {mirror}\n        mavenCentral()')
    change(settings, 'repositories { google(); mavenCentral() }',
           f'repositories {{ google(); {mirror}; mavenCentral() }}')
    change(gradle, 'it.maxHeapSize = "2g";',
           'it.maxHeapSize = "2g"; '
           'if (providers.gradleProperty("glintCentralMirror").isPresent) '
           f'it.systemProperty("robolectric.dependency.repo.url", "{CENTRAL_MIRROR}");')
    # Robolectric 4.18 native graphics treats an encoded jar URL as a literal file path.
    # On a Mac the same private cache directory also has a space-free volume path.
    change(gradle, 'gradle.gradleUserHomeDir.resolve("caches/robolectric").path',
           'providers.gradleProperty("glintMacCache").orNull ?: '
           'gradle.gradleUserHomeDir.resolve("caches/robolectric").path')
    change(gradle, f'applicationId = "{NS}"',
           f'applicationId = "{BASE}"\n        testInstrumentationRunner = "{RUNNER}"')
    change(gradle, 'versionNameSuffix = "-test"', 'versionNameSuffix = "-glint-dev"')
    # Keep namespace and manifest components as authored. The application ID alone changes.
    main = dest / "app/src/main"
    for rel in ("res/values/strings.xml", "res/raw/privacy.txt"):
        path = main / rel
        text = path.read_text(encoding="utf-8")
        path.write_text(text.replace("SwoopDive", BRAND), encoding="utf-8")
    require(ET.parse(main / "res/values/strings.xml").find("string[@name='app_name']").text == BRAND,
            "Wrong launcher label")
    require("Copyright (c) 2026 AkronLogic" in (main / "res/raw/licences.txt").read_text(),
            "Review upstream attribution")
    # PhoneTest locates this button by the visible English label. Keep its exact-match assertion.
    change(dest / "app/src/test/kotlin/com/swoopdive/app/phone/PhoneTest.kt",
           'press("Send to SwoopDive")', f'press("Send to {BRAND}")')
    runner = dest / "app/src/androidTest/java/com/swoopdive/app/glint/GlintSmoke.java"
    runner.parent.mkdir(parents=True)
    shutil.copyfile(HERE / "GlintSmoke.java", runner)


def check_manifest(root, test=False):
    require(root.get("package") == APP + (".test" if test else ""), "Wrong install identity")
    if test:
        runner, = root.findall("instrumentation")
        require(runner.get(XML + "targetPackage") == APP and runner.get(XML + "name") == RUNNER,
                "Wrong instrumentation target")
        return
    sdk = root.find("uses-sdk")
    require(sdk is not None and sdk.get(XML + "minSdkVersion") == "30" and
            sdk.get(XML + "targetSdkVersion") == "36", "Wrong SDK limits")
    permissions = {p.get(XML + "name") for p in root if p.tag.startswith("uses-permission")}
    require(permissions == PERMISSIONS, "Unexpected app permissions")
    app, = root.findall("application")
    require(app.get(XML + "debuggable") == "true" and app.get(XML + "allowBackup") == "false",
            "Expected a debug build with backup disabled")
    require(root.find("instrumentation") is None and app.find("provider") is None and
            app.find("activity-alias") is None, "Unexpected provider, instrumentation or activity alias")
    for tag, suffix, exported in (("activity", ".MainActivity", "true"),
                                  ("service", ".phone.HandsService", "true"),
                                  ("receiver", ".phone.StopReceiver", "false")):
        component, = app.findall(tag)
        require(component.get(XML + "name") == NS + suffix and
                component.get(XML + "exported") == exported, f"Unexpected {tag}")
    require(app.find("service").get(XML + "permission") == "android.permission.BIND_ACCESSIBILITY_SERVICE",
            "Accessibility service binding protection missing")


def results(build):
    suites = sorted((build / "test-results/testDebugUnitTest").glob("TEST-*.xml"))
    summary = {}
    for path in suites:
        root = ET.parse(path).getroot()
        name = root.attrib["name"].split(".")[-1]
        total = int(root.attrib["tests"])
        skipped = int(root.attrib["skipped"])
        require(total > 0 and not int(root.attrib["failures"]) and not int(root.attrib["errors"]),
                f"Unsuccessful test suite {name}")
        require(skipped == (total if name == "RealAiTest" else 0), f"Unexpected test selection {name}")
        summary[name] = dict(passed=total - skipped, skipped=skipped)
    require({"JobTest", "LinesTest", "RulesTest", "ScreenTest", "ServicesTest", "StreamTest",
             "PhoneTest", "RealAiTest"} <= summary.keys(), "Missing Android unit tests")
    lint = ET.parse(build / "reports/lint-results-debug.xml").findall("issue")
    require(not any(i.get("severity") in {"Error", "Fatal"} for i in lint), "Lint errors")
    return dict(jvmSuites=summary, lintWarnings=sum(i.get("severity") == "Warning" for i in lint))


def verify(dest, sdk, out):
    build = dest / "app/build"
    report = results(build)
    app = build / "outputs/apk/debug/app-debug.apk"
    test = build / "outputs/apk/androidTest/debug/app-debug-androidTest.apk"
    tools = sdk / "build-tools/36.0.0"
    cmdline = sdk / "cmdline-tools/latest"
    analyzer = [cmdline / "bin/apkanalyzer"]
    if " " in str(cmdline.resolve()):
        # The SDK launcher expands its -D...toolsdir unquoted. Invoke its same CLI with argv.
        analyzer = ["java", f"-Dcom.android.sdklib.toolsdir={cmdline}", "-classpath",
                    cmdline / "lib/apkanalyzer-classpath.jar", "com.android.tools.apk.analyzer.ApkAnalyzerCli"]

    def read(*args):
        return subprocess.check_output(args, text=True)

    signers = []
    for path in (app, test):
        require(path.is_file() and not path.is_symlink(), "Build must produce regular APK files")
        subprocess.run([tools / "zipalign", "-c", "-P", "16", "4", path], check=True)
        certs = read(tools / "apksigner", "verify", "--verbose", "--print-certs", path)
        signer, = re.findall(r"Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})", certs)
        signers.append(signer)
        check_manifest(ET.fromstring(read(*analyzer, "manifest", "print", path)), path == test)
    require(signers[0] == signers[1], "App and instrumentation signatures differ")
    badging = read(tools / "aapt", "dump", "badging", app)
    require(f"application-label:'{BRAND}'" in badging and
            f"launchable-activity: name='{NS}.MainActivity'" in badging, "Invalid launcher")
    with zipfile.ZipFile(app) as archive:
        require(archive.testzip() is None and "classes.dex" in archive.namelist(), "Invalid APK contents")
        for name in archive.namelist():
            require(name not in {"assets/test.html", "assets/scripts.txt"} and
                    not name.lower().endswith((".jks", ".keystore", ".pem")), "Unexpected APK content")
        require(archive.read("res/raw/licences.txt") ==
                (dest / "app/src/main/res/raw/licences.txt").read_bytes(), "Missing upstream licence")
    digest = sha(app)
    report.update(package=APP, label=BRAND, artifact=APK, sha256=digest,
                  minSdk=30, targetSdk=36, permissions=sorted(PERMISSIONS),
                  testApkSha256=sha(test), signerSHA256=signers[0], buildType="debug",
                  providerTested=False, deviceTested=False, instrumentation="See separate smoke.json if run")
    shutil.copyfile(test, out / "instrumentation.apk")
    public = out / "public"
    public.mkdir()
    shutil.copyfile(app, public / APK)
    (public / "verification.json").write_text(json.dumps(report, indent=2) + "\n")
    (public / "SHA256SUMS").write_text(f"{digest}  {APK}\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    {"stage": stage, "verify": verify}[sys.argv[1]](*map(Path, sys.argv[2:]))
