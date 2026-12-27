'use strict';
const { RaiError, format, lex } = require('./src/parser');
const { compile } = require('./src/compiler');
const { machine } = require('./src/sim');
const { decode } = require('./src/math');
const { generateC, cname } = require('./src/c99');
const version = require('./package.json').version;
const createMachine = (src, opts = {}) => machine(compile(src, opts), opts);
const run = (src, inputs, opts) => createMachine(src, opts).tick(inputs);
const emitC = (src, opts) => generateC(compile(src, opts));
function check(src, opts) {
  const p = compile(src, opts);
  function fields(list) {
    return list.map((x, i) => ({
      name: x.name,
      type: x.type,
      cName: cname(x, i),
      unit: x.dim,
      internal: !!x.hidden,
      ...(x.value !== undefined ? { initial: decode(x.value, x.type) } : {}),
    }));
  }
  return {
    warnings: p.warnings,
    modules: p.modules,
    scratchBytes: p.layout.scratchBytes,
    constantBytes: p.layout.constantBytes,
    savedConstantBytes: p.layout.savedConstantBytes,
    optimized: p.layout.optimized,
    originalBytes: p.layout.originalBytes,
    periodUs: p.periodUs,
    instructions: p.ops.length,
    registers: p.regs,
    inputs: fields(p.inputs),
    outputs: fields(p.outputs),
    states: fields(p.states),
  };
}
const { gradient, kernels } = require('./src/inference');
module.exports = {
  gradient,
  kernels,
  RaiError,
  version,
  check,
  createMachine,
  emitC,
  emitSDK: (src, opts) => require('./src/sdk').sdk(compile(src, opts)),
  run,
  format,
  lex,
  compile,
};
