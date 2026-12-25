'use strict';
// CPU microbenchmark of a small hand-weighted classifier with varying sensor input.
const fs = require('fs'),
  path = require('path'),
  os = require('os'),
  { execFileSync } = require('child_process');
const { emitC, createMachine } = require('..');
const src = fs.readFileSync(path.join(__dirname, '../examples/classifier.rai'), 'utf8');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rai bench '));
const n = 1000000,
  cc = process.env.CC || 'cc';
try {
  const file = path.join(temp, 'bench.c'),
    out = path.join(temp, process.platform === 'win32' ? 'bench.exe' : 'bench');
  fs.writeFileSync(
    file,
    emitC(src) +
      `
#include <time.h>
#include <stdio.h>
int main(void){
    RaiInputs in=RAI_DEFAULT_INPUTS;
    RaiOutputs out={0};
    uint32_t checksum=0;
    clock_t start=clock();
    for(int i=0;i<1000000;i++){
        in.p0_left=i%128-64;
        if(rai_step(&in,&out))return 1;
        checksum+=out.p0_direction+out.p1_peak_score;
    }
    printf("%.6f %u\\n",(double)(clock()-start)/CLOCKS_PER_SEC,(unsigned)checksum);
    return 0;
}
`,
  );
  execFileSync(cc, ['-O2', '-std=c99', '-fno-inline', '-ffp-contract=off', file, '-o', out]);
  const readings = [];
  const machine = createMachine(src);
  let expected = 0;
  for (let i = 0; i < 128; i++) {
    const x = i - 64,
      arr = [2 * x - 8, 7 - x, 1 - x].map((v) => Math.max(v, 0)),
      top = Math.max(...arr);
    const res = machine.tick({ left: x }).ports;
    if (res[0].value !== arr.indexOf(top) || res[1].value !== top)
      throw Error('Prediction mismatch');
    expected += (arr.indexOf(top) + top) * (Math.floor(n / 128) + (i < n % 128 ? 1 : 0));
  }
  for (let j = 0; j < 7; j++) {
    const [elapsed, checksum] = execFileSync(out, { encoding: 'utf8' })
      .trim()
      .split(' ')
      .map(Number);
    if (checksum !== expected || !(elapsed > 0)) throw Error('Benchmark failed');
    readings.push(elapsed);
  }
  console.log(
    JSON.stringify(
      {
        platform: process.platform,
        arch: process.arch,
        cc: execFileSync(cc, ['--version'], { encoding: 'utf8' }).split('\n')[0],
        ticks: n,
        cpuSeconds: readings,
        medianNanosecondsPerInference: ([...readings].sort((a, b) => a - b)[3] * 1e9) / n,
        checksum: expected,
      },
      null,
      2,
    ),
  );
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
