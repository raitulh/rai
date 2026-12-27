'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const api = require('..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Rai tools '));
const f = (name) => path.join(dir, name);
const read = (name) => fs.readFileSync('examples/' + name + '.rai', 'utf8');
const run = (cmd, args, input = '', status = 0) => {
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 100000 });
  if (r.error) throw r.error;
  assert.equal(r.status, status, [cmd, ...args, r.stdout.slice(0, 160), r.stderr].join(' '));
  if (process.platform === 'win32') r.stdout = r.stdout.replaceAll('\r\n', '\n');
  return r;
};
const cli = (args, input, status) => run(process.execPath, ['rai.js', ...args], input, status);
const trace = (args, input, status) =>
  JSON.parse(cli(['debug', ...args, '--json'], input, status).stdout);
function debuggerTests() {
  const show = trace(['examples/track.rai', '--frames', 'examples/filter.json', '--break', '2']);
  assert.deepEqual(
    show.events.filter((e) => e.op === 'track').map((e) => e.value),
    [20, 35, 46, 34],
  );
  assert.ok(show.events.every((e) => e.line === 2));
  assert.equal(show.committed, 4);
  const bn = trace(['examples/rover-bn.rai', 'দূরত্ব=420', '--break', '10']);
  assert.equal(bn.events.find((e) => e.name === 'গতি').value, 135);
  assert.deepEqual(trace(['examples/rover.rai', 'valid=0', '--break', '13']).events, []);
  const bad = trace(['examples/robot.rai', '--strict'], '', 1);
  assert.equal(bad.events.at(-1).op, 'fault');
  assert.equal(bad.committed, 0);
  fs.writeFileSync(f('div.rai'), 'input n = 1\nstate a = 0\na = a + 1\noutput y = a / n');
  fs.writeFileSync(f('in.json'), '[{"n":1},{"n":0},{"n":2}]');
  const fault = trace([f('div.rai'), '--frames', f('in.json'), '--break', '1'], '', 1);
  assert.equal(fault.committed, 1);
  assert.equal(fault.events.at(-1).line, 4);
  assert.equal(fault.events.at(-1).tick, 2);
  const replay = cli(
    ['debug', 'examples/rover.rai', '--break', '11', '--interactive'],
    'print pwm\nback\nnext\nbreak 13\ncontinue\nnext\nprint mode\nquit\n',
  ).stdout;
  assert.match(replay, /pwm = 135 · L10/);
  assert.match(replay, /L10 store[\s\S]*L11 lit[\s\S]*L13 lit/);
  assert.match(replay, /mode = 1 · L13/);
  assert.match(cli(['debug', 'examples/rover.rai', '--break', '999'], '', 3).stderr, /executable/);
  cli(['debug', 'examples/rover.rai', '--interactive', '--json'], '', 2);
  cli(['run', 'examples/rover.rai', '--stream'], '', 2);
  const noLimit = 'repeat 100 { repeat 100 { print 1 } }';
  assert.match(cli(['debug', '-'], noLimit, 3).stderr, /trace too large/);
  console.log(
    'OK | debug replay, English and Bangla names, loops, filters, stepping, faults and trace cap',
  );
}
function nativeTests() {
  let n = 0;
  const stream = (src) => {
    const file = f('kernel' + n++ + (process.platform === 'win32' ? '.exe' : ''));
    cli(['build', '-', '--stream', '-o', file], src);
    return (input, status = 0) => run(file, [], input, status);
  };
  const filter = stream(read('track'));
  assert.equal(filter('80\r\n80\n80\n0').stdout, '20\n35\n46\n34\n');
  assert.equal(filter('').stdout, '');
  const rover = stream(read('rover'));
  assert.equal(rover('420,1\n420,0\n660,1').stdout, '135,1\n0,0\n255,1\n');
  for (const v of [
    '420',
    '420,1,0',
    '-1,0',
    '420,',
    '65536,1',
    '1,256',
    '420,1.5',
    '1,1\0',
    '1,1\r',
    '0, 1',
    '1'.repeat(128) + ',1',
    '1,0x1',
    '',
    ',1',
  ]) {
    const r = rover('420,1\n' + v + '\n'.repeat(v.endsWith('\r') ? 0 : 1), 2);
    assert.equal(r.stdout, '135,1\n');
    assert.match(r.stderr, /row 2/);
  }
  const fp = stream('input a: q16 = 1.0\ninput b: f32 = 0.0\noutput x = a\noutput y = b');
  assert.equal(fp('-32768,1.25e2\n0.250001,-0.5').stdout, '-32768,125\n0.25,-0.5\n');
  for (const row of ['32768,1', '0,NaN', '0,1e100', '0,', '.,0', '0,0x1p1']) fp(row, 2);
  assert.equal(stream('output x = 7')('\n\n').stdout, '7\n7\n');
  const failure = stream('input v=2\noutput x=8/v')('2\n0\n1', 1);
  assert.equal(failure.stdout, '4\n');
  assert.match(failure.stderr, /Row 2: Rai error at line 2/);
  const sparse = read('sparse16'),
    weights = JSON.parse(sparse.match(/^weights = (.+)$/m)[1]);
  assert.match(api.emitC(sparse), /sparse INT8 projection/);
  assert.doesNotMatch(api.emitC(read('bench16')), /sparse INT8 projection/);
  assert.doesNotMatch(api.emitC(sparse, { optimize: false }), /sparse INT8 projection/);
  const samples = Array.from({ length: 512 }, (_, t) =>
    Array.from({ length: 16 }, (_, i) => ((i * 73 + t * (2 * i + 5) + (t >> 4)) & 255) - 128),
  );
  const expected = samples.map((x) => {
    const scores = weights.map((_, j) => x.reduce((sum, a, i) => sum + a * weights[i][j], 0));
    const peak = Math.max(...scores);
    return scores.indexOf(peak) + ',' + peak;
  });
  assert.equal(stream(sparse)(samples.join('\n')).stdout, expected.join('\n') + '\n');
  const zeros = stream('input v=0\noutput a=dot8([v,2,3,4],[0,0,0,-128])');
  assert.equal(zeros('127\n-128').stdout, '-512\n-512\n');
  zeros('128', 1);
  const matrix = stream('input v=1\nx=matmul([[v,2],[3,4]],[[0,0],[0,-2]])\noutput value=sum(x)');
  assert.equal(matrix('5').stdout, '-12\n');
  const driver = fs.readFileSync('tests/fixtures/device.c', 'utf8');
  const source =
    'input v=1\nstate total=0\nevery 10ms {\n total=total+v\n check v>0\n output sumOut=total\n}';
  const sdk = api.emitSDK(source);
  assert.equal(cli(['sdk', '-'], source).stdout, sdk);
  fs.writeFileSync(f('device.c'), sdk + driver);
  for (const [cc, lang, std] of [
    [process.env.CC || 'cc', 'c', 'c99'],
    [process.env.CXX || 'c++', 'c++', 'c++11'],
  ]) {
    const exe = f('device' + lang + (process.platform === 'win32' ? '.exe' : ''));
    execFileSync(cc, [
      '-x',
      lang,
      '-std=' + std,
      '-O2',
      '-Wall',
      '-Wextra',
      '-Werror',
      '-pedantic',
      f('device.c'),
      '-o',
      exe,
    ]);
    run(exe, []);
  }
  console.log(
    'OK | native streams, invalid rows, Q16.16, FP32, 512 sparse projections, zero lanes, SDK C99 and C++11',
  );
}
try {
  if (process.argv[2] === '--native') nativeTests();
  else debuggerTests();
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
