"""Exercise the local helper's framing and failure paths without generating text."""

import argparse
import json
import subprocess
from pathlib import Path


def encode(fields):
    return json.dumps(fields, ensure_ascii=False, separators=(",", ":")).encode()


def check(binary, stub):
    probe = subprocess.run(
        [str(binary)], input=b'{"id":0,"check":true}\n',
        capture_output=True, check=True, timeout=15,
    )
    status = json.loads(probe.stdout)
    ready = status.get("available")
    if type(ready) is not bool or status != {"id": 0, "available": ready} or probe.stderr:
        raise RuntimeError("Bad availability response")
    if stub and ready:
        raise RuntimeError("--stub requires a binary built with -D GLINT_NO_MODEL")
    frames, replies = [], []

    def add(frame, reply):
        frames.append((frame if isinstance(frame, bytes) else encode(frame)) + b"\n")
        replies.append(reply)

    def rejected(frame, request_id=None, code="invalid_request"):
        add(frame, {"id": request_id, "error": code})

    for request_id in (0, 9007199254740991, "A-a:2._", "X" * 64):
        add({"id": request_id, "check": True}, {"id": request_id, "available": ready})
    for request_id in (True, False, -1, 9007199254740992, 1.1, {}, None, "", "é", "a" * 65, "a b"):
        rejected({"id": request_id, "check": True})
    for raw in (b"", b"[]", b"{", b'{"id":0,"check":true}\0', b'{"id":"\xff","check":true}'):
        rejected(raw)
    for check_value in (False, 1, "true", None):
        rejected({"id": 5, "check": check_value}, 5)
    for fields in (
        {"check": True, "extra": 0},
        {"text": "x"},
        {"system": "ok", "text": "\t \n"},
        {"system": 4, "text": "x"},
        {"system": "", "text": ["x"]},
        {"system": "", "text": "x", "extra": False},
        {"system": "\0", "text": "x"},
        {"system": "", "text": "\0"},
    ):
        rejected({"id": 6, **fields}, 6)
    rejected({"id": 7, "system": "é" * 1537, "text": "x"}, 7, "request_too_large")
    rejected({"id": 8, "system": "", "text": "é" * 4097}, 8, "request_too_large")
    line = b'{"id":9,"check":true}'
    valid = {"id": 9, "available": ready}
    add(line.ljust(16384), valid)
    rejected(line.ljust(16385), None, "request_too_large")
    rejected(line.ljust(1 << 20), None, "request_too_large")
    add(line + b"\r", valid)
    if stub:
        # A forced no-model build makes the exact-limit request deterministic.
        rejected({"id": 10, "system": "é" * 1536, "text": "é" * 4096}, 10, "unavailable")
    add(line, valid)
    # This final valid JSON object lacks LF and must be discarded on EOF.
    batch = subprocess.run(
        [str(binary)], input=b"".join(frames) + line,
        capture_output=True, check=True, timeout=20,
    )
    actual = [json.loads(row) for row in batch.stdout.splitlines()]
    if batch.stderr or len(actual) != len(replies):
        raise RuntimeError(f"Unexpected output: {len(actual)} records and {len(batch.stderr)} stderr bytes")
    for number, (received, expected) in enumerate(zip(actual, replies), 1):
        if received != expected:
            raise RuntimeError(f"Response mismatch at record {number}, expected {expected}")
    print(f"{len(actual)} protocol records and EOF passed, available={ready}, forced stub={stub}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--stub", action="store_true", help="require the no-model build")
    options = parser.parse_args()
    check(options.binary.resolve(), options.stub)
