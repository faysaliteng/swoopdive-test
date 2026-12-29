#!/usr/bin/env python3
"""Build a relocatable detector from verified Microsoft CPU archives. Offline by default."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
# Version, byte count and SHA-256 from the official GitHub release assets.
PINS = {
    "osx-arm64": ("1.32.0", 38721388, "8ddca23f532b9d4fbb279ba9b08dab6c0ac94fdc9aec2eb44a1db7049216c043"),
    "osx-x86_64": ("1.23.2", 11676322, "d10359e16347b57d9959f7e80a225a5b4a66ed7d7e007274a15cae86836485a6"),
    "linux-x64": ("1.32.0", 13425244, "bb169b7e374731730d2ae406fb39de7be4b315f413a9132efe896261c31bb503"),
    "linux-aarch64": ("1.32.0", 11167120, "81a46251dd90da4122f4b9ceb4433f836fbc79ee1eddffca7c09033af81a1939"),
    "win-x64": ("1.32.0", 96945131, "aaa1d04fcf86bd31e84b90bc0cbde80e632bd0720dcc5d8ba05c4fe45c09d127"),
    "win-arm64": ("1.32.0", 97544700, "5eacf4eb3bee0cc99e280ddef563c90c561de61b1e08809fe648922326e3ce50"),
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def host():
    os_name = {"darwin": "osx", "linux": "linux", "win32": "win"}[sys.platform]
    machine = platform.machine().lower()
    if machine in ("arm64", "aarch64"):
        arch = "aarch64" if os_name == "linux" else "arm64"
    elif machine in ("x86_64", "amd64"):
        arch = "x86_64" if os_name == "osx" else "x64"
    else:
        raise ValueError("Unsupported detector architecture")
    return os_name + "-" + arch


def archive_for(target, cache, fetch):
    version, size, sha = PINS[target]
    name = f"onnxruntime-{target}-{version}" + (".zip" if target.startswith("win-") else ".tgz")
    url = f"https://github.com/microsoft/onnxruntime/releases/download/v{version}/{name}"
    require(not cache.is_symlink(), "Refusing linked cache")
    path = cache / name

    def verify(file):
        require(not file.is_symlink() and file.is_file(), f"Missing or linked archive {name}")
        require(file.stat().st_size == size and digest(file) == sha, f"Corrupt archive {name}")

    if not path.exists() and fetch:
        cache.mkdir(mode=0o700, parents=True, exist_ok=True)
        require(not path.is_symlink(), "Refusing linked archive")
        with tempfile.TemporaryDirectory(dir=cache) as tmp:
            part = Path(tmp) / "download"
            subprocess.run([
                "curl.exe" if os.name == "nt" else "curl", "-q", "--proto", "=https",
                "--proto-redir", "=https", "--fail", "--location", "--silent", "--show-error",
                "--retry", "2", "--connect-timeout", "20", "--max-time", "900",
                "--max-filesize", str(size), "--output", str(part), url,
            ], check=True, stdin=subprocess.DEVNULL, timeout=2800)
            verify(part)
            os.replace(part, path)
    verify(path)
    return path, url


def extract(archive, work, target):
    """Only copy explicitly named regular members to fixed names, never extract links."""
    version = PINS[target][0]
    wanted = {"LICENSE", "ThirdPartyNotices.txt", "include/onnxruntime_c_api.h",
              "include/onnxruntime_ep_c_api.h"}
    if version == "1.32.0":
        wanted.add("include/onnxruntime_error_code.h")
    if target.startswith("osx-"):
        wanted.add(f"lib/libonnxruntime.{version}.dylib")
    elif target.startswith("linux-"):
        wanted.add(f"lib/libonnxruntime.so.{version}")
    else:
        wanted.update({"lib/onnxruntime.lib", "lib/onnxruntime.dll"})
    root = archive.stem + "/"
    found = set()

    def copy(name, size, regular, reader):
        if name.startswith("./"):
            name = name[2:]
        if not name.startswith(root) or name[len(root):] not in wanted:
            return
        rel = name[len(root):]
        require(regular and rel not in found and 0 < size < 128 * 1024**2, "Invalid release member")
        dst = work / Path(rel).name
        with reader() as src, dst.open("xb") as out:
            shutil.copyfileobj(src, out)
        require(dst.stat().st_size == size, "Truncated release member")
        found.add(rel)

    if archive.suffix == ".zip":
        with zipfile.ZipFile(archive) as z:
            for info in z.infolist():
                regular = stat.S_IFMT(info.external_attr >> 16) in (0, stat.S_IFREG) and not info.is_dir()
                copy(info.filename, info.file_size, regular, lambda: z.open(info))
    else:
        with tarfile.open(archive, "r:gz") as t:
            for member in t:
                copy(member.name, member.size, member.isfile(), lambda: t.extractfile(member))
    require(found == wanted, f"Missing release members {sorted(wanted - found)}")


def msvc_environment(env, work, target):
    """Discover the Visual Studio toolchain outside a Developer Command Prompt."""
    # dict(os.environ) drops Windows case-insensitive key lookup.
    env = {name.upper(): value for name, value in env.items()}
    arch = target.removeprefix('win-')
    if env.get("VSCMD_ARG_TGT_ARCH") == arch and shutil.which("cl.exe", path=env.get("PATH")):
        return env
    finder = (Path(env["PROGRAMFILES(X86)"]) / "Microsoft Visual Studio" /
              "Installer" / "vswhere.exe")
    root = subprocess.check_output(
        [finder, "-latest", "-products", "*", "-requires",
         "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath", "-utf8"],
        text=True, encoding="utf-8-sig", timeout=30
    ).strip()
    script = Path(root) / "Common7" / "Tools" / "VsDevCmd.bat"
    require(root and script.is_absolute() and script.is_file(), "Missing Visual Studio C++ toolchain")
    require(arch in ("x64", "arm64"), "Unsupported Visual Studio target")
    # Keep compiler changes local to this process. Never emit the runner environment.
    launcher = work / "glint-compiler.cmd"
    launcher.write_text(
        '@echo off\ncall "%GLINT_VS_SCRIPT%" -no_logo -host_arch=x64 -arch=' + arch +
        ' >nul || exit /b 1\nset PATH\nset INCLUDE\nset LIB\n', encoding="ascii"
    )
    variables = subprocess.check_output(
        [env['COMSPEC'], "/d", "/u", "/c", launcher.name], cwd=work,
        env=dict(env, GLINT_VS_SCRIPT=str(script)), timeout=90, encoding="utf-16le"
    )
    for line in variables.splitlines():
        name, _, value = line.partition("=")
        if name.upper() in ("PATH", "INCLUDE", "LIB", "LIBPATH"):
            env[name.upper()] = value
    require("INCLUDE" in env and "LIB" in env, "Visual Studio development environment unavailable")
    return env


def compile_worker(target, work, binary):
    version = PINS[target][0]
    src = HERE / "worker.cpp"
    # A generated forced-include avoids different MSVC and POSIX treatment of quoted defines.
    pin = work / "runtime_pin.h"
    pin.write_text(f'#define GLINT_ORT_VERSION "{version}"\n', encoding="ascii")
    common = ["-std=c++17", "-O3", "-Wall", "-Wextra", "-Werror", "-fstack-protector-strong",
              "-ffp-contract=off", "-isystem", str(work), "-include", str(pin), str(src)]
    exe = binary / "glint-vision"
    if target.startswith("osx-"):
        lib = work / f"libonnxruntime.{version}.dylib"
        arch = target[4:]
        install_name = subprocess.check_output(["otool", "-D", lib], text=True).splitlines()[-1]
        require(install_name in ("@rpath/libonnxruntime.1.dylib", "@rpath/" + lib.name), "Unexpected install name")
        minimum = subprocess.check_output(["xcrun", "vtool", "-show-build", lib], text=True)
        deploy = re.search(r"\bminos\s+(\d+\.\d+)", minimum)
        require(deploy is not None, "Runtime deployment target missing")
        deployment = max("13.3", deploy.group(1), key=lambda s: tuple(map(int, s.split("."))))
        cmd = ["xcrun", "clang++", "-target", f"{arch}-apple-macosx{deployment}",
               *common, str(lib), "-Wl,-rpath,@loader_path", "-o", str(exe)]
        lib_out = binary / Path(install_name).name
    elif target.startswith("linux-"):
        lib = work / f"libonnxruntime.so.{version}"
        lib_out = binary / "libonnxruntime.so.1"
        cmd = ["c++", *common, "-fPIE", "-pie", "-Wl,-z,relro,-z,now,-z,noexecstack,-rpath,$ORIGIN",
               str(lib), "-lcrypto", "-o", str(exe)]
    else:
        lib = work / "onnxruntime.dll"
        lib_out = binary / lib.name
        exe = exe.with_suffix(".exe")
        cmd = ["cl.exe", "/nologo", "/std:c++17", "/O2", "/EHsc", "/MT", "/W4", "/WX",
               "/fp:strict", "/utf-8", "/D_WIN32_WINNT=0x0A00", "/external:I" + str(work),
               "/external:W0", "/FI" + str(pin), str(src), str(work / "onnxruntime.lib"), "bcrypt.lib",
               "/Fe:" + str(exe), "/link", "/DYNAMICBASE", "/NXCOMPAT"]
    env = dict(os.environ, TMPDIR=str(work), TEMP=str(work), TMP=str(work))
    if target.startswith("win-"):
        env = msvc_environment(env, work, target)
        cmd[0] = shutil.which("cl.exe", path=env["PATH"])
        require(cmd[0], "Missing Visual Studio C++ compiler")
    subprocess.run(cmd, check=True, cwd=work, env=env, stdin=subprocess.DEVNULL, timeout=300)
    shutil.copyfile(lib, lib_out)
    if os.name != "nt":
        lib_out.chmod(0o755)
    return exe, lib_out


def build(archive, url, target, out):
    require(not out.exists() and not out.is_symlink(), "Use a fresh output directory")
    require(target == host() or (sys.platform == "darwin" and target.startswith("osx-")),
            "Build on the target OS and architecture or use --download-only")
    out.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        work = Path(tmp)
        stage = work / "stage"
        binary = stage / "bin"
        licenses = stage / "licenses"
        binary.mkdir(parents=True)
        licenses.mkdir()
        # Always extract from our private verified copy, even for a shared CI cache.
        snapshot = work / archive.name
        shutil.copyfile(archive, snapshot)
        require(snapshot.stat().st_size == PINS[target][1] and digest(snapshot) == PINS[target][2],
                "Archive changed during staging")
        extract(snapshot, work, target)
        exe, lib = compile_worker(target, work, binary)
        for name in ("LICENSE", "ThirdPartyNotices.txt"):
            shutil.copyfile(work / name, licenses / ("onnxruntime-" + name))
        record = {"target": target, "version": PINS[target][0], "source": url,
                  "archive_sha256": PINS[target][2], "worker_source_sha256": digest(HERE / "worker.cpp"),
                  "unsigned_sha256": {f.name: digest(f) for f in (exe, lib)}}
        (licenses / "onnxruntime-release.json").write_text(json.dumps(record, indent=2) + "\n", "utf-8")
        stage.rename(out)
    print(json.dumps(record))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", choices=PINS, default=host())
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--fetch", action="store_true", help="permit HTTPS for the pinned missing archive")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--out", type=Path, help="new staging directory")
    group.add_argument("--download-only", action="store_true", help="check the archive without compiling")
    args = parser.parse_args()
    file, origin = archive_for(args.target, args.cache.absolute(), args.fetch)
    if args.download_only:
        print(file)
    else:
        build(file, origin, args.target, args.out.absolute())
