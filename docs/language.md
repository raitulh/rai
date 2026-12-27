# Rai 0.10 alpha · Language reference

[Native tensor storage and benchmarks](phase-7.md) · [Modules, structs, enums, scratch budgets and LLVM](phase-5.md)

A source file describes one tick. The host supplies readings and a state object. The tick runs statements in order. Successful ticks commit new state and outputs together. A failure reports a one-based line and leaves the prior values intact. A tick does not sleep.

## Variables and expressions

~~~rai
price = 25
quantity = 4
print price * quantity
~~~

Use UTF-8 and a new line per statement. An optional semicolon can separate statements. `#` starts a comment. Identifiers start with a Unicode letter or underscore, then letters, marks, digits or underscores. Names use NFC and distinguish case. Decimal numbers accept English and Bengali digits.

- `name = expression` creates a local or updates an existing name. `let` declares a fresh name and `set` requires an existing one. Locals in nested braces stay inside them. Reusing an outer name updates it. Shadowing through declarations is rejected.
- An implicit declaration that looks like a one-edit typo of an existing name produces a warning for names of three or more characters. Case-only differences also warn. Strict mode turns these warnings into compilation errors. Use `let` for intentional names.
- `input` and `state` need literal defaults. Omitted inputs use the default on each tick unless strict mode is enabled. Inputs are read-only. Locals and `output` start fresh. `state` persists. `trace` records an expression with a label. `print` and `show` print its value. `check` stops a tick if its argument is zero.
- Unary minus and `not` bind most tightly, then `* / %`, then `+ -`, then comparisons, then equality, then `and`, then `or`. Binary operators associate left to right. Nonzero means true. Boolean operators return 0 or 1. Logical operators short-circuit at runtime. Both sides are still parsed and type checked.
- Functions contain a single expression using parameters, literals and earlier functions. Calls expand inline. Recursion and implicit captures are unsupported. Function types are checked on expansion.

~~~rai
fn twice(x) => x * 2
total = 0
repeat 4 as i {
    total = total + twice(i)
}
if total == 12 {
    print total
} else {
    print 0
}
~~~

The repeat count is evaluated once. Its optional index starts at zero. The compiler checks constant arithmetic and literal narrowing. Dynamic values, control flow and tensor lanes need runtime checks. An early compile-time failure can occur for an invalid constant even inside an unexecuted branch.

## Streams and timing

~~~rai
input sample = 80
track level = sample over 4
~~~

A track has a read-only output and persistent signed i32 level. An internal remainder starts at zero. Each tick computes `total = previous * (N - 1) + input + carry`, `level = trunc(total / N)` and `carry = total % N` with a wide intermediate. N is a literal in 1 through 1024. Larger N increases lag. This is a recursive smoother. The signal lab recognizes a bare scalar input followed by a track of that same name.

`every 10ms { ... }` sets the whole file's period. Use one final block at top level. Prefix declarations are processed each tick too. Positive periods up to 2,147,483,647 microseconds are supported. `tick` always advances one step. `poll` checks a host clock, runs at most one tick per call and reports missed intervals. See [embedding](embedding.md).

## Numbers and physical units

| Type | Range or representation |
| --- | --- |
| i8 and u8 | −128…127 and 0…255 |
| i16 and u16 | −32768…32767 and 0…65535 |
| i32 | −2147483648…2147483647, default for integers |
| f32 | Finite single precision, default for decimal fractions |
| q16 | Signed Q16.16 stored in an i32, from −32768 to 32767.99998474121 |

Integer arithmetic is promoted to checked i32. Integer and fixed-point division truncate toward zero. Signed remainder follows the dividend. Mixing numeric families requires an explicit `i32(x)`, `q16(x)` or `f32(x)`. A q16 input accepts a decimal default. For a q16 local write `gain = q16(0.25)`. Use `sat8` to clamp to unsigned 8-bit and `sat_i8` to clamp to signed 8-bit. Overflow or a nonfinite result fails the operation. Avoid fast math and disable floating-point contraction when compiling C.

| Literal suffixes | Internal and host unit |
| --- | --- |
| mm, cm, m | mm |
| us, ms, s | us |
| mV, V | mV |
| deg | deg |
| pct | pct |

