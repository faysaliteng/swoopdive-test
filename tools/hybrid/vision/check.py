#!/usr/bin/env python3
"""Exercise the actual packaged worker with synthetic input and a deliberately damaged model."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
MODEL = ROOT / "app/lib/vision-model/nanodet.onnx"
SHA = "4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186"
FRAME = 320 * 180 * 4


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def packets(data):
    parsed = []
    while data:
        require(len(data) >= 4, "Truncated output header")
        n, = struct.unpack_from("<I", data)
        require(2 <= n <= 65536 and n + 4 <= len(data), "Invalid response length")
        rows = json.loads(data[4:4+n].decode("ascii"))
        require(isinstance(rows, list) and len(rows) <= 24, "Invalid detection count")
        for label, score, x, y, w, h in rows:
            require(all(type(i) is int for i in [label, x, y, w, h]), "Invalid row")
            require(0 <= label < 80 and .35 <= score <= 1, "Invalid class or probability")
            require(0 <= x < 320 and 0 <= y < 180 and w > 0 and h > 0 and
                    x+w <= 321 and y+h <= 181, "Invalid geometry")
        parsed.append(rows)
        data = data[n+4:]
    return parsed


def check(worker, model):
    contents = model.read_bytes()
    require(hashlib.sha256(contents).hexdigest() == SHA, "Unexpected input model")
    clean = {"SystemRoot": os.environ["SystemRoot"]} if os.name == "nt" else {}
    blank = bytes(FRAME)
    opaque = bytes((0, 0, 0, 255)) * (FRAME // 4)
    noisy = bytes((i * 71 + i//300) & 255 for i in range(FRAME))
    count = 0

    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)

        def run(args, body, valid, expected):
            nonlocal count
            proc = subprocess.run([worker, *args], input=body, cwd=folder, env=clean,
                                  capture_output=True, timeout=30)
            require(proc.returncode == (0 if valid else 1), f"Unexpected exit on case {count+1}")
            require(not proc.stderr, "Unexpected worker output")
            data = packets(proc.stdout)
            require(len(data) == expected, "Unexpected number of responses")
            count += 1
            return data

        run([], b"", False, 0)
        run([model, "extra"], b"", False, 0)
        run([model], b"", True, 0)
        run([model], blank[:1], False, 0)
        run([model], blank[:-1], False, 0)
        require(run([model], blank + b"x", False, 1) == [[]], "Partial request was accepted")
        rows = run([model], opaque + noisy + blank + noisy, True, 4)
        require(rows[0] == rows[2] == [] and rows[1] == rows[3], "Frame state leaked across calls")
        bad = folder / "wrong weights.onnx"
        bad.write_bytes(contents[:-1])
        run([bad], blank, False, 0)
        bad.write_bytes(contents[:-1] + bytes([contents[-1] ^ 1]))
        run([bad], blank, False, 0)
        bad.write_bytes(contents + bytes([1]))
        run([bad], blank, False, 0)
        if os.name != "nt":
            link = folder / "linked.onnx"
            link.symlink_to(model)
            run([link], blank, False, 0)
            link.unlink()
        bad.unlink()
        require(not list(folder.iterdir()), "Worker created unexpected files")
    print(f"{count} worker checks passed including malformed input, model integrity and EOF")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("worker", type=Path)
    parser.add_argument("--model", default=MODEL, type=Path)
    args = parser.parse_args()
    check(args.worker.resolve(), args.model.absolute())
