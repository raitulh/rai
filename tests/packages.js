'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'Rai robots '));
const f = (name) => path.join(tmp, name);
const read = (name) => fs.readFileSync(f(name), 'utf8');
const write = (name, text) => fs.writeFileSync(f(name), text);
function cli(argv, success = true) {
  const r = spawnSync(process.execPath, [path.resolve('rai.js'), ...argv, '--json'], {
    cwd: tmp,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.notEqual(r.status, null);
  assert.equal(r.status === 0, success, argv + ' ' + r.stderr + r.stdout);
  return JSON.parse(r.stdout);
}
try {
  cli(['install'], false);
  cli(['init', 'my-robot']);
  cli(['init'], false);
  const install = cli(['install', '@rai/drive']);
  assert.deepEqual(
    install.packages.map((x) => x.id),
    ['drive', 'limits'],
  );
  assert.equal(cli(['install', '@rai/drive']).files.length, 0);
  write('main.rai', 'use drive\noutput y=drive.duty(42cm,15cm)');
  assert.equal(cli(['main.rai']).ports[0].value, 135);
  const lock = read('rai.lock'),
    manifest = read('rai.json');
  cli(['remove', 'limits'], false);
  assert.equal(read('rai.lock'), lock);
  fs.rmSync(f('modules'), { recursive: true });
  cli(['verify'], false);
  assert.equal(cli(['list']).packages[0].status, 'missing');
  cli(['install']);
  assert.equal(cli(['main.rai']).ports[0].value, 135);
  const original = read('modules/drive.rai');
  write('modules/drive.rai', 'fn duty(x,y) => 0');
  cli(['remove', 'drive'], false);
  cli(['verify'], false);
  cli(['install'], false);
  assert.equal(read('modules/drive.rai'), 'fn duty(x,y) => 0');
  write('modules/drive.rai', original);
  write('rai.lock', lock.replace('limits.byte', 'limits.other'));
  cli(['install'], false);
  write('rai.lock', lock);
  write('rai.json', manifest.replace('"drive"', '"../escape"'));
  cli(['verify'], false);
  write('rai.json', manifest);
  write('x.rai', 'use y\nfn double(n) => y.plus(n,n)');
  write('y.rai', 'use x\nfn plus(a,b) => a + b');
  cli(['install', 'x.rai', 'y.rai'], false);
  assert.equal(fs.existsSync(f('modules/x.rai')), false);
  write('y.rai', 'fn plus(a,b) => a + b');
  write('modules/y.rai', 'fn other(a) => a');
  cli(['install', 'x.rai', 'y.rai'], false);
  assert.equal(read('rai.lock'), lock);
  assert.equal(fs.existsSync(f('modules/x.rai')), false);
  fs.unlinkSync(f('modules/y.rai'));
  cli(['install', 'x.rai', 'y.rai']);
  write('y.rai', 'fn plus(a,b) => a + b + 1');
  cli(['install', 'y.rai'], false);
  cli(['update', 'y.rai']);
  write('run.rai', 'use x\nprint x.double(20)');
  assert.equal(cli(['run.rai']).traces[0].value, 41);
  cli(['remove', 'y'], false);
  cli(['remove', 'x', 'y']);
  assert.equal(read('rai.lock'), lock);
  write('বেগ.rai', 'ফাংশন দ্বিগুণ(মান) => মান * ২');
  cli(['install', 'বেগ.rai']);
  cli(['verify']);
  cli(['remove', 'বেগ']);
  cli(['remove', '../main'], false);
  cli(['install', '@rai/unknown'], false);
  fs.mkdirSync(f('.rai-busy'));
  cli(['remove', 'drive'], false);
  fs.rmdirSync(f('.rai-busy'));
  if (process.platform !== 'win32') {
    fs.symlinkSync(f('main.rai'), f('alias.rai'));
    cli(['install', 'alias.rai'], false);
    fs.symlinkSync(f('main.rai'), f('modules/x.rai'));
    cli(['install', 'x.rai', 'y.rai'], false);
    assert.equal(read('main.rai'), 'use drive\noutput y=drive.duty(42cm,15cm)');
    fs.unlinkSync(f('modules/x.rai'));
  }
  assert.equal(cli(['verify']).packages.length, 2);
  cli(['remove', 'drive', 'limits']);
  assert.equal(cli(['list']).packages.length, 0);
  console.log(
    'OK | offline install, transitive locks, restore, update, removal, Bangla, conflicts, edits and symlinks',
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