All quantities are stored as whole base units. `1.2cm` becomes 12 mm. `42cm` cannot fit in a u8 because 420 exceeds 255. Add, compare or assign only matching dimensions. Multiply by a scalar, divide by a scalar, or divide matching units for an integer ratio. Use `raw(x)` to explicitly remove the dimension. Percent uses `pct` to keep `%` as remainder.

## Tensors

See [AI inference](phase-6.md) for dense layers, FP32, quantization, automatic differentiation and ONNX conversion.

Use rectangular row-major integer or FP32 vectors and matrices. Local tensors are immutable snapshots. Ports are scalar. `at(tensor, index)` uses a checked, zero-based flat index. `len` counts lanes, `sum` checks i32 accumulation, `argmax` returns the first maximum's flat index and `relu` replaces negatives with zero.

`matmul(a, b)` accepts vector/vector, matrix/vector, vector/matrix and matrix/matrix shapes with matching inner dimensions. Integer inputs must fit signed INT8 and use i32 accumulation. FP32 tensors require matching FP32 operands and use FP32 products and sums. `dot8` accepts two vectors only. `mac8(acc, x, y)` adds one signed INT8 product. Clamp intermediate values explicitly if they are outside the next layer's range. The example weights are illustrative.

`band`, `bor`, `bxor` take unsigned 16-bit values. `shl` and `shr` use an unsigned 16-bit operand and a shift of 0 through 15, dropping bits outside the word.

## Bengali aliases

| English | বাংলা |
| --- | --- |
| use, struct, enum | ব্যবহার, গঠন, তালিকা |
| input, output, state, every | ইনপুট, আউটপুট, স্মৃতি, প্রতি |
| track, over, let, set | মসৃণ, ধাপে, ধরি, বদলাও |
| print / show, trace, check | দেখাও, ধাপ, যাচাই |
| if, else, repeat, as, fn | যদি, নাহলে, বার, হিসেবে, ফাংশন |
| true, false, and, or, not | সত্য, মিথ্যা, এবং, অথবা, না |

Type names, built-ins and unit suffixes keep their English spelling.

## Limits

192,000 UTF-16 code units of source, 8,192 compiled instructions, 32,768 registers, 4,096 elements per tensor, 1,024 iterations per repeat and one million operation units per tick. Matrix products charge one per multiplication. The browser debugger retains the first 2,048 executed instructions, showing at most 12 lanes per event. The simulator records 256 traces and counts later ones. These budgets bound language execution and do not establish real-time deadlines.

## CLI

Use `node rai.js --help` for commands. `run` accepts base-unit numeric overrides, `--frames` accepts a JSON array of 1 to 1,024 records up to 1 MiB. Frame batches share one machine, stop at the first error and cap total output and operations. `check` compiles without executing. `fmt` formats to stdout or a fresh path. `c` exports C. `build` invokes a local GCC-compatible compiler specified by `CC`. Output files must be new. `-` reads stdin. Use `--json` with run or check. Exit codes are 0 for success, 1 for language errors, 2 for usage and 3 for other failures.

## Signal windows and transpose

- `conv1d(x, kernel, stride)` slides a vector across a signal from left to right. It computes a dot product at each position. This is valid cross-correlation with no kernel reversal or padding. Use matching f32 vectors or integer vectors. Integer input and kernel values must all fit in signed INT8, even at unused positions. The integer result is i32.
- `maxpool1d(x, width, stride)` keeps the maximum in each complete window. A tie routes the derivative through the first maximum.
- `transpose(matrix)` swaps rows and columns of a rank-two tensor without changing element type.

For both window operations, width cannot exceed the signal length. Window and stride arguments are unitless integer constants from 1 through 4096. The output length is `1 + floor((length - width) / stride)`. Incomplete windows are ignored. There is a compiler work limit of one million window elements per operation, including input and kernel validation for integer convolution.

~~~rai
x = [2, 2, 9, 5, 1, 1]
delta = conv1d(x, [-1, 1], 1)
peaks = maxpool1d(relu(delta), 2, 2)
output rise = at(peaks, 0)
~~~

The differences are [0, 7, −4, −4, 0]. Pooling after ReLU gives [7, 0]. Find [more examples and host APIs](phase-10.md).
