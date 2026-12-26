# Using Rai from a host

## Node and TypeScript

~~~js
const rai = require('./index.js')
const source = 'input sample = 80\ntrack level = sample over 4'
const machine = rai.createMachine(source, { strict: true })
for (const sample of [80, 80, 80, 0]) {
  console.log(machine.tick({ sample }).ports[0].value)
}
~~~

The results are 20, 35, 46 and 34. `preview` does the same calculation without changing stored state. `snapshot` returns a detached view of public state. The internal carry used by a track stays in the machine. `reset` clears it too. Strict mode rejects incomplete input records. Simulations without strict mode fill missing fields with defaults. Never treat a default as a fresh measurement.

`run(source, inputs)` uses a new machine. `check(source)` gives input, output and state layouts with C field names. `emitC(source)` returns source text. `format(source)` preserves token spelling and comments. A `RaiError` carries one-based line and column numbers. See [the public types](../index.d.ts).

For a program with an `every` block, use `machine.poll(monotonicMicroseconds, readings)`. The first call runs immediately. Early calls return null. A late call skips past missed deadlines and reports their count. Use one clock method per stream.

## C99

Export a file with `node rai.js c examples/track.rai track.c`. Save this example next to it as `host.c` and compile the host alone with `cc -O2 -std=c99 -ffp-contract=off host.c -o demo`.

~~~c
#include <stdio.h>
#include "track.c"
int main(void) {
    RaiState state = RAI_DEFAULT_STATE;
    RaiInputs in = RAI_DEFAULT_INPUTS;
    RaiOutputs out = {0};
    int readings[] = {80, 80, 80, 0};
    for (int i = 0; i < 4; ++i) {
        in.p0_sample = readings[i];
        if (rai_tick(&in, &out, &state)) return 1;
        printf("%ld\n", (long)out.p0_level);
    }
    return 0;
}
~~~

Pass valid, separate, initialized structures. Validate units, ranges and freshness before narrowing values to C types. Fields use declaration order and a shortened ASCII name when available. Q16.16 inputs and outputs are scaled by 65,536 in C, while the JS API uses normal numbers.

`rai_step` starts from default state. `rai_tick` commits state and outputs only on success and returns 0, or the failing Rai line. A host can define `RAI_TRACE(line,value)` before including the generated file. Trace handlers can run before failure. Keep them free of device side effects.

Scheduled programs add `rai_poll`. A zero-initialized RaiClock and an unsigned microsecond counter provide wrap-aware timing. Poll more frequently than one full counter wrap. Return −1 means early, 0 means a committed tick, positive means a fault. Review [the serial example](../boards/src/main.cpp).

The generated interface uses fixed names. Use one kernel per executable or provide namespacing in your host. No heap allocation is generated. Rai reuses the native register array. Inspect RAI_SCRATCH_BYTES for the size of this array alone. Generated C entry points return −2 for null arguments. The caller is still responsible for providing valid, distinct, correctly sized objects. Check stack limits, compiler runtime helpers, integer widths, floating-point semantics, watchdogs and clock behavior for the target. Language-level bounds checks cannot protect host pointers or establish memory safety of third-party firmware.
