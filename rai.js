#!/usr/bin/env node
'use strict';
const rai = require('./'),
  fs = require('fs'),
  path = require('path');
const args = process.argv.slice(2);
const flag = (k) => {
  const i = args.indexOf(k);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
const json = flag('--json'),
  strict = flag('--strict'),
  bn = flag('--bn');
let src = '',
  phase = 'usage',
  frame;
function usage(message) {
  const e = Error(message);
  e.usage = true;
  throw e;
}
function read(f, limit = 768000) {
  let b;
  if (f === '-') {
    b = Buffer.alloc(limit + 1);
    let n = 0;
    while (n <= limit) {
      const size = fs.readSync(0, b, n, limit + 1 - n, null);
      if (!size) break;
      n += size;
    }
    b = b.subarray(0, n);
  } else {
    const info = fs.statSync(f);
    if (!info.isFile() || info.size > limit) throw Error('File too large or invalid.');
    b = fs.readFileSync(f);
  }
  if (b.length > limit) throw Error('File too large.');
  return new TextDecoder('utf-8', { fatal: true }).decode(b);
}
const write = (f, data) =>
  f ? fs.writeFileSync(f, data, { flag: 'wx' }) : process.stdout.write(data);
const sampleDir = path.join(__dirname, 'examples');
function main() {
  if (args[0]?.endsWith('.rai')) args.unshift('run');
  let [cmd, file, ...rest] = args;
  if (!cmd || ['--help', '-h'].includes(cmd))
    return console.log(
      'Rai ' +
        rai.version +
        `
rai demo [--bn]                  Run a filter
rai examples                     List the examples
rai new FILE [track|motor|...]   Start a new file
rai FILE                         Run once
rai run FILE [key=value ...] [--strict] [--json]
rai run FILE --frames frames.json [--strict] [--json]
rai check FILE [--strict] [--json]
rai fmt FILE [NEW.rai]           Format to stdout or a new file
rai ir FILE                      View instructions
rai c FILE [NEW.c]               Emit C99
rai build FILE -o NEW            Build an executable with CC
rai doctor                       Check the environment
Use - for stdin. Input overrides use base units.`,
    );
  if (['--version', '-v'].includes(cmd)) return console.log(rai.version);
  if (cmd === 'doctor') {
    const cc = require('child_process').spawnSync(
      process.env.CC || (process.platform === 'win32' ? 'gcc' : 'cc'),
      ['--version'],
      { encoding: 'utf8', timeout: 5000 },
    );
    return console.log(
      'Rai ' +
        rai.version +
        ' | Node ' +
        process.version +
        ' | ' +
        process.platform +
        '\n' +
        (cc.stdout?.split('\n')[0] || 'No C compiler found.'),
    );
  }
  if (cmd === 'examples')
    return console.log(
      fs
        .readdirSync(sampleDir)
        .filter((f) => f.endsWith('.rai'))
        .join('\n'),
    );
  if (cmd === 'demo') file = path.join(sampleDir, bn ? 'track-bn.rai' : 'track.rai');
  if (!file || !['new', 'demo', 'run', 'check', 'fmt', 'ir', 'c', 'build'].includes(cmd))
    usage('Choose a command and source. Try rai --help.');
  if (cmd === 'new') {
    const id = rest[0] || 'track';
    if (!/^[a-z0-9-]+$/.test(id) || rest.length > 1) usage('Choose one example name.');
    fs.copyFileSync(path.join(sampleDir, id + '.rai'), file, fs.constants.COPYFILE_EXCL);
    return;
  }
  phase = 'io';
  src = read(file);
  phase = 'compile';
  if (cmd === 'fmt' || cmd === 'c') {
    if (rest.length > 1) usage('Use one output path.');
    return write(rest[0], cmd === 'fmt' ? rai.format(src) : rai.emitC(src, { strict }));
  }
  const info = rai.check(src, { strict });
  if (!json)
    for (const warn of info.warnings) console.error('Line ' + warn.line + ' · ' + warn.message);
  if (cmd === 'check')
    return console.log(
      json
        ? JSON.stringify({ ok: true, ...info })
        : 'OK · ' + info.instructions + ' instructions, ' + info.registers + ' registers',
    );
  if (cmd === 'ir') return console.log(JSON.stringify(rai.compile(src), null, 2));
  if (cmd === 'build') {
    if (rest[0] !== '-o' || rest.length !== 2) usage('Use build FILE -o NEW.');
    phase = 'build';
    return require('./src/native').build(rai.compile(src), rest[1]);
  }
  let frames;
  const sequence = cmd === 'demo' || rest[0] === '--frames';
  if (cmd === 'demo') {
    if (!json) console.log(src);
    frames = [80, 80, 80, 0].map((value) => ({ [info.inputs[0].name]: value }));
  } else if (sequence) {
    if (rest.length !== 2 || rest[1] === '-') usage('Provide a frames JSON file.');
    phase = 'frames';
    frames = JSON.parse(read(rest[1], 1048576));
    if (!Array.isArray(frames) || !frames.length || frames.length > 1024)
      usage('Use 1 to 1024 frames.');
  } else {
    const f = Object.create(null);
    for (const entry of rest) {
      const [name, value, ...other] = entry.split('='),
        k = name.normalize('NFC');
      if (
        !name ||
        !value ||
        other.length ||
        Object.hasOwn(f, k) ||
        !/^[-+]?\d+(?:\.\d+)?$/.test(value)
      )
        usage('Use one name=number per input.');
      f[k] = Number(value);
    }
    frames = [f];
  }
  phase = 'run';
  const m = rai.createMachine(src, { strict });
  let total = 0,
    bytes = 0;
  const res = frames.map((values, i) => {
    if (sequence) frame = i + 1;
    const r = m.tick(values);
    total += r.steps;
    bytes += Buffer.byteLength(JSON.stringify(r));
    if (total > 8000000 || bytes > 8388608) throw Error('Use fewer frames.');
    return r;
  });
  if (json) return console.log(JSON.stringify(sequence ? res : res[0]));
  for (const r of res) {
    if (sequence)
      console.log('Tick ' + r.tick + (r.timeUs !== null ? ' · ' + r.timeUs + 'us' : ''));
    for (const t of r.traces) console.log((t.label ? t.label + ' = ' : '') + t.value + t.unit);
    for (const x of r.ports)
      console.log('output ' + x.name + ': ' + x.type + ' = ' + x.value + x.unit);
  }
}
try {
  main();
} catch (e) {
  process.exitCode = e.usage ? 2 : e instanceof rai.RaiError ? 1 : 3;
  if (json)
    console.log(
      JSON.stringify({
        ok: false,
        phase: e.usage ? 'usage' : phase,
        line: e.line,
        column: e.column,
        frame,
        message: e.message,
      }),
    );
  else
    console.error((frame ? 'Tick ' + frame + ' · ' : '') + (e.report ? e.report(src) : e.message));
}
