'use strict';
const fs = require('fs'),
  assert = require('node:assert/strict');
const lines = fs.readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/);
const reference = [
  [420, 1, 135],
  [150, 1, 0],
  [660, 1, 255],
  [420, 0, 0],
  [90, 1, 0],
  [380, 1, 115],
];
assert.ok(lines.length >= 60, 'Use 60 or more consecutive serial lines');
let previous;
for (const line of lines) {
  assert.match(line, /^\d+(,\d+){5}$/);
  const [seq, d, v, pwm, missed, err] = line.split(',').map(Number);
  if (previous !== undefined) assert.equal(seq, previous + 1, 'Discontinuous sequence');
  assert.deepEqual([d, v, pwm], reference[seq % 6]);
  assert.equal(missed, 0, 'Missed period');
  assert.equal(err, 0, 'Rai error');
  previous = seq;
}
console.log(lines.length + ' consecutive serial rows matched the fixture.');
