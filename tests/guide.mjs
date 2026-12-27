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
