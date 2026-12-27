"""Rai sensor programs in Python. Each Machine owns one local Node process."""

import json
import os
from pathlib import Path
import subprocess
from threading import Lock


class RaiError(Exception):
    """A Rai language diagnostic with optional source location."""

    def __init__(self, response):
        self.line = response.get("line")
        self.column = response.get("column")
        self.module = response.get("module")
        where = f"line {self.line}, column {self.column}: " if self.line else ""
        super().__init__(where + response["message"])


class Machine:
    """Compile a source string and preserve state across ticks. Use as a context manager."""

    def __init__(self, source, *, strict=False, modules=None, node=None):
        if not isinstance(source, str) or type(strict) is not bool:
            raise TypeError("Use a source string and a boolean strict flag.")
        if modules is None:
            modules = {}
        if not isinstance(modules, dict) or not all(
            isinstance(k, str) and isinstance(v, str) for k, v in modules.items()
        ):
            raise TypeError("Map module names to source strings.")
        self._lock = Lock()
        executable = node or os.environ.get("RAI_NODE", "node")
        try:
            self._proc = subprocess.Popen(
                [executable, str(Path(__file__).resolve().with_name("bridge.js"))],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                text=True,
                encoding="utf-8",
            )
        except FileNotFoundError as exc:
            raise RuntimeError(
                "Install Node.js 20+ or set RAI_NODE to its executable."
            ) from exc
        try:
            self.info = self._call(
                "init", source=source, strict=strict, modules=modules
            )
        except BaseException:
            self.close()
            raise

    @classmethod
    def from_file(cls, path, **options):
        return cls(Path(path).read_text(encoding="utf-8-sig"), **options)

    def _call(self, op, **data):
        # JSON escaping keeps source newlines and Unicode line separators in one record.
        line = json.dumps({"op": op, **data}, allow_nan=False, ensure_ascii=True)
        if len(line) > 4194304:
            raise ValueError("Request exceeds 4 MiB.")
        with self._lock:
            if self._proc is None:
                raise RuntimeError("Rai machine is closed.")
            self._proc.stdin.write(line + "\n")
            self._proc.stdin.flush()
            result = self._proc.stdout.readline()
            if not result:
                raise RuntimeError(
                    "Rai process exited unexpectedly. Check the Node.js installation."
                )
            response = json.loads(result)
        if not response["ok"]:
            raise RaiError(response)
        return response["value"]

    @staticmethod
    def _values(values):
        if values is None:
            return {}
        if not isinstance(values, dict) or not all(
            isinstance(k, str) and type(v) in (int, float) for k, v in values.items()
        ):
            raise TypeError("Use a dictionary of input names and numbers.")
        return values

    def tick(self, values=None):
        return self._call("tick", values=self._values(values))

    def preview(self, values=None):
        return self._call("preview", values=self._values(values))

    def poll(self, now_us, values=None):
        if type(now_us) is not int:
            raise TypeError("Use an integer timestamp in microseconds.")
        return self._call("poll", now=now_us, values=self._values(values))

    def snapshot(self):
        return self._call("snapshot")

    def reset(self):
        self._call("reset")

    def close(self):
        with self._lock:
            proc, self._proc = self._proc, None
            if proc is None:
                return
            try:
                proc.stdin.close()
            except BrokenPipeError:
                pass
            try:
                proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
            finally:
                proc.stdout.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()


def run(source, values=None, **options):
    """Run one tick in a fresh machine."""
    with Machine(source, **options) as machine:
        return machine.tick(values)
