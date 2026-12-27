# Rai · 0.10 alpha

[**Steer a two-wheel robot**](https://raitulh.github.io/rai/learn/#wheels) · [Live filter](https://raitulh.github.io/rai/learn/) · [Download ZIP](https://github.com/raitulh/rai/archive/refs/heads/phase-11.zip) · [Python and WebAssembly](docs/phase-10.md) · [বাংলা](docs/bangla.md)

**Run a small neural network on a sensor stream.** Rai is an experimental language for embedded logic and integer or floating-point inference. Convert a supported ONNX model, explore the scores locally and compile the same program to C99.

~~~rai
input x: f32 = 0.75
scores = dense([x, 0.5], [[1.0, -1.0], [0.25, 1.0]], [0.0, 0.1])
output prediction = argmax(softmax(scores))
~~~

[Native streams, debugger and SDK](docs/phase-9.md) · [Packages and editors](docs/phase-8.md) · [VS Code extension](downloads/rai-language-0.10.0.vsix) · [Native benchmark](docs/phase-7.md) · [Serial inference](boards/README.md#serial-inference) · [AI guide](docs/phase-6.md) · [বাংলায় শুরু করো](docs/bangla.md) · [Language guide](docs/language.md) · [Validation](docs/validation.md) · [Modules and native builds](docs/phase-5.md)

## Compile a robot controller without an external C compiler

With Node.js 20+, try the simulator and write a linkable RV32IM object.

~~~sh
node rai.js examples/wheels.rai
node rai.js rv32 examples/wheels.rai -o wheels.o --json
~~~

The wheel commands are 95 and 145. Set `valid=0` in the simulator to get two zeros. The [direct RISC-V guide](docs/phase-11.md) covers supported integer programs, the buffer ABI, C memory budgets and a serial-only ESP32-C3 firmware example.

## Your first minute

Open **Rai-Playground.html** from the extracted folder. **Try AI** loads our converted ONNX model. Select **Right** and watch the class index switch to 2. Drag the left slider up to 1.0 and see the prediction change. Choose **বাংলা** to explore it in Bangla.

The [public 0.3 playground](https://raitulh.github.io/rai/) remains on the main branch. Use the bundled HTML for the 0.10 preview.

## Run the same file from Python

Install Node.js 20+ and Python 3.9+ and run `python -m pip install ./python` in the project directory.

~~~python
from rai import Machine

with Machine.from_file("examples/track.rai") as m:
    print([m.tick({"sample": x})["outputs"]["level"] for x in (80, 80, 80, 0)])
~~~

Expect `[20, 35, 46, 34]`. Open `docs/learn/index.html` to try the compiled WebAssembly version offline. Read the [API guide](docs/phase-10.md) to compile your own modules and try `conv1d`, `maxpool1d` and `transpose`.

## Follow a rover decision

From the extracted folder with Node.js 20+, run this command.

~~~sh
node rai.js debug examples/rover.rai distance=420 valid=1 --strict --break 11 --interactive
~~~

Enter `print pwm` to see 135. Use `back` to see where that value came from and `quit` to exit. Set valid=0 and try again. A failed sensor changes the command to zero.

With a C99 compiler, `node rai.js build examples/rover.rai --stream -o rover` produces a native program that accepts a new reading on each line. The [step-by-step guide](docs/phase-9.md) includes PowerShell examples, a device interface for two board families and a benchmark for sparse INT8 weights.

## See what fits in 128 bytes

Choose **INT8 · 16 channels** in the editor. In **C99**, toggle **Optimize tensors**. With it enabled, the 16×16 projection uses a 128-byte scratch array and a 256-byte constant weight table. The reference scratch array uses 1,152 bytes.

~~~sh
node rai.js check examples/bench16.rai --scratch 128
node rai.js bench
~~~

The first command needs Node 20+. The second uses a host C compiler and verifies both outputs on 512 inputs before measuring. Read the [method and raw data](docs/phase-7.md) to repeat the test.

## Try a two-line filter

~~~rai
input sample = 80
track level = sample over 4
~~~

Select **Two-line filter** from the example menu.

1. In **Signal lab**, press **Play**. The orange line is a noisy sensor. The green line is computed by your program over 64 synthetic samples.
2. Switch to **Strong**. The number after `over` changes from 4 to 8. The filter suppresses more noise and responds more slowly to a sudden change.
3. Return to **Medium** and select **Output**. This separate simulation has already run its first tick with the default input 80. You should see 20. Press Run twice for 35 and 46. Enter 0 and click Run for 34.
4. Inspect the register values in **Debugger**. Open **C99** to save a standalone kernel.

[Download the offline editor](Rai-Playground.html) by choosing the raw file download on GitHub. Open the HTML in a recent browser. You do not need a server or a device.

## Install the CLI

Install Node.js 20 or newer. From the extracted folder, create and install the local package.

~~~sh
npm run setup
rai demo --bn
~~~

Setup installs the CLI globally from this checkout and runs a smoke test offline. To try it without writing any code, run `rai demo`. To start a new file, run `rai new first.rai` followed by `rai first.rai`. The simulator runs with Node alone. ONNX conversion needs the optional Python dependencies in tools/requirements-onnx.txt.

To skip installation, run these commands from the extracted folder.

~~~sh
node rai.js demo
node rai.js run examples/track.rai --frames examples/filter.json
node rai.js run examples/robot.rai distance=420 valid=1 --strict
node rai.js check examples/classifier.rai --json
node rai.js c examples/robot.rai controller.c
~~~

## Use a package in VS Code

In a new empty directory, run `rai init rover` and `rai install @rai/drive`. Save the following as `main.rai`.

~~~rai
use drive
input distance: u16 = 42cm
output pwm = drive.duty(distance, 15cm)
~~~

Run `rai main.rai` to get 135. Change 42cm to 10cm to get 0. In VS Code, [install the bundled extension](editors/vscode/README.md) and use **Rai: Simulate One Tick** to test edits before saving. Open a trusted project folder to load modules from disk.

[Restore locked dependencies, install local modules or connect another editor](docs/phase-8.md).

## Build something small

Start with a calculation. The same syntax works with Bengali identifiers and digits.

~~~rai
দাম = ২৫
সংখ্যা = ৪
দেখাও দাম * সংখ্যা
~~~

Try a scheduled controller. One tick represents 10 ms. `15cm` is stored as 150 mm. The result below is a simulated motor command.

~~~rai
input distance: u16 = 42cm
input valid: u8 = 1
every 10ms {
    output pwm: u8 = 0
    if valid == 1 and distance > 15cm {
        pwm = sat8(raw(distance - 15cm) / 2)
    }
}
~~~

Compare three signed INT8 scores. Change the last element of `sensors` from 3 to 60. The winning index changes from 0 to 2.

~~~rai
sensors = [24, 5, 3]
weights = [[2, -1, -1], [-1, 2, -1], [-1, -1, 2]]
scores = relu(matmul(weights, sensors))
output direction = argmax(scores)
~~~

[Explore 125 examples](examples) including [a two-layer network](examples/two-layer.rai), [a finite impulse response filter](examples/fir.rai), [Bengali loops](examples/bangla-loop.rai), [debouncing](examples/debounce.rai) and [fixed-point math](examples/fixed.rai).

## How it works

The tokenizer normalizes names, then the parser builds a syntax tree. The compiler checks types and units and lowers the tree to register instructions. The JavaScript simulator and C99 emitter share this representation. An entire matrix multiplication is one instruction with an explicit operation cost. Inputs, outputs and persistent state have separate layouts. Failed ticks discard updates.

| Resource | Use it for |
| --- | --- |
| [Language and CLI](docs/language.md) | Syntax, numeric rules, units, limits and error handling |
| [Embedding](docs/embedding.md) | C99, JavaScript and TypeScript |
| [Board demo](boards/README.md) | ESP32-C3 and STM32F4 serial test fixtures |
| [VS Code](editors/vscode/README.md) | Completions, grammar, diagnostics, formatting and snippets |
| [Validation](docs/validation.md) | Test coverage, benchmark method and limits |
| [Contributing](CONTRIBUTING.md) | Report a bug, improve a lesson or add a test |

**0.10.0-alpha.1** is a preview. APIs and numeric behavior can change. Board examples use synthetic readings and only write to serial. Hardware timing, physical robots and NPU acceleration are outside the verified scope. Review generated C, stack usage, drivers and fault handling for your own target.

[Apache-2.0](LICENSE) · [Changes](CHANGELOG.md) · [Security](SECURITY.md) · [Open an issue](https://github.com/raitulh/rai/issues)
