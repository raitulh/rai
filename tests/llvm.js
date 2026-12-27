'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const api = require('..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rai LLVM '));
const file = (name) => path.join(tmp, name);
const exec = (tool, args) =>
  execFileSync(tool, args, { encoding: 'utf8', timeout: 100000, stdio: 'pipe' });
const cli = (...args) => exec(process.execPath, ['rai.js', ...args]);
try {
  const base = 'examples/rover.rai';
  const stream = file(process.platform === 'win32' ? 'stream.exe' : 'stream');
  cli('build', 'examples/track.rai', '-o', stream, '--llvm', '--stream');
  assert.equal(
    execFileSync(stream, [], { encoding: 'utf8', input: '80\n80\n80\n0' }).replaceAll('\r', ''),
    '20\n35\n46\n34\n',
  );
  cli('llvm', base, '-o', file('kernel.ll'));
  const ir = fs.readFileSync(file('kernel.ll'), 'utf8');
  assert.match(ir, /define [^\n]*@rai_tick\(/);
  assert.ok(!ir.includes(tmp));
  const suffix = process.platform === 'win32' ? '.exe' : '';
  cli('object', base, '--llvm', '-o', file('kernel.o'));
  const obj = fs.readFileSync(file('kernel.o'));
  assert.ok(obj.length > 128);
  const driver = file('driver.c');
  // Use the exact emitted type declarations and call the linked object from an independent C host.
  const source = api.emitC(fs.readFileSync(base, 'utf8'));
  const header = source.split('int32_t rai_tick(')[0];
  fs.writeFileSync(
    driver,
    header +
      [
        'int32_t rai_tick(const RaiInputs*, RaiOutputs*, RaiState*);',
        'int main(void) {',
        'RaiInputs in=RAI_DEFAULT_INPUTS; RaiState state=RAI_DEFAULT_STATE; RaiOutputs out={0};',
        'if(rai_tick(0,&out,&state)!=-2||rai_tick(&in,0,&state)!=-2||rai_tick(&in,&out,0)!=-2)return 1;',
        'for(int i=0;i<=65535;++i)for(int v=0;v<=2;++v){',
        ' in.p0_distance=(uint16_t)i; in.p1_valid=(uint8_t)v;',
        ' int expected=(v==1&&i>150)?(i-150)/2:0; if(expected>255)expected=255;',
        ' if(rai_tick(&in,&out,&state)||out.p0_pwm!=expected||out.p1_mode!=(expected>0))return 2;',
        '}return 0;}',
      ].join('\n'),
  );
  const link = (object, output) =>
    exec(process.env.CC || 'cc', ['-std=c99', '-O2', driver, object, '-o', output]);
  link(file('kernel.o'), file('driver' + suffix));
  exec(file('driver' + suffix), []);
  cli('object', base, '-o', file('cc.o'));
  link(file('cc.o'), file('cc-driver' + suffix));
  exec(file('cc-driver' + suffix), []);
  for (const [id, inputs, expected] of [
    ['rover', ['420', '1'], 135],
    ['rover-bn', ['150', '1'], 0],
    ['fixed', [], 3.125],
    ['classifier', [], 0],
    ['pair', [], 210],
    ['ai', ['0.25', '0.5', '0.75'], 2],
    ['low-precision', [], 0.7001953125],
    ['dense-int8', [], 0],
  ]) {
    const out = file(id + suffix);
    cli('build', 'examples/' + id + '.rai', '-o', out, '--llvm');
    assert.equal(Number(exec(out, inputs).split('\n')[0].split(' = ')[1]), expected);
  }
  const project = file('project' + suffix);
  cli('build', 'tests/fixtures/project/main.rai', '-o', project, '--llvm', '--scratch', '64');
  assert.match(exec(project, []), /speed = 135/);
  assert.throws(() => cli('object', base, '-o', file('kernel.o')));
  assert.deepEqual(fs.readFileSync(file('kernel.o')), obj);
  console.log(
    'OK | LLVM IR, linked LLVM and C objects, nulls, 196,608 rover inputs per object, 9 native executables',
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
