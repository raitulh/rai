# Test boundaries

The preview is intended for learning and bench experimentation. No board, physical sensor, motor or accelerator was connected to the development environment.

| Command | Coverage |
| --- | --- |
| `npm test` | 106 example programs, formatting, 55 invalid sources, 2,000 seeded parser inputs, 7 matrix sizes from 1 through 64, strict inputs, short circuits, rollback, timing and CLI |
| `npm run test:c` | GCC-compatible C99 builds of every example, named outputs compared with the simulator at defaults, two exhaustive finite input sweeps and additional edge cases |
| `npm run test:package` | Fresh offline npm install, CLI and module invocation and editor bytes |
| `python tests/cross.py` | Nine kernels on six compilation targets, plus linked CPU replay of four kernels on three targets |
| `node tools/bench.js` | Synthetic three-class INT8 inference microbenchmark with a separate reference calculation |

The first full sweep covers all 65,536 possible distances times 256 gain values for `motor.rai`. The second covers all 256³ signed INT8 input triples with fixed weights [2, −3, 4] and bias 3 for `neuron.rai`. Those 33,554,432 comparisons cover two functions. They do not prove compiler correctness. GCC undefined-behavior instrumentation is enabled for Linux native tests unless explicitly disabled.

Cross compilation uses Zig 0.14.1 as a C driver. The test compiles object files for Cortex-M4 Thumb, RV32IM, Wasm32, Linux x86-64, Windows x86-64 GNU and macOS AArch64. Unicorn executes the ARM and RISC-V kernels. Node executes WebAssembly. Each execution target compares 64 filter samples, 60 simulated robot records, 64 classifier inputs and 64 fixed-point values to reference results. The other targets have compile-only coverage. See [cross.py](../tests/cross.py).

## Classifier benchmark

On one shared Linux x64 environment using GCC 14.2.0 with `-O2 -fno-inline`, seven C runs of one million steps took 0.039764, 0.073577, 0.088079, 0.028608, 0.058811, 0.030984 and 0.070346 seconds of process CPU time. The median was 58.811 ns per inference for this tiny example. Every run returned checksum 48,140,136. Re-run locally to measure your environment.

Only the left feature varies through −64 to 63. The center and right inputs are 5 and 3. This measures generated host code for a fixed 3-by-3 signed matrix, ReLU, argmax and output extraction. It excludes compilation, data transport and sensors. The weights are hand chosen. It makes no accuracy, NPU throughput, physical timing or comparative performance claim.

No formal verification, independent security review or hardware qualification has been completed. Browser and extension behavior can vary by runtime. CI definitions describe checks rather than a guarantee for every operating system.
