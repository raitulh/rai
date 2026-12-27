'use strict';
const rai = require('./engine');
const { createInterface } = require('node:readline');
let machine;
function respond(request) {
  const { op, values } = request;
  if (op === 'init') {
    if (Number(process.versions.node.split('.')[0]) < 20) throw Error('Use Node.js 20 or newer.');
    const options = { strict: request.strict, modules: request.modules };
    const info = rai.check(request.source, options);
    machine = rai.createMachine(request.source, options);
    return { ...info, version: rai.version };
  }
  if (op === 'reset') {
    machine.reset();
    return null;
  }
  if (op === 'snapshot') return machine.snapshot();
  if (!['tick', 'preview', 'poll'].includes(op)) throw Error('Unknown command.');
  const result = op === 'poll' ? machine.poll(request.now, values) : machine[op](values);
  if (result === null) return null;
  const { tick, timeUs, missed, traces, traceCount, steps, state, checks, ports } = result;
  return {
    tick,
    timeUs,
    missed,
    traces,
    traceCount,
    steps,
    state,
    checks,
    outputs: Object.fromEntries(ports.map((p) => [p.name, p.value])),
  };
}
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on('line', (line) => {
  let reply;
  try {
    reply = { ok: true, value: respond(JSON.parse(line)) };
  } catch (e) {
    reply = { ok: false, message: e.message, line: e.line, column: e.column, module: e.module };
  }
  process.stdout.write(JSON.stringify(reply) + '\n');
});
