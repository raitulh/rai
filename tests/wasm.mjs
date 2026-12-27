import { loadRai } from '../runtime/rai-wasm.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import api from '../index.js';
import compiler from '../src/wasm.js';

const read = (id) => fs.readFileSync('examples/' + id + '.rai', 'utf8');
function build(source, strict = false) {
  const opts = { strict };
  return compiler.wasm(api.compile(source, opts), api.check(source, opts), strict);
}
function close(a, b) {
  assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(a)) * 2e-6, a + ' vs ' + b);
}
function compare(vm, w) {
  assert.equal(w.tick, vm.tick);
  assert.equal(w.timeUs, vm.timeUs);
  assert.deepEqual(Object.keys(w.outputs).sort(), vm.ports.map((x) => x.name).sort());
  for (const p of vm.ports) close(p.value, w.outputs[p.name]);
  assert.equal(vm.traceCount, w.traceCount);
  assert.equal(vm.traces.length, w.traces.length);
  vm.traces.forEach((x, i) => {
    assert.equal(w.traces[i].line, x.line);
    close(x.value, w.traces[i].value);
  });
}
const files = process.argv.includes('--all')
  ? fs
      .readdirSync('examples')
      .filter((x) => x.endsWith('.rai'))
      .map((x) => x.slice(0, -4))
  : [
      'edges',
      'edges-bn',
      'transpose',
      'rover',
      'ai',
      'track',
      'track-bn',
      'low-precision',
      'sparse16',
      'fixed',
      'pulse',
      'hello',
      'imported',
    ];
let checked = 0;
for (const id of files) {
  try {
    const source = read(id);
    const bytes = build(source);
    const vm = api.createMachine(source);
    const m = await loadRai(bytes);
    assert.equal(m.info.version, api.version);
    compare(vm.tick(), m.tick());
    for (const [k, v] of Object.entries(vm.snapshot())) close(v, m.snapshot()[k]);
    if (id === 'edges' || id === 'edges-bn') {
      for (let n = -128; n < 128; n++) {
        const values = { [m.info.inputs[0].name]: n };
        compare(vm.tick(values), m.tick(values));
      }
    }
    if (id === 'track') {
      m.reset();
      assert.deepEqual(m.preview({ sample: 80 }).outputs, { level: 20 });
      assert.deepEqual(m.snapshot(), { level: 0 });
      assert.deepEqual(
        [80, 80, 80, 0].map((sample) => m.tick({ sample }).outputs.level),
        [20, 35, 46, 34],
      );
      assert.throws(() => m.tick({ sample: 3.5 }), /Invalid/);
      assert.throws(() => m.tick({ sample: NaN }), /Invalid/);
      assert.throws(() => m.tick({ oops: 1 }), /Unknown/);
      assert.deepEqual(m.snapshot(), { level: 34 });
      const second = await loadRai(bytes, { strict: true });
      assert.throws(() => second.tick(), /Missing/);
      assert.equal(second.tick({ sample: 80 }).outputs.level, 20);
    }
    if (id === 'rover') {
      for (const distance of [0, 149, 150, 151, 152, 420, 661, 65535])
        for (const valid of [0, 1, 2, 255])
          compare(vm.tick({ distance, valid }), m.tick({ distance, valid }));
      assert.throws(() => m.tick({ distance: 65536 }), /Invalid/);
      compare(vm.tick(), m.tick());
    }
    if (id === 'ai')
      for (const left of [-30, -1, 0, 1, 5, 30]) compare(vm.tick({ left }), m.tick({ left }));
    if (++checked % 20 === 0) console.log('Wasm parity', checked);
  } catch (e) {
    console.error('Example', id);
    throw e;
  }
}
const fault = await loadRai(
  build('input n=1\nstate total=0\ntotal=total+n\ncheck n>0\noutput result=total', true),
);
assert.throws(() => fault.tick(), /Missing/);
assert.equal(fault.tick({ n: 7 }).outputs.result, 7);
assert.throws(
  () => fault.tick({ n: -1 }),
  (e) => e.line === 4,
);
assert.deepEqual(fault.snapshot(), { total: 7 });
assert.equal(fault.tick({ n: 5 }).tick, 2);
assert.deepEqual(fault.snapshot(), { total: 12 });
const fp =
  'input v: f32=1.0\nx=conv1d([v,0.5,-3.0,4.0],[v,1.25],1)\noutput peak=sum(maxpool1d(x,2,1))';
const calc = await loadRai(build(fp));
const sim = api.createMachine(fp);
for (const v of [-10, -0.1, 0, 0.33, 1, 3, 10]) compare(sim.tick({ v }), calc.tick({ v }));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rai wasm '));
try {
  const file = path.join(tmp, 'demo.wasm');
  const cli = () =>
    execFileSync(
      process.execPath,
      ['rai.js', 'wasm', 'examples/track.rai', '--strict', '-o', file],
      { stdio: 'pipe', timeout: 100000 },
    );
  cli();
  const copy = fs.readFileSync(file);
  const demo = await loadRai(copy);
  assert.throws(() => demo.tick(), /Missing input/);
  assert.equal(demo.tick({ sample: 8 }).outputs.level, 2);
  assert.throws(cli);
  assert.deepEqual(fs.readFileSync(file), copy);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(
  'OK | ' +
    checked +
    ' examples compiled to Wasm, 512 signed edge cases, preview, defaults, validation, faults and CLI',
);
