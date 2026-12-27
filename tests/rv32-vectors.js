'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const api = require('..'),
  rv = require('../src/rv32'),
  { simulate } = require('../src/sim');
const root = process.argv[2];
const { ranges } = require('../src/math');
let seed = 907;
const rng = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0);
const cases = [];
function add(name, source, inputs, options = {}) {
  const p = api.compile(source, options);
  const { bytes } = rv.generate(p);
  const key = cases.length;
  fs.writeFileSync(path.join(root, key + '.o'), bytes);
  let prev = Object.fromEntries(p.states.map((x) => [x.name, x.value]));
  const rows = [];
  const init = Object.values(prev);
  for (const values of inputs) {
    const args = Object.fromEntries(p.inputs.map((x, i) => [x.name, values[i] ?? x.value]));
    let line = 0,
      outputs;
    try {
      const { result, raw } = simulate(p, args, prev);
      outputs = result.ports.map((x) => x.value);
      prev = raw;
    } catch (e) {
      if (!(e instanceof api.RaiError)) throw e;
      line = e.line;
    }
    rows.push([Object.values(args), line, outputs, Object.values(prev)]);
  }
  cases.push({ key, name, init, rows, words: p.layout.words, ports: p.outputs.length });
}
let examples = 0;
for (const file of fs.readdirSync('examples').filter((x) => x.endsWith('.rai'))) {
  const source = fs.readFileSync('examples/' + file, 'utf8'),
    p = api.compile(source);
  if (p.ops.some((o) => o.op === 'trace' || (o.to && o.to.type !== 'i32'))) {
    assert.throws(() => rv.generate(p), /RV32 requires/);
    continue;
  }
  const frames = [
    [],
    ...Array.from({ length: 16 }, (_, i) =>
      p.inputs.map((x) => {
        const [lo, hi] = ranges.get(x.type);
        return i === 0 ? lo : i === 1 ? hi : i === 2 ? 0 : lo + (rng() % (hi - lo + 1));
      }),
    ),
  ];
  add(file, source, frames);
  examples++;
}
assert.equal(examples, 97);
const edge = [
  -2147483648, -2147483647, -65536, -46341, -1, 0, 1, 2, 46341, 65535, 2147483646, 2147483647,
];
const pairs = edge.flatMap((a) => edge.map((b) => [a, b]));
for (const op of ['+', '-', '*', '/', '%', '>', '<', '<=', '>=', '==', '!='])
  add('op ' + op, 'input a=1\ninput b=2\noutput value=a ' + op + ' b', pairs);
for (const n of [1, 2, 3, 4, 7, 255, 1024])
  add(
    'track ' + n,
    'input x=0\ntrack avg=x over ' + n,
    [...edge, ...edge.slice().reverse(), ...Array.from({ length: 180 }, () => rng() | 0)].map(
      (x) => [x],
    ),
  );
add('high line', '\n'.repeat(2050) + 'input x=0\noutput y=9/x', [[0], [3]]);
add(
  'fault rollback',
  'input x=0\nstate counter=0\ncounter=counter+1\ncheck x>0\noutput ok=counter',
  [[2], [0], [4]],
);
add(
  'tensor no-opt',
  fs.readFileSync('examples/edges.rai', 'utf8'),
  edge.map((x) => [x]),
  { optimize: false },
);
add('constant indexing', 'input i=1\noutput k=at([10000,-5000,5],i)', [[-1], [0], [1], [2], [3]]);
add(
  'bias',
  'input i=0\noutput k=sum(add_bias([i,2],[4,5]))',
  edge.map((x) => [x]),
);
add(
  'input bounds',
  'input i:i8=0\noutput k=i',
  edge.map((x) => [x]),
);
fs.writeFileSync(path.join(root, 'cases.json'), JSON.stringify(cases));
