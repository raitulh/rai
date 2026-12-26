'use strict';
class RaiError extends Error {
  constructor(at, msg) {
    super(msg);
    this.name = 'RaiError';
    this.line = at.line;
    this.column = at.column;
    if (at.module) this.module = at.module;
  }
  report(s) {
    return (
      (this.module ? this.module + '.rai · ' : '') +
      'Line ' +
      this.line +
      ', column ' +
      this.column +
      ' · ' +
      this.message +
      '\n' +
      s.split(/\r\n?|\n/)[this.line - 1] +
      '\n' +
      ' '.repeat(this.column - 1) +
      '^'
    );
  }
}
function fail(at, m) {
  throw new RaiError(at, m);
}
const aliases = new Map(
  Object.entries({
    print: 'show',
    ব্যবহার: 'use',
    গঠন: 'struct',
    তালিকা: 'enum',
    ইনপুট: 'input',
    আউটপুট: 'output',
    স্মৃতি: 'state',
    মসৃণ: 'track',
    ধাপে: 'over',
    ধরি: 'let',
    বদলাও: 'set',
    দেখাও: 'show',
    ধাপ: 'trace',
    প্রতি: 'every',
    যদি: 'if',
    নাহলে: 'else',
    বার: 'repeat',
    হিসেবে: 'as',
    ফাংশন: 'fn',
    যাচাই: 'check',
    সত্য: 'true',
    মিথ্যা: 'false',
    এবং: 'and',
    অথবা: 'or',
    না: 'not',
  }).map(([a, b]) => [a.normalize('NFC'), b]),
);
const keys = new Set(aliases.values());
const units = new Map(
  Object.entries({
    mm: ['mm', 1],
    cm: ['mm', 10],
    m: ['mm', 1000],
    us: ['us', 1],
    ms: ['us', 1000],
    s: ['us', 1000000],
    mV: ['mV', 1],
    V: ['mV', 1000],
    deg: ['deg', 1],
    pct: ['pct', 1],
  }),
);
function lex(src) {
  if (typeof src !== 'string') throw new TypeError('Source must be a string');
  if (src.length > 192000) fail({ line: 1, column: 1 }, 'Source exceeds 192,000 characters.');
  const pattern =
    /#[^\r\n]*|\r\n?|\n|[^\S\r\n]+|[0-9০-৯]+(?:\.[0-9০-৯]+)?(?:[a-zA-Z]+)?|[\p{L}_][\p{L}\p{M}\p{N}_]*|=>|==|!=|>=|<=|[-+*/%(),{}[\].:=<>;]|./guy;
  let line = 1,
    base = 0;
  const out = [];
  for (const m of src.matchAll(pattern)) {
    let raw = m[0],
      k = raw,
      t = 'op',
      at = { line, column: m.index - base + 1, start: m.index, end: m.index + raw.length };
    if (/[\u202a-\u202e\u2066-\u2069]/.test(raw)) fail(at, 'Remove bidirectional controls.');
    if (/^[\r\n]/.test(raw)) {
      k = '\n';
      t = 'line';
      base = at.end;
      line++;
    } else if (/^\s/.test(raw)) continue;
    else if (raw[0] === '#') t = 'comment';
    else if (/^[0-9০-৯]/.test(raw)) {
      const s = raw.replace(/[০-৯]/g, (d) => d.charCodeAt(0) - 0x9e6),
        u = s.match(/[a-zA-Z]+$/)?.[0] || '';
      if (u && !units.has(u))
        fail(at, 'Unknown unit ' + u + '. Try cm, mm, ms, us, V, mV, pct or deg.');
      const [dim, scale] = units.get(u) || ['', 1];
      let n = Number(s.slice(0, s.length - u.length)) * scale;
      if (dim && !Number.isInteger(n)) {
        if (Math.abs(n - Math.round(n)) > 1e-8) fail(at, 'Use a whole number of ' + dim + '.');
        n = Math.round(n);
      }
      if (!Number.isFinite(n)) fail(at, 'Number is too large.');
      Object.assign(at, { num: n, dim, real: s.includes('.') && !dim });
      t = k = 'numlit';
    } else if (/^[\p{L}_]/u.test(raw)) {
      k = raw.normalize('NFC');
      k = aliases.get(k) || k;
      t = keys.has(k) ? 'key' : 'name';
    } else if (!'-+*/%(),{}[].:=<>;!'.includes(raw[0]) || raw === '!')
      fail(at, 'Unexpected character ' + JSON.stringify(raw) + '.');
    out.push({ ...at, t, k, raw });
  }
  out.push({
    line,
    column: src.length - base + 1,
    t: 'end',
    k: null,
    raw: '',
    start: src.length,
    end: src.length,
  });
  return out;
}
const precedence = new Map(
  [['or'], ['and'], ['==', '!='], ['>', '<', '>=', '<='], ['+', '-'], ['*', '/', '%']].flatMap(
    (a, i) => a.map((x) => [x, i + 1]),
  ),
);
function parse(src) {
  const ts = lex(src).filter((t) => t.t !== 'comment');
  let pos = 0,
    depth = 0;
  const here = () => ts[pos],
    key = () => here().k,
    take = () => ts[pos++],
    eat = (k) => key() === k && take();
  function expect(k) {
    return eat(k) || fail(here(), 'Expected “' + k + '”.');
  }
  function name() {
    return here().t === 'name' ? take().k : fail(here(), 'Expected a name.');
  }
  function enter() {
    if (++depth > 90) fail(here(), 'Too much nesting.');
  }
  function lines() {
    while (eat('\n')) {}
  }
  function list(end, read) {
    const arr = [];
    lines();
    if (eat(end)) return arr;
    do {
      lines();
      arr.push(read());
      lines();
    } while (eat(','));
    expect(end);
    return arr;
  }
  function atom() {
    const at = here(),
      op = key();
    if (at.t === 'numlit' || op === 'true' || op === 'false') {
      take();
      return {
        kind: 'num',
        at,
        value: at.num ?? Number(op === 'true'),
        real: at.real,
        dim: at.dim || '',
      };
    }
    if (eat('-') || eat('not')) return { kind: 'unary', at, op, x: expr(7) };
    if (eat('(')) {
      const a = expr();
      expect(')');
      return a;
    }
    if (eat('[')) return { kind: 'array', at, args: list(']', expr) };
    let id = name();
    if (eat('.')) {
      const member = name();
      if (key() !== '(') return { kind: 'member', id, member, at };
      id += '.' + member;
    }
    if (eat('(')) return { kind: 'call', id, at, args: list(')', expr) };
    return { kind: 'ref', id, at };
  }
  function expr(min = 1) {
    enter();
    let a = atom();
    while (precedence.get(key()) >= min) {
      const at = take();
      a = { kind: 'binary', op: at.k, at, a, b: expr(precedence.get(at.k) + 1) };
    }
    depth--;
    return a;
  }
  function block() {
    lines();
    expect('{');
    enter();
    const body = sequence();
    expect('}');
    depth--;
    return body;
  }
  function stmt() {
    const at = here(),
      kind = key();
    if (eat('use')) return { kind, at, id: name() };
    if (eat('struct') || eat('enum')) {
      const id = name();
      expect('{');
      const fields = list('}', name);
      if (!fields.length || fields.length > 64 || new Set(fields).size !== fields.length)
        fail(at, 'Choose 1 to 64 distinct member names.');
      return { kind, at, id, fields };
    }
    if (eat('track')) {
      const id = name();
      expect('=');
      const x = expr();
      expect('over');
      const n = here();
      if (n.t !== 'numlit' || n.real || n.dim || n.num < 1 || n.num > 1024)
        fail(n, 'Use a smoothing window from 1 to 1024.');
      take();
      return { kind, id, at, x, n: n.num };
    }
    if (eat('every')) {
      const t = here();
      if (t.dim !== 'us' || t.num < 1 || t.num > 2147483647)
        fail(t, 'Choose a positive interval such as 10ms.');
      take();
      return { kind, at, us: t.num, body: block() };
    }
    if (at.t === 'name' && ts[pos + 1].k === '=') {
      const id = name();
      take();
      return { kind: 'assign', at, id, x: expr() };
    }
    if (eat('input') || eat('output') || eat('state') || eat('let') || eat('set')) {
      const id = name(),
        type = kind !== 'set' && eat(':') ? name() : null;
      expect('=');
      return { kind, at, id, type, x: expr() };
    }
    if (eat('trace') || eat('show') || eat('check')) {
      const start = here().start,
        x = expr();
      return { kind, at, x, label: kind === 'show' ? '' : src.slice(start, ts[pos - 1].end) };
    }
    if (eat('if')) {
      const x = expr(),
        yes = block(),
        saved = pos;
      lines();
      let no = [];
      if (eat('else')) no = block();
      else pos = saved;
      return { kind, at, x, yes, no };
    }
    if (eat('repeat')) {
      const x = expr(),
        id = eat('as') ? name() : null;
      return { kind, at, x, id, body: block() };
    }
    if (eat('fn')) {
      const id = name();
      expect('(');
      const params = list(')', name);
      if (new Set(params).size !== params.length) fail(at, 'Use distinct parameters.');
      expect('=>');
      return { kind, at, id, params, x: expr() };
    }
    fail(at, 'Try print 6 * 7 or input sample = 80.');
  }
  function sequence() {
    const list = [];
    while (key() !== null && key() !== '}') {
      if (eat('\n') || eat(';')) continue;
      list.push(stmt());
      if (!['\n', ';', null, '}'].includes(key())) fail(here(), 'Start another line here.');
    }
    return list;
  }
  const body = sequence();
  if (key() !== null) fail(here(), 'Extra closing brace.');
  return body;
}
// A conservative formatter preserves line boundaries, punctuation, comments and spelling.
function format(s) {
  parse(s);
  let indent = 0,
    buf = [],
    line = [];
  function flush() {
    if (!line.length) return;
    const pad = Math.max(0, indent - (line[0].k === '}' || line[0].k === ']' ? 1 : 0));
    let str = '',
      prev = '',
      unary = false;
    for (const [index, t] of line.entries()) {
      const k = t.k;
      const minus =
        k === '-' &&
        (precedence.has(prev) ||
          ['', '=', '(', '[', ',', '=>', 'show', 'trace', 'check', 'not', 'if'].includes(prev));
      const space =
        str &&
        ![')', ']', ',', ':', ';', '.'].includes(k) &&
        !['(', '[', '.'].includes(prev) &&
        !unary &&
        !(k === '(' && line[index - 1]?.t === 'name');
      str += (space ? ' ' : '') + t.raw.trimEnd();
      if (['{', '['].includes(k)) indent++;
      if (['}', ']'].includes(k)) indent--;
      prev = k;
      unary = minus;
    }
    buf.push('    '.repeat(pad) + str);
    line = [];
  }
  for (const t of lex(s)) {
    if (t.t === 'end' || t.t === 'line') flush();
    else line.push(t);
  }
  const out = buf.join('\n') + '\n';
  const sig = (x) =>
    lex(x)
      .filter((t) => !['line', 'comment'].includes(t.t))
      .map((t) => t.raw);
  if (JSON.stringify(sig(s)) !== JSON.stringify(sig(out)))
    throw Error('Formatting changed tokens.');
  parse(out);
  return out;
}
module.exports = { lex, parse, format, RaiError, fail, units };
