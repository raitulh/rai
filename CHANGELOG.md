# Rai 0.10.0-alpha.1

- Compile integer controls and small INT8 programs directly to RV32IM with `rai rv32`.
- Set a C tensor constant budget with `--constants` and provide your own workspace with `rai_tick_into`.
- Mix signed wheel commands with the robotics module and explore the [live controller](https://raitulh.github.io/rai/learn/#wheels).
- Build a fifth firmware configuration for an ESP32-C3 serial bench. Read the [ABI and testing notes](docs/phase-11.md).

# Rai 0.9.0-alpha.1

- Drive stateful programs from Python 3.9+ using the bundled engine and Node.js 20+.
- Compile programs with Zig to WebAssembly and run them with the ES module loader.
- Add conv1d, maxpool1d and transpose, plus three examples including a Bangla edge detector.
- Open the bilingual [interactive guide](https://raitulh.github.io/rai/learn/) online or from the extracted ZIP.
- Review [API examples and limitations](docs/phase-10.md) before upgrading.

# Rai 0.8.0-alpha.1

- [Native sensor streams](docs/phase-9.md) keep state between numeric records with either host compiler route.
- Step through recorded VM instructions with `rai debug`, inspect scalar writes and replay failures without device I/O.
- Generate a C99 device header with `rai sdk` or `emitSDK`. The ESP32-C3 and STM32F4 serial examples use the adapter.
- Specialize small sparse INT8 weights and compare against the dense implementation with `rai bench --sparse`.
- Bundle the updated VS Code extension and 117 examples.

# Rai 0.7.0-alpha.1

- Install and smoke-test the CLI with `npm run setup` from a source checkout.
- [Lock and restore packages offline](docs/phase-8.md) with bundled drive and limits modules or local source files.
- Connect an editor with `rai lsp --stdio`. English and Bangla documents share diagnostics, navigation, symbols, formatting and completions.
- [Install the VSIX](editors/vscode/README.md) to simulate one tick or inspect generated C99 directly from an unsaved buffer.

# Rai 0.6.0-alpha.1

- [Native tensor optimization](docs/phase-7.md) reads immutable tables directly and validates INT8 operands before the inner products. Use --no-opt to compare generated code.
- The C99 tab shows scratch and constant storage in English or Bangla. Its export follows the toggle.
- Run rai bench for repeatable host measurements with both C99 and LLVM builds.
- [Serial inference](boards/README.md#serial-inference) adds a host verifier, a virtual serial test and two firmware builds. Physical validation is pending.

# Rai 0.5.0-alpha.1

- [AI inference](docs/phase-6.md) with FP32 tensors, dense layers, softmax, binary16 rounding and symmetric INT8 quantization.
- Optional ONNX conversion for small sequential graphs. Includes a trained synthetic example, source and parity tests.
- Forward derivatives for straight-line FP32 code, per-matrix WebGPU export and an optional synchronous C adapter for INT8 products.
- New English and Bengali demos in the offline playground. Existing runtime inputs called bias and half still work.

# Rai 0.4.0-alpha.1

- [Phase 5](docs/phase-5.md) adds local function libraries, built-in motion and signal modules, value structs and integer enums.
- Native emission reuses temporary slots and accepts an optional byte budget. C entry points return −2 for null arguments.
- Export host LLVM IR and linkable objects. The optional Clang path lowers through C99.
- New reserved words are use, enum, struct, ব্যবহার, তালিকা and গঠন. Rename conflicting identifiers before upgrading.
- Local directory add only. There is no online package registry.

# Rai 0.3.0-beta.1

This preview reconstructs and extends the earlier 0.2 design. Full source compatibility with the previous temporary release has not been established.

- Track preserves an integer remainder. Constant 80 with a window of four reaches 80 on tick 18. The first four outputs for [80,80,80,0] remain [20,35,46,34].
- Logical operators now short circuit. Constant range errors fail earlier. Strict simulation can reject missing inputs and suspicious implicit declarations.
- New f32 and Q16.16 math, distance, voltage and time literals, period metadata and cooperative polling.
- Compact tensor operations, an execution trace viewer, format command, editor completions and serial fixtures for two development boards.
- New reserved words include every and প্রতি. Review C layouts again if migrating stored state.
