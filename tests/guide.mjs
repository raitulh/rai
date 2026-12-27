import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadRai } from '../runtime/rai-wasm.mjs';

const read = (path) => fs.readFileSync(path, 'utf8');
const page = read('docs/learn/index.html');
for (const source of ['examples/track.rai', 'examples/edges.rai', 'runtime/rai-wasm.mjs']) {
  assert.ok(page.includes(read(source).trim()), source);
}
const encoded = page.match(/atob\('([A-Za-z0-9+/=]+)'\)/)[1];
const bytes = Buffer.from(encoded, 'base64');
assert.deepEqual(bytes, fs.readFileSync('runtime/track.wasm'));
const filter = await loadRai(bytes);
assert.deepEqual(
  [80, 80, 80, 0].map((sample) => filter.tick({ sample }).outputs.level),
  [20, 35, 46, 34],
);
assert.equal(filter.info.inputs[0].name, 'sample');
for (const link of page.matchAll(/href="#([^"]+)"/g)) {
  assert.ok(page.includes('id="' + link[1] + '"'), link[1]);
}
console.log('OK | standalone guide, sources, anchors, embedded WebAssembly and filter output');
const embedded = [...page.matchAll(/atob\('([A-Za-z0-9+/=]+)'\)/g)];
assert.equal(embedded.length, 2);
const wheels = Buffer.from(embedded[1][1], 'base64');
assert.deepEqual(wheels, fs.readFileSync('runtime/wheels.wasm'));
const drive = await loadRai(wheels);
assert.deepEqual(drive.tick({}).outputs, { left: 95, right: 145 });
assert.deepEqual(drive.tick({ valid: 0 }).outputs, { left: 0, right: 0 });
assert.deepEqual(drive.tick({ speed: 0, steering: 255 }).outputs, { left: -250, right: 250 });
console.log('OK | embedded wheel simulation, invalid signal and reverse');
