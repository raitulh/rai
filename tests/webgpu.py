"""Dispatch exported WGSL with a local WebGPU adapter, including software adapters."""

from pathlib import Path
import os, subprocess, tempfile
import numpy as np
from wgpu.utils import get_default_device
from wgpu.utils.compute import compute_with_buffers

os.chdir(Path(__file__).resolve().parents[1])
device = get_default_device()
print(device.adapter.info["device"], device.adapter.info["adapter_type"])
with tempfile.TemporaryDirectory() as d:
    for name, a, b in [
        ("ai", [0.75, 0.25, 0.5], [[2, -1, -1], [-1, 2, -1], [-1, -1, 2]]),
        ("dense-int8", [6, 3, 2], [[2, -1], [-1, 2], [1, 1]]),
    ]:
        src = Path(d) / (name + ".wgsl")
        subprocess.run(
            ["node", "rai.js", "wgsl", "examples/" + name + ".rai", "-o", src],
            check=True,
        )
        dtype = "f" if name == "ai" else "i"
        x = np.array(a, dtype=dtype)
        y = np.array(b, dtype=dtype)
        got = compute_with_buffers(
            {0: x, 1: y}, {2: (y.shape[1], dtype)}, src.read_text(), n=1
        )
        np.testing.assert_array_equal(list(got[2]), x @ y)
        print(name, "WGSL matrix result matched", list(got[2]))
