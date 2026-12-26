# Rai 0.6 · A 16-channel INT8 kernel

[bench16.rai](../examples/bench16.rai) projects 16 signed readings onto 16 output channels. It reports the index of the largest result and the score at that index. The fixed weights are synthetic. The default input gives label 7 and peak 217.

## Compare two builds

Open Rai-Playground.html and choose **INT8 · 16 channels**. Open **C99** and switch **Optimize tensors** off and on. Watch the memory bar and the value of RAI_SCRATCH_BYTES in the generated C. **Save .c** saves the selected version. The simulator and debugger keep the same logical registers in either mode.

With Node.js 20+ from the repository root, run the following commands.

~~~sh
node rai.js examples/bench16.rai
node rai.js check examples/bench16.rai --no-opt
node rai.js check examples/bench16.rai --scratch 128
node rai.js c examples/bench16.rai kernel.c
node rai.js c examples/bench16.rai reference.c --no-opt
~~~

The default native path reads immutable tensors directly from constant arrays. Integer literals that all fit signed 8-bit storage use one byte per lane. Other integer and floating arrays use four bytes per lane. The C compiler and linker decide placement. The optional RAI_ACCEL_I8 adapter still receives wide slots, so include its extra storage when budgeting an accelerator build. INT8 multiplication checks dynamic operands once at the operation. It processes contiguous columns for outputs at least four lanes wide. A dot product has at most 4,096 terms and each product has magnitude at most 16,384, so the sum fits a signed 32-bit accumulator.

Use --no-opt for the earlier tensor path with scratch reuse. It leaves host compiler optimization enabled. In JavaScript pass { optimize: false } to check or emitC. The constantBytes field counts direct tensor payloads in the default emitter. The reference build can still contain static initializers. The scratch limit covers the generated register array alone. It excludes input, output, state, static storage, compiler temporaries and the rest of the call stack.

| Example | Reference scratch | Optimized scratch | Direct constant payload |
| --- | ---: | ---: | ---: |
| bench16 | 1,152 B | 128 B | 256 B |
| imported ONNX model | 144 B | 48 B | 180 B |
| classifier | 60 B | 24 B | 9 B |
| robot controller | 24 B | 24 B | 0 B |

## Reproduce the benchmark

Install a C99 compiler for the host. The LLVM path also needs Clang or the ZIG environment variable pointing to Zig. Both use a separate C host driver.

~~~sh
node rai.js bench
node rai.js bench --llvm
node rai.js bench --json
~~~

[Native benchmark source](../tools/native-bench.js) · [Recorded samples](bench16.json)

One run on a shared Linux x86-64 CPU reported as Intel Xeon Platinum 8573C produced these medians. Each cell measures a whole call to rai_step including argument lookup and the driver's checksum loop. The timing excludes compilation, test vector generation and serial I/O. Each build checked both outputs against Rai's simulator on 512 deterministic inputs. The driver alternates the order of the two builds, discards a warm-up pair, then takes 11 samples of 524,288 calls per build using the C process clock on Linux. Each run returned the same checksum, 2678434816. The ratios compare modes within each toolchain.

| Host build | Reference ns/call | Optimized ns/call | Reference time / optimized time |
| --- | ---: | ---: | ---: |
| GCC 14.2.0, C99 | 340.78 | 262.66 | 1.30× |
| LLVM IR via Zig 0.14.1 | 355.92 | 101.84 | 3.49× |

The generated kernel uses -O2 and -ffp-contract=off. Timings vary with CPU load, compiler, data and shape. These measurements cover one synthetic workload. Board latency and throughput remain unmeasured. The optimization can have different effects on other programs.

For the GCC build, the static stack reports for rai_tick were 1,064 B and 40 B. The two object files reported 1,570 B and 1,074 B in the text column of GNU size. Stack reports can differ from source array sizes because the compiler handles allocation, registers and the platform ABI. Reproduce with the two C files above.

~~~sh
cc -std=c99 -O2 -g0 -ffp-contract=off -fstack-usage -c reference.c -o reference.o
cc -std=c99 -O2 -g0 -ffp-contract=off -fstack-usage -c kernel.c -o kernel.o
size reference.o kernel.o
~~~

Read reference.su and kernel.su for function-specific stack estimates. Use the [board guide](../boards/README.md#serial-inference) to build the same model for a serial device.
