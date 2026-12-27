'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const rai = require('..');
const { machine } = require('../src/sim');
const example = (id) => fs.readFileSync('examples/' + id + '.rai', 'utf8');
const result = (src, opts = {}) => rai.run(src, {}, opts).ports.map((p) => p.value);
const options = {
  modules: {
    scale: 'fn apply(x) => x * 2',
    other: 'fn apply(x) => x + 1',
    chain:
      'use scale\nuse other\nfn first(x)=>other.apply(scale.apply(x))\nfn apply(x)=>first(x) + 5',
  },
};
assert.deepEqual(
  result('use chain\nuse scale\noutput value = chain.apply(scale.apply(2))', options),
  [14],
);
assert.deepEqual(result('struct Fix { a,b }\nx=1\ns=Fix(x,4)\nx=8\noutput value=s.a+s.b'), [5]);
assert.deepEqual(
  result('enum Color { Red, Green }\nfn code() => Color.Green\noutput id=code()'),
  [1],
);
assert.equal(rai.check(example('pair')).outputs[0].unit, 'mm');
assert.deepEqual(result(example('rover-bn')), [135, 1]);
assert.deepEqual(result('use signal\noutput x=signal.clip(-5,0,10)'), [0]);
assert.deepEqual(
  rai.run(example('rover'), { valid: 0 }).ports.map((p) => p.value),
  [0, 0],
);
assert.deepEqual(
  rai.run(example('rover'), { distance: 150 }).ports.map((p) => p.value),
  [0, 0],
);
assert.deepEqual(
  rai.run(example('rover'), { distance: 900 }).ports.map((p) => p.value),
  [255, 1],
);
const rejected = [
  'use missing',
  'use motion\nuse motion',
  'use ../x',
  'use "x"',
  'print 1\nuse scale',
  'if 1 { use scale }',
  'use chain\nprint scale.apply(3)',
  'print scale.apply(2)',
  'use scale\nscale=9',
  'use motion\nprint motion.duty(5ms,10cm)',
  'struct T { x,x }',
  'enum M { }',
  'struct T { x }\nprint T(1)',
  'struct T { a }\np=T([1,2])',
  'enum Mode { Off }\nprint Mode.On',
  'struct T { a }\np=T(1)\np=T(2)',
  'enum T { Off }\nT=1',
  'struct T { x }\ninput a=1\ns=T(a)\nprint s.b',
  'struct T { x }\noutput y=T(2)',
  'fn f(p)=>p.y\nprint f(9)',
  'struct T {a,b}\np=T(1)',
  'enum E { red }\nstruct E { a }',
];
for (const src of rejected) assert.throws(() => rai.check(src, options), rai.RaiError, src);
for (const [body, re] of [
  ['use b', /Cyclic/],
  ['print 5', /library/],
  ['fn bad(x)=>x+step(2)', /before/],
  ['fn f(x)=>x\nfn f(y)=>y', /already defined/],
  ['fn bad(x)=>foo(x)', /before/],
  ['fn f(x)=>x\nfn g(x)=>f()', /invalid/],
]) {
  assert.throws(
    () => rai.check('use a', { modules: { a: body, b: 'use a' } }),
    (e) => e instanceof rai.RaiError && !!e.module && re.test(e.message),
    body,
  );
}
assert.throws(
  () => rai.check('use a', { modules: { a: 'fn f(x) => x + \n' } }),
  (e) => e.module === 'a' && e.line === 1,
);
assert.throws(() => rai.check('use a', { modules: { a: ' '.repeat(192001) } }), /192,000/);
const nested = {};
for (let i = 0; i < 14; i++) nested['lib' + i] = 'use lib' + (i + 1);
assert.throws(() => rai.check('use lib0', { modules: nested }), /12 nested/);
const robot = example('robot');
const info = rai.check(robot);
assert.ok(info.scratchBytes < info.originalBytes);
assert.throws(() => rai.emitC(robot, { maxScratchBytes: info.scratchBytes - 1 }), /scratch bytes/);
assert.throws(() => rai.check(robot, { maxScratchBytes: NaN }), TypeError);
assert.match(rai.emitC(robot, { maxScratchBytes: info.scratchBytes }), /#define RAI_SCRATCH_BYTES/);
assert.equal(rai.check('').scratchBytes, 4);
// Replay the same register operations using the exact slots assigned by the C emitter.
function compare(src, frames) {
  const p = rai.compile(src),
    remap = structuredClone(p);
  // Model read-only storage as disjoint slots following the scratch array.
  const slots = { ...p.layout.slot };
  let words = p.layout.words;
  for (const o of p.ops)
    if (o.op === 'data' && p.layout.constants[o.to.i]) {
      slots[o.to.i] = words;
      words += o.to.count;
    }
  const seen = new Set();
  function move(r) {
    if (!r || seen.has(r)) return;
    seen.add(r);
    r.i = slots[r.i];
    assert.ok(r.i >= 0 && r.i + (r.count || 1) <= words);
  }
  for (const o of remap.ops) {
    move(o.to);
    o.args.forEach(move);
  }
  for (const port of [...remap.inputs, ...remap.states, ...remap.outputs]) move(port.r);
  remap.regs = words;
  const a = machine(p),
    b = machine(remap);
  for (const input of frames) assert.deepEqual(a.tick(input), b.tick(input));
}
for (const name of fs.readdirSync('examples').filter((f) => f.endsWith('.rai')))
  compare(example(name.slice(0, -4)), [{}]);
for (let i = 1; i <= 64; i++) {
  const src = [
    'input x=1',
    'state total=0',
    'let mid=x*2',
    'v=[x,mid,3,5]',
    'repeat ' + ((i % 7) + 1) + ' as j {',
    'if j%2==0 { total=total+at(v, j%4) } else { total=total+mid }',
    'repeat ' + ((i % 5) + 1) + ' as k { total=total+((k+1)*x+' + i + ')%17 }',
    'if x!=0 and 10/x>1 { total=total+1 }',
    '}',
    'output answer=total+mid',
    'track average=total over 4',
  ].join('\n');
  compare(
    src,
    Array.from({ length: 32 }, (_, j) => ({ x: (j % 17) - 8 })),
  );
}
const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rai project '));
const cli = (argv, status = 0) => {
  const r = spawnSync(process.execPath, [path.resolve('rai.js'), ...argv], {
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(r.status, status, r.stderr + r.stdout);
  return r.stdout;
};
try {
  const put = (name, body) => fs.writeFileSync(path.join(dir, name), body);
  put('scale.rai', options.modules.scale);
  put('main.rai', 'use scale\noutput y=scale.apply(21)');
  cli(['add', 'scale.rai']);
  cli(['add', 'scale.rai'], 3);
  assert.match(cli(['main.rai']), /42/);
  assert.equal(JSON.parse(cli(['check', 'main.rai', '--json'])).modules[0], 'scale');
  cli(['check', 'main.rai', '--scratch', '1'], 1);
  cli(['check', 'main.rai', '--scratch', '-1'], 2);
  put('demo.rai', 'print 7');
  cli(['add', 'demo.rai'], 1);
  assert.ok(!fs.existsSync(path.join(dir, 'modules', 'demo.rai')));
  put('modules/scale.rai', 'fn nope(x) => 1 +');
  assert.equal(JSON.parse(cli(['check', 'main.rai', '--json'], 1)).module, 'scale');
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.resolve(dir, 'scale.rai'), path.join(dir, 'modules', 'mirror.rai'));
    put('bad.rai', 'use mirror');
    cli(['check', 'bad.rai'], 3);
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(
  'OK | modules, snapshots, enum constants, local add, budgets, all example layouts and 2,048 loop frames',
);
