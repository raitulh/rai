'use strict';
const assert = require('node:assert/strict');
const api = require('..');
const src =
  'input x: f32=2.0\na=conv1d([x,2.0,3.0,4.0,5.0],[x,1.0],2)\noutput first=at(a,0)\noutput last=at(a,1)\noutput top=sum(maxpool1d(a,2,1))';
assert.deepEqual(
  api.run(src).ports.map((x) => x.value),
  [6, 10, 10],
);
assert.deepEqual(api.gradient(src, 'x'), { first: 4, last: 3, top: 3 });
assert.equal(api.gradient('input x: f32=0.5\noutput y=sum(maxpool1d([x,0.5],2,1))', 'x').y, 1);
assert.equal(
  api.gradient('input a: f32=3.0\noutput y=at(transpose([[1.0,a],[2.0,5.0]]),2)', 'a').y,
  1,
);
const value = (expr) => api.run('output y=' + expr).ports[0].value;
assert.equal(value('at(transpose([[1,2,3],[4,5,6]]),3)'), 5);
assert.equal(value('sum(conv1d([1,3,2,7],[-1,1],2))'), 7);
assert.equal(value('sum(maxpool1d([-9,-2,-4,-7,-3],2,2))'), -6);
assert.equal(value('sum(maxpool1d([1000,0,-1000],1,1))'), 0);
for (const expr of [
  'transpose([1,2])',
  'conv1d([1,2],[1.0],1)',
  'conv1d([[1,2]],[1],1)',
  'conv1d([1],[1,2],1)',
  'maxpool1d([1],2,1)',
  'maxpool1d([1,2],0,1)',
  'maxpool1d([1,2],1,0)',
  'maxpool1d([1],1,1cm)',
  'conv1d([3],[1],v)',
])
  assert.throws(() => api.compile('input v=1\nx=' + expr), api.RaiError);
assert.throws(() => value('sum(conv1d([1,2,128],[1,1],2))'), /fit i8/);
let seed = 33;
const gen = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 24) - 128;
for (let i = 0; i < 256; i++) {
  const n = 1 + (gen() & 31),
    width = 1 + ((gen() + 128) % n),
    stride = 1 + (gen() & 7);
  const x = Array.from({ length: n }, gen),
    w = Array.from({ length: width }, gen);
  const prefix = 'x=[' + x + ']\nw=[' + w + ']\n';
  const vals = api
    .run(
      prefix +
        'output a=sum(conv1d(x,w,' +
        stride +
        '))\noutput b=sum(maxpool1d(x,' +
        width +
        ',' +
        stride +
        '))',
    )
    .ports.map((p) => p.value);
  const expected = [0, 0];
  for (let j = 0; j + width <= n; j += stride) {
    expected[0] += w.reduce((s, v, k) => s + v * x[j + k], 0);
    expected[1] += Math.max(...x.slice(j, j + width));
  }
  assert.deepEqual(vals, expected);
}
console.log(
  'OK | convolution, pooling, transpose, gradients, shapes, bounds and 256 independent signal cases',
);
