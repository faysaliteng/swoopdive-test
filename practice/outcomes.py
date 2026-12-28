"""Reversible sample projects. --independent also runs isolated local desktop readers."""
import argparse
import json
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import docx
import openpyxl
import pptx
from PIL import Image, ImageDraw
from pptx.util import Inches


def check(value, why):
    if not value:
        raise ValueError(why)


def xml(file, entry):
    with zipfile.ZipFile(file) as package:
        return ET.fromstring(package.read(entry))


def backup(src):
    src.with_name("untouched." + src.suffix[1:]).write_bytes(src.read_bytes())


def sheet(src, dst):
    book = openpyxl.Workbook()
    tab = book.active
    tab.append(["Hours", "Rate", "Total"])
    tab.append([2, 20, "=A2*B2"])
    book.save(src)
    backup(src)
    copy = openpyxl.load_workbook(src)
    copy.active["A2"] = 4
    copy.save(dst)

    def verify(file, total):
        rows = xml(file, "xl/worksheets/sheet1.xml")
        cells = {c.attrib["r"]: c for c in rows.findall(".//{*}c")}
        check(cells["C2"].findtext("{*}f") == "A2*B2", "formula changed")
        a, b = [float(cells[k].findtext("{*}v")) for k in ("A2", "B2")]
        check(a * b == total, "wrong computed amount")
    verify(src, 40)
    verify(dst, 80)


def document(src, dst):
    draft = docx.Document()
    draft.add_paragraph("Neighbourhood meeting")
    draft.save(src)
    backup(src)
    copy = docx.Document(src)
    copy.paragraphs[0].style = "Heading 1"
    copy.add_paragraph("Tuesday, 10 AM")
    copy.save(dst)
    root = xml(dst, "word/document.xml")
    text = [e.text for e in root.findall(".//{*}t")]
    check(text == ["Neighbourhood meeting", "Tuesday, 10 AM"], "missing text")
    check("Heading1" in root.find(".//{*}pStyle").attrib.values(), "missing heading style")


def slides(src, dst):
    deck = pptx.Presentation()
    deck.slides.add_slide(deck.slide_layouts[6])
    deck.save(src)
    backup(src)
    copy = pptx.Presentation(src)
    box = copy.slides[0].shapes.add_textbox(Inches(1), Inches(1), Inches(5), Inches(1))
    box.text = "Quarterly totals"
    copy.save(dst)
    layout = xml(dst, "ppt/presentation.xml").find(".//{*}sldSz").attrib
    slide = xml(dst, "ppt/slides/slide1.xml")
    check(slide.findtext(".//{*}t") == "Quarterly totals", "missing slide title")
    transform = slide.find(".//{*}xfrm")
    origin = transform.find("{*}off").attrib
    extent = transform.find("{*}ext").attrib
    for axis in ("x", "y"):
        pos, size = int(origin[axis]), int(extent["c" + axis])
        check(0 <= pos < pos + size <= int(layout["c" + axis]), "clipped text box")


def image(src, dst):
    canvas = Image.new("RGB", (160, 90), "white")
    ImageDraw.Draw(canvas).rectangle((20, 20, 60, 60), fill="green")
    canvas.save(src)
    backup(src)
    copy = Image.open(src).convert("RGB")
    ImageDraw.Draw(copy).rectangle((20, 20, 60, 60), fill="red")
    copy.save(dst)
    with Image.open(dst) as result:
        check(result.size == (160, 90) and result.getpixel((40, 40)) == (255, 0, 0), "wrong fill")
        check(result.getpixel((19, 40)) == (255, 255, 255), "wrong region")


