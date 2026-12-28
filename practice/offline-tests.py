"""Linux-only clean-source checks. Exclude mail, live provider and server fixtures.
The kernel filter denies Internet sockets for Node and all test subprocesses.
Exits without running any test when the filter is unavailable.
"""
import ctypes as c
import errno
import os
import platform
import shutil
import socket
import tempfile
from pathlib import Path


def restrict_network():
    if platform.system() != "Linux":
        raise RuntimeError("This verification helper requires Linux with libseccomp.")
    sec = c.CDLL("libseccomp.so.2")

    class Condition(c.Structure):
        _fields_ = [("arg", c.c_uint), ("op", c.c_uint),
                    ("datum_a", c.c_uint64), ("datum_b", c.c_uint64)]

    sec.seccomp_init.argtypes = [c.c_uint32]
    sec.seccomp_init.restype = c.c_void_p
    sec.seccomp_syscall_resolve_name.argtypes = [c.c_char_p]
    sec.seccomp_rule_add_array.argtypes = [c.c_void_p, c.c_uint32, c.c_int, c.c_uint, c.POINTER(Condition)]
    sec.seccomp_load.argtypes = [c.c_void_p]
    sec.seccomp_release.argtypes = [c.c_void_p]
    ctx = sec.seccomp_init(0x7fff0000)  # SCMP_ACT_ALLOW
    if not ctx:
        raise RuntimeError("Cannot create policy")
    try:
        number = sec.seccomp_syscall_resolve_name(b"socket")
        if number < 0:
            raise RuntimeError("No socket syscall")
        # Keep local IPC for the test runner. Deny every other socket family.
        only_ipc = Condition(0, 1, socket.AF_UNIX, 0)  # SCMP_CMP_NE
        if sec.seccomp_rule_add_array(ctx, 0x00050000 | errno.EPERM, number, 1, c.byref(only_ipc)):
            raise RuntimeError("Cannot define network restriction")
        if sec.seccomp_load(ctx):
            raise RuntimeError("Cannot install network restriction")
    finally:
        sec.seccomp_release(ctx)
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            with socket.socket(family):
                raise RuntimeError("Unexpected network access")
        except PermissionError:
            pass


def main():
    root = Path(__file__).resolve().parents[1]
    os.chdir(root)
    exclude = {
        "swoopdive-captcha-mail.test.js", "swoopdive-passwords.test.js",
        "swoopdive-found-hands.test.js", "swoopdive-found.test.js",
        "swoopdive-live-provider.test.js", "app-updates.test.js",
    }
    files = sorted(str(p) for p in Path("test").glob("*.test.js") if p.name not in exclude)
    files.append("practice/release.test.js")
    node = shutil.which("node")
    if not node or not files:
        raise RuntimeError("Missing Node or tests")
    home = tempfile.mkdtemp(prefix="swoop-verify-")
    env = {"PATH": os.environ["PATH"], "HOME": home, "TMPDIR": home, "LANG": "C.UTF-8"}
    restrict_network()
    print("IP sockets blocked. Excluded files", sorted(exclude), flush=True)
    local_http = "^(files on the command line|any AI: the command line|bench: both pages|bench: the pages come)"
    os.execve(node, [node, "--test", "--test-skip-pattern=" + local_http, "--test-timeout=240000", *files], env)


if __name__ == "__main__":
    main()
