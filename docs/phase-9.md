# From a recording to a device

One Rai program can replay a sensor recording, process live numeric rows or run in an embedded loop. These examples start at the root of the extracted project. Install Node.js 20 or later. The native builds also use a C99 compiler with the math library. Set CC to a compiler executable if cc or gcc is missing.

## Replay four readings

~~~sh
node rai.js debug examples/track.rai --frames examples/filter.json --break 2
~~~

Focus on the four `track` writes on line 2. The filter starts at zero. Readings 80, 80, 80 and 0 produce 20, 35, 46 and 34. The hidden remainder carries across ticks.

## Inspect a decision

~~~sh
node rai.js debug examples/rover.rai distance=420 valid=1 --strict --break 11 --interactive
~~~

At the prompt type `print pwm`. Expect 135. Type `back` to see the write on line 10, then `next` to return. Use `break 13` followed by `continue` and `next` to see mode change to 1. Finish with `quit`. Run again with valid=0. Now pwm is zero and the branch on line 13 is skipped.

| Command | Behavior |
| --- | --- |
| next, n or Enter | Advance by one executed instruction |
| back or b | Review the previous instruction, including across ticks |
| break N or clear | Select one executable line or remove the breakpoint |
| continue or c | Seek the next matching instruction or the final step when cleared |
| print NAME | Show the last recorded scalar write to this name in the current tick |
| quit or q | End the replay |

This debugger records VM instructions up front. A breakpoint can have several matching instructions on one line. It cannot modify memory or stop a physical CPU. Scalar lookups use write history, so names outside a completed block may still appear. Tensor events show up to eight lanes. Faults are retained even with a line filter. Writes in the failed tick were tentative. Only earlier ticks committed. Use `--json` without `--interactive` for machine-readable events.

Limits are 1,024 frames, 32,768 events, 4 MiB of encoded event records and eight million charged operations per replay. Each individual tick retains the original one-million operation limit.

## Build a streaming executable

On Linux or macOS, run these commands.

~~~sh
node rai.js build examples/track.rai --stream -o filter
printf '80\n80\n80\n0\n' | ./filter
node rai.js build examples/rover.rai --stream -o rover
printf '420,1\n420,0\n660,1\n' | ./rover
~~~

On Windows with PowerShell and gcc on PATH, use an .exe filename.

~~~powershell
node rai.js build examples/rover.rai --stream -o rover.exe
'420,1','420,0','660,1' | .\rover.exe
~~~

The rover prints 135,1 then 0,0 then 255,1, one pair per line. Each output is flushed before waiting for the next row. The process preserves state until exit. Each input row advances one tick immediately. Use the SDK below for wall-clock scheduling. Add `--llvm` to build through the existing Clang or Zig LLVM route.

- Supply exactly one decimal field per input in declaration order, in base units. Omit headers, whitespace, quotes and unit suffixes. Use LF or CRLF. A final row may end at EOF. A program with no inputs accepts one empty line per tick.
- Integers use base 10. FP32 and Q16.16 accept decimal fractions and exponents. Each field allows up to 127 characters. Use `rai check FILE --json` to inspect the order.
- Standard output contains only the output ports in declaration order. Traces and errors go to standard error. A program with no output ports emits a blank line per successful tick.
- Invalid records stop the process with code 2. A kernel fault stops it with code 1. Earlier output remains visible. No erroneous row is emitted. This protocol assumes a trusted, well-framed producer and supplies no timeout or stale-data policy.

## Connect a device

~~~sh
node rai.js sdk examples/robot.rai robot.h
~~~

Include the generated header in one C99 or C++11 translation unit. It contains the kernel and the adapter. The same header is available from `emitSDK(source, options)` in Node. See [the working Arduino adapter](../boards/src/main.cpp) and [the failure tests](../tests/fixtures/device.c).

Initialize a RaiDevice with RAI_DEVICE_INIT. Pass a RaiIO structure containing your context pointer and three synchronous callbacks. The read callback must populate all inputs with fresh, validated readings. Return zero on success. The write callback receives candidate output and returns zero only after accepting it. The fault callback receives a failure code. Never retain pointers into a callback, call the same device concurrently or re-enter it.

Call `rai_device_poll(&device, &io, now)` with a wrapping 32-bit microsecond clock. The first call runs immediately. With an every block, poll more often than a full clock wrap. A late successful call skips expired periods and records their count in device.missed. Programs without every run on each call.

| Return | Meaning |
| --- | --- |
| 0 | Output accepted, state and schedule committed |
| −1 | Early, no callbacks ran |
| −2 | Bad adapter or missing callback, no callbacks ran |
| −3 | Read failed, no write attempted |
| −4 | Write failed |
| Positive | Kernel fault at that source line, no write attempted |

Failures of read, kernel or write call the fault handler once and leave Rai state and schedule unchanged. A retry can therefore be due immediately. The SDK cannot undo physical I/O or callback side effects. Define device-specific fault handling and independent supervision before connecting actuators. The shipped example only writes serial data.

## Measure the sparse INT8 optimization

~~~sh
node rai.js bench --sparse
node rai.js bench --sparse --llvm --json
~~~

The [synthetic 16-channel fixture](../examples/sparse16.rai) has 64 nonzero coefficients out of 256. For a constant INT8 right operand of at most 256 elements and 32 columns, the default C backend specializes projections with at least 75% zero coefficients. It emits just the nonzero terms and preserves integer range validation, instruction charges and the external accelerator interface. The compiler still reports the logical constant table size. The final machine code size depends on the native compiler.

The comparison keeps tensor storage optimization enabled in both builds. The dense baseline disables only this specialization. Each binary is checked against the VM for 512 inputs before timing. After a warm-up, 11 alternating samples each execute 524,288 calls. The [raw host measurements](sparse16.json) include every round and checksum. Results vary by compiler, processor and host load. This measures a single synthetic kernel, with no board I/O or model accuracy claim.
