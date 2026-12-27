'use strict';
const rai = require('..'),
  fs = require('fs'),
  path = require('path'),
  assert = require('node:assert/strict'),
  { spawnSync } = require('child_process');
const read = (k) => fs.readFileSync('examples/' + k + '.rai', 'utf8');
const sample = (k, inputs) => rai.run(read(k), inputs).ports[0].value;
const values = (s, inputs) => rai.run(s, inputs).traces.map((t) => t.value);
const examples = fs.readdirSync('examples').filter((f) => f.endsWith('.rai'));
assert.ok(examples.length >= 100);
for (const e of examples) {
  const s = fs.readFileSync(path.join('examples', e), 'utf8'),
    fmt = rai.format(s);
  assert.equal(rai.format(fmt), fmt);
  assert.deepEqual(rai.run(s).ports, rai.run(fmt).ports);
  assert.equal(rai.check(s).warnings.length, 0, e);
  assert.match(rai.emitC(s), /rai_tick/);
}
for (const [k, v] of Object.entries({
  motor: 135,
  neuron: 67,
  classifier: 0,
  robot: 135,
  bangla: 135,
  flags: 5,
  track: 20,
  'track-bn': 20,
  pulse: 15,
  fixed: 3.125,
}))
  assert.equal(sample(k), v, k);
