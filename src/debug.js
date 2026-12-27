'use strict';
const { simulate } = require('./sim');
const { decode } = require('./math');
const { RaiError } = require('./parser');
const { createInterface } = require('node:readline');

// Record writes once. Moving the cursor never reruns a program or calls a device.
function record(p, frames, options) {
  const events = [];
  let state = {},
    bytes = 0,
    work = 0,
    tick = 0;
  function push(event) {
    const row = { tick, step: events.length + 1, ...event };
    bytes += Buffer.byteLength(JSON.stringify(row));
    if (bytes > 4 * 1024 * 1024 || events.length >= 32768 || work > 8000000)
      throw Error('Debug trace too large. Use fewer frames or shorter loops.');
    events.push(row);
  }
  for (const frame of frames) {
    tick++;
    try {
      const run = simulate(p, frame, state, options, (o, registers) => {
        const { op, line, to, args } = o;
        work += o.cost ?? to?.count ?? 1;
        const r = to || args[0];
        const e = { line, op };
        if (r) {
          e.reg = r.i;
          if (to && r.debugName) e.name = r.debugName;
          e.value = r.shape
            ? Array.from(registers.subarray(r.i, r.i + Math.min(8, r.count)))
            : decode(registers[r.i], r.type);
          if (r.count > 8) e.lanes = r.count;
          if (r.dim) e.unit = r.dim;
        }
        push(e);
      });
      state = run.raw;
    } catch (err) {
      if (!(err instanceof RaiError)) throw err;
      push({ line: err.line, op: 'fault', message: err.message });
      return { ok: false, committed: tick - 1, events };
    }
  }
  return { ok: true, committed: tick, events };
}

function debug(p, source, frames, options, { line, interactive, json }) {
  const lines = source.split(/\r\n?|\n/);
  const valid = new Set(p.ops.map((o) => o.line));
  if (line !== undefined && !valid.has(line))
    throw Error('Choose a line with executable instructions.');
  const trace = record(p, frames, options);
  const { events } = trace;
  if (!trace.ok) process.exitCode = 1;
  const matches = (e) => !line || e.line === line || e.op === 'fault';
  const value = (e) =>
    JSON.stringify(e.value) + (e.lanes ? '… (' + e.lanes + ' lanes)' : '') + (e.unit || '');
  const show = (e) =>
    console.log(
      'Tick ' +
        e.tick +
        ' · #' +
        e.step +
        ' · L' +
        e.line +
        ' ' +
        e.op +
        (e.reg === undefined
          ? ''
          : ' r' + e.reg + (e.name ? ' ' + e.name : '') + ' = ' + value(e)) +
        (e.message ? ' · ' + e.message : '') +
        ' | ' +
        (lines[e.line - 1] || '').trim().slice(0, 140),
    );
  if (!interactive || !events.length) {
    const hits = events.filter(matches);
    if (json) console.log(JSON.stringify({ ...trace, events: hits }));
    else {
      for (const e of hits) show(e);
      console.log(trace.committed + ' ticks committed · ' + hits.length + ' matching steps');
    }
    return;
  }
  let cursor = events.findIndex(matches);
  if (cursor < 0) {
    console.log('Breakpoint not reached. Starting at the first step.');
    cursor = 0;
  }
  const help = 'next (n), back (b), break LINE, clear, continue (c), print NAME, quit (q)';
  console.log('Rai replay · ' + trace.committed + ' ticks committed · ' + help);
  show(events[cursor]);
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: 'rai> ' });
  const prompt = () => {
    if (rl.terminal) rl.prompt();
  };
  let closed = false;
  rl.on('line', (text) => {
    if (closed) return;
    const [cmd, arg, extra] = text.trim().split(/\s+/);
    if (cmd === 'quit' || cmd === 'q') {
      closed = true;
      rl.close();
      return;
    }
    if (cmd === 'print' && arg && !extra) {
      let i = cursor;
      while (i >= 0 && events[i].tick === events[cursor].tick && events[i].name !== arg) --i;
      if (i < 0 || events[i].tick !== events[cursor].tick)
        console.log('No write to ' + arg + ' yet in this tick.');
      else console.log(arg + ' = ' + value(events[i]) + ' · L' + events[i].line);
    } else if (cmd === 'break' && /^\d+$/.test(arg) && !extra && valid.has(Number(arg))) {
      line = Number(arg);
      console.log('Breakpoint L' + line);
    } else if (cmd === 'clear') {
      line = undefined;
      console.log('Breakpoint cleared.');
    } else if (['n', 'next', '', 'b', 'back', 'continue', 'c'].includes(cmd)) {
      let target = cursor + (cmd === 'back' || cmd === 'b' ? -1 : 1);
      if (cmd === 'continue' || cmd === 'c') {
        if (!line) target = events.length - 1;
        else while (target < events.length && !matches(events[target])) target++;
      }
      if (target < 0 || target === cursor || target >= events.length)
        console.log(target < 0 ? 'Start of replay.' : 'End of replay.');
      else show(events[(cursor = target)]);
    } else console.log(help);
    prompt();
  });
  prompt();
}
module.exports = { debug };
