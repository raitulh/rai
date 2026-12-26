'use strict';
const assert = require('node:assert/strict'),
  fs = require('node:fs');
const api = require('..');
const read = (id) => fs.readFileSync('examples/' + id + '.rai', 'utf8');
const values = (src, x) => api.run(src, x).traces.map((t) => t.value);
const approx = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b);
const probs = values(
  'p=softmax([10000.0,10000.0,-10000.0])\nprint sum(p)\nprint argmax(p)\nprint at(p,0)',
);
assert.deepEqual(probs, [1, 0, 0.5]);
assert.deepEqual(
  values('print matmul([1.5,-0.5],[2.0,1.0])\nprint sum(relu([-1.2,0.0,1.5]))'),
  [2.5, 1.5],
);
assert.deepEqual(
  values('x=dense([1,2],[[2,0],[4,5]],[-3,2])\nprint at(x,0)\nprint at(x,1)'),
  [7, 12],
);
const q = values(
  'x=quantize([-400.0,-2.5,-1.5,0.5,1.5,2.5,300.0],1.0)\nrepeat len(x) as i { print at(x,i) }',
);
assert.deepEqual(q, [-128, -2, -2, 0, 2, 2, 127]);
assert.deepEqual(
  values(
    'print dequantize(quantize(-1.2,0.5),0.5)\nprint half(0.1)\nprint half(1.00048828125)\nprint half(0.000000059604644775390625)',
  ),
  [-1, 0.0999755859375, 1, 2 ** -24],
);
for (const src of [
  'v=[1.0,1]',
  'input x=1\nv=[x,1.0]',
  'print softmax(1.0)',
  'y=softmax([1,2])',
  'v=softmax([[1.0,2.0]])',
  'v=add_bias([1],[1,2])',
  'v=add_bias([2147483647],[1])',
  'v=dense([1],[1],[2])',
  'v=dense([1],[[1.0]],[1.0])',
  'v=dense([128],[[1]],[0])',
  'y=relu([1cm,2cm])',
  'print dot8([1.0],[2.0])',
  'print half(65520.0)',
  'print quantize(0.1,-0.1)',
  'print quantize(1,1.0)',
  'print dequantize(-129,1.0)',
  'print dequantize(1,1)',
  'v=half([1,2])',
  'print matmul([1.0],[1])',
])
  assert.throws(() => api.run(src), api.RaiError, src);
const p = api.createMachine('input scale:f32=0.5\nstate i=0\ni=i+1\noutput q=quantize(1.0,scale)');
p.tick();
assert.throws(() => p.tick({ scale: 0 }), api.RaiError);
assert.equal(p.snapshot().i, 1);
const model = read('imported');
const inputs = { feature_0: 0.8, feature_1: -0.35, feature_2: 0.25 };
for (const key of Object.keys(inputs)) {
  const grad = api.gradient(model, key, inputs);
  approx(
    Object.values(grad).reduce((a, b) => a + b),
    0,
  );
  const sample = (d) => api.run(model, { ...inputs, [key]: inputs[key] + d }).ports;
  const high = sample(0.001),
    low = sample(-0.001);
  for (let i = 0; i < 3; i++)
    approx(grad['score_' + i], (high[i].value - low[i].value) / 0.002, 1e-4);
}
assert.deepEqual(api.gradient('input x:f32=2.0\noutput y=x*x+2.0*x', 'x'), { y: 6 });
assert.throws(() => api.gradient('input x:f32=2.0\noutput y=half(x)', 'x'), api.RaiError);
assert.throws(() => api.gradient(model, 'wrong'), api.RaiError);
assert.deepEqual(
  api.kernels(model).map((x) => [x.m, x.k, x.n]),
  [
    [1, 3, 6],
    [1, 6, 3],
  ],
);
assert.match(api.kernels(read('dense-int8'))[0].wgsl, /array<i32>/);
console.log(
  'OK | FP32 tensors, binary16 rounding, INT8 ties, gradients, WGSL, bounds and rollback',
);
