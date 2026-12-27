# Differential drive from one Rai file

[Try the two-wheel simulator](https://raitulh.github.io/rai/learn/#wheels) · [English source](../examples/wheels.rai) · [বাংলা সোর্স](../examples/wheels-bn.rai) · [Firmware](../boards/README.md#direct-esp32-c3-wheel-demo)

The interactive guide runs a WebAssembly build of the example. Open `docs/learn/index.html` from the ZIP for offline use. The image shows commands. It does not model traction, torque or physical speed.

## Change a reading

Run these commands from the project directory with Node.js 20 or newer.

~~~sh
node rai.js examples/wheels.rai
node rai.js examples/wheels.rai speed=0 steering=255
node rai.js examples/wheels.rai valid=0
~~~

| Input | Left command | Right command |
| --- | ---: | ---: |
| Default speed 120 and steering 30 | 95 | 145 |
| Speed 0 and steering 255 | −250 | 250 |
| Invalid signal | 0 | 0 |

The robotics library uses plain Rai functions. Import it with `use robotics`. These helpers expect unitless integers. Use bounded readings such as i16 inputs. Rai raises an arithmetic fault on intermediate i32 overflow, including during clipping.

| Helper | Behavior |
| --- | --- |
| `deadband(x, band)` | Subtract a nonnegative band from the magnitude with a floor at zero. Keep the sign. |
| `left(speed, turn)`, `right(speed, turn)` | Subtract or add the turn, clipping each command to ±255. |
| `gate(command, valid)` | Return the command only when valid equals 1. The command expression is still evaluated. |
| `slew(previous, goal, step)` | Move toward the goal by at most a nonnegative step per tick. See [ramp-drive](../examples/ramp-drive.rai). |
| `proportional(goal, measured, gain, limit)` | Multiply the error by the gain and clip to ±limit. Use a nonnegative limit. See [feedback](../examples/feedback.rai). |

## Compile to RISC-V

~~~sh
node rai.js rv32 examples/wheels.rai -o wheels.o --json
node rai.js rv32 examples/wheels.rai -o wheels.S
node rai.js rv32 examples/wheels.rai -o wheels.bin
~~~

Each command requires a new output path. The compiler directly emits little-endian RV32IM machine instructions in JavaScript. The three formats expose the same function body as a linkable ELF32 object, assembler source containing instruction words or raw position-independent code. Use the object in an ILP32 build or the .S file with a compatible assembler. The raw bytes have no startup code or device initialization. Never flash the raw function as firmware.

### Calling convention

~~~c
#include <stdint.h>
extern int32_t rai_rv32_tick(const int32_t *input, int32_t *output,
                             int32_t *state, int32_t *scratch, uint32_t words);

int32_t demo(void) {
    int32_t input[] = {120, 30, 1};
    int32_t output[2] = {0};
    static int32_t state[1], scratch[8];
    int32_t err = rai_rv32_tick(input, output, state, scratch, 8);
    if (err) return err;
    return output[0] == 95 && output[1] == 145 ? 0 : -5;
}
~~~

For other programs, allocate arrays using the JSON manifest. Each port occupies a full i32 word in declaration order, including narrower integers. Initialize state from the listed initial values, including hidden carry slots, and retain it across calls. Provide a separate aligned, non-null buffer for each argument with at least one word even for an empty list. Pass scratchWords as the last argument. A successful tick returns 0. The host enforces the clock period. The generated leaf function uses no heap or stack frames.

A positive return identifies a failing line. Return −2 means a null or unaligned pointer and −3 means insufficient scratch capacity. Output and state are committed only on success. Scratch may change on failure. The caller must supply correctly sized nonoverlapping arrays and an accurate capacity. Make a separate set for each concurrent call. Handle errors before consuming any output.

Integer control flow, smoothing, bit operations, signed INT8 matrix products, convolution and pooling are supported. The direct backend rejects floating point, Q16.16 and trace instructions. Use `rai c` or `rai wasm` for those programs. Each buffer is limited to 512 words. Tensor code is unrolled and the code size limit is 512 KiB. RV32 places constants inside instructions. Use textBytes in the manifest to measure code size.

## Plan C memory

~~~sh
node rai.js check examples/shared.rai --scratch 48 --constants 4 --json
~~~

[shared.rai](../examples/shared.rai) uses identical weights twice. Rai puts them in a single 4-byte INT8 table. The plan reports 48 bytes of temporary storage, 4 constant bytes and 4 bytes saved. The budgets cover the register workspace and pooled tensor payload only. They exclude code, compiler temporaries, alignment, call frames, ports and state. Inspect the final linker map for total memory.

The existing `rai_tick` API still owns an automatic workspace. For explicit placement, call the generated C99 entry point with a typed buffer.

~~~c
static RaiSlot work[RAI_SCRATCH_WORDS];
int32_t status = rai_tick_into(&in, &out, &state, work, RAI_SCRATCH_WORDS);
~~~

Pass a word count. Null arguments return −2, insufficient capacity returns −3. Use distinct workspaces for overlapping ticks. The C backend uses typed structs, while the direct RISC-V function uses word arrays.

## Reproduce the tests

Install `tests/requirements.txt` in a Python virtual environment and run `npm run test:rv32`. This reads ELF sections, executes RV32IM instructions in Unicorn and checks result codes, outputs, state, guard bytes and the preserved stack pointer. Read [validation](validation.md) for coverage. A hardware run requires a separate connected board.
