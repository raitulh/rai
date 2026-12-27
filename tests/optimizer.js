'use strict';
const api = require('..'),
  assert = require('node:assert/strict'),
  fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const text = (name) => fs.readFileSync('examples/' + name + '.rai', 'utf8');
const fixture = text('bench16');
for (const [name, reference, optimized, bytes] of [
  ['bench16', 1152, 128, 256],
  ['classifier', 60, 24, 9],
  ['imported', 144, 48, 180],
  ['robot', 24, 24, 0],
]) {
  const source = text(name),
    a = api.check(source, { optimize: false }),
    b = api.check(source);
  assert.equal(a.scratchBytes, reference);
  assert.equal(a.constantBytes, 0);
  assert.equal(b.scratchBytes, optimized);
  assert.equal(b.constantBytes, bytes);
  assert.deepEqual(api.run(source), api.run(source, {}, { optimize: false }));
}
assert.throws(() => api.check(fixture, { optimize: 1 }), TypeError);
assert.throws(() => api.check(fixture, { optimize: false, maxScratchBytes: 128 }), /scratch/);
assert.match(api.emitC(fixture, { maxScratchBytes: 128 }), /static const int8_t rai_d/);
assert.doesNotMatch(api.emitC(fixture, { optimize: false }), /static const int8_t rai_d/);
const cli = (...args) => execFileSync(process.execPath, ['rai.js', ...args], { encoding: 'utf8' });
assert.equal(
  JSON.parse(cli('check', 'examples/bench16.rai', '--no-opt', '--json')).scratchBytes,
  1152,
);
assert.equal(cli('c', 'examples/bench16.rai', '--no-opt'), api.emitC(fixture, { optimize: false }));
const w = JSON.parse(fixture.match(/^weights = (.+)$/m)[1]);
const vm = api.createMachine(fixture);
for (let t = 0; t < 512; t++) {
  const input = Array.from({ length: 16 }, (_, i) =>
    t === 0 ? 0 : ((i * 185 + t * (2 * i + 61) + (t >> 4)) & 255) - 128,
  );
  const y = w.map((_, j) => w.reduce((sum, row, k) => sum + row[j] * input[k], 0));
  const ans = vm
    .tick(Object.fromEntries(input.map((x, i) => ['x' + i, x])))
    .ports.map((p) => p.value);
  assert.deepEqual(ans, [y.indexOf(Math.max(...y)), Math.max(...y)]);
}
console.log('OK | constant storage, budget and CLI modes, 512 independent INT8 matrix references');
