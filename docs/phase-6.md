# Rai 0.5 · A sensor classifier from ONNX to C

The demonstration asks which of three synthetic signals is strongest. The input order is left, center, right. The predicted index uses the same order, starting at 0. The demo has no device access.

## Run in a minute

Open Rai-Playground.html from the extracted folder. Select **Try AI** or **AI চালাও**. Click Left, Center or Right, then drag one slider. The bars come from the converted network. Equal inputs need not give equal scores. The learned coefficients include a bias. Choose **Debugger** to inspect numerical operations, or **C99** to see the kernel and its scratch budget.

The bundled [network](../examples/imported.rai) works offline. With Node 20 or later, run the same model from the project root.

~~~sh
node rai.js examples/imported.rai feature_0=0.9 feature_1=0.1 feature_2=0.3
node rai.js grad examples/imported.rai feature_0 feature_0=0.9 feature_1=0.1 feature_2=0.3
node rai.js build examples/imported.rai -o sensor
./sensor 0.9 0.1 0.3
~~~

Expect three scores near 0.9382, 0.0197 and 0.0421 and prediction 0. For Windows choose sensor.exe. Native compilation needs a C99 compiler, and the softmax operation needs the system math library. The CLI adds -lm on executable builds. Add it when linking a separate kernel object on systems that require it.

## Bring a model

The importer uses Python 3 with NumPy and ONNX. Install the dependencies in an activated virtual environment. Set RAI_PYTHON to the full interpreter path if the terminal resolves a different Python. All output paths must be new.

~~~sh
python -m pip install -r tools/requirements-onnx.txt
node rai.js import examples/sensor.onnx -o converted.rai
node rai.js converted.rai feature_0=0.1 feature_1=0.1 feature_2=0.85
~~~

The Python step reads model data locally. It generates Rai source and passes it to the compiler before saving. No model runtime is needed for the resulting .rai program. Use trusted models and review the generated program before deploying.

| Property | Supported subset |
| --- | --- |
| Shape | One fixed [1, D] FP32 input, one [1, N] FP32 output, widths 1–256 |
| Graph | Sequential, standard ONNX domain, opsets 13–21, up to 64 nodes |
| Operators | MatMul with fixed right operand, Gemm with transA=0, transB=0 or 1, unit alpha and beta, bias Add, Relu, Identity, final-axis Softmax |
| Weights | Inline finite FP32 initializers. Each tensor has at most 4,096 elements. Bias shape [N] or [1, N] |
| Files | 2 MiB maximum, subject to Rai source, instruction, register and execution limits |
| Outputs | score_0 through score_N-1 in original lane order, plus prediction for the first maximum |

The importer rejects unsupported paths such as external weights, dynamic batches, convolutions, custom operators and branches. An output score is not automatically a probability. Rai applies softmax only where specified in the input graph.

## Write the math by hand

~~~rai
input x: f32 = 0.75
hidden = dense([x, 0.5], [[1.0, -1.0], [0.25, 1.0]], [0.0, 0.1])
p = softmax(relu(hidden))
output label = argmax(p)
output confidence = at(p, label)
~~~

Write all FP32 lanes with decimal points. Arrays can contain scalar expressions of one type. Mixing integer and floating lanes or adding units is rejected. Matrix storage is row-major.

| Operation | Meaning |
| --- | --- |
| dense(x, w, b) | Vector x times an input-by-output weight matrix w, then add vector b |
| add_bias(x, b) | Pairwise sum of equal-length vectors of one type |
| matmul(a, b) | FP32 products and sums, or signed INT8 operands accumulated into i32 |
| softmax(x) | FP32 vector normalization after subtracting its maximum |
| half(x) | Round a scalar or tensor to binary16 precision, ties to even, then retain FP32 storage |
| quantize(x, scale) | Positive scalar FP32 scale, nearest-even rounding of x / scale and saturation to −128…127 |
| dequantize(q, scale) | Check every signed INT8 lane, then multiply by the positive FP32 scale |

Integer tensor lanes occupy 32-bit slots. The precision operations simulate conversion and do not compress storage. The implementation uses a zero point of 0. INT8 bias can be i32. Floating-point results can differ by small rounding errors across runtimes.

## Gradients and acceleration experiments

The JavaScript API exposes gradient(source, inputName, inputs, options). It computes forward-mode derivatives of all FP32 outputs with respect to one FP32 input. It follows the selected lane of at and treats the integer index as fixed. ReLU uses derivative 0 at zero. The derivative does not model machine rounding. Control flow, casts, persistent state, quantization and half rounding are unsupported. This is a simulator tool for inspecting sensitivity. Training is separate.

~~~sh
node rai.js wgsl examples/imported.rai -o projection.wgsl 0
node rai.js wgsl examples/imported.rai -o classifier.wgsl 1
~~~

Each file is a single WebGPU matrix kernel. The JS kernels(source) function also reports m, k, n, type and workgroup count. Supply contiguous row-major buffers with shapes [m,k], [k,n] and [m,n] on group 0, bindings 0, 1 and 2. Dispatch the reported count along X. Inputs must satisfy the Rai domain and buffer sizes. Validate them in the host. No other model operations are included in these standalone shaders.

A C host may define RAI_ACCEL_I8 as its own callback name before including a generated kernel. The declaration in generated C describes the ABI. The callback consumes two read-only arrays of RaiSlot using the integer member i, writes m by n signed i32 results, and receives m, k and n in that order. It must finish synchronously, write every output, use no out-of-bounds accesses and return zero for success. A nonzero return aborts the tick before state and output commit. The default path uses CPU loops. Only a host reference adapter was tested. Hardware drivers, memory transfers and device timing depend on the specific accelerator.

## Reproduce the comparison

~~~sh
python -m pip install -r tests/requirements-ai.txt
python tools/train_demo.py retrained.onnx
npm run test:onnx
~~~

The script fits a linear classifier over six ReLU features from 1,024 synthetic triples using 150 full-batch updates. It uses a fixed seed. Validation uses a different seed. The parity test uses the bundled model, ONNX Runtime's CPU provider, the Rai VM and two native builds. It needs a C compiler and Clang or a ZIG executable. To test the WGSL interface install tests/requirements-webgpu.txt and run npm run test:wgsl on a machine with a WebGPU adapter. [Test results and scope](validation.md) include the observed numerical differences.
