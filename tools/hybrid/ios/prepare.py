"""Import only the audited Apache-2.0 frame pacer from JuanQuenga/skydive-ios.
Never run its build scripts. Fail on any non-whitespace change to that component.
"""
from pathlib import Path
import hashlib, os, ssl, sys, urllib.request

URL = "https://raw.githubusercontent.com/JuanQuenga/skydive-ios/main/Examples/CellUseDemo/SkydiveRenderer.swift"
PIN = "a6fb8fa94896cc0ef9e9521027773036212fb0f229845ab86875e63437e23041"

def extract(text):
    lines = [x.strip() for x in text.splitlines() if x.strip()]
    start = lines.index("struct ScreenPacing {")
    code = []
    depth = 0
    for line in lines[start:]:
        code.append(line)
        depth += line.count("{") - line.count("}")
        if depth == 0:
            break
    unit = "\n".join(code) + "\n"
    if hashlib.sha256(unit.encode()).hexdigest() != PIN:
        raise ValueError("ScreenPacing changed. Review upstream before updating the reviewed digest.")
    return unit

if __name__ == "__main__":
    out = Path(sys.argv[1])
    if out.exists():
        raise SystemExit("Choose a fresh output file")
    # Some framework Python distributions ship without a CA bundle. Trust
    # the Mac system bundle only when Python has no trust roots configured.
    context = ssl.create_default_context()
    if (sys.platform == "darwin" and not context.cert_store_stats()["x509_ca"]
            and not ssl.get_default_verify_paths().capath
            and not {"SSL_CERT_FILE", "SSL_CERT_DIR"}.intersection(os.environ)
            and Path("/etc/ssl/cert.pem").is_file()):
        context.load_verify_locations(cafile="/etc/ssl/cert.pem")
    with urllib.request.urlopen(URL, timeout=25, context=context) as response:
        content = response.read(512 * 1024).decode()
    unit = extract(content)
    out.write_text("// From JuanQuenga/skydive-ios SkydiveRenderer.swift, formatting normalized.\n"
                   "// Apache-2.0. See bundled NOTICE and LICENSE. No other source imported.\n"
                   "import Foundation\n" + unit, encoding="utf-8")
    print("Imported reviewed frame pacer", PIN)
