'use strict';
// Validate a captured serial session without opening or writing to a device.
const fs = require('node:fs');
const rai = require('..');
const machine = rai.createMachine(
  fs.readFileSync(require.resolve('../examples/wheels.rai'), 'utf8'),
  { strict: true },
);
const rows = fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/);
if (rows.length < 60) throw Error('Capture at least 60 rows.');
let first;
for (const [i, row] of rows.entries()) {
  if (!/^\d+(,-?\d+){6}$/.test(row)) throw Error('Malformed row ' + (i + 1));
  const [seq, speed, steering, valid, left, right, status] = row.split(',').map(Number);
  if (!Number.isSafeInteger(seq) || seq > 0xffffffff) throw Error('Sequence outside u32.');
  first ??= seq;
  const goal = machine.tick({ speed, steering, valid }).ports.map((p) => p.value);
  const expected = [(first + i) >>> 0, Math.imul(seq, 71) >>> 0, Math.imul(seq, 29) >>> 0];
  if (
    seq !== expected[0] ||
    speed !== (expected[1] % 601) - 300 ||
    steering !== (expected[2] % 301) - 150 ||
    valid !== +(seq % 7 !== 0) ||
    status !== 0 ||
    goal[0] !== left ||
    goal[1] !== right
  )
    throw Error('Mismatch in row ' + (i + 1));
}
console.log(rows.length + ' direct RV32 wheel reports matched the simulator.');
