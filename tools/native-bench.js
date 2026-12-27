'use strict';
// Compare two Rai lowerings. Separate translation units prevent the host from
// inlining a constant input or deleting calls. No flags weaken FP semantics.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { execFileSync } = require('node:child_process');
const api = require('..');
const { build } = require('../src/native');
function samples(source) {
  const vm = api.createMachine(source);
  let seed = 701;
  return Array.from({ length: 512 }, (_, i) => {
    const v = Array.from({ length: 16 }, (_, j) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return [0, -128, 127, j % 2 ? -128 : 127][i] ?? (seed >>> 24) - 128;
    });
    const pred = vm.tick(Object.fromEntries(v.map((x, j) => ['x' + j, x])));
    return '{{' + v.join(',') + '},' + pred.ports.map((p) => p.value).join(',') + '}';
  }).join(',\n');
}
function benchmark({ llvm = false, json = false, sparse = false } = {}) {
  const example = sparse ? 'sparse16' : 'bench16';
  const source = fs.readFileSync(path.join(__dirname, '../examples', example + '.rai'), 'utf8');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rai-bench-'));
  const cc = process.env.CC || (process.platform === 'win32' ? 'gcc' : 'cc');
  const invoke = (tool, args) =>
    execFileSync(tool, args, { encoding: 'utf8', timeout: 120000, cwd: tmp });
  try {
    const rows = samples(source);
    const results = [];
    const cli = process.platform === 'win32' ? '.exe' : '';
    for (const optimize of [false, true]) {
      const name = sparse ? (optimize ? 'sparse' : 'dense') : optimize ? 'optimized' : 'reference';
      const p = api.compile(source, { optimize: sparse || optimize });
      const unit = path.join(tmp, name + '.o'),
        exe = path.join(tmp, name + cli);
      build(p, unit, { kind: 'object', llvm, sparse: optimize });
      const header = api
        .emitC(source, { optimize: sparse || optimize })
        .split('int32_t rai_tick(')[0];
      fs.writeFileSync(
        path.join(tmp, name + '.c'),
        header +
          `
#include <stdio.h>
#include <time.h>
int32_t rai_step(const RaiInputs*, RaiOutputs*);
typedef struct { RaiInputs in; int32_t label, peak; } Row;
static const Row samples[] = {
${rows}
};
int main(void) {
    RaiOutputs out={0};
    for(unsigned i=0;i<512;++i) {
        if(rai_step(&samples[i].in,&out) || out.p0_label!=samples[i].label || out.p1_peak!=samples[i].peak) return 1;
    }
    uint32_t sum=0;
    clock_t start=clock();
    for(unsigned i=0;i<524288;++i) {
        if(rai_step(&samples[i&511].in,&out)) return 2;
        sum += (uint32_t)out.p1_peak + 17U*(uint32_t)out.p0_label;
    }
    clock_t stop=clock();
    if(start==(clock_t)-1 || stop<=start) return 3;
    printf("%.6f %lu\\n",1e9*(stop-start)/CLOCKS_PER_SEC/524288.0,(unsigned long)sum);
    return 0;
}
`,
      );
      invoke(cc, ['-std=c99', '-O2', '-ffp-contract=off', name + '.c', unit, '-o', exe]);
      results.push({
        name,
        exe,
        scratchBytes: p.layout.scratchBytes,
        constantBytes: p.layout.constantBytes,
        ns: [],
      });
    }
    let checksum;
    for (let i = 0; i < 12; i++) {
      for (const item of i % 2 ? [...results].reverse() : results) {
        const [ns, hash] = invoke(item.exe, []).trim().split(' ').map(Number);
        if (
          !Number.isFinite(ns) ||
          ns <= 0 ||
          !Number.isInteger(hash) ||
          (checksum !== undefined && hash !== checksum)
        )
          throw Error('Benchmark validation failed.');
        checksum = hash;
        if (i) item.ns.push(ns);
      }
    }
    for (const r of results) {
      delete r.exe;
      r.medianNs = [...r.ns].sort((a, b) => a - b)[5];
    }
    const driver = llvm ? process.env.ZIG || process.env.RAI_CLANG || 'clang' : cc;
    const version = invoke(driver, llvm && process.env.ZIG ? ['version'] : ['--version']).split(
      '\n',
    )[0];
    const ratio = results[0].medianNs / results[1].medianNs;
    const report = {
      example,
      backend: llvm ? 'llvm' : 'c99',
      version,
      host: process.platform + '-' + process.arch,
      verifiedInputs: 512,
      timedCallsPerRound: 524288,
      rounds: 11,
      ratio,
      checksum,
      results,
    };
    if (json) console.log(JSON.stringify(report));
    else {
      console.log(example + ' · ' + report.backend + ' · ' + version + ' · ' + report.host);
      console.log(
        '512 VM comparisons passed per build. 11 samples of 524,288 calls after warm-up.',
      );
      for (const r of results)
        console.log(
          r.name +
            '  ' +
            r.medianNs.toFixed(2) +
            ' ns/call (median)  ' +
            r.scratchBytes +
            ' scratch bytes',
        );
      console.log(
        (sparse ? 'Dense / sparse time = ' : 'Reference / optimized time = ') +
          ratio.toFixed(2) +
          'x. Host results only.',
      );
    }
    return report;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
module.exports = { benchmark };
