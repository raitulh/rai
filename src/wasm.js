'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { generateC, cname } = require('./c99');
const { ranges } = require('./math');

// A numeric ABI avoids struct layout assumptions in browsers and Node.
function source(p) {
  const inputs = p.inputs.map((x, i) => {
    const [lo, hi] = ranges.get(x.type);
    const test =
      x.type === 'q16'
        ? 'v>=-32768.0 && v<32768.0'
        : x.type === 'f32'
          ? 'v>=-FLT_MAX && v<=FLT_MAX'
          : 'v>=(' + lo + '.0) && v<=' + hi + '.0 && (int32_t)v==v';
    return (
      'case ' +
      i +
      ': if(!(' +
      test +
      ')) return 0; inputs.' +
      cname(x, i) +
      '=' +
      (x.type === 'q16' ? '(int32_t)(v*65536.0)' : 'v') +
      ';return 1;'
    );
  });
  const getter = (name, list) =>
    'double rai_' +
    name +
    '(int index){switch(index){\n' +
    list
      .map(
        (x, i) =>
          'case ' +
          i +
          ':return ' +
          name +
          '.' +
          cname(x, i) +
          (x.type === 'q16' ? '/65536.0' : '') +
          ';',
      )
      .join('\n') +
    '\ndefault:return 0;}}';
  const kernel = generateC(p).replace(
    '#include <math.h>',
    '__attribute__((import_module("env"),import_name("expf"))) float expf(float);',
  );
  return `
__attribute__((import_module("env"),import_name("trace"))) void host_trace(int,double);
#define RAI_TRACE(line,v) host_trace(line,(double)(v))
${kernel}
static RaiInputs inputs=RAI_DEFAULT_INPUTS;
static RaiOutputs outputs;
static RaiState memory_state=RAI_DEFAULT_STATE;
int rai_set(int index,double v){
  (void)v;
  switch(index){
  ${inputs.join('\n')}
  default:return 0;
  }
}
${getter('outputs', p.outputs)}
${getter('memory_state', p.states)}
void rai_reset(void){
  const RaiState init=RAI_DEFAULT_STATE;
  memory_state=init;
}
int rai_run(int commit){
  if(commit) return rai_tick(&inputs,&outputs,&memory_state);
  RaiState copy=memory_state;
  return rai_tick(&inputs,&outputs,&copy);
}
`;
}
function leb(n) {
  const bytes = [];
  do {
    const b = n & 127;
    n >>>= 7;
    bytes.push(b | (n ? 128 : 0));
  } while (n);
  return Buffer.from(bytes);
}
function wasm(p, info, strict) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-wasm-'));
  try {
    fs.writeFileSync(path.join(dir, 'kernel.c'), source(p));
    const zig = process.env.ZIG || 'zig';
    const args = [
      'cc',
      '-target',
      'wasm32-freestanding',
      '-std=c99',
      '-O2',
      '-ffreestanding',
      '-ffp-contract=off',
      '-nostdlib',
      '-Wl,--no-entry',
      '-Wl,-z,stack-size=524288',
      '-Wl,--strip-all',
      ...['rai_set', 'rai_outputs', 'rai_memory_state', 'rai_run', 'rai_reset'].map(
        (n) => '-Wl,--export=' + n,
      ),
      'kernel.c',
      '-o',
      'kernel.wasm',
    ];
    const result = spawnSync(zig, args, { cwd: dir, encoding: 'utf8', timeout: 90000 });
    if (result.error?.code === 'ENOENT')
      throw Error('Install Zig 0.14.1 or set ZIG to its executable path.');
    if (result.error || result.status !== 0)
      throw Error(result.error?.message || result.stderr.slice(0, 1500) || 'Wasm build failed.');
    const code = fs.readFileSync(path.join(dir, 'kernel.wasm'));
    const module = new WebAssembly.Module(code);
    for (const item of WebAssembly.Module.imports(module))
      if (item.module !== 'env' || !['trace', 'expf'].includes(item.name))
        throw Error('Unexpected WebAssembly import ' + item.name);
    const name = Buffer.from('rai.ports');
    const { inputs, outputs, states, periodUs } = info;
    const data = Buffer.from(
      JSON.stringify({
        abi: 1,
        version: require('../package.json').version,
        strict,
        inputs,
        outputs,
        states,
        periodUs,
      }),
    );
    const section = Buffer.concat([leb(name.length), name, data]);
    return Buffer.concat([code, Buffer.from([0]), leb(section.length), section]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
module.exports = { wasm };