def video(src, dst):
    def ff(*args):
        return subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-threads", "1",
                               *map(str, args)], check=True, stdout=subprocess.PIPE, timeout=30).stdout
    # Synthetic test signal and color chart. No recording or music.
    ff("-f", "lavfi", "-i", "testsrc=size=64x48:rate=10:duration=2",
       "-f", "lavfi", "-i", "sine=frequency=600:sample_rate=8000:duration=2",
       "-c:v", "ffv1", "-c:a", "pcm_s16le", src)
    backup(src)
    ff("-i", src, "-ss", "0.5", "-t", "1", "-c:v", "ffv1", "-c:a", "pcm_s16le", dst)
    def frames(file):
        return ff("-i", file, "-an", "-f", "rawvideo", "-pix_fmt", "rgb24", "-")
    step = 64 * 48 * 3
    check(frames(dst) == frames(src)[5 * step:15 * step], "frame boundaries")
    pcm = ff("-i", dst, "-vn", "-f", "s16le", "-")
    check(len(pcm) == 16000 and any(pcm), "missing or truncated audio")
    check(pcm == ff("-i", src, "-vn", "-f", "s16le", "-")[8000:24000], "audio alignment")


def mesh(src, dst):
    src.write_text("o Tile\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n")
    backup(src)
    dst.write_text(src.read_text() + "o Marker\nv 1 1 0\nf 2 4 3\n")
    tokens = [line.split() for line in dst.read_text().splitlines()]
    check(sum(row[0] == "o" for row in tokens) == 2, "wrong object count")
    vertices = [list(map(float, row[1:])) for row in tokens if row[0] == "v"]
    faces = [list(map(int, row[1:])) for row in tokens if row[0] == "f"]
    check(len(vertices) == 4 and len(faces) == 2, "mesh topology")
    for face in faces:
        check(len(set(face)) == 3 and 1 <= min(face) <= max(face) <= len(vertices), "bad face")


def recover(status, inspect, *, reacquire=None, redraft=None, external=False):
    """Inspect first. Only a confirmed missing local edit may be retried once.

    The host supplies read-only inspect/reacquire callbacks. A redraft must
    replace a reversible draft, never append to it or replay an external effect.
    Unknown states, including an unavailable dialog, are not success.
    """
    if status == "missing-dialog" and (not reacquire or not reacquire()):
        return "blocked"
    seen = inspect()
    if seen == "present":
        return "verified"
    if external or status != "ignored" or seen != "absent" or not redraft:
        return "needs-review"
    redraft()
    return "recovered" if inspect() == "present" else "needs-review"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--independent", action="store_true",
                        help="Also run Calc, Writer, Impress, PyMuPDF, ImageMagick, ffprobe and Blender")
    args = parser.parse_args()
    if args.independent:
        import independent_readers
    report = []
    with tempfile.TemporaryDirectory(prefix="swoop-outcomes-") as work:
        for ext, task, fn in [
            ("xlsx", "069", sheet), ("docx", "081", document), ("pptx", "090", slides),
            ("png", "103", image), ("mkv", "121", video), ("obj", "141", mesh)
        ]:
            folder = Path(work) / ext
            folder.mkdir()
            src, dst = (folder / (name + "." + ext) for name in ("source", "edited"))
            if fn == video and not shutil.which("ffmpeg"):
                report.append({"format": ext, "related": task, "status": "blocked", "reason": "ffmpeg unavailable"})
                continue
            try:
                fn(src, dst)
                detail = getattr(independent_readers, ext)(src, dst) if args.independent else {}
                original = src.with_name("untouched." + ext).read_bytes()
                check(original == src.read_bytes(), "source modified")
                check(original != dst.read_bytes(), "no edit")
                restored = dst.with_name("restored." + ext)
                shutil.copyfile(src, restored)
                check(restored.read_bytes() == original, "rollback differs")
                report.append({"format": ext, "related": task, "status": "pass",
                               "sourcePreserved": True, "rollbackIdentical": True, **detail})
            except Exception:
                print(json.dumps({"format": ext, "related": task, "status": "fail"}))
                raise
    check(recover("missing-dialog", lambda: "present", reacquire=lambda: True) == "verified",
          "missing dialog")
    observed = iter(("absent", "present"))
    check(recover("ignored", lambda: next(observed), redraft=lambda: None) == "recovered",
          "ignored input")
    check(recover("uncertain", lambda: "unknown", external=True) == "needs-review",
          "ambiguous effect")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
