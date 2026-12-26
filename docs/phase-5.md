# Rai 0.4 alpha · Build a small rover controller

Unpack the project and open a terminal in the folder containing rai.js. Use Node 20 or later. The JavaScript simulator needs no device or native compiler.

~~~sh
node rai.js examples/rover.rai distance=420 valid=1
node rai.js examples/rover.rai distance=420 valid=0
node rai.js check examples/rover.rai --scratch 32
~~~

Expect duty 135 and mode 1 on the first run. Both outputs become zero on the second. The budget check succeeds with 32 bytes and fails with 16. For a browser demo open Rai-Playground.html, select Try Rover and open C99.

## A reading that remembers its values

~~~rai
use motion
struct Reading { distance, valid }
enum Mode { Stop, Drive }
input distance: u16 = 42cm
input valid: u8 = 1
sample = Reading(distance, valid)
output pwm: u8 = motion.enabled(sample.valid, motion.duty(sample.distance, 15cm))
output mode: u8 = Mode.Stop
if pwm > 0 {
    mode = Mode.Drive
}
~~~

A struct constructor copies its positional scalar arguments. A field keeps its value and physical dimension even if a mutable source changes. Read a field as sample.distance. Struct values can be untyped immutable locals or function arguments. Nested records, mutable fields and struct-valued ports are unsupported.

Enum choices are zero-based i32 constants in declaration order. They work with existing numeric operations. There is no nominal enum type checking. Declare types at the top of the file, outside the scheduled block. Both forms allow 1 to 64 distinct names.

The motion module computes a bounded duty from half the raw difference between two comparable readings. The enabled function passes that duty only if the validity flag equals 1. Arguments are evaluated eagerly. The signal module provides clip(x, low, high) for ordered bounds and mean(a, b). Intermediate arithmetic is checked, including the sum used for mean.

## Reusing a function

Create gain.rai with this content.

~~~rai
fn twice(x) => x * 2
~~~

Run the following in the same directory as your application.

~~~sh
node rai.js add gain.rai
~~~

The CLI validates and copies the file into modules/gain.rai. It leaves existing files untouched. Add dependencies first. Save this as main.rai and run it with node rai.js main.rai. The output is 42.

~~~rai
use gain
output answer = gain.twice(21)
~~~

Place each use before ordinary code. The CLI resolves every import from the entry file's modules directory. Names are identifiers, without paths or extensions. The built-in motion and signal modules are reserved. Imports can contain use and fn declarations. Calls within a library can use previously declared functions and explicitly imported namespaces. Library dependencies are private to that library. All declared library functions are visible through their own namespace. Functions expand at compile time with numeric checks at each use.

Circular imports, more than 12 active levels, more than 32 distinct modules and total imported source over 192,000 UTF-16 code units are rejected. Use local files you trust. The built-in editor and extension bundle the two standard modules. Use the CLI for projects with additional files. This is a local copy command without dependency downloads or a remote registry.

In JavaScript, supply module text directly.

~~~js
const rai = require('./')
const options = { modules: { gain: 'fn twice(x) => x * 2' }, maxScratchBytes: 32 }
console.log(rai.run('use gain\noutput a=gain.twice(21)', {}, options).ports)
~~~

## Native artifacts

~~~sh
node rai.js llvm examples/rover.rai -o rover.ll
node rai.js object examples/rover.rai --llvm -o rover.o
node rai.js build examples/rover.rai --llvm -o rover
./rover 420 1
~~~

Choose fresh output paths. On Windows use rover.exe. A kernel object exposes the C interface, including rai_tick. An executable wraps the kernel in a single-tick host and reads positional inputs in port order, using base units.

The LLVM path uses Clang to lower generated C99 to LLVM IR, then compiles that IR to machine code. It targets the host. Install Clang on PATH or set RAI_CLANG to its executable. Setting ZIG to a Zig executable selects zig cc instead. Without --llvm, build and object use CC or a system C compiler. The existing ir command prints Rai's own register instructions.

The native register planner shares space only between disjoint lifetimes. It preserves loop-carried values across backward jumps and keeps tensors contiguous. The check command reports scratchBytes, and --scratch BYTES rejects kernels whose C register array exceeds the budget. It excludes stack spills, state, ports, host memory and SDK overhead. Inspect the actual firmware and toolchain reports for hardware constraints.

Use npm run verify for the main suite, npm run test:llvm for the LLVM integration and [the validation notes](validation.md) for cross-platform tests.
