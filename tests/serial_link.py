"""Run the real sketch through a POSIX virtual serial pair and the host client."""

import os
import pty
from pathlib import Path
import subprocess as sp
import sys
import tempfile
import tty

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
sys.path.insert(0, str(ROOT / "tools"))
import board_check as bc

arduino = """
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
static uint32_t micros() {static uint32_t n=0xfffffff9u; n+=7u; return n;}
static struct Host {
  void begin(int) {}
  int read() {int c=getchar(); if(c<0) exit(0); return c;}
  void print(const char *s) {fputs(s,stdout);fflush(stdout);}
} Serial;
void setup(); void loop();
int main(){ setup(); for(;;)loop(); }
"""
for bad in [
    b"",
    b"E,xor\n",
    b"R,0,0,0,4\n",
    b"R,1,0,1,9\n",
    b"R,1,0,0,4294967296\n",
    b"R,1,0,0,5\nextra",
]:
    try:
        bc.check(bad, 1, (0, 0))
    except ValueError:
        pass
    else:
        raise AssertionError(bad)
with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    (d / "Arduino.h").write_text(arduino)
    sp.run(
        [
            os.getenv("CXX", "c++"),
            "-std=c++17",
            "-O2",
            "-Wall",
            "-Wextra",
            "-Werror",
            "-DRAI_SERIAL_AI",
            "-I",
            tmp,
            "boards/src/serial_ai.cpp",
            "-o",
            d / "host",
        ],
        check=True,
    )
    master, slave = pty.openpty()
    tty.setraw(slave)
    cli = [sys.executable, "tools/board_check.py"]
    with sp.Popen([d / "host"], stdin=master, stdout=master) as host:
        try:
            import serial

            with serial.Serial(os.ttyname(slave), 115200, timeout=1) as port:
                for line, answer in [
                    (b"Z\n", b"E,frame\n"),
                    (b"R" + b"1" * 120 + b"\n", b"E,frame\n"),
                    (b"R" + b"G" * 38 + b"\n", b"E,hex\n"),
                    (b"R" + b"0" * 37 + b"1\n", b"E,xor\n"),
                    (b"?\n", b"RAI7,16\n"),
                ]:
                    port.write(line)
                    assert port.readline() == answer
            cap = d / "verified.csv"
            sp.run(
                [*cli, "--port", os.ttyname(slave), "--count", "256", "--save", cap],
                check=True,
                timeout=25,
            )
            sp.run([*cli, "--replay", cap], check=True, timeout=15)
            assert len(cap.read_bytes().splitlines()) == 256
        finally:
            host.terminate()
            os.close(master)
            os.close(slave)
print("Virtual serial link passed. The clock is simulated.")
