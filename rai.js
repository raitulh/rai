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
  bn = flag('--bn'),
  optimize = !flag('--no-opt'),
  stream = flag('--stream'),
  sparse = flag('--sparse'),
  llvm = flag('--llvm');
let workspace;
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
  let maxScratchBytes, maxConstantBytes;
  const rom = args.indexOf('--constants');
  if (rom >= 0) {
    const limit = args[rom + 1];
    if (!/^\d+$/.test(limit) || !Number.isSafeInteger(Number(limit)))
      usage('Use --constants BYTES.');
    maxConstantBytes = Number(limit);
    args.splice(rom, 2);
  }
  const mem = args.indexOf('--scratch');
  if (mem >= 0) {
    const limit = args[mem + 1];
    if (!/^\d+$/.test(limit) || !Number.isSafeInteger(Number(limit))) usage('Use --scratch BYTES.');
    maxScratchBytes = Number(limit);
    args.splice(mem, 2);
  }
  if (args[0]?.endsWith('.rai')) args.unshift('run');
  let [cmd, file, ...rest] = args;
  if (stream && cmd !== 'build') usage('Use --stream with build.');
  if (sparse && cmd !== 'bench') usage('Use --sparse with bench.');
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
rai grad FILE INPUT [key=value ...]    FP32 output derivatives
rai rv32 FILE -o NEW.o [--json]  Direct RV32IM kernel (.o, .S or .bin)
rai wasm FILE -o NEW.wasm       Compile a browser or Node module with Zig
rai wgsl FILE -o NEW.wgsl [INDEX]      Export a matrix kernel, starting at 0
rai import MODEL.onnx -o NEW.rai   Convert a supported ONNX graph
rai init [NAME]                  Create a package manifest and lock
rai install [FILES...|@rai/drive]  Add dependencies or restore from the lock
rai list | verify                Inspect or check locked packages
rai update FILE.rai [...]        Replace specific pinned sources
rai remove NAME [...]            Remove managed modules
rai lsp [--stdio]                Start the language server
rai add helper.rai               Copy a local library into ./modules
rai llvm FILE -o NEW.ll          Emit LLVM IR via C99 and Clang
rai object FILE -o NEW.o [--llvm]  Build a linkable kernel
rai build FILE -o NEW [--llvm] [--stream]   Build a native executable or CSV stream processor
rai sdk FILE [NEW.h]             Emit a C99 device adapter
rai debug FILE [key=value ...] [--break LINE] [--interactive]
rai debug FILE --frames FILE.json [--break LINE] [--json]
--scratch BYTES                  Limit C register array bytes
--constants BYTES                Limit pooled C tensor table bytes
--no-opt                         Use the reference native tensor lowering
rai bench [--llvm] [--json] [--sparse]      Compare native INT8 builds on this CPU
rai doctor                       Check the environment
Use - for stdin. Input overrides use base units.`,
    );
  if (['--version', '-v'].includes(cmd)) return console.log(rai.version);
  if (cmd === 'bench') {
    if (args.length !== 1 || !optimize || maxScratchBytes !== undefined || strict || bn)
      usage('Use rai bench [--llvm] [--json] [--sparse].');
    return require('./tools/native-bench').benchmark({ llvm, json, sparse });
  }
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
  if (cmd === 'import') {
    if (!file || rest.length !== 2 || rest[0] !== '-o' || !rest[1].endsWith('.rai'))
      usage('Use rai import MODEL.onnx -o NEW.rai.');
    phase = 'import';
    const py = process.env.RAI_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const r = require('node:child_process').spawnSync(
      py,
      [path.join(__dirname, 'tools', 'import_onnx.py'), file],
      { encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 },
    );
    if (r.error || r.status !== 0) {
      if (r.error?.code === 'ENOENT' || r.stderr?.includes('ModuleNotFoundError'))
        throw Error(
          'Install Python with the optional tools/requirements-onnx.txt dependencies. Set RAI_PYTHON to select an interpreter.',
        );
      throw Error(r.error?.message || r.stderr?.trim().slice(0, 500) || 'ONNX import failed.');
    }
    src = r.stdout;
    const info = rai.check(src, { strict: true, maxScratchBytes });
    write(rest[1], src);
    return console.log(
      json
        ? JSON.stringify({ ok: true, ...info })
        : 'Imported ' +
            info.inputs.length +
            ' inputs and ' +
            (info.outputs.length - 1) +
            ' scores into ' +
            rest[1],
    );
  }
  if (['init', 'install', 'update', 'list', 'verify', 'remove'].includes(cmd)) {
    phase = 'packages';
    return require('./src/packages').packages(cmd, args.slice(1), json);
  }
  if (cmd === 'lsp') {
    if (
      process.argv.length > 4 ||
      (process.argv.length === 4 && process.argv[3] !== '--stdio') ||
      process.argv[2] !== 'lsp'
    )
      usage('Use rai lsp --stdio.');
    return require('./src/lsp').start();
  }
  if (cmd === 'add') {
    if (!file || rest.length) usage('Use rai add FILE.rai in the project directory.');
    workspace = require('./src/project').project('-', read);
    phase = 'add';
    const dest = workspace.add(file);
    return console.log(json ? JSON.stringify({ ok: true, path: dest }) : 'Added ' + dest);
  }
  if (
    !file ||
    ![
      'wgsl',
      'rv32',
      'wasm',
      'grad',
      'object',
      'llvm',
      'new',
      'demo',
      'run',
      'check',
      'fmt',
      'ir',
      'c',
      'build',
      'sdk',
      'debug',
    ].includes(cmd)
  )
    usage('Choose a command and source. Try rai --help.');
  if (cmd === 'new') {
    const id = rest[0] || 'track';
    if (!/^[a-z0-9-]+$/.test(id) || rest.length > 1) usage('Choose one example name.');
    fs.copyFileSync(path.join(sampleDir, id + '.rai'), file, fs.constants.COPYFILE_EXCL);
    return;
  }
  if (llvm && !['build', 'object', 'llvm'].includes(cmd)) usage('Use --llvm with build or object.');
  workspace = require('./src/project').project(file, read);
  const options = {
    strict,
    optimize,
    maxScratchBytes,
    maxConstantBytes,
    loadModule: workspace.loadModule,
  };
  phase = 'io';
  src = read(file);
  phase = 'compile';
  if (cmd === 'fmt' || cmd === 'c' || cmd === 'sdk') {
    if (rest.length > 1) usage('Use one output path.');
    return write(
      rest[0],
      cmd === 'fmt'
        ? rai.format(src)
        : cmd === 'sdk'
          ? rai.emitSDK(src, options)
          : rai.emitC(src, options),
    );
  }
  const info = rai.check(src, options);
  if (!json)
    for (const warn of info.warnings) console.error('Line ' + warn.line + ' · ' + warn.message);
  if (cmd === 'check')
    return console.log(
      json
        ? JSON.stringify({ ok: true, ...info })
        : 'OK · ' +
            info.instructions +
            ' instructions, ' +
            info.registers +
            ' registers · ' +
            info.scratchBytes +
            ' scratch bytes (before reuse ' +
            info.originalBytes +
            ') · ' +
            info.constantBytes +
            ' bytes of direct constants · ' +
            info.savedConstantBytes +
            ' bytes shared',
    );
  if (cmd === 'ir') return console.log(JSON.stringify(rai.compile(src, options), null, 2));
  if (['build', 'llvm', 'object'].includes(cmd)) {
    if (rest[0] !== '-o' || rest.length !== 2) usage('Use ' + cmd + ' FILE -o NEW.');
    phase = 'build';
    return require('./src/native').build(rai.compile(src, options), rest[1], {
      kind: cmd,
      llvm,
      stream,
    });
  }
  if (cmd === 'rv32') {
    if (rest.length !== 2 || rest[0] !== '-o' || !/\.(o|S|bin)$/.test(rest[1]))
      usage('Use rv32 FILE -o NEW.o, NEW.S or NEW.bin.');
    phase = 'rv32';
    const { textBytes, bytes } = require('./src/rv32').generate(
      rai.compile(src, options),
      path.extname(rest[1]).slice(1),
    );
    write(rest[1], bytes);
    if (json)
      console.log(
        JSON.stringify({
          ok: true,
          arch: 'rv32im',
          symbol: 'rai_rv32_tick',
          textBytes,
          scratchWords: info.scratchBytes / 4,
          inputs: info.inputs,
          outputs: info.outputs,
          states: info.states,
          periodUs: info.periodUs,
        }),
      );
    return;
  }
  if (cmd === 'wasm') {
    if (rest.length !== 2 || rest[0] !== '-o' || !rest[1].endsWith('.wasm'))
      usage('Use wasm FILE -o NEW.wasm.');
    phase = 'wasm';
    return write(rest[1], require('./src/wasm').wasm(rai.compile(src, options), info, strict));
  }
  if (cmd === 'wgsl') {
    const k = rest[2] ?? '0';
    if (rest[0] !== '-o' || !rest[1] || rest.length > 3 || !/^\d+$/.test(k))
      usage('Use wgsl FILE -o NEW.wgsl [INDEX].');
    const kernel = rai.kernels(src, options)[Number(k)];
    if (!kernel) usage('Choose an existing matrix multiplication, starting at index 0.');
    return write(rest[1], kernel.wgsl);
  }
  const wrt = cmd === 'grad' ? rest.shift() : null;
  if (cmd === 'grad' && (!wrt || rest[0] === '--frames'))
    usage('Choose a single FP32 input name and one frame.');
  let debugLine,
    interactive = false;
  if (cmd === 'debug') {
    const bp = rest.indexOf('--break');
    if (bp >= 0) {
      if (!/^[1-9]\d*$/.test(rest[bp + 1])) usage('Use --break LINE.');
      debugLine = Number(rest[bp + 1]);
      rest.splice(bp, 2);
    }
    const index = rest.indexOf('--interactive');
    if (index >= 0) {
      if (json || file === '-') usage('Interactive debugging needs a source path and text output.');
      interactive = true;
      rest.splice(index, 1);
    }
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
  if (cmd === 'grad') {
    const result = rai.gradient(src, wrt.normalize('NFC'), frames[0], options);
    return console.log(
      json
        ? JSON.stringify(result)
        : Object.entries(result)
            .map(([name, v]) => 'd(' + name + ')/d(' + wrt + ') = ' + v)
            .join('\n'),
    );
  }
  if (cmd === 'debug') {
    phase = 'debug';
    const p = rai.compile(src, { ...options, symbols: true });
    return require('./src/debug').debug(p, src, frames, options, {
      line: debugLine,
      interactive,
      json,
    });
  }
  const m = rai.createMachine(src, options);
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
        module: e.module,
        frame,
        message: e.message,
      }),
    );
  else
    console.error(
      (frame ? 'Tick ' + frame + ' · ' : '') +
        (e.report
          ? e.report(
              e.module
                ? workspace?.sources[e.module] || require('./src/modules').library[e.module] || ''
                : src,
            )
          : e.message),
    );
}
