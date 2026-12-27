'use strict';
// Shared by the stdio server and VS Code. Index only Rai text, never execute user code.
const fs = require('node:fs'),
  path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');
const rai = require('./engine');
const keywords =
  'use struct enum input output state track over every print if else repeat as let set check fn trace and or not true false i8 u8 i16 u16 i32 f32 q16 ব্যবহার গঠন তালিকা ইনপুট আউটপুট স্মৃতি মসৃণ ধাপে ধরি বদলাও দেখাও ধাপ প্রতি যদি নাহলে বার হিসেবে ফাংশন যাচাই সত্য মিথ্যা এবং অথবা না'.split(
    ' ',
  );
const help = {
  input: 'input name: type = default',
  output: 'output name = expression',
  track: 'track name = sample over window',
  state: 'state name = initial',
  every: 'every 10ms { … }',
  use: 'use module',
  fn: 'fn name(parameters) => expression',
  conv1d: 'conv1d(signal, kernel, stride) · valid windows',
  maxpool1d: 'maxpool1d(signal, width, stride) · first maximum',
  transpose: 'transpose(matrix) · exchange rows and columns',
  matmul: 'matmul(left, right) · INT8 → i32 or f32 → f32',
  dense: 'dense(input, weights, bias)',
  softmax: 'softmax(scores) · f32 vector',
  quantize: 'quantize(x, scale) · saturating INT8',
  dequantize: 'dequantize(q, scale) · f32',
  half: 'half(x) · binary16 rounding in f32 storage',
  argmax: 'argmax(vector) · first index of the maximum',
  dot8: 'dot8(left, right) · i32',
  relu: 'relu(x)',
  sum: 'sum(tensor)',
  at: 'at(tensor, index)',
  len: 'len(tensor)',
  raw: 'raw(value)',
  sat8: 'sat8(x) · clamp to 0…255',
  sat_i8: 'sat_i8(x) · clamp to −128…127',
  add_bias: 'add_bias(values, bias)',
  mac8: 'mac8(acc, a, b)',
  band: 'band(a, b)',
  bor: 'bor(a, b)',
  bxor: 'bxor(a, b)',
  shl: 'shl(x, bits)',
  shr: 'shr(x, bits)',
  'motion.duty': 'motion.duty(clearance, stop)',
  'motion.enabled': 'motion.enabled(valid, pwm)',
  'signal.clip': 'signal.clip(x, low, high)',
  'robotics.left': 'robotics.left(speed, turn)',
  'robotics.right': 'robotics.right(speed, turn)',
  'robotics.gate': 'robotics.gate(command, valid)',
  'robotics.deadband': 'robotics.deadband(x, band)',
  'robotics.slew': 'robotics.slew(previous, goal, step)',
  'robotics.proportional': 'robotics.proportional(goal, measured, gain, limit)',
  'signal.mean': 'signal.mean(a, b)',
};
function span(line, start, width) {
  return { start: { line, character: start }, end: { line, character: start + width } };
}
const area = (t) => span(t.line - 1, t.column - 1, t.raw.length);
const moduleID = /^[\p{L}_][\p{L}\p{M}\p{N}_]{0,63}$/u;
function folder(uri) {
  if (!uri.startsWith('file:')) return null;
  try {
    const dir = path.dirname(fileURLToPath(uri));
    return path.basename(dir) === 'modules' ? dir : path.join(dir, 'modules');
  } catch {
    return null;
  }
}
function load(uri, id, options) {
  const root = folder(uri);
  if (!root || !moduleID.test(id) || ['motion', 'signal', 'robotics'].includes(id)) return;
  const file = path.join(root, id + '.rai'),
    url = pathToFileURL(file).href;
  const overlay = options.text?.(url);
  if (typeof overlay === 'string') return { uri: url, source: overlay };
  if (!options.disk) return;
  try {
    if (!fs.lstatSync(root).isDirectory()) return;
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 768000) return;
    return {
      uri: url,
      source: new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file)),
    };
  } catch {
    return;
  }
}
function tokens(source) {
  try {
    return rai.lex(source);
  } catch {
    return [];
  }
}
const decl = new Map([
  ['fn', 12],
  ['input', 13],
  ['output', 13],
  ['track', 13],
  ['state', 13],
  ['let', 13],
  ['use', 2],
  ['struct', 23],
  ['enum', 10],
]);
function index(ts, lines) {
  const result = [],
    seen = new Set();
  for (let i = 0; i < ts.length; i++) {
    const prev = ts[i - 1],
      t = ts[i];
    if (t.t !== 'name') continue;
    let kind = decl.get(prev?.k);
    if (!kind && ts[i + 1]?.k === '=' && (!prev || ['\n', ';', '{'].includes(prev.k))) kind = 13;
    if (!kind || seen.has(t.k)) continue;
    const line = lines[t.line - 1],
      signature = line
        .slice((decl.has(prev?.k) ? prev : t).column - 1)
        .split(/#|=>|;/)[0]
        .trim()
        .slice(0, 180);
    result.push({ name: t.k, kind, signature, range: area(t) });
    seen.add(t.k);
  }
  return result;
}
function service(uri, source, options = {}) {
  const lines = source.split(/\r\n?|\n/),
    ts = tokens(source);
  const symbols = index(ts, lines);
  const resolve = (id) => load(uri, id, options);
  const opts = { loadModule: (id) => resolve(id)?.source };
  const simulate = () => ({ result: rai.run(source, {}, opts), info: rai.check(source, opts) });
  const c99 = () => rai.emitC(source, opts);
  function diagnostics() {
    let issues;
    try {
      issues = rai.check(source, opts).warnings.map((w) => ({ ...w, warning: true }));
    } catch (e) {
      issues = [e];
    }
    return issues.map((e) => {
      const imp = e.module && symbols.find((s) => s.kind === 2 && s.name === e.module);
      const l = Math.max(0, Math.min(lines.length - 1, (e.line || 1) - 1));
      const ch = Math.max(0, Math.min(lines[l].length, (e.column || 1) - 1));
      const width =
        lines[l].slice(ch).match(/^[\p{L}_][\p{L}\p{M}\p{N}_]*/u)?.[0].length ??
        (ch < lines[l].length ? (lines[l].codePointAt(ch) > 65535 ? 2 : 1) : 0);
      const range = e.module ? (imp?.range ?? span(0, 0, 0)) : span(l, ch, width);
      return {
        range,
        severity: e.warning ? 2 : 1,
        source: 'Rai',
        message:
          (e.module ? e.module + '.rai (' + e.line + ',' + e.column + ') · ' : '') + e.message,
      };
    });
  }
  function lookup(pos) {
    const i = ts.findIndex(
      (t) =>
        t.line === pos.line + 1 &&
        t.column - 1 <= pos.character &&
        pos.character < t.column - 1 + t.raw.length &&
        ['name', 'key'].includes(t.t),
    );
    if (i < 0) return;
    const token = ts[i],
      id = token.k;
    const mod = ts[i - 1]?.k === '.' ? ts[i - 2]?.k : null;
    const local = symbols.find((s) => s.name === (mod || id));
    let info, location;
    if (mod && local?.kind === 2) {
      const item = resolve(mod);
      if (item) {
        const def = index(tokens(item.source), item.source.split(/\r\n?|\n/)).find(
          (s) => s.kind === 12 && s.name === id,
        );
        if (def) {
          info = def.signature;
          location = { uri: item.uri, range: def.range };
        }
      } else info = help[mod + '.' + id];
    } else if (local && !mod) {
      info = local.signature;
      location = { uri, range: local.range };
      if (local.kind === 2) {
        const item = resolve(id);
        if (item) location = { uri: item.uri, range: span(0, 0, 0) };
      }
    } else if (!mod && Object.hasOwn(help, id)) info = help[id];
    if (!info) return;
    return { info, range: area(token), location };
  }
  function complete(pos) {
    const before = (lines[pos?.line] || '').slice(0, pos?.character);
    if (before.includes('#')) return [];
    const mod = before
      .match(
        /(?:^|[^\p{L}\p{M}\p{N}_])([\p{L}_][\p{L}\p{M}\p{N}_]*)\s*\.\s*[\p{L}\p{M}\p{N}_]*$/u,
      )?.[1]
      ?.normalize('NFC');
    if (mod) {
      if (!symbols.some((s) => s.name === mod && s.kind === 2)) return [];
      const item = resolve(mod);
      if (item)
        return index(tokens(item.source), item.source.split(/\r\n?|\n/))
          .filter((s) => s.kind === 12)
          .map((s) => ({ label: s.name, kind: 3, detail: s.signature }));
      return Object.entries(help)
        .filter(([k]) => k.startsWith(mod + '.'))
        .map(([k, detail]) => ({ label: k.slice(mod.length + 1), kind: 3, detail }));
    }
    const names = new Map();
    for (const label of keywords) names.set(label, { label, kind: 14 });
    for (const [label, detail] of Object.entries(help))
      names.set(label, { label, detail, kind: keywords.includes(label) ? 14 : 3 });
    for (const s of symbols)
      names.set(s.name, {
        label: s.name,
        detail: s.signature,
        kind: s.kind === 12 ? 3 : s.kind === 2 ? 9 : 6,
      });
    return [...names.values()];
  }
  function format() {
    try {
      const original = rai.format(source);
      const newText = source.includes('\r\n') ? original.replaceAll('\n', '\r\n') : original;
      const last = lines.length - 1;
      return newText === source
        ? []
        : [
            {
              range: {
                start: { line: 0, character: 0 },
                end: { line: last, character: lines[last].length },
              },
              newText,
            },
          ];
    } catch {
      return [];
    }
  }
  return { diagnostics, lookup, complete, format, symbols, simulate, c99 };
}
module.exports = { service, folder };