assert.equal(sample('robot', { distance: 150 }), 0);
assert.equal(sample('robot', { valid: 0 }), 0);
assert.equal(sample('robot', { distance: 660 }), 255);
assert.equal(sample('classifier', { right: 60 }), 2);
assert.deepEqual(values('দাম = ২৫\nদেখাও দাম * ৪'), [100]);
assert.deepEqual(
  values('print -7/3;print -7%3;print 4+3*7;print 7!=9;print 1 or 0 and 0'),
  [-2, -1, 25, 1, 1],
);
assert.deepEqual(values('print 0 and 1/0; print 1 or 1/0'), [0, 1]);
assert.deepEqual(values('input x=0; print x!=0 and 3/x>1'), [0]);
assert.deepEqual(
  values('print 1s/5ms; print 2cm+3mm; print 5V==5000mV; print 0.1m==10cm'),
  [200, 23, 1, 1],
);
assert.deepEqual(values('print q16(-3.5)*q16(2);print q16(1)/q16(3);print 0.1+0.2'), [
  -7,
  21845 / 65536,
  Math.fround(0.1 + 0.2),
]);
assert.deepEqual(
  values('print i32(-1.5);print f32(q16(-2.25));print q16(-1)/q16(2)'),
  [-1, -2.25, -0.5],
);
assert.deepEqual(
  values('print band(8,9);print bor(8,1);print bxor(7,2);print shl(65535,1);print shr(65535,15)'),
  [8, 9, 5, 65534, 1],
);
assert.deepEqual(values('x=3;v=[x,2];x=7;print dot8(v,[1,1]); print relu(-5)'), [5, 0]);
assert.deepEqual(
  values(
    'input __proto__=1;input constructor=2;print __proto__+constructor',
    JSON.parse('{"__proto__":3,"constructor":4}'),
  ),
  [7],
);
assert.deepEqual(
  values('fn f(v)=>dot8(v,v);print f([3,4]);repeat 3 as i {if i==1 {print 8} else {print i}}'),
  [25, 0, 8, 2],
);
const probe = 'speed = 0\nsped = 5\nprint speed';
assert.equal(rai.check(probe).warnings.length, 1);
assert.throws(() => rai.check(probe, { strict: true }), /resembles/);
assert.throws(() => rai.check('let value:u8=300'), /does not fit/);
assert.throws(() => rai.run(read('motor'), { gain: 5 }, { strict: true }), /Missing required/);
const invalid = [
  'print 2cm + 3ms',
  'print 4cm*3cm',
  'input v:u8=30cm',
  'every 0ms {}',
  'every 10cm {}',
  'every 1s {}\\nprint 9',
  'print 1.2mm',
  'print 1lightyear',
  'input x=0;x=5',
  'output v:i8=-129',
  'let a:u8=128+128',
  'print 1/0',
  'print 1%0',
  'print -2147483648/-1',
  'print 2147483647+1',
  'print -(-2147483648)',
  'print 2147483648',
  'print 65536*65536',
  'print q16(32768)',
  'print 2*0.1',
  'print 4.5%0.1',
  'print sat8(0.1)',
  'let x:bad=2',
  'v=[1];v=3',
  'print []',
  'print [[1],[1,2]]',
  'print at([1,2],-1)',
  'print matmul([[1,2]],[3])',
  'print dot8([128],[5])',
  'print dot8([1],[2,3])',
  'print mac8(1,4,-129)',
  'print band(-1,5)',
  'print shl(1,16)',
  'track y=3 over 0',
  'track y=4 over 1025',
  'track y=3 over 1;y=2',
  'if 1 {track x=2 over 3}',
  'if 1 {a=0};print a',
  'repeat -1 {}',
  'repeat 1025 {}',
  'repeat 1 as i {i=2}',
  'repeat 1024 {repeat 1024 {print 1}}',
  'fn f(x)=>f(x)',
  'fn f(x)=>unknown',
  'fn f(x,x)=>1',
  'print zz(1)',
  'check 0',
  'check false',
  'print 3 print 4',
  'print (',
  '}',
  'print 2 #\u202e',
  'print ' + '('.repeat(120) + '1' + ')'.repeat(120),
  'print ' + '1+'.repeat(14000) + '1',
  '#'.repeat(192001),
];
for (const s of invalid) assert.throws(() => rai.run(s), rai.RaiError, s.slice(0, 80));
const machine = rai.createMachine(read('track') + 'check sample >= 0\n', { debug: true });
const f = JSON.parse(fs.readFileSync('examples/filter.json'));
assert.deepEqual(
  f.map((x) => machine.tick(x).ports[0].value),
  [20, 35, 46, 34],
);
assert.throws(() => machine.tick({ sample: -1 }));
assert.equal(machine.snapshot().level, 34);
let state = machine.snapshot();
state.level = 0;
assert.equal(machine.snapshot().level, 34);
machine.reset();
assert.equal(machine.preview().state.level, 20);
assert.equal(machine.snapshot().level, 0);
assert.equal(machine.tick().events.at(-1).op, 'check');
for (const n of [1, 2, 4, 8, 10, 1024]) {
  for (const v of [80, -80, 1, -1, 2147483647, -2147483648]) {
    const stream = rai.createMachine('track y=' + v + ' over ' + n);
    for (let i = 0; i < Math.ceil(n * 26); i++) stream.tick();
    assert.equal(stream.snapshot().y, v);
  }
}
const clock = rai.createMachine(read('robot'));
assert.equal(clock.poll(20).timeUs, 20);
assert.equal(clock.poll(999), null);
assert.equal(clock.poll(30021).missed, 2);
assert.throws(() => clock.poll(10));
assert.equal(rai.run('repeat 300 {print 1}').traces.length, 256);
let seed = 101;
const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
for (let i = 0; i < 2000; i++) {
  const alphabet = 'x ইনপুট:<>যদি১২= abc*().+-[];\r\n#!,_';
  const s = Array.from({ length: rng() % 120 }, () => alphabet[rng() % alphabet.length]).join('');
  try {
    rai.check(s);
  } catch (e) {
    assert.ok(e instanceof rai.RaiError, e.stack);
  }
}
for (const n of [1, 2, 3, 8, 16, 32, 64]) {
  const data = Array.from({ length: n }, () => Array.from({ length: n }, () => (rng() % 19) - 9)),
    v = Array.from({ length: n }, () => (rng() % 9) - 4);
  const expect = data.map((row) => row.reduce((s, x, i) => s + x * v[i], 0));
  assert.deepEqual(
    values(
      'y=matmul(' +
        JSON.stringify(data) +
        ',' +
        JSON.stringify(v) +
        ')\nrepeat len(y) as i {print at(y,i)}',
    ),
    expect,
  );
}
const cli = (args, code = 0, input = '') => {
  const run = spawnSync(process.execPath, ['rai.js', ...args], { input, encoding: 'utf8' });
  assert.equal(run.status, code, run.stdout + run.stderr);
  return run.stdout;
};
assert.match(cli(['demo', '--bn']), /মসৃণ/);
assert.equal(JSON.parse(cli(['check', '-', '--json', '--strict'], 1, probe)).line, 2);
assert.equal(JSON.parse(cli(['run', '-', '--json'], 1, 'print 1 / 0')).phase, 'compile');
assert.equal(JSON.parse(cli(['run', 'examples/robot.rai', '--strict', '--json'], 1)).phase, 'run');
assert.equal(
  JSON.parse(cli(['run', 'examples/track.rai', '--frames', 'examples/filter.json', '--json']))[3]
    .state.level,
  34,
);
assert.equal(cli(['fmt', '-'], 0, 'x=2\nprint x+3'), 'x = 2\nprint x + 3\n');
const deviceHeader = fs.readFileSync('boards/src/robot.h', 'utf8');
assert.equal(rai.emitSDK(read('robot')), deviceHeader);
assert.ok(deviceHeader.includes(rai.emitC(read('robot'))));
console.log(
  'OK | ' +
    examples.length +
    ' examples, ' +
    invalid.length +
    ' rejected programs, 2000 seeded parser inputs, 7 matrix sizes, stream convergence, typed arithmetic, strict mode, CLI',
);
