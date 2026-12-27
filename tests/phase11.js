'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  os = require('node:os');
const { spawnSync } = require('node:child_process');
const api = require('..'),
  rv = require('../src/rv32');
const read = (id) => fs.readFileSync('examples/' + id + '.rai', 'utf8');
const shared = read('shared'),
  plan = api.check(shared);
assert.equal(plan.constantBytes, 4);
assert.equal(plan.savedConstantBytes, 4);
assert.equal(api.emitC(shared).match(/static const int8_t rai_d/g).length, 1);
assert.throws(() => api.check(shared, { maxConstantBytes: 3 }), /constant bytes/);
assert.throws(() => api.check(shared, { maxConstantBytes: -1 }), TypeError);
assert.equal(api.check(shared, { optimize: false }).constantBytes, 0);
assert.equal(api.check('a=[1,2]\nb=[1.0,2.0]\noutput x=sum(a)\noutput y=sum(b)').constantBytes, 10);
const drive = api.createMachine(read('wheels')),
  clamp = (n) => Math.max(-255, Math.min(255, n));
for (let i = 0; i < 4096; i++) {
  const speed = ((i * 71) % 601) - 300,
    steering = ((i * 29) % 301) - 150,
    valid = i % 5 === 0 ? 0 : i % 17 === 0 ? 2 : 1;
  const turn = Math.sign(steering) * Math.max(0, Math.abs(steering) - 5);
  const got = drive.tick({ speed, steering, valid }).ports.map((x) => x.value);
  assert.deepEqual(got, valid === 1 ? [clamp(speed - turn), clamp(speed + turn)] : [0, 0]);
}
const ramp = api.createMachine(read('ramp-drive'));
assert.deepEqual(
  [120, 120, 12, -5, -5].map((target) => ramp.tick({ target }).ports[0].value),
  [8, 16, 12, 4, -4],
);
assert.equal(ramp.tick({ valid: 0 }).ports[0].value, 0);
assert.deepEqual(
  api.run(read('wheels-bn')).ports.map((x) => x.value),
  [95, 145],
);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Rai RV32 '));
const cli = (status, ...args) => {
  const r = spawnSync(process.execPath, ['rai.js', ...args], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, status, r.stderr + r.stdout);
  return r.stdout;
};
try {
  const out = path.join(dir, 'kernel.o');
  const argv = ['rv32', 'examples/wheels.rai', '-o', out, '--json'];
  const meta = JSON.parse(cli(0, ...argv));
  assert.equal(meta.scratchWords, 8);
  assert.equal(meta.periodUs, 10000);
  const obj = fs.readFileSync(out);
  assert.equal(obj.readUInt32LE(0), 0x464c457f);
  assert.equal(obj.readUInt16LE(18), 243);
  assert.ok(obj.equals(rv.generate(api.compile(read('wheels'))).bytes));
  assert.equal(meta.textBytes, rv.generate(api.compile(read('wheels')), 'bin').bytes.length);
  cli(3, ...argv);
  assert.ok(obj.equals(fs.readFileSync(out)));
  cli(1, 'rv32', 'examples/fixed.rai', '-o', out + '.bin');
  cli(1, 'rv32', 'examples/hello.rai', '-o', out + '.S');
  assert.ok(!fs.existsSync(out + '.bin') && !fs.existsSync(out + '.S'));
  cli(1, 'check', 'examples/shared.rai', '--constants', '3');
  cli(2, 'check', 'examples/shared.rai', '--constants', '-1');
  cli(0, 'check', 'examples/shared.rai', '--constants', '4', '--scratch', '48');
} finally {
  fs.rmSync(dir, { force: true, recursive: true });
}
console.log(
  'OK | RV32 CLI, constant pooling, memory budgets, 4096 differential-drive frames and ramp state',
);
