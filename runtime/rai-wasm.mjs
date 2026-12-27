// Runtime for modules produced by the Rai CLI. No Node-specific imports.
export async function loadRai(bytes, options = {}) {
  const mod = bytes instanceof WebAssembly.Module ? bytes : await WebAssembly.compile(bytes);
  const metadata = WebAssembly.Module.customSections(mod, 'rai.ports');
  if (metadata.length !== 1) throw Error('Expected one rai.ports section.');
  const info = JSON.parse(new TextDecoder().decode(metadata[0]));
  if (info.abi !== 1) throw Error('Unsupported Rai WebAssembly ABI.');
  const strict = options.strict ?? info.strict;
  const fields = new Set(info.inputs.map((x) => x.name));
  let traces = [],
    traceCount = 0,
    tick = 0;
  const instance = await WebAssembly.instantiate(mod, {
    env: {
      expf: Math.exp,
      trace(line, value) {
        if (++traceCount <= 256) traces.push({ line, value });
      },
    },
  });
  const api = instance.exports;
  const snapshot = () =>
    Object.fromEntries(
      info.states.flatMap((x, i) => (x.internal ? [] : [[x.name, api.rai_memory_state(i)]])),
    );
  function step(input = {}, commit = true) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw TypeError('Expected an input record.');
    const frame = new Map();
    for (const [key, value] of Object.entries(input)) {
      const name = key.normalize('NFC');
      if (!fields.has(name) || frame.has(name)) throw Error('Unknown or duplicate input ' + name);
      frame.set(name, value);
    }
    info.inputs.forEach((x, i) => {
      if (strict && !frame.has(x.name)) throw Error('Missing input ' + x.name);
      let v = frame.has(x.name) ? frame.get(x.name) : x.initial;
      if (x.type === 'f32' && typeof v === 'number') v = Math.fround(v);
      if (x.type === 'q16' && typeof v === 'number') v = Math.trunc(v * 65536) / 65536;
      if (!Number.isFinite(v) || !api.rai_set(i, v))
        throw RangeError('Invalid ' + x.type + ' input ' + x.name);
    });
    traces = [];
    traceCount = 0;
    const line = api.rai_run(+commit);
    if (line) throw Object.assign(Error('Rai fault on line ' + line), { line });
    const outputs = Object.fromEntries(info.outputs.map((x, i) => [x.name, api.rai_outputs(i)]));
    const result = {
      tick: tick + 1,
      timeUs: info.periodUs ? tick * info.periodUs : null,
      outputs,
      traces,
      traceCount,
    };
    if (commit) tick++;
    return result;
  }
  return Object.freeze({
    info: JSON.parse(JSON.stringify(info)),
    tick: (values) => step(values),
    preview: (values) => step(values, false),
    snapshot,
    reset() {
      api.rai_reset();
      tick = 0;
    },
  });
}
