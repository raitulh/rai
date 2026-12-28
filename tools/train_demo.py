"""Fit a small linear classifier after a ReLU feature transform. Synthetic data only."""

from pathlib import Path
import numpy as np
from onnx import helper as h, numpy_helper as nh, TensorProto as tp, checker


def model():
    rng = np.random.default_rng(174)
    x = rng.uniform(-1, 1, (1024, 3))
    labels = np.eye(3)[np.argmax(x, axis=1)]
    # Preserve the positive and negative parts of each signal.
    proj = np.concatenate((np.eye(3), -np.eye(3)), axis=0)
    hidden = np.maximum(0, x @ proj.T)
    w = np.zeros((6, 3))
    b = np.zeros(3)
    for _ in range(150):
        logits = hidden @ w + b
        p = np.exp(logits - logits.max(axis=1, keepdims=True))
        err = p / p.sum(axis=1, keepdims=True) - labels
        w -= 0.8 * (hidden.T @ err) / len(x)
        b -= 0.8 * err.mean(axis=0)
    const = [
        nh.from_array(a.astype("float32"), name)
        for a, name in [
            (proj, "projection"),
            (np.zeros(6), "shift"),
            (w, "weights"),
            (b, "bias"),
        ]
    ]
    nodes = [
        h.make_node("Gemm", ["features", "projection", "shift"], ["z"], transB=1),
        h.make_node("Relu", ["z"], ["hidden"]),
        h.make_node("MatMul", ["hidden", "weights"], ["logits"]),
        h.make_node("Add", ["logits", "bias"], ["biased"]),
        h.make_node("Softmax", ["biased"], ["scores"], axis=-1),
    ]
    graph = h.make_graph(
        nodes,
        "sensor_demo",
        [h.make_tensor_value_info("features", tp.FLOAT, [1, 3])],
        [h.make_tensor_value_info("scores", tp.FLOAT, [1, 3])],
        const,
    )
    result = h.make_model(
        graph,
        opset_imports=[h.make_opsetid("", 17)],
        ir_version=8,
        producer_name="Rai demo",
    )
    checker.check_model(result)
    return result


if __name__ == "__main__":
    import sys

    out = Path(sys.argv[1] if len(sys.argv) > 1 else "sensor.onnx")
    with out.open("xb") as f:
        f.write(model().SerializeToString())
    print("Saved", out)
