"""Check real ONNX Runtime results, independent native compilation and application errors."""

from pathlib import Path
import json, os, subprocess as sp, sys, tempfile
import numpy as np
import onnx
import onnxruntime as ort

root = Path(__file__).resolve().parents[1]
os.chdir(root)
sys.path.insert(0, str(root / "tools"))
from import_onnx import convert
from train_demo import model

os.environ["RAI_PYTHON"] = sys.executable


def reject(m):
    try:
        convert(m.SerializeToString())
    except ValueError:
        return
    raise AssertionError("unsupported model accepted")


def invoke(*args, stdin=None):
    return sp.check_output([str(a) for a in args], text=True, input=stdin, timeout=90)


def verify(tmp):
    original = Path("examples/sensor.onnx")
    target = tmp / "network.rai"
    cli = ["node", "rai.js"]
    invoke(*cli, "import", original, "-o", target)
    assert (
        target.read_text().strip() == Path("examples/imported.rai").read_text().strip()
    )
    assert (
        sp.run(
            [*cli, "import", original, "-o", target], stdout=sp.PIPE, stderr=sp.PIPE
        ).returncode
        != 0
    )
    session = ort.InferenceSession(
        original.read_bytes(), providers=["CPUExecutionProvider"]
    )
    rng = np.random.default_rng(6427)
    points = rng.uniform(-1, 1, (256, 3)).astype("float32")
    expected = np.vstack(
        [session.run(None, {"features": row[None, :]})[0] for row in points]
    )
    frames = tmp / "frames.json"
    frames.write_text(
        json.dumps(
            [{f"feature_{i}": float(x) for i, x in enumerate(row)} for row in points]
        )
    )
    js = json.loads(
        invoke(*cli, "run", target, "--frames", frames, "--strict", "--json")
    )
    results = {
        "Rai VM": np.array([[port["value"] for port in row["ports"]] for row in js])
    }
    kernel = invoke(*cli, "c", target)
    host = tmp / "host.c"
    host.write_text(
        kernel
        + """
#include <stdio.h>
int main(void) {
    RaiInputs in=RAI_DEFAULT_INPUTS; RaiOutputs out={0};
    while(scanf("%f%f%f",&in.p0_feature_0,&in.p1_feature_1,&in.p2_feature_2)==3){
        if(rai_step(&in,&out))return 1;
        printf("%.10g %.10g %.10g %d\\n",out.p0_score_0,out.p1_score_1,out.p2_score_2,(int)out.p3_prediction);
    }
    return 0;
}
"""
    )
    data = "\n".join(" ".join(str(float(x)) for x in row) for row in points) + "\n"
    for compiler, driver in [
        ("C99", [os.getenv("CC", "cc")]),
        (
            "LLVM",
            [os.environ["ZIG"], "cc"]
            if os.getenv("ZIG")
            else [os.environ.get("RAI_CLANG", "clang")],
        ),
    ]:
        out = tmp / "test-run"
        flags = ["-O2", "-ffp-contract=off", "-std=c99"]
        compiled = host
        if compiler == "LLVM":
            compiled = tmp / "model.ll"
            invoke(*driver, *flags, "-S", "-emit-llvm", host, "-o", compiled)
            flags = ["-O2"]
        invoke(*driver, *flags, compiled, "-o", out, "-lm")
        results[compiler] = np.array(
            [line.split() for line in invoke(out, stdin=data).splitlines()],
            dtype="float64",
        )
    for name, got in results.items():
        assert got.shape == (len(expected), 4)
        np.testing.assert_allclose(got[:, :3], expected, rtol=0, atol=2e-6)
        np.testing.assert_array_equal(got[:, 3], expected.argmax(axis=1))
        print(
            name,
            "256/256 labels match ORT, max absolute score error",
            np.abs(got[:, :3] - expected).max(),
        )
    print(
        "Synthetic argmax task",
        int(np.sum(expected.argmax(axis=1) == points.argmax(axis=1))),
        "/ 256 correct",
    )
    for test in range(8):
        m = onnx.load_model(original)
        g = m.graph
        if test == 0:
            g.node[1].op_type = "Dropout"
        if test == 1:
            g.node[0].domain = "custom"
        if test == 2:
            g.initializer[0].data_location = onnx.TensorProto.EXTERNAL
        if test == 3:
            g.input[0].type.tensor_type.shape.dim[0].dim_param = "batch"
        if test == 4:
            g.node[0].attribute[0].i = 2
        if test == 5:
            g.node[-1].attribute[0].i = 0
        if test == 6:
            g.node[2].input[0] = "z"
        if test == 7:
            g.initializer[0].dims[0] = 7000000
        reject(m)
    assert "dense(" in convert(model().SerializeToString())
    print("8 unsupported models rejected, training smoke test passed")


with tempfile.TemporaryDirectory() as d:
    verify(Path(d))
