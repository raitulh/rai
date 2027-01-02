# Rai

**Smooth a sensor signal in two lines.** Rai is a small language for embedded logic and integer inference. Run a program in your browser, inspect the operations it executed and generate C99 for a host application.

~~~rai
input sample = 80
track level = sample over 4
~~~

[Try the playground](https://raitulh.github.io/rai/) · [Download source](https://github.com/raitulh/rai/archive/refs/heads/main.zip) · [বাংলায় শুরু করো](docs/bangla.md) · [Language guide](docs/language.md)

[![Rai Signal lab running the two-line filter over 64 samples](docs/signal-lab.svg)](https://raitulh.github.io/rai/)

## Your first minute

1. In **Signal lab**, press **Play**. The orange line is a noisy sensor. The green line is computed by your program over 64 synthetic samples.
2. Switch to **Strong**. The number after `over` changes from 4 to 8. The filter suppresses more noise and responds more slowly to a sudden change.
3. Return to **Medium** and select **Output**. This separate simulation has already run its first tick with the default input 80. You should see 20. Press Run twice for 35 and 46. Enter 0 and click Run for 34.
4. Inspect the register values in **Debugger**. Open **C99** to save a standalone kernel.

[Download the offline editor](Rai-Playground.html) by choosing the raw file download on GitHub. Open the HTML in a recent browser. You do not need a server or a device.

## Install the CLI

Install Node.js 20 or newer. Run this command from a terminal. It uses the source archive and does not require Git.

~~~sh
npm install -g https://github.com/raitulh/rai/archive/refs/heads/main.tar.gz --ignore-scripts
~~~

Then try `rai demo`, `rai demo --bn` or `rai new first.rai` followed by `rai first.rai`. The CLI uses a local Node runtime and has no external runtime dependencies. For a reproducible install, replace `refs/heads/main` in the URL with the full commit ID you reviewed.

If you prefer a ZIP, download and extract the source, open a terminal inside the extracted folder and skip the install step.

~~~sh
node rai.js demo
node rai.js run examples/track.rai --frames examples/filter.json
node rai.js run examples/robot.rai distance=420 valid=1 --strict
node rai.js check examples/classifier.rai --json
node rai.js c examples/robot.rai controller.c
~~~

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

[Explore 106 examples](examples) including [a two-layer network](examples/two-layer.rai), [a finite impulse response filter](examples/fir.rai), [Bengali loops](examples/bangla-loop.rai), [debouncing](examples/debounce.rai) and [fixed-point math](examples/fixed.rai).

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

**0.3.0-beta.1** is a preview. APIs and numeric behavior can change. Board examples use synthetic readings and only write to serial. Hardware timing, physical robots and NPU acceleration are outside the verified scope. Review generated C, stack usage, drivers and fault handling for your own target.

[Apache-2.0](LICENSE) · [Changes](CHANGELOG.md) · [Security](SECURITY.md) · [Open an issue](https://github.com/raitulh/rai/issues)
