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
function build(p, dest) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-'));
  try {
    const source = path.join(tmp, 'host.c'),
      out = path.join(tmp, 'run' + (process.platform === 'win32' ? '.exe' : ''));
    fs.writeFileSync(source, host(p));
    const r = spawnSync(
      process.env.CC || (process.platform === 'win32' ? 'gcc' : 'cc'),
      ['-std=c99', '-ffp-contract=off', '-O2', source, '-o', out],
      { encoding: 'utf8', timeout: 60000 },
    );
    if (r.error || r.status !== 0) throw Error(r.error?.message || r.stderr.slice(0, 2000));
    fs.copyFileSync(out, dest, fs.constants.COPYFILE_EXCL);
  } finally {
    fs.rmSync(tmp, { force: true, recursive: true });
  }
}
module.exports = { host, build };
