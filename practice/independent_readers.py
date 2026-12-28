"""Extra local checks for the six controlled outcomes.py fixtures only.

No user files, application profiles, live players or network services are used.
The video verifier uses a second demux pass and Python PCM checks. Its tools
share FFmpeg libraries with the exporter and do not imply hardware playback.
"""
from array import array
from io import BytesIO
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import wave


def require(value, message):
    if not value:
        raise ValueError(message)


def run(*args):
    result = subprocess.run(list(map(str, args)), capture_output=True, timeout=120)
    if result.returncode:
        raise ValueError(f"{args[0]} exited {result.returncode}: "
                         + (result.stdout + result.stderr).decode(errors="replace")[-500:])
    return result.stdout


def office(kind, *files):
    work = files[0].parent
    out = work / "export"
    out.mkdir(exist_ok=True)
    # Never reuse an installed office session, a normal user profile or its
    # settings. These files are generated locally and contain no macros.
    run("soffice", "-env:UserInstallation=" + (work / "office").resolve().as_uri(),
        "--headless", "--nologo", "--norestore", "--nodefault",
        "--convert-to", kind, "--outdir", out, *files)
    outputs = [out / (f.stem + "." + kind) for f in files]
    require(all(f.is_file() for f in outputs), "office export unavailable")
    return outputs


def xlsx(src, dst):
    from openpyxl import load_workbook
    totals = []
    for f in office("xlsx", src, dst):
        formula = load_workbook(f, data_only=False).active["C2"].value
        require(formula == "=A2*B2", "Calc discarded or replaced formula")
        totals.append(load_workbook(f, data_only=True).active["C2"].value)
    require(totals == [40, 80], "Calc recalculation failed")
    return {"reader": "LibreOffice Calc + openpyxl cached values",
            "formula": "=A2*B2", "inputs": [2, 4], "totals": totals}


def rendered(dst, phrase, bounds=None):
    import fitz
    pdf, = office("pdf", dst)
    with fitz.open(pdf) as doc:
        require(len(doc) == 1, "unexpected page count")
        page = doc[0]
        words = page.get_text("words", sort=True)
        require(" ".join(w[4] for w in words) == phrase, "missing or clipped rendered text")
        for w in words:
            rect = fitz.Rect(*w[:4])
            require(page.rect.contains(rect) and not rect.is_empty, "text outside page")
            if bounds:
                require(fitz.Rect(*bounds).contains(rect), "text outside slide shape")
            raster = page.get_pixmap(clip=rect, colorspace=fitz.csGRAY)
            require(raster.samples and min(raster.samples) < 180, "word has no visible ink")
        return words


def docx(src, dst):
    words = rendered(dst, "Neighbourhood meeting Tuesday, 10 AM")
    require(words[1][3] < words[2][1], "body and heading overlap")
    return {"reader": "LibreOffice Writer PDF + PyMuPDF", "pages": 1,
            "visibleWords": len(words), "separateHeading": True}


def pptx(src, dst):
    # The sample title box spans x=1..6 inches and y=1..2 inches.
    bounds = (72, 72, 432, 144)
    words = rendered(dst, "Quarterly totals", bounds)
    return {"reader": "LibreOffice Impress PDF + PyMuPDF",
            "slides": 1, "visibleWords": len(words), "insideBoxPt": bounds}


def png(src, dst):
    before, after = (run("convert", f, "-depth", "8", "rgb:-") for f in (src, dst))
    require(len(before) == len(after) == 160 * 90 * 3, "unexpected pixel dimensions")
    changed = 0
    for offset in range(0, len(before), 3):
        y, x = divmod(offset // 3, 160)
        a, b = before[offset:offset + 3], after[offset:offset + 3]
        if 20 <= x <= 60 and 20 <= y <= 60:
            require(a == b"\x00\x80\x00" and b == b"\xff\x00\x00", "incorrect rectangle")
            changed += 1
        else:
            require(a == b == b"\xff\xff\xff", "unintended image edit")
    return {"reader": "ImageMagick RGB", "changedPixels": changed,
            "untouchedPixels": 160 * 90 - changed}


def tone(samples, rate):
    require(len(samples) == rate == 8000, "unexpected duration or sample rate")
    rms = math.sqrt(sum(x*x for x in samples) / len(samples))
    rising = sum(a <= 0 < b for a, b in zip(samples, samples[1:]))
    require(2000 <= rms <= 3500 and abs(rising - 600) <= 1, "muted or incorrect test tone")
    return round(rms, 1), rising


def mkv(src, dst):
    frames = json.loads(run("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                            "frame=best_effort_timestamp_time", "-of", "json", dst))["frames"]
    pts = [float(f["best_effort_timestamp_time"]) for f in frames]
    require(pts == [n / 10 for n in range(10)], "missing or shifted video frame")
    data = run("ffmpeg", "-nostdin", "-loglevel", "error", "-i", dst, "-vn",
               "-acodec", "pcm_s16le", "-f", "wav", "pipe:1")
    with wave.open(BytesIO(data), "rb") as wav:
        require(wav.getnchannels() == 1 and wav.getsampwidth() == 2, "wrong audio format")
        pcm = array("h", wav.readframes(8001))
        if sys.byteorder != "little":
            pcm.byteswap()
        rms, hz = tone(pcm, wav.getframerate())
    # Route playback only to SDL's local disk device. A silent drain tail
    # lets FFplay flush the final audio callback before auto-exit.
    audio, sink = dst.with_suffix(".wav"), dst.with_suffix(".raw")
    with wave.open(str(audio), "wb") as out:
        out.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
        out.writeframes(pcm.tobytes() + bytes(8192))
    env = dict(os.environ, SDL_AUDIODRIVER="disk", SDL_VIDEODRIVER="dummy",
               SDL_DISKAUDIOFILE=str(sink))
    subprocess.run(["ffplay", "-loglevel", "error", "-nodisp", "-autoexit", "-vn", str(audio)],
                   env=env, check=True, capture_output=True, timeout=15)
    require(pcm.tobytes() in sink.read_bytes(), "playback sink missing audio samples")
    return {"reader": "ffprobe + FFmpeg decode + Python wave + FFplay SDL disk", "frames": len(pts),
            "playbackSamplesMatched": len(pcm),
            "firstFrameMs": 0, "lastFrameMs": 900, "samples": len(pcm),
            "rmsPcm16": rms, "toneHz": hz, "speakerPlayback": False}


def obj(src, dst):
    output = dst.with_name("mesh.json")
    run("blender", "--background", "--factory-startup", "--disable-autoexec", "-t", "1",
        "--python-exit-code", "4", "--python", Path(__file__).with_name("inspect_obj.py"),
        "--", src, dst, output)
    data = json.loads(output.read_text())
    require(data == [{"Tile": [1, 0.5]}, {"Tile": [1, 0.5], "Marker": [1, 0.5]}],
            "imported object names, polygon count or area differ")
    return {"reader": "Blender OBJ import", "objectCounts": [len(m) for m in data],
            "editedObjects": sorted(data[1]), "editedArea": sum(x[1] for x in data[1].values())}
