'use strict';
const { generateC, cname } = require('./c99');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  { spawnSync } = require('child_process');
const { ranges } = require('./math');
function host(p) {
  const fields = p.inputs.map((x, i) => {
    const fp = ['q16', 'f32'].includes(x.type),
      [lo, hi] = ranges.get(x.type);
    return [
      'if(argc > ' + (i + 1) + '){',
      'const char *s=argv[' + (i + 1) + '];char *end=NULL;errno=0;',
      fp ? 'double n=strtod(s,&end);' : 'long long n=strtoll(s,&end,10);',
      'if(errno || *s==0 || *end || !(' +
        (x.type === 'q16' ? 'n >= -32768.0 && n < 32768.0' : 'n >= (' + lo + ') && n <= ' + hi) +
        '))return 2;',
      'in.' + cname(x, i) + '=' + (x.type === 'q16' ? '(int32_t)(n*65536.0)' : 'n') + ';}',
    ].join('\n');
  });
  return [
    '#include <stdio.h>',
    '#include <errno.h>',
    '#include <stdlib.h>',
    '#define RAI_TRACE(line,val) fprintf(stderr,"L%ld %.10g\\n",(long)(line),(double)(val))',
    generateC(p),
    'int main(int argc,char **argv){',
    '(void)argv; if(argc>' + (p.inputs.length + 1) + ')return 2;',
    'RaiInputs in=RAI_DEFAULT_INPUTS; RaiOutputs out={0};',
    ...fields,
    'int32_t err=rai_step(&in,&out); if(err){fprintf(stderr,"Rai error at line %ld\\n",(long)err);return 1;}',
    ...p.outputs.map(
      (x, i) =>
        'printf("' +
        x.name +
        ' = %.10g\\n",(double)out.' +
        cname(x, i) +
        (x.type === 'q16' ? '/65536.0' : '') +
        ');',
    ),
    'return 0;}',
  ].join('\n');
}
function build(p, dest, { kind = 'build', llvm = false, stream = false, sparse = true } = {}) {
  if (!['build', 'object', 'llvm'].includes(kind)) throw Error('Invalid artifact type.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-'));
  const clang = process.env.RAI_CLANG || 'clang';
  const zig = process.env.ZIG;
  const useLLVM = llvm || kind === 'llvm';
  const cc = process.env.CC || (process.platform === 'win32' ? 'gcc' : 'cc');
  function invoke(argv) {
    const name = useLLVM ? zig || clang : cc;
    const run = spawnSync(name, useLLVM && zig ? ['cc', ...argv] : argv, {
      encoding: 'utf8',
      timeout: 90000,
      maxBuffer: 1048576,
    });
    if (run.error?.code === 'ENOENT')
      throw Error(
        useLLVM
          ? 'Set RAI_CLANG to a Clang executable or ZIG to the Zig executable.'
          : 'Set CC to a C99 compiler executable.',
      );
    if (run.error || run.status !== 0)
      throw Error(run.error?.message || run.stderr.slice(0, 2000) || 'Compiler failed.');
  }
  try {
    const source = path.join(tmp, 'kernel.c'),
      ir = path.join(tmp, 'kernel.ll');
    const exec = kind === 'build';
    const out = path.join(
      tmp,
      exec ? (process.platform === 'win32' ? 'rai.exe' : 'rai') : 'kernel.o',
    );
    fs.writeFileSync(
      source,
      stream ? require('./stream').streamHost(p) : exec ? host(p) : generateC(p, { sparse }),
    );
    const flags = ['-std=c99', '-ffp-contract=off', '-O2', '-g0'];
    if (useLLVM) {
      invoke([...flags, '-S', '-emit-llvm', source, '-o', ir]);
      // Strip only compiler metadata with machine-specific paths.
      const text = fs
        .readFileSync(ir, 'utf8')
        .replace(/^; ModuleID = .*$/m, "; ModuleID = 'rai.c'")
        .replace(/^source_filename = .*$/m, 'source_filename = "rai.c"');
      fs.writeFileSync(ir, text);
    }
    if (kind !== 'llvm')
      invoke([
        ...(useLLVM ? ['-O2'] : flags),
        ...(exec ? [] : ['-c']),
        useLLVM ? ir : source,
        ...(exec && (stream || p.ops.some((o) => o.op === 'softmax')) ? ['-lm'] : []),
        '-o',
        out,
      ]);
    fs.copyFileSync(kind === 'llvm' ? ir : out, dest, fs.constants.COPYFILE_EXCL);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
module.exports = { host, build };
