# One filter in Python and WebAssembly

[Run the filter in a browser](https://raitulh.github.io/rai/learn/) or open `docs/learn/index.html` from the [source ZIP](https://github.com/raitulh/rai/archive/refs/heads/phase-11.zip). The guide embeds the compiled module and its runtime. No network connection is needed to run the filter.

All commands below start in the extracted project directory. The examples use Node.js 20 or newer.

~~~rai
input sample = 80
track level = sample over 4
~~~

The filter starts at zero. Each tick adds one quarter of the difference between the new reading and the stored level, with integer division toward zero. For 80, 80, 80 and 0, the levels are 20, 35, 46 and 34. This is an exponential smoother. It keeps just the current level.

## Python 3.9+

Install the local wheel in a virtual environment. You can also build from source with `python -m pip install ./python`.

~~~sh
python -m pip install downloads/rai_embedded-0.10.0a1-py3-none-any.whl
~~~

~~~python
from rai import Machine

with Machine.from_file("examples/track.rai", strict=True) as m:
    assert m.preview({"sample": 80})["outputs"]["level"] == 20
    assert m.snapshot()["level"] == 0
    for x in (80, 80, 80, 0):
        print(m.tick({"sample": x})["outputs"]["level"])
    m.reset()
~~~

- Use `Machine(source)` for source text. Supply local modules as a name-to-source dictionary with `modules=`. Built-in modules are available automatically.
- Each machine owns a persistent local Node process. Set `RAI_NODE` to its executable if `node` is missing from PATH. Close the machine with a context manager or `close()`. Calls to one instance are serialized.
- Each tick accepts a dictionary of finite numbers. Strict mode requires every input. Other calls use declared defaults for omitted fields. Read `m.info` for port information. Catch `rai.RaiError` for language diagnostics, including line and column where available.
- For scheduled programs, `m.poll(now_us, values)` takes a host clock reading in microseconds. A poll that is too early returns `None`. Python and process scheduling do not provide hard real-time timing.

## Browser or Node.js

Save this as `demo.mjs` beside `rai.js`. Run `node demo.mjs` to use the prebuilt module.

~~~js
import { readFile } from 'node:fs/promises'
import { loadRai } from './runtime/rai-wasm.mjs'

const bytes = await readFile('./runtime/track.wasm')
const m = await loadRai(bytes, { strict: true })
for (const sample of [80, 80, 80, 0]) {
  console.log(m.tick({ sample }).outputs.level)
}
~~~

In a browser module served at the project root, import only `loadRai` and get bytes via `await (await fetch('./runtime/track.wasm')).arrayBuffer()`. The guide works from disk by embedding the bytes.

- Each call to `loadRai` creates an isolated instance. Pass bytes or a WebAssembly.Module compiled by this Rai version. Use trusted modules. A synchronous tick can block the caller.
- `preview(values)` calculates the next result without advancing state. `snapshot()` reads public state and `reset()` restores the initial state and counter. A failed check raises an error with a Rai line number and leaves the last committed state intact.
- A result includes `tick`, `outputs`, `timeUs`, `traces` and `traceCount`. Trace records contain line and numeric value only. At most 256 are retained. Time is logical, beginning at zero for a scheduled program and null for an unscheduled one. The host decides when to call the module.
- The compiler lowers through C99. Port names and defaults live in the `rai.ports` custom section. The JS loader provides the trace callback and exponential function when imported. Small floating-point differences are possible.

### Compile another program

Install Zig 0.14.1 on PATH or set `ZIG` to the executable path. The example uses an integer edge detector.

~~~sh
node rai.js wasm examples/edges.rai -o edges.wasm
~~~

Change the path in the JavaScript example to `./edges.wasm` and replace the loop with `console.log(m.tick({ peak: 9 }).outputs)`. Both rise and strength will be 7. To refresh the built-in filter, run the following before committing changes to its source.

~~~sh
node rai.js wasm examples/track.rai -o runtime/track.wasm
node tools/build.js
~~~

## Tensor operations

[edges.rai](../examples/edges.rai) and [edges-bn.rai](../examples/edges-bn.rai) take neighboring differences, apply ReLU and pool pairs. [transpose.rai](../examples/transpose.rai) changes the layout of a weight matrix before multiplication. See [window and matrix semantics](language.md#signal-windows-and-transpose).

## Repeat the checks

Run `node tests/tensors.js`, `python tests/python_api.py` after installing the Python package and `npm run test:wasm` with Zig available. See [validation](validation.md) for the scope and limitations of these checks.
