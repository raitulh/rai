"""Compare a selected Rai serial demo to the VM. No discovery or upload."""

import argparse
import json
from pathlib import Path
import random
import re
import statistics
import subprocess
import tempfile
import time
from functools import reduce
from operator import xor

ROOT = Path(__file__).resolve().parents[1]


def vectors(count):
    rng = random.Random(707)
    fixed = [[0] * 16, [-128] * 16, [127] * 16, [-128, 127] * 8, list(range(-8, 8))]
    return [
        fixed[i] if i < len(fixed) else [rng.randrange(-128, 128) for _ in range(16)]
        for i in range(count)
    ]


def reference(xs):
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "frames.json"
        file.write_text(json.dumps([{f"x{i}": x for i, x in enumerate(v)} for v in xs]))
        output = subprocess.check_output(
            [
                "node",
                str(ROOT / "rai.js"),
                "run",
                str(ROOT / "examples/bench16.rai"),
                "--frames",
                str(file),
                "--json",
            ],
            text=True,
            timeout=45,
        )
    return [tuple(p["value"] for p in row["ports"]) for row in json.loads(output)]


def request(seq, values):
    packet = seq.to_bytes(2, "big") + bytes(x & 255 for x in values)
    return b"R" + (packet + bytes([reduce(xor, packet)])).hex().upper().encode() + b"\n"


def check(reply, seq, expected):
    if not re.fullmatch(rb"R,[0-9]{1,5},[0-9]{1,2},-?[0-9]{1,10},[0-9]{1,10}\n", reply):
        raise ValueError(f"Invalid reply for frame {seq}: {reply[:64]!r}")
    index, label, peak, us = map(int, reply[2:].split(b","))
    if index != seq or (label, peak) != expected or us > 0xFFFFFFFF:
        raise ValueError(
            f"Mismatch on frame {seq}. Expected {expected}, received {reply!r}"
        )
    return us


def exchange(port, xs, expected):
    # Some development boards reboot when the port opens.
    time.sleep(2)
    port.reset_input_buffer()
    port.write(b"?\n")
    if port.read_until(b"\n", 64) != b"RAI7,16\n":
        raise ValueError(
            "No Rai 0.6 bench16 handshake. Check the selected port and firmware."
        )
    replies = []
    for seq, (v, target) in enumerate(zip(xs, expected, strict=True)):
        port.write(request(seq, v))
        reply = port.read_until(b"\n", 64)
        check(reply, seq, target)
        replies.append(reply)
    return replies


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--port", help="Exact serial port of the bench16 demo")
    mode.add_argument(
        "--replay", type=Path, help="Verify a saved response log without opening a port"
    )
    parser.add_argument(
        "--count", type=int, default=64, help="Requests for live mode (1 to 1024)"
    )
    parser.add_argument(
        "--save", type=Path, help="Save verified responses to a new file"
    )
    args = parser.parse_args()
    if args.replay:
        if args.save or args.replay.stat().st_size > 65536:
            parser.error("Replay a log of at most 64 KiB without --save.")
        replies = args.replay.read_bytes().splitlines(keepends=True)
        args.count = len(replies)
    if not 1 <= args.count <= 1024:
        parser.error("Expected 1 to 1024 frames.")
    xs = vectors(args.count)
    expected = reference(xs)
    if args.port is not None:
        import serial

        with serial.Serial(args.port, 115200, timeout=3, write_timeout=3) as port:
            replies = exchange(port, xs, expected)
    times = [check(reply, i, expected[i]) for i, reply in enumerate(replies)]
    if args.save:
        with args.save.open("xb") as out:
            out.writelines(replies)
    mode = "saved trace" if args.replay else "serial"
    print(
        f"{len(times)} / {len(times)} matched Rai VM ({mode}). Reported kernel time in us: median {statistics.median(times)}, max {max(times)}."
    )


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError) as e:
        raise SystemExit(str(e))
