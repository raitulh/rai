# Test boundaries

The preview is intended for learning and bench experimentation. No board, physical sensor, motor or accelerator was connected to the development environment.

| Command | Coverage |
| --- | --- |
| `npm test` | 125 example programs, formatting, 55 invalid sources, 2,000 seeded parser inputs, 7 matrix sizes from 1 through 64, strict inputs, short circuits, rollback, timing and CLI |
| `npm run test:c` | GCC-compatible C99 builds of every example, named outputs compared with the simulator at defaults, two exhaustive finite input sweeps and additional edge cases |
| `npm run test:package` | Fresh offline npm install, CLI and module invocation and editor bytes |
| `python tests/cross.py` | Fourteen kernels on six compilation targets, plus linked CPU replay of seven kernels on three targets |
| `node tools/bench.js` | Synthetic three-class INT8 inference microbenchmark with a separate reference calculation |

The first full sweep covers all 65,536 possible distances times 256 gain values for `motor.rai`. The second covers all 256³ signed INT8 input triples with fixed weights [2, −3, 4] and bias 3 for `neuron.rai`. Those 33,554,432 comparisons cover two functions. They do not prove compiler correctness. GCC undefined-behavior instrumentation is enabled for Linux native tests unless explicitly disabled.

Cross compilation uses Zig 0.14.1 as a C driver. The test compiles object files for Cortex-M4 Thumb, RV32IM, Wasm32, Linux x86-64, Windows x86-64 GNU and macOS AArch64. Unicorn executes the ARM and RISC-V kernels. Node executes WebAssembly. Each execution target compares 64 filter samples, 60 robot records, 60 modular rover records, 64 classifier inputs and 64 fixed-point values and 256 peak scores each for bench16 and sparse16 to reference results. The other targets have compile-only coverage. See [cross.py](../tests/cross.py).

## Phase 11 checks

- `node tests/phase11.js` checks 4,096 wheel inputs against independent equations, a stateful ramp, CLI errors, table sharing and memory limits. The C tests also check undersized and null workspace handling.
- `npm run test:rv32` runs 97 supported examples plus 24 targeted cases as 121 ELF objects. The 4,707 frames include arithmetic limits, signed division, zero checks, loops, invalid port values, smoothing with carry and rollback. The remaining 28 examples exercise unsupported types or traces and must fail compilation on this target.
- The ESP32-C3 direct build runs 1,024 emulated polls including a synthetic clock wrap. It must invoke the direct kernel 256 times with 768 early returns. The verifier compares the generated commands with the VM. See [board instructions](../boards/README.md#direct-esp32-c3-wheel-demo).

## Phase 10 checks

- `node tests/tensors.js` covers shape and type errors, gradients, integer limits and 256 generated signals compared with independent window loops.
- `python tests/python_api.py` exercises the installed package against all 125 examples. The Python wrapper uses the same engine, so this checks packaging and transport.
- `npm run test:wasm` compiles all 125 examples with Zig 0.14.1. It compares outputs and traces with the simulator, covers 512 signed edge cases and checks defaults, strict inputs, state, previews and failed ticks. Numeric comparisons allow a tolerance of 2e-6 times the larger of 1 and the reference magnitude.

## Phase 9 checks

`node tests/phase9.js` covers the replay cursor, English and Bangla breakpoints, fault reporting and trace bounds. `node tests/phase9.js --native` builds streams with malformed and valid inputs, checks sparse arithmetic against 512 independently computed projections, and exercises the device adapter under C99 and C++11. The adapter tests include clock wrap, early polls, missed deadlines and read, kernel and write failures. The LLVM suite also runs a stateful stream.

See [the streaming guide and benchmark method](phase-9.md) and [raw sparse benchmark samples](sparse16.json). The four PlatformIO builds target two board definitions. Their serial checks use emulation and synthetic clocks.

## Phase 8 checks

`npm test` includes package installation, transitive dependencies, restore, update, removal, modified files, symbolic links, editor provider mocks and a real stdio language server subprocess. It covers fragmented frames, Bangla UTF-16 positions, unsaved imports and stale document versions.

The separate CI editor job tests a clean CLI setup in a temporary prefix and runs `tests/rpc-client.js` against the Microsoft JSON-RPC client. It also runs `tests/run-vscode.js` in a VS Code extension development host under Xvfb. This host loads the extension source. To check the packaged artifact separately, install the bundled VSIX in a clean VS Code profile and follow the [first simulation](../editors/vscode/README.md#first-simulation).

## Phase 7 checks

[Benchmark, sizes and methodology](phase-7.md) · [Serial validation](../boards/README.md#serial-inference)

The native suite compares both emitter modes to independent calculations for all output lanes of rectangular matrices with inner dimensions 1, 3, 16 and 31. It checks invalid operands in untaken branches, out-of-range inputs, transactional state updates and the accelerator callback. The serial test uses 256 frames on a virtual terminal. A separate emulation test replays the two linked AI firmware loops with a simulated UART and timer. Physical devices remain unverified.

## Phase 6 checks

In [the ONNX comparison](../tests/onnx_parity.py), all three implementations matched ONNX Runtime on all 256 predicted indices. Across 768 scores per implementation the largest observed absolute error was below 0.00000012. Ground truth for this synthetic exercise is the largest input. The trained model got 252 of 256 labels right. Agreement with the reference implementation and classification accuracy measure different things.

The WebGPU check dispatched two matrix kernels on a CPU-backed Vulkan SwiftShader adapter. Both matched the expected numbers. Generated INT8 kernels were also tested through a C callback including a failure return. No device-specific GPU or NPU performance measurement was made. The binary16 helper changes precision while the underlying registers remain four bytes.

## Phase 5 checks

- `node tests/phase5.js` checks module scopes, rejected declarations, value snapshots, local installation and memory limits. It runs all examples and 2,048 nested-loop frames through both the logical and compact slot maps in JavaScript.
- `npm run test:llvm` checks the .ll output and runs nine native executables. For each of the C and LLVM objects it links a C host and checks 65,536 distances with valid flags 0, 1 and 2. The test needs a C compiler and Clang or Zig.
- `python tests/boards.py` replays the linked PlatformIO loop after the two builds described in [the board guide](../boards/README.md). Each target runs 240 polls around counter wrap. It verifies 60 serial rows and 180 early returns with mocked time and print functions. This excludes startup, physical peripherals and timing.

On the Linux build host with the same SDKs, the generated robot register array shrank from 80 to 24 bytes. Static RAM reported by PlatformIO was unchanged at 14,128 bytes for ESP32-C3 and 1,236 for STM32F4. Flash rose from 277,281 to 277,355 bytes and 11,008 to 11,044 bytes respectively. These measurements do not imply smaller stack frames or faster execution.

## Historical 0.3 classifier benchmark

On one shared Linux x64 environment using GCC 14.2.0 with `-O2 -fno-inline`, seven C runs of one million steps took 0.039764, 0.073577, 0.088079, 0.028608, 0.058811, 0.030984 and 0.070346 seconds of process CPU time. The median was 58.811 ns per inference for this tiny example. Every run returned checksum 48,140,136. Re-run locally to measure your environment.

Only the left feature varies through −64 to 63. The center and right inputs are 5 and 3. This measures generated host code for a fixed 3-by-3 signed matrix, ReLU, argmax and output extraction. It excludes compilation, data transport and sensors. The weights are hand chosen. It makes no accuracy, NPU throughput, physical timing or comparative performance claim.

No formal verification, independent security review or hardware qualification has been completed. Browser and extension behavior can vary by runtime. CI definitions describe checks rather than a guarantee for every operating system.
