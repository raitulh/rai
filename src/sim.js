'use strict';
const { fail } = require('./parser');
const { math, fit, encode, decode } = require('./math');
const at = { line: 1, column: 1 };
const f = Math.fround;
function nearest(x) {
  const mag = Math.abs(x),
    base = Math.trunc(mag),
    frac = mag - base;
  return Math.sign(x) * (base + Number(frac > 0.5 || (frac === 0.5 && base & 1)));
}
function half(x, o) {
  if (Math.abs(x) >= 65520) fail(o, 'Value exceeds binary16 range.');
  let quantum = 2 ** -24;
  while (Math.abs(x) >= 2048 * quantum) quantum *= 2;
  return nearest(x / quantum) * quantum;
}

function simulate(p, overrides = {}, previous = {}, options = {}, visit) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides))
    fail(at, 'Expected an input record.');
  const values = new Map(),
    r = new Float64Array(p.regs),
    traces = [],
    events = [];
  for (const [raw, v] of Object.entries(overrides)) {
    const name = raw.normalize('NFC');
    if (values.has(name) || !p.inputs.some((x) => x.name === name))
      fail(at, 'Duplicate or unknown input ' + name + '.');
    values.set(name, v);
  }
  let pc = 0,
    steps = 0,
    checks = 0,
    traceCount = 0;
  while (pc < p.ops.length) {
    const o = p.ops[pc++],
      { op, to, args } = o,
      [a, b, c] = args.map((x) => r[x.i]),
      dst = to?.i,
      A = args[0],
      B = args[1];
    steps += o.cost ?? to?.count ?? 1;
    if (steps > 1000000) fail(o, 'One million operations exceeded.');
    let v;
    switch (op) {
      case 'lit':
        v = o.value;
        break;
      case 'read': {
        const x = p.inputs[o.index];
        if (options.strict && !values.has(x.name))
          fail(o, 'Missing required reading ' + x.name + '.');
        v = values.has(x.name) ? encode(values.get(x.name), x.type, o) : x.value;
        break;
      }
      case 'load': {
        const s = p.states[o.index];
        v = Object.hasOwn(previous, s.name) ? previous[s.name] : s.value;
        break;
      }
      case 'store':
        v = fit(a, o.width, o);
        break;
      case 'track': {
        const total = r[dst] * (o.n - 1) + a + b;
        v = Math.trunc(total / o.n);
        r[B.i] = total - v * o.n;
        break;
      }
      case 'data':
        r.set(o.values, dst);
        break;
      case 'pack':
        args.forEach((x, i) => (r[dst + i] = r[x.i]));
        break;
      case 'half':
      case 'quantize':
      case 'dequantize': {
        if (op !== 'half' && !(b > 0)) fail(o, 'Scale must be positive.');
        for (let j = 0; j < (A.count || 1); j++) {
          const x = r[A.i + j];
          if (op === 'half') r[dst + j] = half(x, o);
          if (op === 'quantize') r[dst + j] = nearest(Math.min(127, Math.max(-128, f(x / b))));
          if (op === 'dequantize') r[dst + j] = fit(f(fit(x, 'i8', o) * b), 'f32', o);
        }
        break;
      }
      case 'softmax': {
        let top = a,
          total = 0;
        for (let j = 1; j < A.count; j++) top = Math.max(top, r[A.i + j]);
        for (let j = 0; j < A.count; j++) {
          const delta = r[A.i + j] - top;
          r[dst + j] = delta < -104 ? 0 : f(Math.exp(f(delta)));
          total = f(total + r[dst + j]);
        }
        for (let j = 0; j < A.count; j++) r[dst + j] = f(r[dst + j] / total);
        break;
      }
      case 'bias':
        for (let j = 0; j < A.count; j++) {
          const value = r[A.i + j] + r[B.i + j];
          r[dst + j] = fit(A.type === 'f32' ? f(value) : value, A.type, o);
        }
        break;
      case 'transpose':
        for (let i = 0; i < o.rows; i++)
          for (let j = 0; j < o.cols; j++) r[dst + j * o.rows + i] = r[A.i + i * o.cols + j];
        break;
      case 'conv1d':
      case 'maxpool1d': {
        const conv = op === 'conv1d',
          fp = A.type === 'f32';
        if (conv && !fp)
          for (const x of [A, B]) for (let i = 0; i < x.count; i++) fit(r[x.i + i], 'i8', o);
        for (let j = 0; j < to.count; j++) {
          const start = A.i + j * o.stride;
          let acc = conv ? 0 : r[start];
          for (let k = conv ? 0 : 1; k < o.width; k++) {
            const x = r[start + k];
            if (!conv) {
              if (x > acc) acc = x;
            } else if (fp) acc = fit(f(acc + f(x * r[B.i + k])), 'f32', o);
            else acc += x * r[B.i + k];
          }
          r[dst + j] = acc;
        }
        break;
      }
      case 'matmul':
        for (let i = 0; i < o.m; i++)
          for (let j = 0; j < o.cols; j++) {
            let sum = 0;
            for (let k = 0; k < o.k; k++) {
              const x = r[A.i + i * o.k + k],
                y = r[B.i + k * o.cols + j];
              if (A.type === 'f32') sum = fit(f(sum + f(x * y)), 'f32', o);
              else sum += fit(x, 'i8', o) * fit(y, 'i8', o);
            }
            r[dst + i * o.cols + j] = sum;
          }
        break;
      case 'at':
        if (b < 0 || b >= A.count) fail(o, 'Lane index outside tensor.');
        v = r[A.i + b];
        break;
      case 'sum':
        v = 0;
        for (let i = 0; i < A.count; i++)
          v = fit(A.type === 'f32' ? f(v + r[A.i + i]) : v + r[A.i + i], A.type, o);
        break;
      case 'argmax':
        v = 0;
        for (let i = 1; i < A.count; i++) if (r[A.i + i] > r[A.i + v]) v = i;
        break;
      case 'relu':
        if (A.shape) {
          for (let i = 0; i < A.count; i++) r[dst + i] = Math.max(0, r[A.i + i]);
        } else v = Math.max(0, a);
        break;
      case 'jz':
        if (!a) pc = o.target;
        break;
      case 'jnz':
        if (a) pc = o.target;
        break;
      case 'jmp':
        pc = o.target;
        break;
      case 'count':
        if (a < 0 || a > 1024) fail(o, 'Repeat count must be from 0 to 1024.');
        break;
      case 'check':
        if (!a) fail(o, 'Check failed · ' + o.label);
        checks++;
        break;
      case 'trace':
        if (++traceCount <= 256)
          traces.push({ line: o.line, label: o.label, value: decode(a, A.type), unit: A.dim });
        break;
      default:
        v = math(op, a, b, c, to.type, A.type, o);
    }
    if (v !== undefined) r[dst] = v;
    if (visit) visit(o, r);
    if (options.debug && events.length < 2048)
      events.push({
        line: o.line,
        op,
        reg: dst,
        value: to
          ? to.shape
            ? Array.from(r.slice(dst, dst + Math.min(to.count, 12)))
            : decode(r[dst], to.type)
          : undefined,
      });
  }
  const raw = Object.fromEntries(p.states.map((x) => [x.name, r[x.r.i]]));
  const state = Object.fromEntries(
    p.states.filter((s) => !s.hidden).map((s) => [s.name, decode(raw[s.name], s.type)]),
  );
  return {
    raw,
    result: {
      state,
      ports: p.outputs.map((x) => ({
        name: x.name,
        type: x.type,
        unit: x.dim,
        value: decode(r[x.r.i], x.type),
      })),
      steps,
      checks,
      traceCount,
      traces,
      events,
    },
  };
}
function machine(p, options = {}) {
  let memory = {},
    tick = 0,
    last = null;
  const snapshot = () =>
    Object.fromEntries(
      p.states
        .filter((x) => !x.hidden)
        .map((x) => [
          x.name,
          decode(Object.hasOwn(memory, x.name) ? memory[x.name] : x.value, x.type),
        ]),
    );
  function step(values = {}, commit = true) {
    const { raw, result } = simulate(p, values, memory, options);
    result.timeUs = p.periodUs ? tick * p.periodUs : null;
    result.tick = tick + 1;
    if (commit) {
      memory = raw;
      tick++;
    }
    return result;
  }
  return Object.freeze({
    tick: (values) => step(values),
    preview: (values) => step(values, false),
    snapshot,
    reset() {
      memory = {};
      tick = 0;
      last = null;
    },
    poll(now, values) {
      if (
        !p.periodUs ||
        !Number.isSafeInteger(now) ||
        now < 0 ||
        !Number.isSafeInteger(now + p.periodUs)
      )
        fail(at, 'Expected a scheduled program and a nonnegative timestamp in microseconds.');
      if (last !== null && now < last) fail(at, 'Time moved backwards.');
      if (last !== null && now - last < p.periodUs) return null;
      const skipped = last === null ? 0 : Math.floor((now - last) / p.periodUs) - 1;
      const result = step(values);
      last = last === null ? now : last + (skipped + 1) * p.periodUs;
      return { ...result, timeUs: last, missed: skipped };
    },
  });
}
module.exports = { simulate, machine };
